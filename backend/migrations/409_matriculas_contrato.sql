-- Matrículas: el contrato de la solicitud de admisión, como un documento más.
--
-- El formulario manda el contrato en PDF en los másteres y diplomados. Hasta ahora se
-- quedaba dentro del envío (`datos_admision`) y la ficha no lo enseñaba.
--
-- Los que ya habían llegado no los saca esta migración (son archivos): lo hace
-- scripts/contratos-de-admision.mjs, después de desplegar.
--
-- Se puede pasar dos veces.

ALTER TABLE matriculas
  ADD COLUMN IF NOT EXISTS contrato_url TEXT,
  ADD COLUMN IF NOT EXISTS contrato_key TEXT,
  -- Con qué se monta el contrato al abrirlo (plantilla, fecha y datos). Con esto no hay archivo.
  ADD COLUMN IF NOT EXISTS contrato_generado JSONB;
