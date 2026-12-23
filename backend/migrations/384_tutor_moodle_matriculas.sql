-- 384 · Las matrículas de profesor que el CRM pone a un tutor en Moodle (CRM-ISEIE#1003,
--       gemela de CRM#1395) y su baja al retirarlo (CRM-ISEIE#1017, gemela de CRM#1425).
--
-- Una fila por tutor, campus y curso en el que el CRM le ha dado un rol de profesor
-- (`enrol_manual_enrol_users`). Sirve para una cosa: al retirarlo, saber en qué cursos
-- lo puso el CRM, que son (junto con los de sus formaciones) los únicos de los que se
-- le puede quitar. `quitada_at` dice cuándo se le quitó desde el CRM; si se le vuelve a
-- matricular, la fila se reabre (`quitada_at` a NULL).
--
-- Nunca guarda nada de la cuenta de Moodle salvo su id: la cuenta no se crea ni se borra
-- desde aquí.
--
-- Se puede pasar dos veces.

BEGIN;

CREATE TABLE IF NOT EXISTS tutor_moodle_matriculas (
  id               SERIAL       PRIMARY KEY,
  tutor_id         INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id       INTEGER      NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  curso_moodle_id  BIGINT       NOT NULL CHECK (curso_moodle_id > 0),
  curso_nombre     TEXT,
  moodle_user_id   BIGINT       NOT NULL,
  -- Nombre corto del rol de Moodle con el que se le matriculó (editingteacher, teacher…).
  rol              VARCHAR(100) NOT NULL,
  matriculado_por  INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  matriculado_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  quitada_por      INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  quitada_at       TIMESTAMPTZ,
  UNIQUE (tutor_id, project_id, curso_moodle_id)
);
CREATE INDEX IF NOT EXISTS idx_tutor_moodle_matriculas_campus ON tutor_moodle_matriculas (project_id);

COMMENT ON TABLE tutor_moodle_matriculas IS
  'Cursos de Moodle en los que el CRM matriculó a un tutor como profesor (CRM-ISEIE#1003). Al retirarlo, solo se le quitan estos y los de sus formaciones (#1017).';

-- Como en la 282: la migración la pasa postgres y la API entra como crm_user
-- (crm_iseie_user aquí, en ISEIE).
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON tutor_moodle_matriculas TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE tutor_moodle_matriculas_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
