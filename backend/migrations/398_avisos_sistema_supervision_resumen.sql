-- 398 · El interruptor del resumen semanal de tutores pasa a Avisos del sistema (CRM#1576)
--
-- SUPERVISION_RESUMEN_CORREOS_ACTIVOS vivía en Módulos y tareas programadas
-- (modulos_ajustes); ahora es un ajuste 'booleano' más de avisos_sistema
-- (avisos-sistema/avisos.ajustes.js), así que su CHECK de la 383 tiene que
-- admitirlo.
--
-- Diego, revisión del 19/12: si alguien ya había encendido el resumen en la
-- pantalla vieja, su fila sigue en modulos_ajustes; al desplegar, el CRM deja
-- de leerla y el correo se apaga sin que nadie lo sepa. Se trae el valor que
-- ya hubiera a avisos_sistema y se borra la fila vieja.
--
-- Se puede pasar dos veces.

BEGIN;

ALTER TABLE avisos_sistema DROP CONSTRAINT IF EXISTS avisos_sistema_clave_check;
ALTER TABLE avisos_sistema ADD CONSTRAINT avisos_sistema_clave_check
  CHECK (clave IN ('SOPORTE_EMAIL', 'SUSCRIPCION_AVISO_PARA', 'EMAIL_LISTA_BLANCA', 'MCP_AVISO_EMAIL', 'SUPERVISION_RESUMEN_CORREOS_ACTIVOS'));

INSERT INTO avisos_sistema (clave, valor, updated_by, updated_at)
SELECT clave, CASE WHEN encendido THEN 'true' ELSE 'false' END, updated_by, updated_at
  FROM modulos_ajustes WHERE clave = 'SUPERVISION_RESUMEN_CORREOS_ACTIVOS'
ON CONFLICT (clave) DO NOTHING;
DELETE FROM modulos_ajustes WHERE clave = 'SUPERVISION_RESUMEN_CORREOS_ACTIVOS';

-- Diego, revisión del 19/12: la 383/394 que creó avisos_sistema (gemela de
-- CRM#1275) no le dio permisos sobre la tabla al usuario de la app; en
-- staging se dieron a mano. Como esta migración también la toca, se deja el
-- mismo GRANT que ya trae la 383 de CRM.
DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON avisos_sistema TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;