-- ─────────────────────────────────────────────────────────────────────────────
-- 365 · Recordatorios al alumno que no contesta la confirmación de datos del
--       diploma (#878, gemela de CRM#1260; allí es la 358)
--
-- Hasta ahora, si el alumno no abría el correo con sus datos (migración 308),
-- nadie se enteraba hasta que pasaban los 7 días. Ahora le salen dos
-- recordatorios: a los 3 días y el día antes de caducar, con EL MISMO enlace.
--
--   token_semilla         la parte al azar del enlace del último correo. El
--                         enlace es «semilla.firma» y la firma sale de la clave
--                         del servidor: con la semilla sola no se abre nada, pero
--                         el servidor puede rehacer el mismo enlace para el
--                         recordatorio (como en facturas_colaborador, migración
--                         220). Se borra al contestar, vencer o anular, igual que
--                         token_hash. Las filas de antes de esta migración no la
--                         tienen y no reciben recordatorio.
--   recordatorio_1_at     cuándo salió el de los 3 días.
--   recordatorio_2_at     cuándo salió el del día antes de caducar.
--   recordatorio_error    si el último no salió, por qué.
--
-- «Reenviar» da un enlace nuevo y el plazo vuelve a empezar: los recordatorios
-- también (se ponen a NULL).
--
-- Se puede pasar dos veces (IF NOT EXISTS).
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE diploma_confirmaciones ADD COLUMN IF NOT EXISTS token_semilla      TEXT;
ALTER TABLE diploma_confirmaciones ADD COLUMN IF NOT EXISTS recordatorio_1_at  TIMESTAMPTZ;
ALTER TABLE diploma_confirmaciones ADD COLUMN IF NOT EXISTS recordatorio_2_at  TIMESTAMPTZ;
ALTER TABLE diploma_confirmaciones ADD COLUMN IF NOT EXISTS recordatorio_error TEXT;

COMMENT ON COLUMN diploma_confirmaciones.token_semilla IS
  'La parte al azar del enlace vigente: con la clave del servidor se rehace el mismo enlace para los recordatorios (#878). NULL al contestar, vencer o anular.';
COMMENT ON COLUMN diploma_confirmaciones.recordatorio_1_at IS 'Recordatorio de los 3 días (#878).';
COMMENT ON COLUMN diploma_confirmaciones.recordatorio_2_at IS 'Recordatorio del día antes de caducar (#878).';
