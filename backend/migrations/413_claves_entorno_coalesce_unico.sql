-- CRM-ISEIE#894 (revision de molinangel en la PR #1195, 30/12): la UNIQUE
-- (project_id, service, entorno) de la 384 no evita duplicados en las claves
-- GLOBALES -- en un UNIQUE normal de Postgres, dos project_id NULL nunca
-- chocan entre si. Por eso "cambiar" una clave global de hecho creaba una
-- segunda fila en vez de actualizar la que ya habia (el dialogo de edicion
-- manda siempre project_id: null, ver el fix aparte en SettingsPage.jsx).
--
-- CRM ya tuvo este mismo problema (claves_por_entorno, migracion 137) y lo
-- resolvio con un indice por expresion que sustituye el NULL por un valor
-- fijo antes de comparar. Aqui se hace igual.

BEGIN;

-- Por si el bug de arriba ya dejo duplicados: se queda con la fila mas
-- reciente de cada (project_id, service, entorno) y borra el resto.
DELETE FROM api_credentials a USING api_credentials b
 WHERE a.id < b.id
   AND COALESCE(a.project_id, -1) = COALESCE(b.project_id, -1)
   AND a.service = b.service
   AND a.entorno = b.entorno;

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
