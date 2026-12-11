-- 381 · Certifex desde Integraciones, sin `.env` (CRM-ISEIE#839, gemela de CRM#1206)
--
-- Norma del 27/11: nada de `.env` para lo que se puede poner en la pantalla.
-- Hasta ahora la conexión con Certifex (CERTIFEX_API_URL, CERTIFEX_CRM_CLAVE,
-- CERTIFEX_PUBLICO_URL, CERTIFEX_WEBHOOK_SECRETO) y los ajustes de la
-- confirmación previa del diploma (DIPLOMA_CONFIRMACION_CENTROS, _DIAS,
-- _INTENTOS, _ENVIAR_CORREO, _AUTO) solo se cambiaban en el servidor. Ahora:
--
--   · la conexión, en Integraciones › Certifex, de todo el CRM. La clave del
--     CRM y el secreto de los avisos van en `api_credentials`, cifrados como
--     las demás (AES-256-GCM), con el servicio nuevo `certifex` y project_id
--     NULL. Valor: {"clave":"cfx_crm_…","webhook_secreto":"…"}. Las dos
--     direcciones (API y pública) no son secretas: van en `metadata`.
--   · `certifex_avisos`: una fila, el último aviso de Certifex que entró
--     (cuándo y cuál), para que la tarjeta lo enseñe.
--   · `diploma_ajustes_campus`: el bloque «Diplomas» de cada campus. NULL en
--     una columna = lo del servidor (`.env`) o, si tampoco, el de siempre.
--
-- ALTER TYPE ... ADD VALUE va sin BEGIN/COMMIT (como la 341). Se puede pasar
-- dos veces.

ALTER TYPE api_service ADD VALUE IF NOT EXISTS 'certifex';

CREATE TABLE IF NOT EXISTS certifex_avisos (
  id                SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ultimo_aviso_at   TIMESTAMPTZ,
  ultimo_aviso_tipo TEXT,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE certifex_avisos IS 'CRM#1206: el último aviso de Certifex que entró con el secreto bueno (consulta, solicitud o terminado). Una fila.';

CREATE TABLE IF NOT EXISTS diploma_ajustes_campus (
  project_id     INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  confirmacion   BOOLEAN,
  dias           INTEGER CHECK (dias BETWEEN 1 AND 60),
  intentos       INTEGER CHECK (intentos BETWEEN 1 AND 50),
  enviar_correo  BOOLEAN,
  automatica     BOOLEAN,
  updated_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE diploma_ajustes_campus IS 'CRM#1206: la confirmación previa del diploma de cada campus (sí o no, días, intentos, correo, sola o a mano). NULL = el del servidor (.env) o el de siempre.';

-- Que el CRM pueda usarlas aunque la migración la pase postgres (como la 341).
DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON certifex_avisos TO %I', r);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON diploma_ajustes_campus TO %I', r);
    END IF;
  END LOOP;
END $$;
