-- 367 · Las tareas programadas, desde la pantalla (CRM-ISEIE#890, gemela de CRM#1276, primera parte)
--
-- Norma del 27/11: nada de `.env` para lo que se puede poner en la pantalla.
-- Hasta ahora cada tarea programada se apagaba con su `*_DISABLED`, iba cada
-- `*_TICK_MS` y salía a su `*_HORA`, todo en el `.env` del servidor, y el CRM
-- no enseñaba cuáles estaban encendidas. Ahora se ve y se cambia en
-- Configuración › Módulos y tareas programadas (solo super admin), y vale sin
-- reiniciar.
--
-- Una fila por tarea (`nombre`, el mismo con que se ficha en registro_tareas).
-- NULL en una columna = «lo del servidor» (`.env`) o, si tampoco, el de
-- siempre: la pantalla dice de dónde sale cada valor.
--   · apagada       true/false; NULL = la del servidor (*_DISABLED) o encendida.
--   · cada_minutos  cada cuánto da la vuelta; NULL = *_TICK_MS o el de siempre.
--   · horas         {"RESUMEN_HORA": 19, …}: la hora de cada aviso que la
--                   tiene, por el nombre de su variable (una tarea puede tener
--                   dos, como el resumen del día y el plan de mañana).
--
-- En ISEIE: 364 (#965), 365 (#981) y 366 (#879) ya están cogidas (CRM#1283, 03/12):
-- esta es la 367. En el 360 es la 347. Se puede pasar dos veces.

CREATE TABLE IF NOT EXISTS tareas_ajustes (
  nombre        TEXT PRIMARY KEY CHECK (nombre ~ '^[a-z0-9_]+$'),
  apagada       BOOLEAN,
  cada_minutos  INTEGER CHECK (cada_minutos BETWEEN 1 AND 10080),
  horas         JSONB,
  updated_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE tareas_ajustes IS 'CRM#1276: encendido, ritmo y hora de cada tarea programada puestos en la pantalla. NULL = el del servidor (.env) o el de siempre.';

DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON tareas_ajustes TO %I', r);
    END IF;
  END LOOP;
END $$;
