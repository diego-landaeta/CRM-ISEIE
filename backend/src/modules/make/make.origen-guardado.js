import { query } from '../../shared/config/db.js';
import { completarOrigen } from '../leads/origen-meta.js';
import { origenDelEnvio, urlDeLaPagina } from './make.campos-habituales.js';

/**
 * Los prospectos que entraron por Make sin campaña, conjunto ni anuncio cuando el envío
 * SÍ los traía y el mapeo no: el envío está guardado, así que se completan de ahí. Corre
 * tras cada sincronización de Meta. Solo rellena huecos (`completarOrigen`).
 */
export async function completarDesdeEnviosGuardados(projectId, { dias = 90, tope = 1000, q = query } = {}) {
  const { rows } = await q(
    `SELECT DISTINCT ON (d.lead_id) d.lead_id, d.payload, d.received_at
       FROM make_webhook_deliveries d
       JOIN leads l ON l.id = d.lead_id AND l.project_id = $1 AND l.deleted_at IS NULL
       JOIN lead_utms lu ON lu.lead_id = l.id
      WHERE d.result = 'accepted' AND d.received_at > NOW() - make_interval(days => $2::int)
        AND lu.canal_detectado::text IN ('meta_ads', 'meta_whatsapp')
        AND lu.meta_ad_id IS NULL AND lu.meta_adset_id IS NULL AND lu.meta_campaign_id IS NULL
        AND COALESCE(NULLIF(lu.utm_campaign, ''), NULLIF(lu.utm_content, ''), NULLIF(lu.utm_term, '')) IS NULL
      ORDER BY d.lead_id DESC, d.received_at LIMIT $3`,
    [projectId, dias, tope]);
  let completados = 0;
  for (const d of rows) {
    const { entrada, ...origen } = origenDelEnvio(d.payload);
    const { referrer, ...util } = origen;
    if (!entrada && !Object.keys(util).length) continue; // el envío tampoco lo traía
    const ok = await completarOrigen(projectId, d.lead_id,
      { ...util, landing_url: entrada || urlDeLaPagina(d.payload), referrer }, { cuando: d.received_at, q });
    if (ok) completados += 1;
  }
  return completados;
}
