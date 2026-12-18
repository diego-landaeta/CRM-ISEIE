-- 398 · El interruptor del resumen semanal de tutores pasa a Avisos del sistema (CRM#1576)
--
-- SUPERVISION_RESUMEN_CORREOS_ACTIVOS vivía en Módulos y tareas programadas
-- (modulos_ajustes); ahora es un ajuste 'booleano' más de avisos_sistema
-- (avisos-sistema/avisos.ajustes.js), así que su CHECK de la 383 tiene que
-- admitirlo.
--
-- Se puede pasar dos veces.

BEGIN;

ALTER TABLE avisos_sistema DROP CONSTRAINT IF EXISTS avisos_sistema_clave_check;
ALTER TABLE avisos_sistema ADD CONSTRAINT avisos_sistema_clave_check
  CHECK (clave IN ('SOPORTE_EMAIL', 'SUSCRIPCION_AVISO_PARA', 'EMAIL_LISTA_BLANCA', 'MCP_AVISO_EMAIL', 'SUPERVISION_RESUMEN_CORREOS_ACTIVOS'));

COMMIT;