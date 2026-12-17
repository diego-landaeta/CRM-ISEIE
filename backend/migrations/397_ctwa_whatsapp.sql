-- CRM#1571 (conversiones offline): el anuncio de Meta del que viene cada chat
-- de WhatsApp. Quien pulsa un anuncio de clic a WhatsApp escribe con el
-- identificador del clic (ctwa_clid), que es lo que Meta pide para atribuirle
-- la venta, y con el anuncio del que viene.

ALTER TABLE wa_conversaciones
  ADD COLUMN IF NOT EXISTS anuncio_ctwa_clid TEXT,
  ADD COLUMN IF NOT EXISTS anuncio_id        VARCHAR(50),
  ADD COLUMN IF NOT EXISTS anuncio_url       TEXT,
  ADD COLUMN IF NOT EXISTS anuncio_titulo    VARCHAR(300),
  ADD COLUMN IF NOT EXISTS anuncio_at        TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS anuncio_lead_id   INTEGER;

COMMENT ON COLUMN wa_conversaciones.anuncio_ctwa_clid IS 'ctwaClid del último anuncio de clic a WhatsApp desde el que escribió (CRM#1571).';
COMMENT ON COLUMN wa_conversaciones.anuncio_id IS 'sourceId: el anuncio de Meta de ese clic (CRM#1571).';
COMMENT ON COLUMN wa_conversaciones.anuncio_lead_id IS 'A qué prospecto se llevó ya el anuncio, para no repetirlo en cada mensaje (CRM#1571).';

ALTER TABLE lead_utms ADD COLUMN IF NOT EXISTS ctwa_clid TEXT;
COMMENT ON COLUMN lead_utms.ctwa_clid IS 'Identificador del clic de un anuncio de clic a WhatsApp, para la API de conversiones de Meta (CRM#1571).';
