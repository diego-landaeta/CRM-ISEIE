-- 01/12/2026, Diego: «la facturación automática es únicamente si le ponen sí a ese lead,
-- no es general: que se envíe del CRM o que no se envíe». El envío al alumno (formulario de
-- datos fiscales y PDF) lo decide cada venta y, de serie, NO. Las ventas ya creadas tenían
-- «Sí» por el valor de serie, no porque nadie lo eligiera: pasan a «No» (Diego, 01/12).
-- Antes, una copia de cómo estaban, por si hay que volver atrás.
CREATE TABLE IF NOT EXISTS respaldo_envio_auto_0112 AS
  SELECT id AS conversion_id, factura_envio_auto FROM conversions;

ALTER TABLE conversions ALTER COLUMN factura_envio_auto SET DEFAULT false;
UPDATE conversions SET factura_envio_auto = false WHERE factura_envio_auto;
