-- 358 · País de entrada por la sede del formulario (gemela de la 349 del CRM 360)
--
-- La entrada de Make de la asignación de leads no trae la dirección de la web
-- (`landing_url` llega vacía), así que el país no sale del subdominio (#221).
-- Pero sí trae el correo original del formulario, y su texto acaba con la línea
-- «Enviado desde <sede>»: «Enviado desde ISEIE Irlanda», «Enviado desde ISEIE
-- Francia», «Enviado desde ISEIE México»…
--
--   projects.paises_por_sede = { "ISEIE Irlanda": "IE", "ISEIE Francia": "FR" }
--
-- sede (tal como sale en esa línea) → código ISO 3166-1 de dos letras. Se
-- configura desde Conexión › Asignación de leads. Una sede que no está en la
-- tabla no da país: todo como antes.
--
-- Siembra SOLO el campus ISEIE (id 10): Irlanda y Francia. El resto de sedes
-- (México…) se quedan sin país, como hoy. Si ya había algo en la tabla, manda
-- lo que había.
--
-- Reaplicable: IF NOT EXISTS y la siembra no pisa.

BEGIN;

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS paises_por_sede JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_paises_por_sede_objeto;
ALTER TABLE projects
  ADD CONSTRAINT projects_paises_por_sede_objeto CHECK (jsonb_typeof(paises_por_sede) = 'object');

COMMENT ON COLUMN projects.paises_por_sede IS
  'Sede del formulario («Enviado desde <sede>» en el correo que llega por la asignacion de leads) → codigo ISO del pais de entrada. Ej.: {"ISEIE Irlanda":"IE"} (358).';

UPDATE projects
   SET paises_por_sede = '{"ISEIE Irlanda": "IE", "ISEIE Francia": "FR"}'::jsonb || paises_por_sede
 WHERE id = 10
   AND (nombre ILIKE '%ISEIE%' OR slug ILIKE '%iseie%');

COMMIT;
