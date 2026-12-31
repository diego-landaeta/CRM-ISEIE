-- CRM-ISEIE#894 (revision de molinangel en la PR #1195, 30/12 y 31/12): la
-- UNIQUE (project_id, service, entorno) de la 384 no evita duplicados en las
-- claves GLOBALES -- en un UNIQUE normal de Postgres, dos project_id NULL
-- nunca chocan entre si. Por eso "cambiar" una clave global de hecho creaba
-- una segunda fila en vez de actualizar la que ya habia (el dialogo de
-- edicion manda siempre project_id: null, ver el fix aparte en
-- SettingsPage.jsx).
--
-- CRM ya tuvo este mismo problema (claves_por_entorno, migracion 137) y lo
-- resolvio con un indice por expresion que sustituye el NULL por un valor
-- fijo antes de comparar. Aqui se hace igual.
--
-- Numerada 420 (no 413): la 413-419 ya las tomaron otras PRs abiertas
-- (CRM-ISEIE#1340 y #1355) antes de que esta se fusionara.

BEGIN;

-- Por si el bug de arriba ya dejo duplicados: de cada grupo
-- (project_id, service, entorno) se queda con UNA sola fila y borra el
-- resto. Se prefiere la fila ACTIVA sobre cualquier inactiva, sea cual sea
-- su id (revision de molinangel, 31/12): si el usuario, sin saber que eran
-- duplicados del bug, le dio "Quitar" a la fila mas nueva pensando que era
-- la basura, esa fila queda con active=false y la vieja (de menor id) sigue
-- siendo la activa de verdad -- borrar por id habria borrado justo esa,
-- dejando viva la que el usuario habia desactivado a proposito. Solo cuando
-- las dos comparten el mismo active (las dos activas por el bug, o las dos
-- ya inactivas) se desempata por el id mas alto, como antes.
DELETE FROM api_credentials a USING api_credentials b
 WHERE a.id <> b.id
   AND COALESCE(a.project_id, -1) = COALESCE(b.project_id, -1)
   AND a.service = b.service
   AND a.entorno = b.entorno
   AND (
     (b.active AND NOT a.active)
     OR (b.active = a.active AND a.id < b.id)
   );

-- Nombre NUEVO y distinto del de la 384 (uq_ac_project_service_entorno), a
-- proposito: si alguna vez se repite esta migracion junto con la 384 (como
-- hace tests/migracionInstagram465.test.js al probar que las migraciones se
-- puedan pasar dos veces), la 384 vuelve a crear SU constraint con su nombre
-- de siempre sin chocar con el indice de esta — los dos nombres conviven, y
-- esta migracion, al repetirse, sigue encontrando y pudiendo soltar el suyo.
ALTER TABLE api_credentials DROP CONSTRAINT IF EXISTS uq_ac_project_service_entorno;
ALTER TABLE api_credentials DROP CONSTRAINT IF EXISTS uq_ac_entorno_coalesce;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ac_entorno_coalesce
  ON api_credentials (COALESCE(project_id, -1), service, entorno);

COMMIT;
