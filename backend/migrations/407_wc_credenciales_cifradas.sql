-- ============================================================
-- 407 — wc_credentials: columnas para cifrar consumer_secret y
-- wp_app_password en vez de guardarlos en claro (CRM-ISEIE#844).
--
-- Las columnas viejas (consumer_secret, wp_app_password) se dejan: el modelo
-- migra solo cada fila la primera vez que la lee (ver wc.model.js), sin script
-- aparte ni toque a mano. Nadie vuelve a escribir en las columnas viejas.
-- Idempotente.
-- ============================================================

BEGIN;

ALTER TABLE wc_credentials
  ADD COLUMN IF NOT EXISTS consumer_secret_encrypted  TEXT,
  ADD COLUMN IF NOT EXISTS consumer_secret_iv          TEXT,
  ADD COLUMN IF NOT EXISTS consumer_secret_auth_tag    TEXT,
  ADD COLUMN IF NOT EXISTS wp_app_password_encrypted   TEXT,
  ADD COLUMN IF NOT EXISTS wp_app_password_iv          TEXT,
  ADD COLUMN IF NOT EXISTS wp_app_password_auth_tag    TEXT;

COMMENT ON COLUMN wc_credentials.consumer_secret IS
  'En desuso (CRM-ISEIE#844): se migra sola a consumer_secret_encrypted al leerse. No escribir aquí.';
COMMENT ON COLUMN wc_credentials.wp_app_password IS
  'En desuso (CRM-ISEIE#844): se migra sola a wp_app_password_encrypted al leerse. No escribir aquí.';

COMMIT;

