-- Migración 412: de dónde manda cada buzón, visible sin descifrar
-- (CRM-ISEIE#1056, revisión de molinangel 28/12 y 30/12, gemela de CRM#1274).
--
-- Si el buzón manda por su propio servidor de salida (lo configurado en la
-- pantalla) o por el del servidor (.env). Va aparte del `cifrado`, sin
-- secreto: solo para que la lista diga «Manda por aquí» sin tener que
-- descifrar cada fila.
--
-- Reaplicable: todo con IF NOT EXISTS.

BEGIN;

ALTER TABLE correo_buzones
  ADD COLUMN IF NOT EXISTS manda_por_si_mismo BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN correo_buzones.manda_por_si_mismo IS
  'Si este buzón tiene su propio servidor de salida (SMTP) guardado en el cifrado, en vez de usar el del servidor (.env) (CRM-ISEIE#1056).';

COMMIT;