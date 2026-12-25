-- ============================================================
-- 408 — wc_credentials: estado de «Probar conexión» (CRM-ISEIE#844,
-- gemela de CRM#1212). La tarjeta de Credenciales enseña el resultado de la
-- última prueba sin tener que volver a llamar a la tienda.
-- Idempotente.
-- ============================================================

BEGIN;

ALTER TABLE wc_credentials
  ADD COLUMN IF NOT EXISTS last_test_status  TEXT,   -- 'ok' | 'error'
  ADD COLUMN IF NOT EXISTS last_test_message TEXT,
  ADD COLUMN IF NOT EXISTS last_test_at      TIMESTAMPTZ;

COMMIT;
