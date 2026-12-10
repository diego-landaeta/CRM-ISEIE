-- CRM-ISEIE 376 = CRM 363 (paridad). Mismo SQL; solo cambia el número.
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

BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS ya_no_trabaja_aqui BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS ya_no_trabaja_aqui_desde TIMESTAMPTZ;

COMMENT ON COLUMN users.ya_no_trabaja_aqui IS
  'Ya no trabaja en la empresa. La cuenta sigue activa (login funciona); independiente de active (login) y de is_available (no recibe prospectos ahora, puede ser temporal).';
COMMENT ON COLUMN users.ya_no_trabaja_aqui_desde IS
  'Desde cuándo se marcó ya_no_trabaja_aqui.';

-- Migración de los 3 casos reales encontrados en producción al revisar las
-- 35 filas con is_available=false (09/12/2026, confirmado con el usuario):
-- el resto es ruido (tutores sin tocar, "por configuración", coordinadoras
-- que siguen trabajando) o ya está resuelto por otra vía (id 14, cuenta ya
-- desactivada con active=false de antes).
UPDATE users
   SET ya_no_trabaja_aqui = TRUE,
       ya_no_trabaja_aqui_desde = unavailable_since
 WHERE id IN (11, 51, 53)
   AND is_available = FALSE
   AND ya_no_trabaja_aqui = FALSE;

COMMIT;