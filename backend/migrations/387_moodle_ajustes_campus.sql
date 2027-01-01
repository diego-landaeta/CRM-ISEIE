-- 387 · Los ajustes de Moodle de cada campus, desde la pantalla (CRM-ISEIE#840, gemela de CRM#1207)
--
-- Norma del 27/11: nada de `.env` para lo que se puede poner en la pantalla. La
-- matrícula automática (MATRICULA_MOODLE_ACTIVA, _CAMPUS, _HORA, _CORREO_EXISTENTES),
-- los plazos y avisos de consultas (CONSULTAS_PLAZO_HORAS, _RECORDATORIO_HORAS,
-- _AVISO_ADMIN_HORAS, _AVISO_ADMIN_CORREO), los de cursos pendientes y subidas
-- (CURSOS_PENDIENTES_PLAZO_DIAS, CURSOS_PENDIENTES_CORREOS_ACTIVOS,
-- CONTROL_SUBIDAS_PLAZO_DIAS) y el «sin acceso» del avance en Moodle
-- (AVANCE_MOODLE_DIAS_SIN_ACCESO) eran iguales para todos los campus del servidor.
-- Ahora, en Integraciones › Moodle › «Ajustes del campus», campus a campus.
--
-- Una fila por campus y ajuste, con el MISMO nombre que su variable del `.env` y el
-- valor como texto (como `moodle_ajustes` del ritmo, #868): si hay fila, manda la
-- pantalla; si no, el `.env`, que queda de reserva; y si tampoco, el de siempre.
-- Volver al valor de serie es borrar la fila. Va aparte de `project_integrations`:
-- «Quitar» la conexión del Moodle no se lleva los ajustes, y la matrícula automática
-- también vale (en «lista», a mano) en un campus sin el plugin conectado.
--
-- Número reservado para esta PR (las 376-386 están en otras PR o reservadas). Se puede pasar dos veces.

CREATE TABLE IF NOT EXISTS moodle_ajustes_campus (
  project_id  INTEGER     NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  clave       TEXT        NOT NULL CHECK (clave ~ '^[A-Z][A-Z_]+$'),
  valor       TEXT        NOT NULL,
  updated_by  INTEGER     REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (project_id, clave)
);

COMMENT ON TABLE moodle_ajustes_campus IS 'CRM-ISEIE#840: ajustes de Moodle de cada campus puestos en la pantalla (matrícula automática, plazos y avisos). clave = nombre de la variable del .env; sin fila = el del servidor o el de siempre.';

-- Que el CRM pueda usarla aunque la migración la pase postgres (como las vecinas).
DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON moodle_ajustes_campus TO %I', r);
    END IF;
  END LOOP;
END $$;
