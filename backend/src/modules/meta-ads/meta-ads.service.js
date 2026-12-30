import { query } from '../../shared/config/db.js';
import { encrypt, decrypt } from '../../shared/utils/crypto.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import * as metaClient from './meta-ads.client.js';
import { destinoDelCreativo, formacionDelConjunto } from './meta-ads.enlaces.js';

export function packToken(plain) {
  const { encrypted, iv, authTag } = encrypt(plain);
  return `${iv}:${authTag}:${encrypted}`;
}
export function unpackToken(packed) {
  const [iv, authTag, encrypted] = String(packed).split(':');
  if (!iv || !authTag || !encrypted) throw new AppError('Token corrupto', 500, 'TOKEN_CORRUPT');
  return decrypt(encrypted, iv, authTag);
}

/**
 * Lista TODAS las cuentas conectadas a un proyecto (multi-cuenta).
 * NUNCA devuelve el token plano.
 */
export async function listAccounts(projectId) {
  const { rows } = await query(
    `SELECT id, project_id, ad_account_id, ad_account_nombre, currency, timezone_name,
            last_synced_at, last_sync_status, last_sync_error, backfill_done, created_at
     FROM meta_ad_accounts WHERE project_id = $1
     ORDER BY created_at ASC`,
    [projectId]
  );
  return rows;
}

/**
 * Obtiene UNA cuenta por id interno (no por project_id).
 */
export async function getAccountById(accountId) {
  const { rows } = await query(
    `SELECT id, project_id, ad_account_id, ad_account_nombre, currency, timezone_name,
            last_synced_at, last_sync_status, last_sync_error, backfill_done, created_at
     FROM meta_ad_accounts WHERE id = $1`,
    [accountId]
  );
  return rows[0] || null;
}

/**
 * @deprecated Legacy 1:1. Devuelve la PRIMERA cuenta del proyecto. Útil solo para
 * migrar código viejo que asumía 1 cuenta por proyecto. Nuevo código debe usar
 * listAccounts() o getAccountById().
 */
export async function getAccount(projectId) {
  const all = await listAccounts(projectId);
  return all[0] || null;
}

/**
 * Conecta una cuenta Meta a un proyecto (UPSERT). Valida el token contra Meta antes de guardar.
 * En éxito, lanza backfill en background si nunca se hizo.
 */
export async function connect({ project_id, ad_account_id, access_token, userId }) {
  if (!project_id) throw new AppError('project_id requerido', 400, 'MISSING_PROJECT');
  if (!ad_account_id || !ad_account_id.match(/^act_\d+$/)) {
    throw new AppError('ad_account_id inválido (formato esperado: act_XXXXXXXXXX)', 400, 'INVALID_AD_ACCOUNT');
  }
  if (!access_token || access_token.length < 20) {
    throw new AppError('access_token requerido', 400, 'INVALID_TOKEN');
  }

  // Validar contra Meta antes de persistir
  let meta;
  try {
    meta = await metaClient.validateConnection({ adAccountId: ad_account_id, accessToken: access_token });
  } catch (err) {
    throw new AppError(`Validación falló: ${err.message}`, 400, 'META_VALIDATION_FAILED');
  }

  const enc = packToken(access_token);
  // ON CONFLICT (project_id, ad_account_id) — la misma cuenta no se duplica dentro del
  // mismo proyecto. Si ya existe, actualiza token/metadata (equivale a re-conectar).
  const { rows } = await query(
    `INSERT INTO meta_ad_accounts
       (project_id, ad_account_id, access_token_enc, ad_account_nombre, currency, timezone_name, created_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (project_id, ad_account_id) DO UPDATE SET
       access_token_enc = EXCLUDED.access_token_enc,
       ad_account_nombre = EXCLUDED.ad_account_nombre,
       currency = EXCLUDED.currency,
       timezone_name = EXCLUDED.timezone_name,
       updated_at = NOW()
     RETURNING id, project_id, ad_account_id, ad_account_nombre, currency, backfill_done`,
    [project_id, ad_account_id, enc, meta.nombre, meta.currency, meta.timezone_name, userId || null]
  );
  const account = rows[0];

  // Backfill 90 días en background (no bloquea respuesta)
  if (!account.backfill_done) {
    setImmediate(() => runBackfill(account.id, 90).catch((err) => {
      logger.error({ err: err.message, account_id: account.id }, 'Meta backfill falló');
    }));
  }

  return { ...account, validation: meta };
}

/**
 * Rota el access_token de UNA cuenta concreta. Identifica la cuenta por accountId
 * (id interno, no ad_account_id). Mantiene todos los datos sincronizados.
 */
export async function updateToken({ accountId, access_token }) {
  if (!accountId) throw new AppError('accountId requerido', 400, 'MISSING_ACCOUNT');
  if (!access_token || access_token.length < 20) {
    throw new AppError('access_token requerido', 400, 'INVALID_TOKEN');
  }
  const existing = await getAccountById(accountId);
  if (!existing) throw new AppError('Cuenta no encontrada', 404, 'NOT_FOUND');
  let meta;
  try {
    meta = await metaClient.validateConnection({
      adAccountId: existing.ad_account_id, accessToken: access_token,
    });
  } catch (err) {
    throw new AppError(`Token nuevo inválido: ${err.message}`, 400, 'META_VALIDATION_FAILED');
  }
  const enc = packToken(access_token);
  await query(
    `UPDATE meta_ad_accounts SET
       access_token_enc = $1,
       ad_account_nombre = $2,
       currency = $3,
       timezone_name = $4,
       last_sync_error = NULL,
       updated_at = NOW()
     WHERE id = $5`,
    [enc, meta.nombre, meta.currency, meta.timezone_name, accountId]
  );
  return { rotated: true, validation: meta };
}

/**
 * Desconecta UNA cuenta. Borra credenciales + campañas/adsets/ads + daily de esa
 * cuenta concreta. NO toca otras cuentas del mismo proyecto.
 */
export async function disconnect(accountId) {
  const acc = await getAccountById(accountId);
  if (!acc) throw new AppError('Cuenta no encontrada', 404, 'NOT_FOUND');
  // meta_campaigns.ad_account_id no es FK formal, borro manualmente. Cascade del PK
  // limpia adsets/ads/daily de cada nivel.
  await query(`DELETE FROM meta_campaigns WHERE project_id = $1 AND ad_account_id = $2`,
    [acc.project_id, acc.ad_account_id]);
  await query(`DELETE FROM meta_ad_accounts WHERE id = $1`, [accountId]);
  return { disconnected: true, ad_account_id: acc.ad_account_id };
}

/**
 * Sync incremental: trae el día de ayer y hoy. Ligero (1-2 chunks).
 */
export async function syncIncremental(accountId) {
  const account = await getAccountById(accountId);
  if (!account) throw new AppError('Cuenta no encontrada', 404, 'NOT_FOUND');
  const projectId = account.project_id;
  const token = await loadTokenById(accountId);
  await query(`UPDATE meta_ad_accounts SET last_sync_status='in_progress' WHERE id=$1`, [accountId]);
  const inicio = new Date();
  try {
    await syncCampaignsSnapshot({ account, token });
    await syncAdSetsSnapshot({ account, token });
    await syncAdsSnapshot({ account, token });
    const today = new Date().toISOString().slice(0, 10);
    const ayer = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    // 3 levels, separados por pausa pequeña para no chocar rate limit.
    const campRows = await metaClient.fetchDailyInsights({ adAccountId: account.ad_account_id, accessToken: token, since: ayer, until: today, level: 'campaign' });
    await upsertCampaignDaily(projectId, campRows);
    const adsetRows = await metaClient.fetchDailyInsights({ adAccountId: account.ad_account_id, accessToken: token, since: ayer, until: today, level: 'adset' });
    await upsertAdSetDaily(projectId, adsetRows);
    const adRows = await metaClient.fetchDailyInsights({ adAccountId: account.ad_account_id, accessToken: token, since: ayer, until: today, level: 'ad' });
    await upsertAdDaily(projectId, adRows);
    await recalcCampaignTotals(projectId);
    await recalcAdSetTotals(projectId);
    await recalcAdTotals(projectId);
    await despuesDeSincronizar({ account, token, inicio });
    await query(
      `UPDATE meta_ad_accounts SET last_synced_at=NOW(), last_sync_status='ok', last_sync_error=NULL WHERE id=$1`,
      [accountId]
    );
    return { synced: { campaign: campRows.length, adset: adsetRows.length, ad: adRows.length } };
  } catch (err) {
    await query(
      `UPDATE meta_ad_accounts SET last_sync_status='error', last_sync_error=$2 WHERE id=$1`,
      [accountId, err.message]
    );
    throw err;
  }
}

/**
 * Backfill de N días (default 90) para UNA cuenta específica.
 */
export async function runBackfill(accountId, days = 90) {
  const account = await getAccountById(accountId);
  if (!account) throw new AppError('Cuenta no encontrada', 404, 'NOT_FOUND');
  const projectId = account.project_id;
  const token = await loadTokenById(accountId);
  await query(`UPDATE meta_ad_accounts SET last_sync_status='in_progress', last_sync_error=NULL WHERE id=$1`, [accountId]);
  const inicio = new Date();
  try {
    await syncCampaignsSnapshot({ account, token });
    await syncAdSetsSnapshot({ account, token });
    await syncAdsSnapshot({ account, token });
    const until = new Date().toISOString().slice(0, 10);
    const sinceDate = new Date(Date.now() - days * 86400000);
    const since = sinceDate.toISOString().slice(0, 10);
    logger.info({ project_id: projectId, since, until }, 'Meta backfill arrancando (3 niveles)');
    // 3 backfills secuenciales. fetchDailyInsightsRange ya mete 30s entre chunks.
    const campRows = await metaClient.fetchDailyInsightsRange({
      adAccountId: account.ad_account_id, accessToken: token, since, until, level: 'campaign',
      onProgress: (i, t, c) => logger.info({ level: 'campaign', i, total: t, cur: c }, 'Meta backfill chunk'),
    });
    await upsertCampaignDaily(projectId, campRows);
    const adsetRows = await metaClient.fetchDailyInsightsRange({
      adAccountId: account.ad_account_id, accessToken: token, since, until, level: 'adset',
      onProgress: (i, t, c) => logger.info({ level: 'adset', i, total: t, cur: c }, 'Meta backfill chunk'),
    });
    await upsertAdSetDaily(projectId, adsetRows);
    const adRows = await metaClient.fetchDailyInsightsRange({
      adAccountId: account.ad_account_id, accessToken: token, since, until, level: 'ad',
      onProgress: (i, t, c) => logger.info({ level: 'ad', i, total: t, cur: c }, 'Meta backfill chunk'),
    });
    await upsertAdDaily(projectId, adRows);
    await recalcCampaignTotals(projectId);
    await recalcAdSetTotals(projectId);
    await recalcAdTotals(projectId);
    await despuesDeSincronizar({ account, token, inicio, forzarGastoTotal: true });
    await query(
      `UPDATE meta_ad_accounts SET last_synced_at=NOW(), last_sync_status='ok', backfill_done=TRUE, last_sync_error=NULL WHERE id=$1`,
      [accountId]
    );
    const total = campRows.length + adsetRows.length + adRows.length;
    logger.info({ account_id: accountId, project_id: projectId, rows: { campaign: campRows.length, adset: adsetRows.length, ad: adRows.length } }, 'Meta backfill completo');
    return { rows: total, days, breakdown: { campaign: campRows.length, adset: adsetRows.length, ad: adRows.length } };
  } catch (err) {
    logger.error({ err: err.message, account_id: accountId, project_id: projectId }, 'Meta backfill error');
    await query(
      `UPDATE meta_ad_accounts SET last_sync_status='error', last_sync_error=$2 WHERE id=$1`,
      [accountId, err.message]
    );
    throw err;
  }
}

/**
 * Resuelve un accountId interno a su ad_account_id de Meta.
 * Devuelve null si no aplica (caller pidió todas las cuentas del proyecto).
 */
async function resolveAdAccountId(accountId) {
  if (!accountId) return null;
  const { rows } = await query(`SELECT ad_account_id FROM meta_ad_accounts WHERE id=$1`, [accountId]);
  return rows[0]?.ad_account_id || null;
}

async function loadTokenById(accountId) {
  const { rows } = await query(`SELECT access_token_enc FROM meta_ad_accounts WHERE id=$1`, [accountId]);
  if (!rows[0]) throw new AppError('Cuenta no encontrada', 404, 'NOT_FOUND');
  return unpackToken(rows[0].access_token_enc);
}

async function syncCampaignsSnapshot({ account, token }) {
  const campaigns = await metaClient.listCampaigns({ adAccountId: account.ad_account_id, accessToken: token });
  for (const c of campaigns) {
    await query(
      `INSERT INTO meta_campaigns
         (campaign_id, project_id, ad_account_id, nombre, objective, status, effective_status, daily_budget, lifetime_budget, start_time, stop_time, synced_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
       ON CONFLICT (campaign_id) DO UPDATE SET
         nombre=EXCLUDED.nombre, objective=EXCLUDED.objective, status=EXCLUDED.status,
         effective_status=EXCLUDED.effective_status, daily_budget=EXCLUDED.daily_budget,
         lifetime_budget=EXCLUDED.lifetime_budget, start_time=EXCLUDED.start_time,
         stop_time=EXCLUDED.stop_time, synced_at=NOW()`,
      [
        c.id, account.project_id, account.ad_account_id, c.name || '', c.objective || null,
        c.status || null, c.effective_status || null,
        c.daily_budget ? Number(c.daily_budget) / 100 : null, // Meta devuelve centavos
        c.lifetime_budget ? Number(c.lifetime_budget) / 100 : null,
        c.start_time || null, c.stop_time || null,
      ]
    );
  }
  return campaigns.length;
}

async function upsertCampaignDaily(projectId, rows) {
  for (const r of rows) {
    const cpl = r.leads > 0 ? (r.spend / r.leads) : null;
    await query(
      `INSERT INTO meta_campaigns_daily
         (campaign_id, project_id, date, spend, impressions, reach, clicks, leads, ctr, cpc, cpm, cpl)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (campaign_id, date) DO UPDATE SET
         spend=EXCLUDED.spend, impressions=EXCLUDED.impressions, reach=EXCLUDED.reach,
         clicks=EXCLUDED.clicks, leads=EXCLUDED.leads, ctr=EXCLUDED.ctr, cpc=EXCLUDED.cpc,
         cpm=EXCLUDED.cpm, cpl=EXCLUDED.cpl, synced_at=NOW()`,
      [r.campaign_id, projectId, r.date, r.spend, r.impressions, r.reach, r.clicks, r.leads, r.ctr, r.cpc, r.cpm, cpl]
    );
  }
}

// AdSets: snapshot + daily + totales
async function syncAdSetsSnapshot({ account, token }) {
  const adsets = await metaClient.listAdSets({ adAccountId: account.ad_account_id, accessToken: token });
  for (const a of adsets) {
    await query(
      `INSERT INTO meta_adsets
         (adset_id, campaign_id, project_id, nombre, status, effective_status,
          optimization_goal, billing_event, daily_budget, lifetime_budget, start_time, end_time, created_time, synced_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW())
       ON CONFLICT (adset_id) DO UPDATE SET
         campaign_id=EXCLUDED.campaign_id, nombre=EXCLUDED.nombre, status=EXCLUDED.status,
         effective_status=EXCLUDED.effective_status, optimization_goal=EXCLUDED.optimization_goal,
         billing_event=EXCLUDED.billing_event, daily_budget=EXCLUDED.daily_budget,
         lifetime_budget=EXCLUDED.lifetime_budget, start_time=EXCLUDED.start_time,
         end_time=EXCLUDED.end_time, created_time=COALESCE(EXCLUDED.created_time, meta_adsets.created_time),
         synced_at=NOW()`,
      [
        a.id, a.campaign_id, account.project_id, a.name || '', a.status || null, a.effective_status || null,
        a.optimization_goal || null, a.billing_event || null,
        a.daily_budget ? Number(a.daily_budget) / 100 : null,
        a.lifetime_budget ? Number(a.lifetime_budget) / 100 : null,
        a.start_time || null, a.end_time || null, a.created_time || null,
      ]
    );
  }
  return adsets.length;
}

async function upsertAdSetDaily(projectId, rows) {
  for (const r of rows) {
    const cpl = r.leads > 0 ? (r.spend / r.leads) : null;
    // El insights puede traer adsets que ya no existen en meta_adsets (eliminados).
    // Verificamos antes de insertar para evitar FK violation.
    const { rowCount } = await query(`SELECT 1 FROM meta_adsets WHERE adset_id=$1`, [r.adset_id]);
    if (!rowCount) continue;
    await query(
      `INSERT INTO meta_adsets_daily
         (adset_id, campaign_id, project_id, date, spend, impressions, reach, clicks, leads, ctr, cpc, cpm, cpl)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (adset_id, date) DO UPDATE SET
         spend=EXCLUDED.spend, impressions=EXCLUDED.impressions, reach=EXCLUDED.reach,
         clicks=EXCLUDED.clicks, leads=EXCLUDED.leads, ctr=EXCLUDED.ctr, cpc=EXCLUDED.cpc,
         cpm=EXCLUDED.cpm, cpl=EXCLUDED.cpl, synced_at=NOW()`,
      [r.adset_id, r.campaign_id, projectId, r.date, r.spend, r.impressions, r.reach, r.clicks, r.leads, r.ctr, r.cpc, r.cpm, cpl]
    );
  }
}

async function recalcAdSetTotals(projectId) {
  await query(
    `UPDATE meta_adsets ma SET
       total_spend = COALESCE(s.spend, 0),
       total_impressions = COALESCE(s.impressions, 0),
       total_reach = COALESCE(s.reach, 0),
       total_clicks = COALESCE(s.clicks, 0),
       total_leads = COALESCE(s.leads, 0)
     FROM (
       SELECT adset_id, SUM(spend) AS spend, SUM(impressions) AS impressions,
              MAX(reach) AS reach, SUM(clicks) AS clicks, SUM(leads) AS leads
       FROM meta_adsets_daily WHERE project_id=$1 GROUP BY adset_id
     ) s
     WHERE ma.adset_id = s.adset_id AND ma.project_id=$1`,
    [projectId]
  );
}

// Ads: snapshot + daily + totales
async function syncAdsSnapshot({ account, token }) {
  const ads = await metaClient.listAds({ adAccountId: account.ad_account_id, accessToken: token });
  for (const ad of ads) {
    // Verificamos que el adset exista; si no, saltamos (Meta a veces devuelve ads huérfanos cuando
    // se borra el adset durante la paginación).
    const { rowCount } = await query(`SELECT 1 FROM meta_adsets WHERE adset_id=$1`, [ad.adset_id]);
    if (!rowCount) continue;
    // La URL de destino sale del creativo (#362): enlace, carrusel (todas las
    // tarjetas), vídeo, dinámico; un formulario instantáneo no tiene URL.
    const destino = destinoDelCreativo(ad.creative);
    await query(
      `INSERT INTO meta_ads
         (ad_id, adset_id, campaign_id, project_id, nombre, status, effective_status, creative_id, created_time,
          url_destino, urls_destino, formato_creativo, lead_form_id, url_tags, synced_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,NOW())
       ON CONFLICT (ad_id) DO UPDATE SET
         adset_id=EXCLUDED.adset_id, campaign_id=EXCLUDED.campaign_id, nombre=EXCLUDED.nombre,
         status=EXCLUDED.status, effective_status=EXCLUDED.effective_status,
         creative_id=EXCLUDED.creative_id, created_time=EXCLUDED.created_time,
         url_destino=EXCLUDED.url_destino, urls_destino=EXCLUDED.urls_destino,
         formato_creativo=EXCLUDED.formato_creativo, lead_form_id=EXCLUDED.lead_form_id,
         url_tags=EXCLUDED.url_tags, synced_at=NOW()`,
      [
        ad.id, ad.adset_id, ad.campaign_id, account.project_id, ad.name || '',
        ad.status || null, ad.effective_status || null,
        ad.creative?.id || null, ad.created_time || null,
        destino.url, destino.urls, destino.formato, destino.formulario_id, destino.url_tags,
      ]
    );
  }
  return ads.length;
}

async function upsertAdDaily(projectId, rows) {
  for (const r of rows) {
    const cpl = r.leads > 0 ? (r.spend / r.leads) : null;
    const { rowCount } = await query(`SELECT 1 FROM meta_ads WHERE ad_id=$1`, [r.ad_id]);
    if (!rowCount) continue;
    await query(
      `INSERT INTO meta_ads_daily
         (ad_id, adset_id, campaign_id, project_id, date, spend, impressions, reach, clicks, leads, ctr, cpc, cpm, cpl)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (ad_id, date) DO UPDATE SET
         spend=EXCLUDED.spend, impressions=EXCLUDED.impressions, reach=EXCLUDED.reach,
         clicks=EXCLUDED.clicks, leads=EXCLUDED.leads, ctr=EXCLUDED.ctr, cpc=EXCLUDED.cpc,
         cpm=EXCLUDED.cpm, cpl=EXCLUDED.cpl, synced_at=NOW()`,
      [r.ad_id, r.adset_id, r.campaign_id, projectId, r.date,
       r.spend, r.impressions, r.reach, r.clicks, r.leads, r.ctr, r.cpc, r.cpm, cpl]
    );
  }
}

async function recalcAdTotals(projectId) {
  await query(
    `UPDATE meta_ads mad SET
       total_spend = COALESCE(s.spend, 0),
       total_impressions = COALESCE(s.impressions, 0),
       total_reach = COALESCE(s.reach, 0),
       total_clicks = COALESCE(s.clicks, 0),
       total_leads = COALESCE(s.leads, 0)
     FROM (
       SELECT ad_id, SUM(spend) AS spend, SUM(impressions) AS impressions,
              MAX(reach) AS reach, SUM(clicks) AS clicks, SUM(leads) AS leads
       FROM meta_ads_daily WHERE project_id=$1 GROUP BY ad_id
     ) s
     WHERE mad.ad_id = s.ad_id AND mad.project_id=$1`,
    [projectId]
  );
}

async function recalcCampaignTotals(projectId) {
  await query(
    `UPDATE meta_campaigns mc SET
       total_spend = COALESCE(s.spend, 0),
       total_impressions = COALESCE(s.impressions, 0),
       total_reach = COALESCE(s.reach, 0),
       total_clicks = COALESCE(s.clicks, 0),
       total_leads = COALESCE(s.leads, 0)
     FROM (
       SELECT campaign_id,
              SUM(spend) AS spend,
              SUM(impressions) AS impressions,
              MAX(reach) AS reach,
              SUM(clicks) AS clicks,
              SUM(leads) AS leads
       FROM meta_campaigns_daily WHERE project_id=$1 GROUP BY campaign_id
     ) s
     WHERE mc.campaign_id = s.campaign_id AND mc.project_id=$1`,
    [projectId]
  );
}

// ────────────────────────────────────────────────────────────
// Después de cada sincronización (#362): el gasto de toda la vida y la
// asociación automática conjunto ↔ formación. Ninguna de las dos tumba la
// sincronización si falla: se apunta en el log y la próxima lo vuelve a probar.

/** Cada cuánto se vuelve a pedir a Meta el gasto de toda la vida (horas). */
const GASTO_TOTAL_CADA_HORAS = () => Number(process.env.META_GASTO_TOTAL_CADA_HORAS || 12);

async function despuesDeSincronizar({ account, token, inicio, forzarGastoTotal = false }) {
  try {
    if (forzarGastoTotal || !(await gastoTotalAlDia(account))) {
      await syncGastoTotal({ account, token, inicio });
    }
  } catch (err) {
    logger.warn({ err: err.message, account_id: account.id }, 'Meta: no se pudo traer el gasto total (date_preset=maximum)');
  }
  try {
    const r = await autoAsociarConjuntos({ account });
    if (r.asociados || r.quitados) logger.info({ account_id: account.id, ...r }, 'Meta: asociación automática de conjuntos');
  } catch (err) {
    logger.warn({ err: err.message, account_id: account.id }, 'Meta: falló la asociación automática de conjuntos');
  }
  // Los prospectos que entraron antes de que llegara su anuncio: ahora ya se sabe
  // de qué conjunto y anuncio son (puerta 8, #487; gemela de CRM#806). Va después
  // de la asociación automática, que es de donde sale su formación.
  try {
    const { completarDesdeEnviosGuardados } = await import('../make/make.origen-guardado.js');
    const deMake = await completarDesdeEnviosGuardados(account.project_id);
    if (deMake) logger.info({ account_id: account.id, deMake }, 'Meta: origen recuperado de los envíos de Make');
    const { rellenarOrigenMeta } = await import('../leads/origen-meta.js');
    const r = await rellenarOrigenMeta(account.project_id);
    if (r.anuncios || r.conjuntos || r.campanas || r.formaciones) logger.info({ account_id: account.id, ...r }, 'Meta: origen de los prospectos completado');
  } catch (err) {
    logger.warn({ err: err.message, account_id: account.id }, 'Meta: no se pudo completar el origen de los prospectos');
  }
}

/** ¿Se pidió el gasto de toda la vida de esta cuenta hace menos de N horas? */
async function gastoTotalAlDia(account) {
  const { rows } = await query(
    `SELECT MAX(ma.lifetime_synced_at) AS ultima
       FROM meta_adsets ma
       JOIN meta_campaigns mc ON mc.campaign_id = ma.campaign_id
      WHERE mc.project_id = $1 AND mc.ad_account_id = $2`,
    [account.project_id, account.ad_account_id]
  );
  const ultima = rows[0]?.ultima ? new Date(rows[0].ultima).getTime() : 0;
  return ultima > Date.now() - GASTO_TOTAL_CADA_HORAS() * 3600_000;
}

/**
 * Gasto, impresiones y clics de toda la vida de cada conjunto y cada anuncio de
 * la cuenta, tal como los da Meta (`date_preset=maximum`). Dos llamadas (más
 * sus páginas).
 *
 * El que no sale en la respuesta no ha tenido entrega nunca: se le pone 0, pero
 * SOLO si ha salido en el listado de esta misma sincronización (`synced_at` ≥
 * `inicio`). Uno que ya no lista Meta (archivado o borrado) se queda con lo
 * último que se supo: un 0 ahí sería mentira.
 */
export async function syncGastoTotal({ account, token, inicio = new Date() }) {
  const niveles = [
    { level: 'adset', tabla: 'meta_adsets', id: 'adset_id' },
    { level: 'ad', tabla: 'meta_ads', id: 'ad_id' },
  ];
  const hechos = {};
  for (const n of niveles) {
    const filas = await metaClient.fetchLifetimeInsights({ adAccountId: account.ad_account_id, accessToken: token, level: n.level });
    await query(
      `UPDATE ${n.tabla} t SET
         lifetime_spend = COALESCE(v.spend, 0),
         lifetime_impressions = COALESCE(v.impressions, 0),
         lifetime_clicks = COALESCE(v.clicks, 0),
         lifetime_synced_at = NOW()
       FROM (
         SELECT x.${n.id} AS id, g.spend, g.impressions, g.clicks, g.id IS NOT NULL AS en_meta, x.synced_at
           FROM ${n.tabla} x
           JOIN meta_campaigns mc ON mc.campaign_id = x.campaign_id
           LEFT JOIN unnest($3::text[], $4::numeric[], $5::bigint[], $6::bigint[]) AS g(id, spend, impressions, clicks)
                  ON g.id = x.${n.id}
          WHERE mc.project_id = $1 AND mc.ad_account_id = $2
       ) v
      WHERE t.${n.id} = v.id AND (v.en_meta OR v.synced_at >= $7)`,
      [
        account.project_id, account.ad_account_id,
        filas.map((f) => f.id), filas.map((f) => f.spend), filas.map((f) => f.impressions), filas.map((f) => f.clicks),
        inicio,
      ]
    );
    hechos[n.level] = filas.length;
  }
  return hechos;
}

/**
 * Asociación automática conjunto ↔ formación por la URL de destino (#362,
 * puerta 7). Para cada conjunto de la cuenta se juntan las URLs de TODOS sus
 * anuncios y se buscan en el enlace (`products.url_info`) de las formaciones
 * ACTIVAS de su campus (`formacionDelConjunto`):
 *
 *   · coincide una  → se asocia, con origen 'auto' (sin persona, notas 'auto');
 *   · ninguna/varias → no se asocia, y se quita la automática que hubiera.
 *
 * Lo de una persona manda siempre: si el conjunto tiene alguna asociación
 * manual, o alguien guardó sus formaciones a mano (`productos_manual_at`,
 * aunque fuera dejarlo vacío), no se toca. Y nunca se borra una manual: todos
 * los DELETE llevan `origen = 'auto'`.
 */
export async function autoAsociarConjuntos({ account }) {
  const { rows: conjuntos } = await query(
    `SELECT ma.adset_id, ma.project_id,
            (ma.productos_manual_at IS NOT NULL
              OR EXISTS (SELECT 1 FROM meta_adset_products x WHERE x.adset_id = ma.adset_id AND x.origen = 'manual')) AS manual,
            COALESCE((SELECT array_agg(DISTINCT u)
                        FROM meta_ads ad, unnest(COALESCE(ad.urls_destino, '{}'::text[])) AS u
                       WHERE ad.adset_id = ma.adset_id), '{}'::text[]) AS urls,
            COALESCE((SELECT array_agg(x.product_id ORDER BY x.product_id)
                        FROM meta_adset_products x
                       WHERE x.adset_id = ma.adset_id AND x.origen = 'auto'), '{}'::int[]) AS autos
       FROM meta_adsets ma
       JOIN meta_campaigns mc ON mc.campaign_id = ma.campaign_id
      WHERE mc.project_id = $1 AND mc.ad_account_id = $2`,
    [account.project_id, account.ad_account_id]
  );
  const { rows: productos } = await query(
    `SELECT id, url_info FROM products
      WHERE project_id = $1 AND active = true AND url_info IS NOT NULL AND btrim(url_info) <> ''`,
    [account.project_id]
  );
  const r = { asociados: 0, quitados: 0, ninguno: 0, varios: 0, manuales: 0 };
  for (const c of conjuntos) {
    if (c.manual) { r.manuales++; continue; }
    const { productId, motivo } = formacionDelConjunto(c.urls || [], productos);
    const autos = (c.autos || []).map(Number);
    if (!productId) r[motivo]++;
    // Fuera las automáticas que ya no valen (todas, si no hay formación).
    const sobran = autos.filter((id) => id !== productId);
    if (sobran.length) {
      await query(
        `DELETE FROM meta_adset_products WHERE adset_id = $1 AND origen = 'auto' AND product_id = ANY($2::int[])`,
        [c.adset_id, sobran]
      );
      r.quitados += sobran.length;
    }
    if (productId && !autos.includes(productId)) {
      await query(
        `INSERT INTO meta_adset_products (adset_id, product_id, project_id, asociado_por_user_id, notas, origen)
         VALUES ($1, $2, $3, NULL, 'auto', 'auto')
         ON CONFLICT (adset_id, product_id) DO NOTHING`,
        [c.adset_id, productId, c.project_id]
      );
      r.asociados++;
    }
  }
  return r;
}

// ────────────────────────────────────────────────────────────
// Lectura para UI

export async function listCampaignsForUI({ projectId, accountId = null, status = null, dateFrom = null, dateTo = null }) {
  const adAccountId = await resolveAdAccountId(accountId);
  const params = [projectId];
  const where = ['mc.project_id = $1'];
  if (adAccountId) { params.push(adAccountId); where.push(`mc.ad_account_id = $${params.length}`); }
  if (status) { params.push(status); where.push(`mc.status = $${params.length}`); }
  // Si hay rango de fechas, recalculamos métricas con SUM filtrado en la subquery.
  const useDaily = !!(dateFrom || dateTo);
  let dailyJoin = '';
  let metricCols = `mc.total_spend, mc.total_impressions, mc.total_reach, mc.total_clicks, mc.total_leads`;
  if (useDaily) {
    const dailyWhere = [`d.campaign_id = mc.campaign_id`];
    if (dateFrom) { params.push(dateFrom); dailyWhere.push(`d.date >= $${params.length}`); }
    if (dateTo) { params.push(dateTo); dailyWhere.push(`d.date <= $${params.length}`); }
    dailyJoin = `LEFT JOIN LATERAL (
      SELECT SUM(spend) AS spend, SUM(impressions) AS impressions, MAX(reach) AS reach,
             SUM(clicks) AS clicks, SUM(leads) AS leads
      FROM meta_campaigns_daily d WHERE ${dailyWhere.join(' AND ')}
    ) ds ON TRUE`;
    metricCols = `COALESCE(ds.spend, 0) AS total_spend, COALESCE(ds.impressions, 0) AS total_impressions,
                  COALESCE(ds.reach, 0) AS total_reach, COALESCE(ds.clicks, 0) AS total_clicks,
                  COALESCE(ds.leads, 0) AS total_leads`;
  }
  // Los leads que llegaron AL CRM por esa campaña, que no son los de Meta.
  //
  // Meta solo cuenta los de SU formulario: una campaña que lleva a la web le
  // reporta cero aunque entren veinte. Y el CRM los tiene: el webhook guarda el
  // identificador de campaña en `lead_utms.utm_campaign`.
  //
  // Va en un LATERAL y con DISTINCT a proposito: un lead puede tener varias
  // filas de UTM, y un JOIN a secas multiplicaria el gasto por cada una.
  const crmWhere = ['lu.utm_campaign = mc.campaign_id', 'l.deleted_at IS NULL'];
  if (dateFrom) { params.push(dateFrom); crmWhere.push(`l.created_at::date >= $${params.length}`); }
  if (dateTo) { params.push(dateTo); crmWhere.push(`l.created_at::date <= $${params.length}`); }
  const crmJoin = `LEFT JOIN LATERAL (
      SELECT count(DISTINCT l.id)::int AS leads_crm,
             count(DISTINCT l.id) FILTER (WHERE l.status = 'convertido')::int AS ventas_crm
        FROM lead_utms lu
        JOIN leads l ON l.id = lu.lead_id
       WHERE ${crmWhere.join(' AND ')}
    ) crm ON TRUE`;

  const { rows } = await query(
    `SELECT mc.campaign_id, mc.nombre, mc.objective, mc.status, mc.effective_status,
            mc.daily_budget, mc.lifetime_budget, mc.start_time, mc.stop_time,
            COALESCE(crm.leads_crm, 0) AS leads_crm, COALESCE(crm.ventas_crm, 0) AS ventas_crm,
            ${metricCols}
     FROM meta_campaigns mc ${dailyJoin} ${crmJoin}
     WHERE ${where.join(' AND ')}
     ORDER BY total_spend DESC NULLS LAST, mc.nombre`,
    params
  );
  return rows.map((r) => ({
    ...r,
    total_spend: Number(r.total_spend || 0),
    total_impressions: Number(r.total_impressions || 0),
    total_reach: Number(r.total_reach || 0),
    total_clicks: Number(r.total_clicks || 0),
    total_leads: Number(r.total_leads || 0),
    leads_crm: Number(r.leads_crm || 0),
    ventas_crm: Number(r.ventas_crm || 0),
    cpl: r.total_leads > 0 ? Number(r.total_spend) / Number(r.total_leads) : null,
    // El coste por lead que importa es el de los leads que de verdad entraron.
    cpl_crm: Number(r.leads_crm) > 0 ? Number(r.total_spend) / Number(r.leads_crm) : null,
    ctr: r.total_impressions > 0 ? (Number(r.total_clicks) / Number(r.total_impressions)) * 100 : null,
  }));
}

/**
 * AdSets de una campaña con métricas en rango (igual patrón que listCampaignsForUI).
 */
export async function listAdSetsForUI({ projectId, campaignId, dateFrom = null, dateTo = null }) {
  const params = [projectId, campaignId];
  const useDaily = !!(dateFrom || dateTo);
  let dailyJoin = '';
  let metricCols = `ma.total_spend, ma.total_impressions, ma.total_reach, ma.total_clicks, ma.total_leads`;
  if (useDaily) {
    const dw = [`d.adset_id = ma.adset_id`];
    if (dateFrom) { params.push(dateFrom); dw.push(`d.date >= $${params.length}`); }
    if (dateTo) { params.push(dateTo); dw.push(`d.date <= $${params.length}`); }
    dailyJoin = `LEFT JOIN LATERAL (
      SELECT SUM(spend) AS spend, SUM(impressions) AS impressions, MAX(reach) AS reach,
             SUM(clicks) AS clicks, SUM(leads) AS leads
      FROM meta_adsets_daily d WHERE ${dw.join(' AND ')}
    ) ds ON TRUE`;
    metricCols = `COALESCE(ds.spend,0) AS total_spend, COALESCE(ds.impressions,0) AS total_impressions,
                  COALESCE(ds.reach,0) AS total_reach, COALESCE(ds.clicks,0) AS total_clicks,
                  COALESCE(ds.leads,0) AS total_leads`;
  }
  const { rows } = await query(
    `SELECT ma.adset_id, ma.campaign_id, ma.nombre, ma.status, ma.effective_status,
            ma.optimization_goal, ma.billing_event, ma.daily_budget, ma.lifetime_budget,
            ma.start_time, ma.end_time, ${metricCols}
     FROM meta_adsets ma ${dailyJoin}
     WHERE ma.project_id = $1 AND ma.campaign_id = $2
     ORDER BY total_spend DESC NULLS LAST, ma.nombre`,
    params
  );
  return rows.map((r) => ({
    ...r,
    total_spend: Number(r.total_spend || 0),
    total_impressions: Number(r.total_impressions || 0),
    total_reach: Number(r.total_reach || 0),
    total_clicks: Number(r.total_clicks || 0),
    total_leads: Number(r.total_leads || 0),
    cpl: r.total_leads > 0 ? Number(r.total_spend) / Number(r.total_leads) : null,
    ctr: r.total_impressions > 0 ? (Number(r.total_clicks) / Number(r.total_impressions)) * 100 : null,
  }));
}

/**
 * Ads de un adset con métricas en rango.
 */
export async function listAdsForUI({ projectId, adsetId, dateFrom = null, dateTo = null }) {
  const params = [projectId, adsetId];
  const useDaily = !!(dateFrom || dateTo);
  let dailyJoin = '';
  let metricCols = `mad.total_spend, mad.total_impressions, mad.total_reach, mad.total_clicks, mad.total_leads`;
  if (useDaily) {
    const dw = [`d.ad_id = mad.ad_id`];
    if (dateFrom) { params.push(dateFrom); dw.push(`d.date >= $${params.length}`); }
    if (dateTo) { params.push(dateTo); dw.push(`d.date <= $${params.length}`); }
    dailyJoin = `LEFT JOIN LATERAL (
      SELECT SUM(spend) AS spend, SUM(impressions) AS impressions, MAX(reach) AS reach,
             SUM(clicks) AS clicks, SUM(leads) AS leads
      FROM meta_ads_daily d WHERE ${dw.join(' AND ')}
    ) ds ON TRUE`;
    metricCols = `COALESCE(ds.spend,0) AS total_spend, COALESCE(ds.impressions,0) AS total_impressions,
                  COALESCE(ds.reach,0) AS total_reach, COALESCE(ds.clicks,0) AS total_clicks,
                  COALESCE(ds.leads,0) AS total_leads`;
  }
  const { rows } = await query(
    `SELECT mad.ad_id, mad.adset_id, mad.campaign_id, mad.nombre, mad.status, mad.effective_status,
            mad.creative_id, mad.created_time, ${metricCols}
     FROM meta_ads mad ${dailyJoin}
     WHERE mad.project_id = $1 AND mad.adset_id = $2
     ORDER BY total_spend DESC NULLS LAST, mad.nombre`,
    params
  );
  return rows.map((r) => ({
    ...r,
    total_spend: Number(r.total_spend || 0),
    total_impressions: Number(r.total_impressions || 0),
    total_reach: Number(r.total_reach || 0),
    total_clicks: Number(r.total_clicks || 0),
    total_leads: Number(r.total_leads || 0),
    cpl: r.total_leads > 0 ? Number(r.total_spend) / Number(r.total_leads) : null,
    ctr: r.total_impressions > 0 ? (Number(r.total_clicks) / Number(r.total_impressions)) * 100 : null,
  }));
}

export async function getDashboard({ projectId, accountId = null, dateFrom = null, dateTo = null }) {
  const adAccountId = await resolveAdAccountId(accountId);
  const params = [projectId];
  const where = ['d.project_id = $1'];
  if (dateFrom) { params.push(dateFrom); where.push(`d.date >= $${params.length}`); }
  if (dateTo) { params.push(dateTo); where.push(`d.date <= $${params.length}`); }
  // Filtro por cuenta: cuando hay accountId, joineamos con meta_campaigns para
  // sacar las daily de campañas de esa cuenta concreta.
  let joinClause = '';
  if (adAccountId) {
    params.push(adAccountId);
    joinClause = `JOIN meta_campaigns mc ON mc.campaign_id = d.campaign_id AND mc.ad_account_id = $${params.length}`;
  }
  const { rows } = await query(
    `SELECT d.date,
            SUM(d.spend)::numeric AS spend,
            SUM(d.impressions)::bigint AS impressions,
            SUM(d.clicks)::bigint AS clicks,
            SUM(d.leads)::int AS leads
     FROM meta_campaigns_daily d
     ${joinClause}
     WHERE ${where.join(' AND ')}
     GROUP BY d.date ORDER BY d.date ASC`,
    params
  );
  const totalSpend = rows.reduce((s, r) => s + Number(r.spend || 0), 0);
  const totalImpr = rows.reduce((s, r) => s + Number(r.impressions || 0), 0);
  const totalClicks = rows.reduce((s, r) => s + Number(r.clicks || 0), 0);
  const totalLeads = rows.reduce((s, r) => s + Number(r.leads || 0), 0);
  return {
    daily: rows.map((r) => ({
      date: r.date, spend: Number(r.spend), impressions: Number(r.impressions),
      clicks: Number(r.clicks), leads: Number(r.leads),
    })),
    totals: {
      spend: totalSpend, impressions: totalImpr, clicks: totalClicks, leads: totalLeads,
      cpl: totalLeads > 0 ? totalSpend / totalLeads : null,
      ctr: totalImpr > 0 ? (totalClicks / totalImpr) * 100 : null,
    },
  };
}

export async function getCampaignDetail({ projectId, campaignId, dateFrom = null, dateTo = null }) {
  const { rows: camp } = await query(
    `SELECT campaign_id, project_id, nombre, objective, status, effective_status, daily_budget, lifetime_budget, start_time, stop_time
     FROM meta_campaigns WHERE campaign_id = $1 AND project_id = $2`,
    [campaignId, projectId]
  );
  if (!camp[0]) throw new AppError('Campaña no encontrada', 404, 'NOT_FOUND');
  const params = [campaignId];
  const where = ['campaign_id = $1'];
  if (dateFrom) { params.push(dateFrom); where.push(`date >= $${params.length}`); }
  if (dateTo) { params.push(dateTo); where.push(`date <= $${params.length}`); }
  const { rows: daily } = await query(
    `SELECT date, spend, impressions, reach, clicks, leads, ctr, cpc, cpm, cpl
     FROM meta_campaigns_daily WHERE ${where.join(' AND ')}
     ORDER BY date ASC`,
    params
  );
  return { ...camp[0], daily };
}

// ────────────────────────────────────────────────────────────
// Asociación campaña ↔ productos (ROI manual)

export async function listAssociations(projectId, campaignId = null) {
  const params = [projectId];
  const where = ['mcp.project_id = $1'];
  if (campaignId) { params.push(campaignId); where.push(`mcp.campaign_id = $${params.length}`); }
  const { rows } = await query(
    `SELECT mcp.id, mcp.campaign_id, mcp.product_id, mcp.notas, mcp.created_at,
            p.nombre AS product_nombre, p.precio AS product_precio,
            mc.nombre AS campaign_nombre
     FROM meta_campaign_products mcp
     LEFT JOIN products p ON p.id = mcp.product_id
     LEFT JOIN meta_campaigns mc ON mc.campaign_id = mcp.campaign_id
     WHERE ${where.join(' AND ')}
     ORDER BY mc.nombre, p.nombre`,
    params
  );
  return rows;
}

// ────────────────────────────────────────────────────────────
// Asociación AdSet ↔ productos (más granular que campaña-nivel).

export async function listAdSetAssociations(projectId, adsetId = null) {
  const params = [projectId];
  const where = ['mp.project_id = $1'];
  if (adsetId) { params.push(adsetId); where.push(`mp.adset_id = $${params.length}`); }
  const { rows } = await query(
    `SELECT mp.id, mp.adset_id, mp.product_id, mp.notas, mp.created_at,
            p.nombre AS product_nombre, p.precio AS product_precio,
            ma.nombre AS adset_nombre, ma.campaign_id
     FROM meta_adset_products mp
     LEFT JOIN products p ON p.id = mp.product_id
     LEFT JOIN meta_adsets ma ON ma.adset_id = mp.adset_id
     WHERE ${where.join(' AND ')}
     ORDER BY ma.nombre, p.nombre`,
    params
  );
  return rows;
}

export async function setAdSetAssociations({ projectId, adsetId, productIds, userId }) {
  await query(`DELETE FROM meta_adset_products WHERE adset_id = $1 AND project_id = $2`, [adsetId, projectId]);
  for (const pid of productIds || []) {
    await query(
      `INSERT INTO meta_adset_products (adset_id, product_id, project_id, asociado_por_user_id, origen)
       VALUES ($1, $2, $3, $4, 'manual') ON CONFLICT DO NOTHING`,
      [adsetId, pid, projectId, userId || null]
    );
  }
  // Lo ha decidido una persona (aunque sea dejarlo sin ninguna): la asociación
  // automática ya no toca este conjunto (#362).
  await query(`UPDATE meta_adsets SET productos_manual_at = NOW() WHERE adset_id = $1 AND project_id = $2`, [adsetId, projectId]);
  return { adset_id: adsetId, product_ids: productIds || [] };
}

export async function setAssociations({ projectId, campaignId, productIds, userId }) {
  // Reemplaza todas las asociaciones de esta campaña por la nueva lista (replace semantics).
  await query(`DELETE FROM meta_campaign_products WHERE campaign_id = $1 AND project_id = $2`, [campaignId, projectId]);
  for (const pid of productIds || []) {
    await query(
      `INSERT INTO meta_campaign_products (campaign_id, product_id, project_id, asociado_por_user_id)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [campaignId, pid, projectId, userId || null]
    );
  }
  return { campaign_id: campaignId, product_ids: productIds || [] };
}

/**
 * Vista por producto: cada producto del proyecto + campañas/adsets que lo promocionan
 * (con status), gasto agregado (no doble-cuenta porque agrupamos por producto al final),
 * leads Meta, ventas y ROI. Filtra a productos QUE TENGAN al menos una asociación.
 */
export async function getProductsView({ projectId, dateFrom = null, dateTo = null }) {
  const params = [projectId];
  const dailyW = ['d.project_id = $1'];
  const convW = ['c.project_id = $1'];
  if (dateFrom) {
    params.push(dateFrom);
    dailyW.push(`d.date >= $${params.length}`);
    convW.push(`c.fecha_conversion >= $${params.length}`);
  }
  if (dateTo) {
    params.push(dateTo);
    dailyW.push(`d.date <= $${params.length}`);
    convW.push(`c.fecha_conversion <= $${params.length}`);
  }
  // Productos asociados a través de campaña o adset. UNION para no perder ninguno.
  // El spend se atribuye sumando UNA SOLA vez por adset/campaña (DISTINCT en la subquery).
  const { rows } = await query(
    `WITH product_links AS (
       -- Asociaciones a nivel campaña: cada producto recibe SUM(spend de la campaña entera)
       SELECT mcp.product_id, 'campaign'::text AS scope, mcp.campaign_id AS link_id, mc.nombre AS link_name, mc.effective_status AS link_status
       FROM meta_campaign_products mcp
       JOIN meta_campaigns mc ON mc.campaign_id = mcp.campaign_id
       WHERE mcp.project_id = $1
       UNION ALL
       SELECT map.product_id, 'adset'::text, map.adset_id, ma.nombre, ma.effective_status
       FROM meta_adset_products map
       JOIN meta_adsets ma ON ma.adset_id = map.adset_id
       WHERE map.project_id = $1
     ),
     product_spend_camp AS (
       SELECT mcp.product_id,
              COALESCE(SUM(d.spend), 0)::numeric AS spend,
              COALESCE(SUM(d.leads), 0)::int AS leads
       FROM meta_campaign_products mcp
       LEFT JOIN meta_campaigns_daily d ON d.campaign_id = mcp.campaign_id AND ${dailyW.join(' AND ')}
       WHERE mcp.project_id = $1
       GROUP BY mcp.product_id
     ),
     product_spend_adset AS (
       SELECT map.product_id,
              COALESCE(SUM(d.spend), 0)::numeric AS spend,
              COALESCE(SUM(d.leads), 0)::int AS leads
       FROM meta_adset_products map
       LEFT JOIN meta_adsets_daily d ON d.adset_id = map.adset_id AND ${dailyW.join(' AND ').replace(/d\.project_id = \$1/, 'd.project_id = $1')}
       WHERE map.project_id = $1
       GROUP BY map.product_id
     ),
     product_revenue AS (
       SELECT c.producto_contratado_id AS product_id,
              COUNT(DISTINCT c.id)::int AS ventas,
              COALESCE(SUM(c.importe_total), 0)::numeric AS facturado,
              -- Lo cobrado sale de los apuntes, no de importe_pagado, que declara de más (#53).
              COALESCE(SUM((SELECT COALESCE(SUM(cp.importe), 0) FROM conversion_payments cp WHERE cp.conversion_id = c.id)), 0)::numeric AS cobrado
       FROM conversions c
       WHERE ${convW.join(' AND ')} AND c.producto_contratado_id IS NOT NULL
       GROUP BY c.producto_contratado_id
     ),
     product_links_agg AS (
       SELECT product_id,
              COUNT(*) FILTER (WHERE scope = 'campaign') AS n_campaigns,
              COUNT(*) FILTER (WHERE scope = 'adset') AS n_adsets,
              JSON_AGG(JSON_BUILD_OBJECT('scope', scope, 'id', link_id, 'name', link_name, 'status', link_status) ORDER BY scope, link_name) AS links
       FROM product_links GROUP BY product_id
     )
     SELECT pla.product_id,
            p.nombre AS producto_nombre,
            p.precio AS producto_precio,
            p.active AS producto_activo,
            pla.n_campaigns, pla.n_adsets, pla.links,
            COALESCE(psc.spend, 0) + COALESCE(psa.spend, 0) AS spend,
            COALESCE(psc.leads, 0) + COALESCE(psa.leads, 0) AS leads_meta,
            COALESCE(pr.ventas, 0) AS ventas,
            COALESCE(pr.facturado, 0) AS facturado,
            COALESCE(pr.cobrado, 0) AS cobrado
     FROM product_links_agg pla
     JOIN products p ON p.id = pla.product_id
     LEFT JOIN product_spend_camp psc ON psc.product_id = pla.product_id
     LEFT JOIN product_spend_adset psa ON psa.product_id = pla.product_id
     LEFT JOIN product_revenue pr ON pr.product_id = pla.product_id
     ORDER BY (COALESCE(psc.spend, 0) + COALESCE(psa.spend, 0)) DESC NULLS LAST, p.nombre`,
    params
  );
  return rows.map((r) => {
    const spend = Number(r.spend || 0);
    const facturado = Number(r.facturado || 0);
    return {
      product_id: r.product_id,
      producto_nombre: r.producto_nombre,
      producto_precio: r.producto_precio != null ? Number(r.producto_precio) : null,
      producto_activo: !!r.producto_activo,
      n_campaigns: Number(r.n_campaigns || 0),
      n_adsets: Number(r.n_adsets || 0),
      links: r.links || [],
      spend,
      leads_meta: Number(r.leads_meta || 0),
      ventas: Number(r.ventas || 0),
      facturado,
      cobrado: Number(r.cobrado || 0),
      ganancia: facturado - spend,
      roi_pct: spend > 0 ? Number((((facturado - spend) / spend) * 100).toFixed(2)) : null,
      cpl: r.leads_meta > 0 ? Number(spend / r.leads_meta) : null,
    };
  });
}

/**
 * Retorno por campaña: del gasto a la venta, no al lead (#53).
 *
 * LA CADENA. campaña de Meta → lead (`lead_utms.utm_campaign` = id de la
 * campaña; una sola fila de UTM por lead, así que un lead cuenta en UNA
 * campaña) → venta (`conversions.lead_id`) → lo COBRADO de verdad
 * (`conversion_payments`, nunca `conversions.importe_pagado`, que declara de
 * más). Antes esto cruzaba el gasto con TODAS las ventas de los productos
 * asociados a la campaña, vinieran de ella o no.
 *
 * LO QUE ES UNA VENTA aquí: la que ya tiene algún cobro apuntado y no es una
 * mensualidad. Es la misma regla de «Ventas» (getTopProducts), para que las
 * cifras cuadren con Finanzas.
 *
 * EL DESFASE entre el clic y el dinero. Una campaña de hace dos meses puede
 * estar cobrando ahora; mirar solo lo cobrado dentro del rango la deja en
 * pérdidas. Por eso hay DOS lecturas del mismo rango [dateFrom, dateTo]:
 *   · COHORTE: el gasto del rango frente a lo que han vendido y cobrado
 *     —hasta hoy— los leads captados EN el rango. Es la que responde «¿qué
 *     campaña nos ha traído más dinero este trimestre?» (`ventas`, `vendido`,
 *     `cobrado`, `retorno`, `roi_pct`).
 *   · CAJA: lo que ha entrado en el rango por los leads de la campaña, sean
 *     de cuando sean (`cobrado_en_periodo`, `retorno_en_periodo`). Dice qué
 *     campañas están cobrando AHORA.
 * Sin rango, las dos coinciden con el total de la vida de la campaña.
 *
 * `facturado` se queda por no romper a quien ya lo lee: es lo VENDIDO (el
 * importe de las ventas), como en «Ventas»; `ganancia` es el retorno.
 */
export async function getRoi({ projectId, dateFrom = null, dateTo = null }) {
  const { rows } = await query(
    `WITH camp_spend AS (
       SELECT mc.campaign_id, mc.nombre, mc.status, mc.effective_status,
              COALESCE(SUM(d.spend), 0)::numeric AS spend,
              COALESCE(SUM(d.leads), 0)::int AS leads_meta
       FROM meta_campaigns mc
       LEFT JOIN meta_campaigns_daily d ON d.campaign_id = mc.campaign_id
            AND ($2::date IS NULL OR d.date >= $2::date)
            AND ($3::date IS NULL OR d.date <= $3::date)
       WHERE mc.project_id = $1
       GROUP BY mc.campaign_id, mc.nombre, mc.status, mc.effective_status
     ),
     -- Cada lead del proyecto que llegó por una campaña de Meta, con su fecha.
     lead_campana AS (
       SELECT l.id AS lead_id, lu.utm_campaign AS campaign_id, l.created_at::date AS dia
       FROM lead_utms lu
       JOIN leads l ON l.id = lu.lead_id
       WHERE l.project_id = $1 AND l.deleted_at IS NULL
         AND lu.utm_campaign IN (SELECT campaign_id FROM meta_campaigns WHERE project_id = $1)
     ),
     -- Ventas de esos leads, con lo cobrado (todo, hasta hoy) de cada una.
     venta AS (
       SELECT lc.lead_id, lc.campaign_id, c.id AS conversion_id, c.importe_total,
              (SELECT COALESCE(SUM(cp.importe), 0) FROM conversion_payments cp WHERE cp.conversion_id = c.id) AS cobrado
       FROM lead_campana lc
       JOIN conversions c ON c.lead_id = lc.lead_id AND c.project_id = $1 AND NOT c.es_mensualidad
       WHERE EXISTS (SELECT 1 FROM conversion_payments cx WHERE cx.conversion_id = c.id)
     ),
     camp_cohorte AS (
       SELECT lc.campaign_id,
              COUNT(DISTINCT lc.lead_id)::int AS leads_crm,
              COUNT(v.conversion_id)::int AS ventas,
              COALESCE(SUM(v.importe_total), 0)::numeric AS vendido,
              COALESCE(SUM(v.cobrado), 0)::numeric AS cobrado
       FROM lead_campana lc
       LEFT JOIN venta v ON v.lead_id = lc.lead_id
       WHERE ($2::date IS NULL OR lc.dia >= $2::date) AND ($3::date IS NULL OR lc.dia <= $3::date)
       GROUP BY lc.campaign_id
     ),
     camp_caja AS (
       SELECT lc.campaign_id, COALESCE(SUM(cp.importe), 0)::numeric AS cobrado_periodo
       FROM lead_campana lc
       JOIN conversions c ON c.lead_id = lc.lead_id AND c.project_id = $1 AND NOT c.es_mensualidad
       JOIN conversion_payments cp ON cp.conversion_id = c.id
            AND ($2::date IS NULL OR cp.fecha >= $2::date)
            AND ($3::date IS NULL OR cp.fecha <= $3::date)
       GROUP BY lc.campaign_id
     ),
     camp_products AS (
       SELECT mcp.campaign_id, COUNT(*)::int AS n_productos,
              STRING_AGG(p.nombre, ', ' ORDER BY p.nombre) AS productos_nombres
       FROM meta_campaign_products mcp
       LEFT JOIN products p ON p.id = mcp.product_id
       WHERE mcp.project_id = $1
       GROUP BY mcp.campaign_id
     )
     SELECT cs.campaign_id, cs.nombre, cs.status, cs.effective_status,
            cs.spend, cs.leads_meta,
            COALESCE(cc.leads_crm, 0) AS leads_crm,
            COALESCE(cc.ventas, 0) AS ventas,
            COALESCE(cc.vendido, 0)::numeric AS vendido,
            COALESCE(cc.cobrado, 0)::numeric AS cobrado,
            COALESCE(cj.cobrado_periodo, 0)::numeric AS cobrado_periodo,
            COALESCE(cp.n_productos, 0) AS n_productos,
            cp.productos_nombres
     FROM camp_spend cs
     LEFT JOIN camp_cohorte cc ON cc.campaign_id = cs.campaign_id
     LEFT JOIN camp_caja cj ON cj.campaign_id = cs.campaign_id
     LEFT JOIN camp_products cp ON cp.campaign_id = cs.campaign_id
     WHERE cs.spend > 0 OR COALESCE(cc.leads_crm, 0) > 0 OR COALESCE(cj.cobrado_periodo, 0) > 0
     ORDER BY cs.spend DESC, cs.nombre`,
    [projectId, dateFrom, dateTo]
  );
  return rows.map((r) => {
    const spend = Number(r.spend || 0);
    const vendido = Number(r.vendido || 0);
    const cobrado = Number(r.cobrado || 0);
    const cobradoPeriodo = Number(r.cobrado_periodo || 0);
    const ventas = Number(r.ventas || 0);
    const leadsCrm = Number(r.leads_crm || 0);
    const pct = (dinero) => (spend > 0 ? Number((((dinero - spend) / spend) * 100).toFixed(2)) : null);
    return {
      campaign_id: r.campaign_id,
      nombre: r.nombre,
      status: r.status,
      effective_status: r.effective_status,
      spend,
      leads_meta: Number(r.leads_meta || 0),
      leads_crm: leadsCrm,
      ventas,
      vendido,
      facturado: vendido,
      cobrado,
      cobrado_en_periodo: cobradoPeriodo,
      coste_por_lead: leadsCrm > 0 ? Number((spend / leadsCrm).toFixed(2)) : null,
      coste_por_venta: ventas > 0 ? Number((spend / ventas).toFixed(2)) : null,
      retorno: Number((cobrado - spend).toFixed(2)),
      retorno_en_periodo: Number((cobradoPeriodo - spend).toFixed(2)),
      ganancia: Number((cobrado - spend).toFixed(2)),
      roi_pct: pct(cobrado),
      roi_en_periodo_pct: pct(cobradoPeriodo),
      n_productos_asociados: Number(r.n_productos || 0),
      productos_nombres: r.productos_nombres,
    };
  });
}
