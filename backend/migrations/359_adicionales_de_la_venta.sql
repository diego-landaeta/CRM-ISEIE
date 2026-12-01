-- ============================================================
-- 359: Adicionales de la venta (CRM#1298 / CRM-ISEIE#913)
-- ============================================================
-- Diego, 30/11/2026: la Apostilla de La Haya es otro ítem que cuenta en la
-- venta, en un apartado «Adicionales» que la desglosa. Precio editable, suma a
-- lo cobrado y comisiona, y en la factura va como una línea más con el IVA
-- único de la factura. Si se añade a una venta ya facturada, va en otra factura.
--
--   conversion_items.cobro_aparte  TRUE en un adicional añadido a una venta
--                                  que ya tenía facturas: se cobra con su propio
--                                  cobro (conversion_payments.origen = 'adicional',
--                                  origen_ref = id de la línea) y su factura es
--                                  solo ese adicional. FALSE (lo normal): se
--                                  vendió con la venta y lo paga su primer cobro.
--
-- Se puede pasar dos veces. Mismo contenido en los dos CRMs (aquí 359; en el 360, 353).

BEGIN;

ALTER TABLE conversion_items ADD COLUMN IF NOT EXISTS cobro_aparte BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN conversion_items.cobro_aparte IS
  'Adicional añadido a una venta ya facturada (CRM#1298): se cobra y factura aparte, con su propio cobro (origen ''adicional'').';

-- El cobro propio de un adicional: origen 'adicional' y la línea en origen_ref
-- (el índice único de (origen, origen_ref) deja uno por adicional).
ALTER TABLE conversion_payments DROP CONSTRAINT IF EXISTS conversion_payments_origen_valido;
ALTER TABLE conversion_payments ADD CONSTRAINT conversion_payments_origen_valido
  CHECK (origen IS NULL OR origen IN ('paypal', 'santander', 'adicional'));
COMMENT ON COLUMN conversion_payments.origen IS
  'De dónde salió el cobro (#766): paypal | santander; adicional = el cobro propio de un adicional de la venta (CRM#1298, origen_ref = conversion_items.id). NULL = apuntado a mano (o de Stripe, que lleva su propio enlace).';

COMMIT;
