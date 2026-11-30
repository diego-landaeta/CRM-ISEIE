-- 357 · Asignación de leads: un destino propio por país de entrada (gemela de la 348 del CRM 360)
--
-- ISEIE tiene webs en otros idiomas (ie.iseie.com en inglés, fr.iseie.com en
-- francés) que siguen en el MISMO campus y con las mismas gestoras. Los
-- escenarios 1 y 2 de Make le escriben al alumno en español; cada país necesita
-- su propio escenario para contestar en su idioma.
--
--  · asignacion_destinos_pais: por configuración de asignación, país (código ISO
--    de dos letras, el mismo que pone `projects.paises_por_subdominio`, #221) →
--    un destino (mailhook o webhook), cifrado como los de los escenarios 1 y 2.
--    Un país, como mucho un destino por configuración.
--  · asignacion_decisiones.pais_destino: si la decisión fue al destino de un
--    país, cuál. NULL = al escenario 1 o 2, como siempre. El envío y sus
--    reintentos leen de aquí a dónde mandar.
--
-- Reaplicable: IF NOT EXISTS en todo.

BEGIN;

CREATE TABLE IF NOT EXISTS asignacion_destinos_pais (
    id               SERIAL       PRIMARY KEY,
    config_id        INTEGER      NOT NULL REFERENCES asignacion_destinos(id) ON DELETE CASCADE,
    pais             VARCHAR(2)   NOT NULL,
    tipo             VARCHAR(8)   NOT NULL,
    cifrado          TEXT         NOT NULL,
    iv               VARCHAR(32)  NOT NULL,
    tag              VARCHAR(32)  NOT NULL,
    cola             VARCHAR(12),
    creado_por       INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    actualizado_por  INTEGER      REFERENCES users(id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),

    CONSTRAINT asignacion_destinos_pais_codigo CHECK (pais ~ '^[A-Z]{2}$'),
    CONSTRAINT asignacion_destinos_pais_tipo CHECK (tipo IN ('mailhook', 'webhook')),
    CONSTRAINT asignacion_destinos_pais_unico UNIQUE (config_id, pais)
);

ALTER TABLE asignacion_decisiones ADD COLUMN IF NOT EXISTS pais_destino VARCHAR(2);

COMMENT ON TABLE asignacion_destinos_pais IS
  'Asignacion de leads (357): destino propio (mailhook o webhook de Make, cifrado) para los prospectos que entran con un pais (projects.paises_por_subdominio). Recibe lo mismo que el escenario 2: formulario + gestora.';
COMMENT ON COLUMN asignacion_decisiones.pais_destino IS
  'Si la decision fue al destino de un pais (asignacion_destinos_pais), su codigo ISO. NULL = escenario 1 o 2 (357).';

DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON asignacion_destinos_pais TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE asignacion_destinos_pais_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
