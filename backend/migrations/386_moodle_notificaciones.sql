-- 386 · Las notificaciones del campus de cada tutora (entregas, foros, cuestionarios y
--       avisos del curso), también en el CRM (CRM-ISEIE#1057, gemela de CRM#1360).
--
-- Moodle las guarda en su tabla `notifications` y el plugin local_crm (siguiente versión
-- libre) las manda por el mismo aviso firmado que los mensajes, solo las que recibe una
-- tutora del curso. Una fila por notificación de Moodle:
--
--   · `UNIQUE (project_id, moodle_id)`: un reintento del plugin no la duplica;
--   · `user_id`: la usuaria del CRM con esa cuenta de Moodle en ese campus (tutor_campus).
--     NULL si no tiene la cuenta enlazada: se guarda igual y administración la ve
--     «sin asignar» en Consultas › Avisos del campus;
--   · `leida_at`: cuándo la marcó leída en el CRM (no toca Moodle).
--
-- Se puede pasar dos veces.

BEGIN;

CREATE TABLE IF NOT EXISTS moodle_notificaciones (
  id                      SERIAL        PRIMARY KEY,
  project_id              INTEGER       NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  moodle_id               BIGINT        NOT NULL,
  user_id                 INTEGER       REFERENCES users(id) ON DELETE SET NULL,
  destinatario_moodle_id  BIGINT        NOT NULL,
  destinatario_nombre     TEXT,
  destinatario_email      TEXT,
  -- mod_assign · mod_forum · mod_quiz · moodle …
  componente              VARCHAR(100)  NOT NULL,
  -- assign_notification · posts · submission · …
  tipo                    VARCHAR(100),
  asunto                  TEXT          NOT NULL,
  texto                   TEXT,
  curso_moodle_id         BIGINT,
  curso_nombre            TEXT,
  url                     TEXT,
  creada_en_moodle_at     TIMESTAMPTZ   NOT NULL,
  recibida_at             TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  leida_at                TIMESTAMPTZ,
  CONSTRAINT moodle_notificaciones_unica UNIQUE (project_id, moodle_id)
);
CREATE INDEX IF NOT EXISTS idx_moodle_notif_usuario ON moodle_notificaciones (user_id, leida_at, creada_en_moodle_at DESC);
CREATE INDEX IF NOT EXISTS idx_moodle_notif_campus ON moodle_notificaciones (project_id, creada_en_moodle_at DESC);
-- Las que esperan cuenta enlazada: se asignan solas cuando se enlaza (`destinatario_moodle_id`).
CREATE INDEX IF NOT EXISTS idx_moodle_notif_sin_asignar ON moodle_notificaciones (project_id, destinatario_moodle_id)
  WHERE user_id IS NULL;

-- Como en la 378: la migración la pasa postgres y la API entra como crm_user
-- (crm_iseie_user aquí, en ISEIE).
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON moodle_notificaciones TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE moodle_notificaciones_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
