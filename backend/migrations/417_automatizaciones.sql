-- 417 · Automatizaciones propias: motor, historial y ensayo (CRM-ISEIE#1331, gemela de CRM#1714)
--
-- Las reglas «cuando pase esto, haz esto» que hoy viven en Make. La primera:
-- cuando entra un prospecto por un formulario, contestarle con una plantilla.
--
--  · automatizaciones: las reglas de cada campus. Nacen apagadas. En «ensayo»
--    apuntan lo que harían, sin enviar nada; «encendida», envían.
--  · automatizaciones_ejecuciones: cada vez que una regla actúa. Única por
--    regla, prospecto y modo: un aviso repetido no manda dos correos.
--
-- Sin filas, el CRM hace lo mismo que antes. Se puede pasar dos veces.
-- Volver atrás: DROP TABLE automatizaciones_ejecuciones, automatizaciones;

BEGIN;

CREATE TABLE IF NOT EXISTS automatizaciones (
  id               SERIAL       PRIMARY KEY,
  project_id       INTEGER      NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  nombre           VARCHAR(150) NOT NULL,
  modo             VARCHAR(10)  NOT NULL DEFAULT 'apagada' CHECK (modo IN ('apagada', 'ensayo', 'encendida')),
  disparador       VARCHAR(30)  NOT NULL DEFAULT 'prospecto_nuevo' CHECK (disparador IN ('prospecto_nuevo')),
  -- { paises: ['IE'], canales: ['meta_ads'], productos: [1], gestoras: [2] }. Vacío = todos.
  condiciones      JSONB        NOT NULL DEFAULT '{}'::jsonb,
  accion           VARCHAR(30)  NOT NULL DEFAULT 'correo_alumno' CHECK (accion IN ('correo_alumno')),
  template_id      INTEGER      REFERENCES email_templates(id) ON DELETE SET NULL,
  creado_por       INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  actualizado_por  INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  -- Quién dijo que Make ya no contesta en este campus, y cuándo: se pide al encender.
  encendida_por    INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  encendida_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_automatizaciones_activas ON automatizaciones (project_id) WHERE modo <> 'apagada';

CREATE TABLE IF NOT EXISTS automatizaciones_ejecuciones (
  id                  BIGSERIAL    PRIMARY KEY,
  automatizacion_id   INTEGER      NOT NULL REFERENCES automatizaciones(id) ON DELETE CASCADE,
  project_id          INTEGER      NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  lead_id             INTEGER      NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  ensayo              BOOLEAN      NOT NULL,
  estado              VARCHAR(10)  NOT NULL CHECK (estado IN ('pendiente', 'enviando', 'enviado', 'ensayo', 'omitido', 'fallido')),
  asunto              TEXT,
  -- Por qué se omitió o falló, en una frase.
  motivo              TEXT,
  intentos            SMALLINT     NOT NULL DEFAULT 0,
  proximo_intento_at  TIMESTAMPTZ,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT automatizaciones_ejecuciones_una UNIQUE (automatizacion_id, lead_id, ensayo)
);
CREATE INDEX IF NOT EXISTS idx_automatizaciones_ejec_lead ON automatizaciones_ejecuciones (lead_id);
CREATE INDEX IF NOT EXISTS idx_automatizaciones_ejec_pendientes ON automatizaciones_ejecuciones (proximo_intento_at)
  WHERE estado IN ('pendiente', 'enviando');

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON automatizaciones, automatizaciones_ejecuciones TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE automatizaciones_id_seq, automatizaciones_ejecuciones_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
