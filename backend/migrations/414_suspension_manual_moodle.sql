-- 414 · Suspender y reactivar a mano a un alumno en Moodle, por un motivo que no es
-- el impago (el impago va por la 362). Solo añade. Se puede pasar dos veces.
-- Apagado: sin fila, o con `activo` a false, el campus no deja suspender a nadie.
-- Mismo contenido en los dos CRM.

BEGIN;

CREATE TABLE IF NOT EXISTS moodle_suspension_ajustes (
  project_id  INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  activo      BOOLEAN NOT NULL DEFAULT false,
  updated_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

--   estado: activa · reactivada (la reactivó el CRM) · a_mano (alguien la cambió en
--           Moodle: el CRM ya no la toca) · fallida (Moodle no la suspendió)
CREATE TABLE IF NOT EXISTS moodle_suspensiones_manuales (
  id              SERIAL PRIMARY KEY,
  project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  lead_id         INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  moodle_user_id  INTEGER NOT NULL,
  motivo          VARCHAR(300) NOT NULL,
  estado          VARCHAR(12) NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'reactivada', 'a_mano', 'fallida')),
  detalle         VARCHAR(300),
  suspendida_por  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  suspendida_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cerrada_por     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  cerrada_at      TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS moodle_suspensiones_manuales_una_activa
  ON moodle_suspensiones_manuales (lead_id, project_id) WHERE estado = 'activa';
CREATE INDEX IF NOT EXISTS moodle_suspensiones_manuales_lead ON moodle_suspensiones_manuales (lead_id, id DESC);

DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON moodle_suspension_ajustes, moodle_suspensiones_manuales TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE moodle_suspensiones_manuales_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
