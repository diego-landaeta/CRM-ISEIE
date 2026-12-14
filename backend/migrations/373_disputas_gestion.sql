-- 373 · Disputas: quién la lleva, notas, «respondida», historial y avisos a dirección
--       (CRM-ISEIE#1026, gemela de CRM#1437; encargo de Carlos del 07/12).
--
-- Sobre la 282 (#396). Stripe se sigue leyendo y nada de aquí se le manda:
-- responsable, notas y «respondida» son del CRM.
--
-- Se puede pasar dos veces.

BEGIN;

ALTER TABLE stripe_disputes
  ADD COLUMN IF NOT EXISTS responsable_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  -- «Ya respondida en Stripe», marcado a mano por quien la lleva.
  ADD COLUMN IF NOT EXISTS respondida_at       TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS respondida_por      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  -- Tercer aviso: al resolverse (ganada o perdida). Como avisada_at y recordada_at.
  ADD COLUMN IF NOT EXISTS resuelta_avisada_at TIMESTAMPTZ;

-- Historial de cada disputa: quién hizo qué y cuándo. Las notas internas van aquí.
CREATE TABLE IF NOT EXISTS stripe_dispute_eventos (
  id          SERIAL       PRIMARY KEY,
  disputa_id  INTEGER      NOT NULL REFERENCES stripe_disputes(id) ON DELETE CASCADE,
  user_id     INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  -- nota · responsable · respondida · no_respondida
  tipo        VARCHAR(30)  NOT NULL,
  texto       TEXT,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_stripe_dispute_eventos_disputa ON stripe_dispute_eventos (disputa_id, created_at);

-- A quién más va el correo de las disputas (dirección), además de los admins
-- de cada empresa. Una sola fila; se cambia desde la pantalla de Disputas.
CREATE TABLE IF NOT EXISTS disputas_ajustes (
  id          SMALLINT     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  correos     TEXT[]       NOT NULL DEFAULT '{}',
  updated_by  INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Como en la 282: la migración la pasa postgres y la API entra como crm_user
-- (crm_iseie_user en la gemela).
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON stripe_dispute_eventos, disputas_ajustes TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE stripe_dispute_eventos_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
