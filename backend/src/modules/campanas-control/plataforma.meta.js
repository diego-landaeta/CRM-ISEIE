import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { unpackToken } from '../meta-ads/meta-ads.service.js';

/**
 * El estado de una campaña de Meta. Aparte de meta-ads.client.js, que es «solo
 * lectura»: esto es lo único del CRM que escribe en Meta Ads, y solo el estado.
 * Sin reintentos largos: hay una persona esperando la respuesta.
 */
export const nombre = 'Meta Ads';
const API = 'https://graph.facebook.com/v19.0';
const PLAZO_MS = 15_000;
const A_META = { activa: 'ACTIVE', pausada: 'PAUSED' };
const DE_META = { ACTIVE: 'activa', PAUSED: 'pausada' };

export async function campana(projectId, campaignId) {
  const { rows } = await query(
    `SELECT c.campaign_id, c.nombre, c.project_id, c.ad_account_id, a.id AS cuenta_id, a.access_token_enc
       FROM meta_campaigns c
       JOIN meta_ad_accounts a ON a.project_id = c.project_id AND a.ad_account_id = c.ad_account_id
      WHERE c.project_id = $1 AND c.campaign_id = $2`,
    [projectId, campaignId]
  );
  return rows[0] || null;
}

export async function abrir(c) {
  return { token: unpackToken(c.access_token_enc) };
}

/** Un fallo de Meta, dicho para quien lo lee. Nunca lleva el token. */
export function falloDeMeta(e = {}) {
  if ([10, 200, 294].includes(e.code)) {
    return new AppError('El token de esta cuenta solo deja leer. En Meta, el usuario del sistema tiene que tener el permiso «ads_management» y poder gestionar la cuenta; después, pon aquí el token nuevo.', 409, 'META_SIN_PERMISO');
  }
  if (e.code === 190) return new AppError('El token de Meta ha caducado o se ha retirado. Pon uno nuevo en Configuración.', 409, 'META_TOKEN');
  return new AppError(`Meta no lo ha aceptado: ${e.error_user_msg || e.message || 'sin detalle'}`, 502, 'META_API');
}

async function pedir({ token }, ruta, { method = 'GET', body } = {}) {
  let datos;
  try {
    const res = await fetch(`${API}${ruta}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(PLAZO_MS),
    });
    datos = await res.json();
  } catch {
    throw new AppError('Meta no ha contestado a tiempo.', 504, 'META_SIN_RESPUESTA');
  }
  if (datos?.error) throw falloDeMeta(datos.error);
  return datos;
}

export async function leer(conexion, c) {
  const d = await pedir(conexion, `/${c.campaign_id}?fields=id,status,account_id`);
  // La campaña tiene que ser de la cuenta de ese campus, no solo parecerlo aquí.
  if (d.account_id && `act_${d.account_id}` !== c.ad_account_id) {
    throw new AppError('Esa campaña ya no es de la cuenta de este campus. Sincroniza y vuelve a mirar.', 409, 'CAMPANA_DE_OTRA_CUENTA');
  }
  return DE_META[d.status] || 'otra';
}

export async function poner(conexion, c, estado) {
  await pedir(conexion, `/${c.campaign_id}`, { method: 'POST', body: { status: A_META[estado] } });
}

/** `effective_status` depende también de la cuenta: el de verdad llega al sincronizar. */
export async function apuntar(c, estado) {
  await query('UPDATE meta_campaigns SET status = $3, effective_status = $3 WHERE project_id = $1 AND campaign_id = $2',
    [c.project_id, c.campaign_id, A_META[estado]]);
}
