-- Migración 403: canal «Meta · WhatsApp» (Diego, 23/12/2026).
--
-- Quien escribe por WhatsApp desde un anuncio de Meta se guardaba como «whatsapp»
-- y los informes no lo contaban como Meta. Correr ANTES de desplegar el código:
-- sin el valor en el enum, el alta de esos prospectos fallaría.
--
-- Va sola: un valor nuevo de un enum no se puede usar en la misma transacción que
-- lo crea. Lo ya guardado lo pasa la 404. Se puede repetir sin efecto.

ALTER TYPE utm_channel ADD VALUE IF NOT EXISTS 'meta_whatsapp';
