-- 374 · Cada cobro a su cuota (CRM-ISEIE#1027, gemela de CRM#1438; encargo de Carlos del 07/12).
--
--   · Otros pagadores de la ficha: correos de un familiar o de la empresa que
--     paga por el alumno. Un cargo de Stripe con uno de esos correos se asocia
--     solo, como si fuera el del alumno.
--   · La tolerancia de importe con la que un cobro salda su cuota (hasta hoy, un
--     euro fijo en el código), ajustable desde Cobros.
--   · Lo que le pasa después a una cuota cobrada: devuelta, en disputa, disputa
--     perdida o ganada. La cuota sigue saldada; se ve y se avisa.
--   · El aviso a la comercial de un cargo sin asociar que parece de su venta,
--     una sola vez por cargo.
--
-- Solo añade. Se puede pasar dos veces.

BEGIN;

CREATE TABLE IF NOT EXISTS lead_pagadores (
  id          SERIAL       PRIMARY KEY,
  lead_id     INTEGER      NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  email       VARCHAR(255) NOT NULL,
  -- Quién es («su madre», «la empresa»), para quien lo lea en la ficha.
  nota        VARCHAR(120),
  created_by  INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_lead_pagadores_lead_email ON lead_pagadores (lead_id, LOWER(email));
CREATE INDEX IF NOT EXISTS idx_lead_pagadores_email ON lead_pagadores (LOWER(email));

-- Una sola fila. Sin fila, lo de siempre: un euro.
CREATE TABLE IF NOT EXISTS cobros_ajustes (
  id            SMALLINT      PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  margen_cuota  NUMERIC(8,2)  NOT NULL DEFAULT 1.00 CHECK (margen_cuota >= 0 AND margen_cuota <= 50),
  updated_by    INTEGER       REFERENCES users(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

ALTER TABLE conversion_installments
  ADD COLUMN IF NOT EXISTS incidencia      VARCHAR(20),
  ADD COLUMN IF NOT EXISTS incidencia_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS incidencia_nota TEXT;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_installments_incidencia') THEN
    ALTER TABLE conversion_installments ADD CONSTRAINT chk_installments_incidencia
      CHECK (incidencia IS NULL OR incidencia IN ('devuelta', 'devuelta_parcial', 'en_disputa', 'disputa_perdida', 'disputa_ganada'));
  END IF;
END $$;

ALTER TABLE stripe_payments
  ADD COLUMN IF NOT EXISTS aviso_comercial_at            TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS aviso_comercial_conversion_id INTEGER REFERENCES conversions(id) ON DELETE SET NULL;

-- Como en la 282 y la 373: la migración la pasa postgres y la API entra como
-- crm_user (crm_iseie_user en la gemela).
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON lead_pagadores, cobros_ajustes TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE lead_pagadores_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
