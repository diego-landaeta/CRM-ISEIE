-- CRM#1571 (conversiones offline), paso 1: capturar. Rellena lo que ya está en
-- la base y no se guardaba donde Meta lo usa. Solo escribe columnas VACÍAS de
-- lead_utms; no toca el canal, ni las UTM, ni nada de leads.

-- 1. fbc de los que traen fbclid en la página de entrada y no lo tienen (sobre
--    todo los del botón de WhatsApp). Formato de Meta: fb.1.{ms}.{fbclid}, con
--    la hora de la pulsación del botón o, si no la hay, la del alta.
WITH c AS (
  SELECT u.lead_id,
         substring(COALESCE(NULLIF(u.landing_url, ''), l.landing_url) FROM '[?&]fbclid=([^&#]+)') AS fbclid,
         COALESCE((SELECT min(p.creado_at) FROM widget_pulsaciones p WHERE p.lead_id = u.lead_id), l.created_at) AS cuando
    FROM lead_utms u
    JOIN leads l ON l.id = u.lead_id
   WHERE COALESCE(u.fbc, '') = ''
)
UPDATE lead_utms u
   SET fbc = 'fb.1.' || floor(extract(epoch FROM c.cuando) * 1000)::bigint || '.' || c.fbclid
  FROM c
 WHERE c.lead_id = u.lead_id
   AND c.fbclid ~ '^[A-Za-z0-9_-]{10,}$'
   AND length(c.fbclid) <= 480;

-- 2. IP del alta que mandó Elementor («Remote IP») y no se guardó.
UPDATE lead_utms u
   SET client_ip = trim(COALESCE(l.custom_fields->>'Remote IP', l.custom_fields->>'remote_ip'))
  FROM leads l
 WHERE l.id = u.lead_id
   AND u.client_ip IS NULL
   AND trim(COALESCE(l.custom_fields->>'Remote IP', l.custom_fields->>'remote_ip', ''))
       ~ '^(([0-9]{1,3}\.){3}[0-9]{1,3}|[0-9a-fA-F:]{3,45})$';

-- 3. Y su navegador («User Agent»).
UPDATE lead_utms u
   SET user_agent = left(trim(COALESCE(l.custom_fields->>'User Agent', l.custom_fields->>'user_agent')), 500)
  FROM leads l
 WHERE l.id = u.lead_id
   AND u.user_agent IS NULL
   AND trim(COALESCE(l.custom_fields->>'User Agent', l.custom_fields->>'user_agent', '')) <> '';
