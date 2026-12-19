-- 390 · La app de escritorio de WhatsApp (CRM#1572)
--
-- Dirección (16/12): los chats de cada comercial no llegan por el servidor
-- (Evolution), sino desde una aplicación instalada en su ordenador (Windows).
-- La app se vincula a su WhatsApp como un dispositivo más (QR, como WhatsApp
-- Web), guarda lo que entra y sale y, cada noche a las 23:50, se lo manda al
-- CRM: texto y archivos.
--
-- Lo que llega se guarda en las MISMAS tablas que el WhatsApp del servidor
-- (wa_conversaciones / wa_mensajes) y en la misma instancia de la persona
-- (`crm-u<id>`), para que el seguimiento de la Cola del día, la ficha y el
-- chat lo vean sin cambios. Un mensaje que llegue por los dos caminos no se
-- duplica: el índice único es (conversacion_id, wa_id) — migración 135.
--
-- Aquí solo lo que es de la app:
--   · wa_app_claves: la clave con la que la app de cada persona entra en el
--     CRM. Se guarda su sha256, nunca la clave; se enseña una sola vez.
--   · wa_app_estado: cómo está la app de cada persona (versión, vinculada o
--     no, último latido y último envío), para la pantalla.
--
-- Se puede pasar dos veces.

BEGIN;

CREATE TABLE IF NOT EXISTS wa_app_claves (
  id            SERIAL       PRIMARY KEY,
  user_id       INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    CHAR(64)     NOT NULL UNIQUE,
  -- Los primeros caracteres, para reconocerla en la pantalla sin enseñarla.
  prefijo       VARCHAR(16)  NOT NULL,
  creada_por    INTEGER      REFERENCES users(id) ON DELETE SET NULL,
  last_used_at  TIMESTAMPTZ,
  revoked_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Una sola clave viva por persona: generar otra revoca la anterior.
CREATE UNIQUE INDEX IF NOT EXISTS uq_wa_app_claves_viva
  ON wa_app_claves (user_id) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS wa_app_estado (
  user_id              INTEGER      PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  version              VARCHAR(20),
  equipo               VARCHAR(120),
  vinculada            BOOLEAN      NOT NULL DEFAULT FALSE,
  numero               VARCHAR(30),
  ultimo_latido_at     TIMESTAMPTZ,
  ultimo_envio_at      TIMESTAMPTZ,
  ultimo_envio_mensajes INTEGER,
  ultimo_envio_archivos INTEGER,
  ultimo_error         TEXT,
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE wa_app_claves IS
  'CRM#1572: la clave de la app de escritorio de WhatsApp de cada persona (sha256). Una viva por persona.';
COMMENT ON TABLE wa_app_estado IS
  'CRM#1572: cómo está la app de escritorio de cada persona (versión, vinculada, último latido y último envío).';

-- Que el CRM pueda usarlas aunque la migración la pase postgres.
DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON wa_app_claves, wa_app_estado TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE wa_app_claves_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
