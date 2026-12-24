-- Migración 403: canal «Meta · WhatsApp» (Diego, 23/12/2026).
--
-- Quien escribe por WhatsApp desde un anuncio de Meta se guardaba como «whatsapp»
-- y los informes no lo contaban como Meta. Correr ANTES de desplegar el código:
-- sin el valor en el enum, el alta de esos prospectos fallaría.
--
-- Lo ya guardado NO se toca (Diego, 24/12): el canal nuevo es para quien entra
-- desde ahora, y los informes de meses pasados se quedan como estaban. Se puede
-- repetir sin efecto.

ALTER TYPE utm_channel ADD VALUE IF NOT EXISTS 'meta_whatsapp';
