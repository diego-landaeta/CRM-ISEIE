-- 371 · Formaciones: lo último que se leyó en Moodle de los días de «se desbloquea» de cada
--       sección del curso unido, con su hora (CRM#873 / gemela CRM-ISEIE#873).
--
-- CRM#1198 ya lee esos días con el plugin local_crm 1.16.0 (`local_crm_curso_desbloqueo`), pero
-- solo en la vista previa de «Actualizar en Moodle». Para avisar también en cada módulo de la
-- ficha y marcar en el listado las formaciones con alguna diferencia, sin preguntar a Moodle en
-- cada carga, se guarda lo leído aquí:
--
--   · desbloqueo_leido: [{ "numero": 1, "dias": 15, "desde": 1 }, …] por sección de Moodle
--     (dias = 0: sin «Fecha relativa» del CRM; desde: 1 = inicio del curso, 3 = matrícula).
--     NULL con hora = se intentó y no se puede saber (plugin anterior a la 1.16.0, campus sin
--     «Fecha relativa», curso que no es del CRM o el campus no contestó): no se avisa de nada.
--   · desbloqueo_leido_at: cuándo se leyó. NULL = nunca.
--
-- Va en el curso unido y no en el módulo, como `dias_secciones` (336): si se cambia de curso,
-- lo de antes no vale. La comparación con los días del CRM se hace al enseñarlo, así que
-- cambiar los días aquí quita el aviso sin volver a preguntar a Moodle.
-- Solo añade columnas a una tabla que ya existe: no hace falta GRANT.
-- Con IF NOT EXISTS: se puede pasar dos veces.

ALTER TABLE moodle_cursos_producto ADD COLUMN IF NOT EXISTS desbloqueo_leido JSONB;
ALTER TABLE moodle_cursos_producto ADD COLUMN IF NOT EXISTS desbloqueo_leido_at TIMESTAMPTZ;

COMMENT ON COLUMN moodle_cursos_producto.desbloqueo_leido IS
  'Días de «se desbloquea» leídos en Moodle por sección ([{numero, dias, desde}]), CRM#873. NULL con hora = no se puede saber.';
COMMENT ON COLUMN moodle_cursos_producto.desbloqueo_leido_at IS
  'Cuándo se leyó desbloqueo_leido en Moodle (CRM#873). NULL = nunca.';
