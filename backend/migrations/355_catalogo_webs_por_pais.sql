-- 355 · Más de una web de catálogo por campus, cada una con su país (gemela de CRM 346)
--
-- ISEIE tiene dos webs nuevas en otros idiomas, las dos WordPress + WooCommerce
-- como iseie.com: ie.iseie.com (Irlanda, inglés) y fr.iseie.com (Francia,
-- francés). Sus formularios entran en el MISMO campus (Diego: «sede dentro de
-- ISEIE», no campus nuevos), pero llegan con el programa en inglés o en francés
-- y no casaban con el catálogo, que es el de iseie.com en español.
--
-- La web principal sigue siendo la de siempre (`wc_credentials`, sin país). Esta
-- tabla guarda las OTRAS webs del catálogo del campus, cada una con su país:
--
--     ie.iseie.com → IE        fr.iseie.com → FR
--
-- Se leen por la Store API pública de WooCommerce (`/wp-json/wc/store/v1/products`),
-- que no pide claves. Cada producto importado queda marcado con su web
-- (`catalogo_web_id`), su id en esa web (`catalogo_externo_id`) y su país
-- (`pais_catalogo`), para no mezclarse sin etiqueta con los de la web principal
-- y para que el cruce del programa de un prospecto busque primero en el
-- catálogo de su país de entrada (#221).
--
-- Reaplicable: IF NOT EXISTS en todo.

BEGIN;

CREATE TABLE IF NOT EXISTS catalogo_webs (
  id               SERIAL PRIMARY KEY,
  project_id       INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  -- La dirección de la web tal como la escribió quien la dio de alta
  -- (solo protocolo y dominio: https://ie.iseie.com).
  store_url        VARCHAR(300) NOT NULL,
  -- El dominio sin «www.», para reconocer la web en la landing_url del prospecto.
  host             VARCHAR(255) NOT NULL,
  -- Código ISO de dos letras; NULL = sin país (como la web principal).
  pais             VARCHAR(2) CHECK (pais IS NULL OR pais ~ '^[A-Z]{2}$'),
  nombre           VARCHAR(120),
  active           BOOLEAN NOT NULL DEFAULT TRUE,
  -- La última importación: 'importando', 'ok' o 'error'.
  ultimo_estado    VARCHAR(20),
  ultimo_error     TEXT,
  ultima_importacion_at TIMESTAMPTZ,
  total_leidos     INTEGER NOT NULL DEFAULT 0,
  total_creados    INTEGER NOT NULL DEFAULT 0,
  total_actualizados INTEGER NOT NULL DEFAULT 0,
  total_retirados  INTEGER NOT NULL DEFAULT 0,
  created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_catalogo_webs_project_host
  ON catalogo_webs (project_id, host);

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS catalogo_web_id     INTEGER REFERENCES catalogo_webs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS catalogo_externo_id BIGINT,
  ADD COLUMN IF NOT EXISTS pais_catalogo       VARCHAR(2);

COMMENT ON COLUMN products.catalogo_web_id IS 'Web de catálogo extra de la que se importó (catalogo_webs); NULL = web principal o alta a mano';
COMMENT ON COLUMN products.catalogo_externo_id IS 'Id del producto en esa web (Store API de WooCommerce)';
COMMENT ON COLUMN products.pais_catalogo IS 'País de la web de la que viene (ISO de dos letras); NULL = catálogo general';

-- Un producto por id de la web: la importación vuelve a pasar sin duplicar.
CREATE UNIQUE INDEX IF NOT EXISTS uq_products_catalogo_web_externo
  ON products (catalogo_web_id, catalogo_externo_id)
  WHERE catalogo_web_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_pais_catalogo
  ON products (project_id, pais_catalogo)
  WHERE pais_catalogo IS NOT NULL;

-- Que el CRM pueda usarla aunque la migración la pase postgres.
DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON catalogo_webs TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE catalogo_webs_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
