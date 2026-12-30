-- EN CUÁNTOS CURSOS DA CLASE LA TUTORA EN CADA CAMPUS (04/12/2026, CRM#1394, gemela de CRM-ISEIE#1002; en el 360 es la 361).
--
-- Hasta ahora `tutor_campus.estado = 'activa'` solo quería decir que en el Moodle hay
-- una cuenta con su correo y no está suspendida. Leo salía «activa» en ICTESS estando
-- en 0 cursos, y parecía que todo estaba bien.
--
-- Aquí se guarda lo que contó el campus en la última comprobación:
--
--   · cursos_tutora: en cuántos cursos tiene un rol de tutora (Profesor, Profesor sin
--     edición y los de MOODLE_ROLES_TUTORA). 0 con la cuenta activa = «Sin cursos».
--   · cursos_matriculada: en cuántos cursos está matriculada, con cualquier rol.
--   · cursos_contados_at: cuándo se contaron. Contar cuesta una llamada por curso: no se
--     repite cada vez que se abre su ficha, solo cada rato y al pulsar «Comprobar».
--
-- NULL = no se sabe (sin contar todavía, el servicio del token no tiene las funciones de
-- matrículas o tiene demasiados cursos para contarlos uno a uno). Si el campus no
-- contesta, todo se queda como estaba: el estado tampoco cambia.
--
-- No cambia el estado ni quién recibe consultas. Reaplicable.

ALTER TABLE tutor_campus
  ADD COLUMN IF NOT EXISTS cursos_tutora INTEGER,
  ADD COLUMN IF NOT EXISTS cursos_matriculada INTEGER,
  ADD COLUMN IF NOT EXISTS cursos_contados_at TIMESTAMPTZ;

COMMENT ON COLUMN tutor_campus.cursos_tutora IS
  'En cuántos cursos del campus tiene un rol de tutora, en la última vez que se contó (#1394). 0 con estado activa = «Sin cursos». NULL = no se sabe.';
COMMENT ON COLUMN tutor_campus.cursos_matriculada IS
  'En cuántos cursos del campus está matriculada con cualquier rol, en la última vez que se contó (#1394). NULL = no se sabe.';
COMMENT ON COLUMN tutor_campus.cursos_contados_at IS
  'Cuándo se contaron sus cursos en el campus (#1394). NULL = sin contar.';
