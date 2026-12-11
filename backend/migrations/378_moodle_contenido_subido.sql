-- 378 · Lo que las tutoras redactoras suben desde el CRM a los módulos de un curso de Moodle
--       (archivos, vídeos, enlaces, páginas, tareas, H5P y SCORM; plugin local_crm 1.19.0).
--
-- Una fila por cosa subida, con quién, dónde y qué quedó en el campus (`cmid`, `url`). El
-- archivo NO se guarda aquí: va al Moodle y el CRM solo apunta su nombre y su tamaño. Sirve
-- para la lista «Lo último que se ha subido» de la pantalla y para saber quién subió qué.
--
-- Se puede pasar dos veces.

BEGIN;

CREATE TABLE IF NOT EXISTS moodle_contenido_subido (
  id              SERIAL       PRIMARY KEY,
  user_id         INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  project_id      INTEGER      NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  curso_id        INTEGER      NOT NULL,
  curso_nombre    TEXT,
  seccion         INTEGER      NOT NULL,
  seccion_nombre  TEXT,
  -- archivo · video · enlace · pagina · tarea · h5p · scorm
  tipo            VARCHAR(20)  NOT NULL,
  nombre          TEXT         NOT NULL,
  archivo_nombre  TEXT,
  archivo_bytes   BIGINT,
  cmid            INTEGER,
  url             TEXT,
  visible         BOOLEAN      NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_moodle_contenido_curso ON moodle_contenido_subido (project_id, curso_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_moodle_contenido_usuario ON moodle_contenido_subido (user_id, created_at DESC);

-- Como en la 282: la migración la pasa postgres y la API entra como crm_user
-- (crm_iseie_user aquí, en ISEIE).
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON moodle_contenido_subido TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE moodle_contenido_subido_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
