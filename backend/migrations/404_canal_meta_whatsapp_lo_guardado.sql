-- Migración 404: pasa a «Meta · WhatsApp» lo ya guardado (necesita la 403).
-- Se puede repetir sin efecto. Volver atrás:
--   UPDATE lead_utms SET canal_detectado = 'whatsapp' WHERE canal_detectado = 'meta_whatsapp';

-- Lo ya guardado, con la misma regla que `afinarWhatsappDeMeta` (leads/canal.js).
-- Aquí la UTM es la de la columna: el alta ya copia la de la dirección.
UPDATE lead_utms
   SET canal_detectado = 'meta_whatsapp'
 WHERE canal_detectado = 'whatsapp'
   AND (COALESCE(ctwa_clid, '') <> ''
        OR COALESCE(meta_ad_id::text, meta_adset_id::text, meta_campaign_id::text, meta_lead_id::text, '') <> ''
        OR (LOWER(TRIM(utm_source)) ~ '^(fb|ig|an|msg|facebook|instagram|messenger|meta)$'
            AND LOWER(TRIM(utm_medium)) ~ '^(paid|cpc|ppc|cpm|ads?|paid[_-]?social)$'));
