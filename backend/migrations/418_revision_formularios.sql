-- La revisión diaria de los formularios de las webs: avisa por correo solo si algo falla.
-- Sin nada puesto y con el interruptor apagado, el CRM hace lo de siempre.
BEGIN;

-- Desde cuándo está en modo escucha: `updated_at` cambia también con cada edición.
ALTER TABLE form_templates ADD COLUMN IF NOT EXISTS awaiting_since TIMESTAMPTZ;
UPDATE form_templates SET awaiting_since = updated_at WHERE awaiting_since IS NULL;
ALTER TABLE form_templates ALTER COLUMN awaiting_since SET DEFAULT NOW();

-- Lo que no cuenta como fallo (por ejemplo, las solicitudes de profesores).
CREATE TABLE IF NOT EXISTS revision_formularios_exclusiones (
  id                SERIAL       PRIMARY KEY,
  project_id        INTEGER      NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  tipo              VARCHAR(15)  NOT NULL CHECK (tipo IN ('formulario', 'formulario_web', 'pagina')),
  form_template_id  INTEGER      REFERENCES form_templates(id) ON DELETE CASCADE,
  -- El nombre del formulario en la web o la ruta de la página.
  valor             TEXT         NOT NULL DEFAULT '',
  created_by        INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT revision_formularios_excl_completa CHECK ((tipo = 'formulario') = (form_template_id IS NOT NULL) AND (tipo = 'formulario' OR valor <> ''))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_revision_formularios_excl
  ON revision_formularios_exclusiones (project_id, tipo, COALESCE(form_template_id, 0), valor);

-- El cruce con la web de cada campus. La clave, cifrada; nunca vuelve a la pantalla.
CREATE TABLE IF NOT EXISTS revision_formularios_cruces (
  project_id        INTEGER      PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  form_template_id  INTEGER      NOT NULL REFERENCES form_templates(id) ON DELETE CASCADE,
  url               TEXT         NOT NULL,
  -- Nombres de los formularios de la web que se cuentan; vacío, todos.
  formularios_web   TEXT[]       NOT NULL DEFAULT '{}',
  clave_cifrada     TEXT         NOT NULL,
  clave_iv          TEXT         NOT NULL,
  clave_tag         TEXT         NOT NULL,
  activo            BOOLEAN      NOT NULL DEFAULT false,
  updated_by        INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Una por día: tras un reinicio no se repite, y la que se quedó a medias se nota.
CREATE TABLE IF NOT EXISTS revision_formularios_pasadas (
  dia          DATE         PRIMARY KEY,
  estado       VARCHAR(10)  NOT NULL CHECK (estado IN ('en_curso', 'hecha', 'fallida')),
  hallazgos    JSONB        NOT NULL DEFAULT '[]',
  avisado      BOOLEAN      NOT NULL DEFAULT false,
  intentos     SMALLINT     NOT NULL DEFAULT 1,
  empezada_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  acabada_at   TIMESTAMPTZ
);

-- Hasta dónde se avisó de cada cosa, para no repetir el mismo aviso.
CREATE TABLE IF NOT EXISTS revision_formularios_avisados (
  clave       TEXT         PRIMARY KEY,
  marca       JSONB        NOT NULL,
  avisado_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON revision_formularios_exclusiones, revision_formularios_cruces, revision_formularios_pasadas, revision_formularios_avisados TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE revision_formularios_exclusiones_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
