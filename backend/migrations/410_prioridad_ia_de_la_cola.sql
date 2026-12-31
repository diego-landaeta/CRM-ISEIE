-- ============================================================
-- 410: las prioridades de la Cola del día según la IA (CRM#1572)
-- ============================================================
-- Diego, 29/12/2026: en la Cola del día tienen que salir las prioridades según
-- la IA. El Claude de cada empresa lee la cola por el MCP y ordena los
-- prospectos de cada gestora: qué nivel, en qué puesto y por qué.
--
-- Una fila por prospecto: la última valoración. `user_id` es la gestora que lo
-- llevaba ese día: si cambia de manos, deja de salir hasta la vuelta siguiente.
--
-- Se puede pasar dos veces.

BEGIN;

CREATE TABLE IF NOT EXISTS lead_prioridad_ia (
  lead_id     INTEGER      PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
  user_id     INTEGER      REFERENCES users(id) ON DELETE CASCADE,
  fecha       DATE         NOT NULL,
  nivel       VARCHAR(10)  NOT NULL CHECK (nivel IN ('alta', 'media', 'baja')),
  puesto      INTEGER      NOT NULL CHECK (puesto > 0),
  motivo      TEXT         NOT NULL,
  que_hacer   TEXT,
  creado_por  INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_lead_prioridad_ia_user_fecha ON lead_prioridad_ia (user_id, fecha DESC);

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON lead_prioridad_ia TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
