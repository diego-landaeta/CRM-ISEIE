-- 377 · El ritmo de las llamadas del CRM a los Moodle, desde la pantalla (CRM-ISEIE#868, gemela de CRM#1244)
--
-- Norma del 27/11: nada de `.env` para lo que se puede poner en la pantalla.
-- El freno común a las llamadas a los campus (#852, moodle.limitador.js), las
-- repeticiones cuando la base del campus no admite más conexiones y el desfase
-- de las tareas programadas solo se cambiaban en el `.env` del servidor
-- (MOODLE_LLAMADAS_POR_SEGUNDO, MOODLE_LLAMADAS_A_LA_VEZ, MOODLE_ESPERA_TURNO_MS,
-- MOODLE_ESPERA_TURNO_FONDO_MS, MOODLE_REINTENTOS_BD, MOODLE_REINTENTO_MS,
-- TAREAS_DESFASE_MAX_MS). Ahora, en Integraciones › Moodle › «Ritmo de llamadas».
--
-- El freno es de TODO el proceso (todos los campus juntos), no de un campus: por
-- eso va en una tabla propia y no en `config_public` de cada integración.
--
-- Una fila por ajuste, con el MISMO nombre que su variable del `.env` y el valor
-- en sus unidades (ms), como `mcp_ajustes` del 360: si hay fila, manda la pantalla;
-- si no, el `.env`, que queda como valor de serie; y si tampoco, el de siempre.
-- Volver al valor de serie es borrar la fila.
--
-- Las 362-375 están en otras PR o reservadas: esta, la 376 (en el 360 es la 367). Se puede pasar dos veces.

CREATE TABLE IF NOT EXISTS moodle_ajustes (
  clave       TEXT PRIMARY KEY CHECK (clave ~ '^(MOODLE|TAREAS)_[A-Z_]+$'),
  valor       TEXT NOT NULL,
  updated_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE moodle_ajustes IS 'CRM-ISEIE#868: ritmo de las llamadas a los Moodle puesto en la pantalla. clave = nombre de la variable del .env; sin fila = el del servidor o el de siempre.';

-- Que el CRM pueda usarla aunque la migración la pase postgres (como en el 360).
DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON moodle_ajustes TO %I', r);
    END IF;
  END LOOP;
END $$;
