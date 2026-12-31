-- 420 · Compra de la web que entra sola, y campus que factura fuera del CRM
--
--   conversions.alta_automatica   'wordpress' si la venta la creó el CRM al llegar el
--   leads.alta_automatica         cobro de la tienda; igual en la ficha que nace con ella.
--                                 NULL = la registró una persona.
--   projects.factura_fuera_crm    el campus lleva sus facturas en otro programa: aquí no
--                                 se emite ninguna ni salen sus cobros «sin facturar».
--
-- No cambia ninguna venta, cobro ni factura. Se puede pasar dos veces.

BEGIN;

ALTER TABLE conversions ADD COLUMN IF NOT EXISTS alta_automatica VARCHAR(20);
ALTER TABLE leads       ADD COLUMN IF NOT EXISTS alta_automatica VARCHAR(20);
ALTER TABLE projects    ADD COLUMN IF NOT EXISTS factura_fuera_crm BOOLEAN NOT NULL DEFAULT false;

COMMIT;
