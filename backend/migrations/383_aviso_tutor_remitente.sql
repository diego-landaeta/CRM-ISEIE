-- 383 · El remitente de «Avisar al tutor», desde la pantalla (CRM#1251 / CRM-ISEIE#869)
--
-- Norma del 27/11: nada de `.env` para lo que se puede poner en la pantalla.
-- El buzón del que sale el aviso de comisiones —y al que contesta el tutor con
-- su factura— salía de AVISO_TUTOR_FROM / AVISO_TUTOR_FROM_NAME en el `.env` o,
-- si no, del correo de la empresa. Ahora cada empresa lo pone en Comisiones de
-- tutores › «Remitente del aviso».
--
--   issuer_id   la empresa (`invoice_issuers`). Una fila por empresa.
--   email       el buzón de facturación: sale de él y las respuestas van a él.
--               NULL = lo de antes (el `.env` o el correo de la empresa).
--   nombre      el nombre del remitente. NULL = el del `.env` o «<marca> · Facturación».
--
-- Sin fila = como hasta hoy. Se puede pasar dos veces.

CREATE TABLE IF NOT EXISTS aviso_tutor_remitentes (
  issuer_id   INTEGER PRIMARY KEY REFERENCES invoice_issuers(id) ON DELETE CASCADE,
  email       VARCHAR(255),
  nombre      VARCHAR(120),
  updated_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE aviso_tutor_remitentes IS
  'CRM#1251 / CRM-ISEIE#869: buzón y nombre del remitente de «Avisar al tutor», por empresa, puestos en la pantalla. Sin fila = AVISO_TUTOR_FROM del .env o el correo de la empresa.';

DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['crm_user', 'crm_iseie_user'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON aviso_tutor_remitentes TO %I', r);
    END IF;
  END LOOP;
END $$;
