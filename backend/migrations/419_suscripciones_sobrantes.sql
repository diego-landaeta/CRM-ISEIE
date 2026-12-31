-- 419 · Las demás suscripciones de Stripe que han cobrado en una venta (#1015)
--
-- La venta apunta una sola (conversions.stripe_subscription_id). Las otras se
-- apuntan aquí al verlas y se cierran con la venta: sin esto, seguían cobrando.
--
-- Se puede pasar dos veces.

BEGIN;

CREATE TABLE IF NOT EXISTS suscripciones_sobrantes (
  conversion_id           INTEGER      NOT NULL REFERENCES conversions(id) ON DELETE CASCADE,
  stripe_subscription_id  VARCHAR(255) NOT NULL,
  estado                  VARCHAR(20)  NOT NULL DEFAULT 'vista'
                          CHECK (estado IN ('vista', 'cerrando', 'cancelada', 'ya_cerrada', 'compartida', 'error')),
  error                   TEXT,
  vista_at                TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  tocada_at               TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  cerrada_at              TIMESTAMPTZ,
  PRIMARY KEY (conversion_id, stripe_subscription_id)
);

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON suscripciones_sobrantes TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
