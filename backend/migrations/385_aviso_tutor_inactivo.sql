-- 385 · Aviso a administración cuando un tutor no entra en Moodle o deja consultas
--       fuera de plazo (CRM-ISEIE#1019, gemela de CRM#1427).
--
--   · tutor_campus.ultimo_acceso_moodle: la última vez que el tutor entró en alguno
--     de sus cursos de ese campus. Lo apunta la vuelta diaria de los alumnos de cada
--     tutor (consultas.alumnos.js), con lo que Moodle ya le da en esa vuelta: no
--     hace falta ninguna llamada nueva. `ultimo_acceso_leido_at`: cuándo se leyó (si
--     el campus lleva días sin contestar, el dato es viejo y no se avisa por él).
--   · tutores_avisos_ajustes: una sola fila, desde Consultas › Tutores. Sin fila, lo
--     de serie: encendido, 7 días sin entrar, como mucho un aviso por tutor cada 7
--     días y sin correo.
--   · tutor_avisos_inactividad: cuándo se avisó de cada tutor por última vez, por
--     qué y qué avisos de la campana se crearon (para no repetirlo cada día y para
--     retirarlos cuando entra o responde).
--
-- Solo añade. Se puede pasar dos veces.

BEGIN;

ALTER TABLE tutor_campus
  ADD COLUMN IF NOT EXISTS ultimo_acceso_moodle TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ultimo_acceso_leido_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS tutores_avisos_ajustes (
  id                 SMALLINT     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  activo             BOOLEAN      NOT NULL DEFAULT true,
  dias_sin_entrar    SMALLINT     NOT NULL DEFAULT 7 CHECK (dias_sin_entrar BETWEEN 1 AND 60),
  dias_entre_avisos  SMALLINT     NOT NULL DEFAULT 7 CHECK (dias_entre_avisos BETWEEN 1 AND 60),
  correo             BOOLEAN      NOT NULL DEFAULT false,
  updated_by         INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  updated_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tutor_avisos_inactividad (
  tutor_id        INTEGER      PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  avisado_at      TIMESTAMPTZ  NOT NULL,
  motivos         JSONB        NOT NULL DEFAULT '{}'::jsonb,
  notificaciones  INTEGER[]    NOT NULL DEFAULT '{}',
  correos         INTEGER      NOT NULL DEFAULT 0
);

COMMENT ON COLUMN tutor_campus.ultimo_acceso_moodle IS
  'Última entrada del tutor a uno de sus cursos de ese campus (lastaccess de Moodle), leída en la vuelta diaria de alumnos (#1019).';
COMMENT ON TABLE tutores_avisos_ajustes IS
  'Aviso de tutores inactivos (#1019): encendido, días sin entrar en Moodle, días entre avisos y correo. Una fila; se cambia desde Consultas › Tutores.';
COMMENT ON TABLE tutor_avisos_inactividad IS
  'Último aviso de tutor inactivo por tutor (#1019): cuándo, por qué y los avisos de la campana creados.';

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON tutores_avisos_ajustes, tutor_avisos_inactividad TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
