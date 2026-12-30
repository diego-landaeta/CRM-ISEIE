-- 411 · Los envíos se programan desde el CRM (CRM-ISEIE#1322)
--
-- Diego, 29/12/2026: «que funcione solo el CRM». Adelantar un día los enlaces de
-- facturas, dejar a alguien fuera o mandar la nota de una versión exigía un guion
-- en el servidor. Sin filas en estas tablas, todo sale como siempre.
--
-- Se puede pasar dos veces.

BEGIN;

-- Cuándo salen los enlaces de un mes para una empresa. Sin fila: el último día, a las 10:00.
CREATE TABLE IF NOT EXISTS facturas_colaborador_envios (
  periodo       DATE         NOT NULL,
  issuer_id     INTEGER      NOT NULL REFERENCES invoice_issuers(id) ON DELETE CASCADE,
  enviar_at     TIMESTAMPTZ  NOT NULL,
  cambiado_por  INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  PRIMARY KEY (periodo, issuer_id)
);

-- A quién no se le manda ESE mes, sin darlo de baja.
CREATE TABLE IF NOT EXISTS facturas_colaborador_fuera (
  periodo        DATE         NOT NULL,
  colaborador_id INTEGER      NOT NULL REFERENCES colaboradores(id) ON DELETE CASCADE,
  issuer_id      INTEGER      NOT NULL REFERENCES invoice_issuers(id) ON DELETE CASCADE,
  puesto_por     INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  PRIMARY KEY (periodo, colaborador_id, issuer_id)
);

-- La nota de una versión, a su hora. `enviado_at` se pone ANTES de mandar: no sale dos veces.
CREATE TABLE IF NOT EXISTS novedades_programadas (
  version         VARCHAR(20)  PRIMARY KEY,
  enviar_at       TIMESTAMPTZ  NOT NULL,
  a_quien         VARCHAR(10)  NOT NULL DEFAULT 'gestion' CHECK (a_quien IN ('gestion', 'equipo')),
  programado_por  INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  enviado_at      TIMESTAMPTZ,
  error           TEXT
);

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON facturas_colaborador_envios, facturas_colaborador_fuera, novedades_programadas TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
