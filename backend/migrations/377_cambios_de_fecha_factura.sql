-- CRM-ISEIE 377 = CRM 364 (paridad). Mismo SQL; solo cambia el número.
--
-- CRM#935 / CRM-ISEIE#615 — Registro visible de los cambios de fecha y de
-- número de una factura emitida.
--
-- Cambiar la fecha (CRM#764, hotfix 19/11) y el número de una emitida ya
-- está en producción; lo que falta es verlo: hoy esos cambios solo quedan
-- en el log del servidor. Mismo patrón que matriculas_eventos (migración
-- 212, #199): tabla propia, con quién lo hizo y cuándo, que no se borra ni
-- se edita.

BEGIN;

CREATE TABLE IF NOT EXISTS invoice_cambios_fecha (
  id SERIAL PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  campo VARCHAR(20) NOT NULL CHECK (campo IN ('fecha_emision', 'fecha_pago', 'numero')),
  valor_anterior TEXT,
  valor_nuevo TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  creado_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoice_cambios_fecha_invoice ON invoice_cambios_fecha (invoice_id, creado_at);

COMMENT ON TABLE invoice_cambios_fecha IS
  'Registro visible de cada cambio de fecha o de número de una factura (CRM#935/CRM-ISEIE#615): quién, cuándo, el valor de antes y el de después.';

COMMIT;

