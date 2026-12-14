-- CRM-ISEIE#1060 / CRM#1449 (07/12/2026): la fecha de una factura, en hora de España.
--
-- La base trabaja en UTC: `DEFAULT CURRENT_DATE` daba el día UTC, y una factura
-- creada entre las 00:00 y las 01:00 (02:00 en verano) de España salía con el
-- día anterior. El código ya pone la fecha en hora de España; esto cubre a quien
-- inserte sin fecha.
ALTER TABLE invoices
  ALTER COLUMN fecha_emision SET DEFAULT ((NOW() AT TIME ZONE 'Europe/Madrid')::date);
