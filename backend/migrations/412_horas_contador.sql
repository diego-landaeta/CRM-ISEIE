-- 412 · Control de horas propio: tablas del contador (CRM-ISEIE#1329, fase 1)
--
-- Solo cuenta lo que mide el contador: no hay tablas ni columnas para horas a mano.
--   horas_equipos   cada ordenador con su clave (solo se guarda su huella)
--   horas_avisos    quién aceptó el aviso de registro, qué versión y cuándo
--   horas_tareas    las tareas que cada persona se crea (no son las del tablero)
--   horas_tramos    los ratos trabajados; la base impide que se solapen
--   horas_capturas  una por minuto; la imagen vive en R2, aquí solo su clave
--   horas_ajustes   los generales (user_id NULL) y los de cada persona
--
-- El solape no necesita btree_gist: la persona se expresa como un rango de un
-- solo entero, y GiST compara rangos de serie.
--
-- Se puede pasar dos veces.

BEGIN;

CREATE TABLE IF NOT EXISTS horas_equipos (
  id            SERIAL       PRIMARY KEY,
  user_id       INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  nombre        VARCHAR(120) NOT NULL,
  token_hash    CHAR(64)     NOT NULL UNIQUE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  last_used_at  TIMESTAMPTZ,
  caduca_at     TIMESTAMPTZ  NOT NULL,
  revoked_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_horas_equipos_user ON horas_equipos (user_id);

CREATE TABLE IF NOT EXISTS horas_avisos (
  id           SERIAL       PRIMARY KEY,
  user_id      INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version      INTEGER      NOT NULL,
  equipo_id    INTEGER      REFERENCES horas_equipos(id) ON DELETE SET NULL,
  ip           VARCHAR(64),
  aceptado_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, version)
);

-- Cada persona crea, cambia y quita las suyas. Quitarla es archivarla: nunca se borra.
CREATE TABLE IF NOT EXISTS horas_tareas (
  id            SERIAL        PRIMARY KEY,
  user_id       INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id    INTEGER       REFERENCES projects(id) ON DELETE SET NULL,
  nombre        VARCHAR(200)  NOT NULL CHECK (btrim(nombre) <> ''),
  archivada_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  UNIQUE (id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_horas_tareas_user ON horas_tareas (user_id) WHERE archivada_at IS NULL;

-- El `id` lo pone el equipo: repetir un envío no duplica.
CREATE TABLE IF NOT EXISTS horas_tramos (
  id           VARCHAR(32)   PRIMARY KEY CHECK (id ~ '^[0-9a-f]{32}$'),
  user_id      INTEGER       NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  equipo_id    INTEGER       REFERENCES horas_equipos(id) ON DELETE SET NULL,
  project_id   INTEGER       REFERENCES projects(id) ON DELETE SET NULL,
  tarea_id     INTEGER,
  nota         VARCHAR(500)  NOT NULL DEFAULT '',
  inicio       TIMESTAMPTZ   NOT NULL,
  fin          TIMESTAMPTZ   NOT NULL,
  abierto      BOOLEAN       NOT NULL DEFAULT FALSE,
  -- La tarifa vigente al trabajar: cambiarla después no altera lo ya hecho.
  -- Sale de su ficha de facturas de colaboradores. NULL: no hay una clara.
  tarifa       NUMERIC(10, 2) CHECK (tarifa >= 0),
  moneda       VARCHAR(3),
  recibido_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  -- La tarea es de la misma persona, y con horas no se puede borrar.
  FOREIGN KEY (tarea_id, user_id) REFERENCES horas_tareas (id, user_id) ON DELETE RESTRICT,
  CHECK (fin > inicio),
  CHECK (fin - inicio <= INTERVAL '24 hours'),
  CONSTRAINT horas_tramos_sin_solape EXCLUDE USING gist (
    int4range(user_id, user_id, '[]') WITH &&,
    tstzrange(inicio, fin) WITH &&
  )
);
CREATE INDEX IF NOT EXISTS idx_horas_tramos_user_inicio ON horas_tramos (user_id, inicio);

CREATE TABLE IF NOT EXISTS horas_capturas (
  id                 VARCHAR(32)  PRIMARY KEY CHECK (id ~ '^[0-9a-f]{32}$'),
  tramo_id           VARCHAR(32)  NOT NULL REFERENCES horas_tramos(id) ON DELETE CASCADE,
  user_id            INTEGER      NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  momento            TIMESTAMPTZ  NOT NULL,
  segundos           INTEGER      NOT NULL DEFAULT 0 CHECK (segundos >= 0),
  actividad          SMALLINT     NOT NULL DEFAULT 0 CHECK (actividad BETWEEN 0 AND 100),
  programa           VARCHAR(120) NOT NULL DEFAULT '',
  r2_key             VARCHAR(200),
  bytes              INTEGER,
  imagen_borrada_at  TIMESTAMPTZ,
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_horas_capturas_user_momento ON horas_capturas (user_id, momento);
CREATE INDEX IF NOT EXISTS idx_horas_capturas_con_imagen ON horas_capturas (momento) WHERE r2_key IS NOT NULL;

-- Lo que borra la tarea de capturas pagadas: una fila por lote, sin claves ni imágenes.
CREATE TABLE IF NOT EXISTS horas_borrados (
  id        SERIAL       PRIMARY KEY,
  hecho_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  borradas  INTEGER      NOT NULL,
  fallidas  INTEGER      NOT NULL DEFAULT 0,
  bytes     BIGINT       NOT NULL DEFAULT 0,
  detalle   JSONB        NOT NULL DEFAULT '[]'::jsonb
);

-- En las filas de persona, NULL es «lo general».
CREATE TABLE IF NOT EXISTS horas_ajustes (
  id              SERIAL        PRIMARY KEY,
  user_id         INTEGER       UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  capturas        VARCHAR(10)   CHECK (capturas IN ('completas', 'borrosas', 'sin')),
  cada_min        INTEGER       CHECK (cada_min BETWEEN 1 AND 10),
  pausa_min       INTEGER       CHECK (pausa_min BETWEEN 1 AND 30),
  guardar_dias    INTEGER       CHECK (guardar_dias BETWEEN 1 AND 365),
  dias_tras_pago  INTEGER       CHECK (dias_tras_pago BETWEEN 0 AND 90),
  -- Solo en las filas de persona: mientras esté puesto, sus capturas no se borran.
  conservar       BOOLEAN       NOT NULL DEFAULT FALSE,
  updated_by      INTEGER       REFERENCES users(id) ON DELETE SET NULL,
  updated_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
ALTER TABLE horas_ajustes ADD COLUMN IF NOT EXISTS conservar BOOLEAN NOT NULL DEFAULT FALSE;
CREATE UNIQUE INDEX IF NOT EXISTS uq_horas_ajustes_general ON horas_ajustes ((TRUE)) WHERE user_id IS NULL;

INSERT INTO horas_ajustes (capturas, cada_min, pausa_min, guardar_dias, dias_tras_pago)
SELECT 'completas', 1, 5, 90, 10
 WHERE NOT EXISTS (SELECT 1 FROM horas_ajustes WHERE user_id IS NULL);

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON horas_equipos, horas_avisos, horas_tareas, horas_tramos, horas_capturas, horas_ajustes TO %I', r);
      EXECUTE format('GRANT SELECT, INSERT ON horas_borrados TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE horas_equipos_id_seq, horas_avisos_id_seq, horas_tareas_id_seq, horas_ajustes_id_seq, horas_borrados_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
