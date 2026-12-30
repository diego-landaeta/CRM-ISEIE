-- CRM-ISEIE 382 = CRM 363 (paridad). Mismo SQL; solo cambia el número.
--
-- CRM-ISEIE#1008 / CRM#1401 — «Ya no trabaja aquí», distinto de «no recibe
-- prospectos».
--
-- Hoy `is_available=false` + `unavailable_reason` en texto libre mezcla dos
-- cosas: alguien que sigue trabajando pero no recibe prospectos un tiempo
-- (vacaciones, baja médica, coordinación), y alguien que ya no trabaja en la
-- empresa. Mismo patrón que 265_disponibilidad_de_consultas.sql: columna
-- propia e independiente, no se reutiliza `active` (sigue siendo el gate de
-- login — el ticket exige que el login siga funcionando) ni se pisa
-- `is_available`/`unavailable_reason` (siguen siendo de "no recibe
-- prospectos ahora").
--
-- Sin migración de datos históricos: quien ya no trabaja aquí se marca desde
-- la pantalla (para eso está, y queda en el Registro), no por un UPDATE con
-- ids fijos que no tienen por qué ser los mismos en staging o en una base
-- local.

BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS ya_no_trabaja_aqui BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS ya_no_trabaja_aqui_desde TIMESTAMPTZ;

COMMENT ON COLUMN users.ya_no_trabaja_aqui IS
  'Ya no trabaja en la empresa. La cuenta sigue activa (login funciona); independiente de active (login) y de is_available (no recibe prospectos ahora, puede ser temporal).';
COMMENT ON COLUMN users.ya_no_trabaja_aqui_desde IS
  'Desde cuándo se marcó ya_no_trabaja_aqui.';

COMMIT;