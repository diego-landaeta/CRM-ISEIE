-- 413 · Pausar y activar campañas de Meta y de Google Ads desde el CRM.
--
-- Solo añade dos tablas. Se puede pasar dos veces. Nada se enciende solo: sin fila,
-- o con la columna a false, el campus está apagado y ninguna ruta toca una campaña.
-- Mismo contenido en los dos CRM.

BEGIN;

CREATE TABLE IF NOT EXISTS campana_control_ajustes (
  project_id     INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  meta_activo    BOOLEAN NOT NULL DEFAULT false,
  google_activo  BOOLEAN NOT NULL DEFAULT false,
  updated_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Cada intento, salga bien o mal. `campaign_id` sin clave foránea: la línea se queda
-- aunque se desconecte la cuenta.
--   resultado: en_curso · hecho (la plataforma lo confirma) · sin_cambio (ya estaba así)
--              · error (no se tocó) · sin_confirmar (se envió y no se sabe: mirarlo allí)
CREATE TABLE IF NOT EXISTS campana_control_cambios (
  id              SERIAL PRIMARY KEY,
  project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  plataforma      VARCHAR(10) NOT NULL CHECK (plataforma IN ('meta', 'google')),
  campaign_id     VARCHAR(50) NOT NULL,
  campaign_nombre VARCHAR(500),
  accion          VARCHAR(10) NOT NULL CHECK (accion IN ('pausar', 'activar')),
  motivo          VARCHAR(300),
  resultado       VARCHAR(15) NOT NULL DEFAULT 'en_curso'
                    CHECK (resultado IN ('en_curso', 'hecho', 'sin_cambio', 'error', 'sin_confirmar')),
  error           VARCHAR(500),
  user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  terminado_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS campana_control_cambios_campus ON campana_control_cambios (project_id, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS campana_control_un_cambio_a_la_vez
  ON campana_control_cambios (plataforma, campaign_id) WHERE resultado = 'en_curso';

DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON campana_control_ajustes, campana_control_cambios TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE campana_control_cambios_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
