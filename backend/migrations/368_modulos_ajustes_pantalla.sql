-- 368 · Los módulos, desde la pantalla (CRM-ISEIE#890, gemela de CRM#1276, segunda parte)
--
-- Norma del 27/11: nada de `.env` para lo que se puede poner en la pantalla.
-- Cada módulo se encendía con su variable: los `*_EN_PRODUCCION` de
-- shared/config/soloEnPruebas.js (lo que aún no está aprobado para producción)
-- y los `*_ACTIVO` (Monitask, GitHub, disputas de Stripe…). Ahora se enciende
-- en Configuración › Módulos y tareas programadas y vale sin reiniciar.
--
--   clave      la variable del `.env` del módulo (MONITASK_ACTIVO…).
--   encendido  lo puesto en la pantalla. Sin fila = lo del servidor (`.env`)
--              o, si tampoco, lo de siempre.
--
-- En ISEIE la 368 (la 367 es la primera parte); en el 360, la 351. Se puede pasar dos veces.

CREATE TABLE IF NOT EXISTS modulos_ajustes (
  clave       TEXT PRIMARY KEY CHECK (clave ~ '^[A-Z0-9_]+$'),
  encendido   BOOLEAN NOT NULL,
  updated_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE modulos_ajustes IS 'CRM#1276: encendido de cada módulo puesto en la pantalla. Sin fila = el del servidor (.env) o el de siempre.';

DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON modulos_ajustes TO %I', r);
    END IF;
  END LOOP;
END $$;
