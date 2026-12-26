-- CRM-ISEIE 388 = CRM 368 (paridad). Mismo SQL; solo cambia el número.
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

-- Las migraciones las pasa `postgres`: sin esto, crm_user/crm_iseie_user no
-- pueden anotar el cambio (Diego, revisión del PR #1121) y el cambio de
-- fecha o número se revierte entero (o, en el caso sin arrastre, se aplica
-- igual pero el endpoint responde 500 sin dejar registro).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_user') THEN
    GRANT SELECT, INSERT ON invoice_cambios_fecha TO crm_user;
    GRANT USAGE, SELECT ON SEQUENCE invoice_cambios_fecha_id_seq TO crm_user;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_iseie_user') THEN
    GRANT SELECT, INSERT ON invoice_cambios_fecha TO crm_iseie_user;
    GRANT USAGE, SELECT ON SEQUENCE invoice_cambios_fecha_id_seq TO crm_iseie_user;
  END IF;
END $$;

COMMIT;
