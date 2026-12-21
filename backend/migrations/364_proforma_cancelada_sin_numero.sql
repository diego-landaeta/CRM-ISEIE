-- CRM-ISEIE#938 (gemela de CRM#1324) · Una proforma CON número no se cancela
-- sin su abono; SIN número (aún esperando aprobación), se sigue cancelando
-- como siempre.
--
-- `invoices_numeracion_emitida_check` (migración 104) solo dejaba sin
-- numeración a un 'borrador'. Al cancelar un borrador/proforma sin número
-- (`cancel()`, invoices.model.js), el estado pasa a 'cancelada' y la fila
-- violaba el CHECK: nunca se había probado de punta a punta por HTTP porque
-- el botón «Cancelar» no tiene llamada en el frontal. Una cancelada sin
-- número es igual de válida que un borrador sin número: nunca gastó un hueco
-- en la serie fiscal.
BEGIN;

ALTER TABLE invoices DROP CONSTRAINT invoices_numeracion_emitida_check;

ALTER TABLE invoices
  ADD CONSTRAINT invoices_numeracion_emitida_check
  CHECK (estado IN ('borrador', 'cancelada') OR (numero IS NOT NULL AND codigo IS NOT NULL));

COMMIT;