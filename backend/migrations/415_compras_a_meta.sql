-- 415 · Enviar a Meta las compras cobradas (API de conversiones), por campus.
-- Solo añade. Se puede pasar dos veces. Apagado: sin fila, o con `activo` a false, no
-- sale nada. Mismo contenido en los dos CRM.

BEGIN;

CREATE TABLE IF NOT EXISTS compras_meta_ajustes (
  project_id      INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  activo          BOOLEAN NOT NULL DEFAULT false,
  pixel_id        VARCHAR(30),
  token_cifrado   TEXT,
  token_final     VARCHAR(4),
  moneda          VARCHAR(3) NOT NULL DEFAULT 'EUR',
  -- Desde qué día de cobro: el que se enciende. Lo cobrado antes no sale.
  desde           DATE,
  privacidad_por  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  privacidad_at   TIMESTAMPTZ,
  updated_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Una fila por venta: aunque se edite o tenga cuotas, no sale dos veces.
--   estado: enviando · aceptada · error (Meta la rechazó) · sin_confirmar (no contestó)
--           · fuera_de_plazo (se supo tarde: Meta solo admite 7 días)
CREATE TABLE IF NOT EXISTS compras_meta_envios (
  id             SERIAL PRIMARY KEY,
  project_id     INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  conversion_id  INTEGER UNIQUE REFERENCES conversions(id) ON DELETE SET NULL,
  evento_id      VARCHAR(60) NOT NULL UNIQUE,
  pixel_id       VARCHAR(30),
  importe        NUMERIC(12,2) NOT NULL,
  moneda         VARCHAR(3) NOT NULL,
  cobrada_el     DATE NOT NULL,
  estado         VARCHAR(16) NOT NULL DEFAULT 'enviando' CHECK (estado IN ('enviando', 'aceptada', 'error', 'sin_confirmar', 'fuera_de_plazo')),
  detalle        VARCHAR(300),
  intentos       INTEGER NOT NULL DEFAULT 0,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  intentada_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS compras_meta_envios_campus ON compras_meta_envios (project_id, id DESC);

DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON compras_meta_ajustes, compras_meta_envios TO %I', r);
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE compras_meta_envios_id_seq TO %I', r);
    END IF;
  END LOOP;
END $$;

COMMIT;
