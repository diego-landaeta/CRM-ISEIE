-- CRM-ISEIE#894 — paridad con CRM: separar las claves por entorno
-- (producción/pruebas), como ya hace MultiCRM (#80). Hasta hoy
-- `credentials.model.js` decía, a propósito, que ISEIE no separaba las
-- claves por entorno; el ticket #894 pide traer esa pieza también.
--
-- Todas las filas que ya existen quedan en 'produccion' (el DEFAULT): no
-- cambia nada para lo que ya hay guardado, solo se puede, de aquí en
-- adelante, guardar también una versión de 'pruebas' de la misma clave.

BEGIN;

ALTER TABLE api_credentials ADD COLUMN IF NOT EXISTS entorno TEXT NOT NULL DEFAULT 'produccion';
ALTER TABLE api_credentials DROP CONSTRAINT IF EXISTS api_credentials_entorno_check;
ALTER TABLE api_credentials ADD CONSTRAINT api_credentials_entorno_check CHECK (entorno IN ('produccion', 'pruebas'));

ALTER TABLE api_credentials DROP CONSTRAINT IF EXISTS uq_ac_project_service;
ALTER TABLE api_credentials DROP CONSTRAINT IF EXISTS uq_ac_project_service_entorno;
ALTER TABLE api_credentials ADD CONSTRAINT uq_ac_project_service_entorno UNIQUE (project_id, service, entorno);

COMMENT ON COLUMN api_credentials.entorno IS 'produccion o pruebas (CRM-ISEIE#894). Antes de esta columna, todas las filas eran, en la práctica, de producción.';

COMMIT;

