-- ============================================================
-- 370: Monitask, una conexión por sociedad (CRM-ISEIE#1064 / CRM-ISEIE#1064)
-- ============================================================
-- Cada sociedad que factura tiene su cuenta de Monitask (como en el 360, CRM#1453),
-- pero `monitask_conexion` admitía una sola fila (`CHECK (id = 1)`).
--
--   monitask_conexion   ya no es de una fila: cada una lleva su sociedad
--                       (`issuer_id`, una conexión por sociedad) y un nombre para
--                       la pantalla. La fila 1, si existe, sigue tal cual.
--   monitask_personas   `conexion_id`: de qué cuenta llegó cada persona.
--
-- Se puede pasar dos veces sin romper nada.

BEGIN;

-- Fuera el «una sola fila», se llame como se llame la restricción.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT con.conname FROM pg_constraint con
      JOIN pg_class t ON t.oid = con.conrelid
     WHERE t.relname = 'monitask_conexion' AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) ILIKE '%id = 1%'
  LOOP
    EXECUTE format('ALTER TABLE monitask_conexion DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

-- Las nuevas toman número solas; la 1 se queda como estaba. La secuencia tiene
-- que ser del mismo dueño que la tabla para ir unida a ella (OWNED BY): en los
-- servidores la tabla es de crm_user y la migración la pasa postgres.
CREATE SEQUENCE IF NOT EXISTS monitask_conexion_id_seq AS SMALLINT START 2;
DO $$
DECLARE dueno text;
BEGIN
  SELECT pg_get_userbyid(c.relowner) INTO dueno
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE c.relname = 'monitask_conexion' AND c.relkind = 'r' AND n.nspname = current_schema();
  EXECUTE format('ALTER SEQUENCE monitask_conexion_id_seq OWNER TO %I', dueno);
END $$;
ALTER SEQUENCE monitask_conexion_id_seq OWNED BY monitask_conexion.id;
SELECT setval('monitask_conexion_id_seq', GREATEST((SELECT COALESCE(MAX(id), 1) FROM monitask_conexion), 1));
ALTER TABLE monitask_conexion ALTER COLUMN id SET DEFAULT nextval('monitask_conexion_id_seq');

ALTER TABLE monitask_conexion ADD COLUMN IF NOT EXISTS issuer_id INTEGER REFERENCES invoice_issuers(id) ON DELETE SET NULL;
ALTER TABLE monitask_conexion ADD COLUMN IF NOT EXISTS nombre VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS uq_monitask_conexion_issuer ON monitask_conexion(issuer_id) WHERE issuer_id IS NOT NULL;

ALTER TABLE monitask_personas ADD COLUMN IF NOT EXISTS conexion_id SMALLINT REFERENCES monitask_conexion(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_monitask_personas_conexion ON monitask_personas(conexion_id);

COMMENT ON TABLE monitask_conexion IS
  'Monitask (#236, #1064): una conexión por sociedad (issuer_id), con su aplicación OAuth y sus tokens, cifrados.';

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE monitask_conexion_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
