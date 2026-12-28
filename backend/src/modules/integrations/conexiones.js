import { query } from '../../shared/config/db.js';
import { listaDelAmbito, campusDeTodos } from '../../shared/utils/ambito.js';
import * as soloEnPruebas from '../../shared/config/soloEnPruebas.js';
import { paypalActivo } from '../cobros-externos/interruptores.js';
import { FALLOS_PARA_AVISAR } from '../moodle/moodle.tokenRechazado.js';

/**
 * PANEL DE CONEXIONES (Diego, 04/12/2026: «el panel de conexiones e integraciones
 * no es nada amigable»). `GET /api/integrations/conexiones`: en una sola llamada,
 * el estado de TODAS las conexiones de cada campus de quien mira, también las que
 * no viven en `project_integrations` (Google Analytics, Search Console y Google
 * Ads están en `api_credentials`), lo que este servidor tiene apagado y las de todo
 * el CRM (Monitask). Solo estados: nunca una clave.
 *
 * El mismo fichero en los dos CRM: lo que uno no trae (Google Ads, el Stripe
 * prestado de otro campus, los proyectos IA) se carga solo si existe.
 */

/** De `api_credentials.service` a la clave del panel. */
export const DE_GOOGLE = { google_analytics: 'ga4', gsc: 'gsc', google_ads: 'google_ads' };

/** `last_test_result` de `api_credentials` ('ok' o el error) a lo de `project_integrations`. */
export function resultadoComoEstado(r) {
  if (r == null) return null;
  return r === 'ok' ? 'success' : 'error';
}

/** Los campus de la lista, activos, con lo guardado en `project_integrations`. */
export async function campusConSusConexiones(projectIds) {
  if (!projectIds?.length) return [];
  const { rows } = await query(
    `SELECT p.id, p.nombre, p.type,
            COALESCE(json_agg(json_build_object(
              'provider', i.provider,
              'has_secret', i.encrypted_value IS NOT NULL,
              'last_test_status', i.last_test_status,
              'last_test_at', i.last_test_at,
              'token_fallos', COALESCE((i.config_public->'token_rechazado'->>'fallos')::int, 0)
            ) ORDER BY i.provider) FILTER (WHERE i.id IS NOT NULL), '[]') AS integraciones
       FROM projects p
       LEFT JOIN project_integrations i ON i.project_id = p.id
      WHERE p.id = ANY($1::int[]) AND p.active
      GROUP BY p.id
      ORDER BY p.nombre`,
    [projectIds],
  );
  return rows;
}

/**
 * Las conexiones de Google de esos campus, como si fueran de `project_integrations`.
 * La misma fila que lee cada tarjeta: activa, de producción y la última guardada.
 */
export async function conexionesDeGoogle(projectIds) {
  if (!projectIds?.length) return [];
  try {
    const { rows } = await query(
      `SELECT DISTINCT ON (ac.project_id, ac.service)
              ac.project_id, ac.service::text AS service, ac.last_tested_at, ac.last_test_result
         FROM api_credentials ac
        WHERE ac.project_id = ANY($1::int[]) AND ac.active = true
          AND ac.service::text IN ('google_analytics', 'gsc', 'google_ads')
          AND COALESCE(ac.metadata->>'entorno', 'produccion') = 'produccion'
        ORDER BY ac.project_id, ac.service, ac.updated_at DESC NULLS LAST`,
      [projectIds],
    );
    return rows.map((r) => ({
      project_id: Number(r.project_id),
      provider: DE_GOOGLE[r.service],
      has_secret: true,
      last_test_status: resultadoComoEstado(r.last_test_result),
      last_test_at: r.last_tested_at || null,
    }));
  } catch (err) {
    if (err?.code === '42P01') return []; // sin la tabla en este entorno
    throw err;
  }
}

/**
 * Un campus cuyo Moodle rechaza el token (lo apuntan las tareas en `config_public.token_rechazado`)
 * no está «Conectado» aunque su última prueba a mano diera bien: sale «Con error», como en su
 * tarjeta y en la campana, con el mismo umbral de fallos. Quita `token_fallos`, que solo sirve para esto.
 */
export function conTokenRechazado(campus, fallosParaAvisar = FALLOS_PARA_AVISAR) {
  return (campus || []).map((c) => ({
    ...c,
    integraciones: (c.integraciones || []).map(({ token_fallos: fallos, ...i }) => (
      i.provider === 'moodle' && Number(fallos) >= fallosParaAvisar ? { ...i, last_test_status: 'error' } : i)),
  }));
}

/** Junta en cada campus sus conexiones de Google. */
export function conGoogle(campus, google) {
  const porCampus = new Map();
  for (const g of google) {
    const { project_id: pid, ...resto } = g;
    if (!porCampus.has(pid)) porCampus.set(pid, []);
    porCampus.get(pid).push(resto);
  }
  return (campus || []).map((c) => ({
    ...c,
    integraciones: [...(c.integraciones || []), ...(porCampus.get(Number(c.id)) || [])],
  }));
}

/** El Stripe prestado de otro campus (322), si este CRM lo trae: su Stripe sale conectado. */
async function conStripePrestado(campus) {
  try {
    const { conStripePrestado: f } = await import('./integrations.controller.js');
    return typeof f === 'function' ? await f(campus) : campus;
  } catch {
    return campus;
  }
}

/** ¿Este CRM trae Google Ads? En ISEIE aún no (CRM-ISEIE#172): sin el módulo, no sale. */
async function hayGoogleAds() {
  try { await import('../google-ads/index.js'); return true; } catch { return false; }
}

/** Monitask (#236) es de todo el CRM: si este servidor lo tiene encendido y si está conectado. */
async function estadoDeMonitask(env) {
  try {
    const { monitaskActivo } = await import('../monitask/interruptor.js');
    if (!monitaskActivo(env)) return { activo: false, conectada: false };
    const m = await import('../monitask/monitask.model.js');
    const c = await m.conexion();
    return { activo: true, conectada: !!(c?.refresh_cifrado || c?.access_cifrado) };
  } catch {
    return null; // este CRM no lo trae
  }
}

export async function panel(req, res, next) {
  try {
    const env = process.env;
    const lista = (await listaDelAmbito(req)) || await campusDeTodos(req);
    const campus = await conStripePrestado(conTokenRechazado(await campusConSusConexiones(lista)));
    const google = await conexionesDeGoogle(campus.map((c) => Number(c.id)));
    res.json({
      success: true,
      data: {
        campus: conGoogle(campus, google),
        // Lo que este servidor tiene apagado: el panel lo dice en vez de «Falta conectar».
        disponibles: {
          stripe_links: soloEnPruebas.linksPagoActivos(env),
          paypal: paypalActivo(env),
          supabase: typeof soloEnPruebas.proyectosIAActivos === 'function' ? soloEnPruebas.proyectosIAActivos(env) : false,
          google_ads: await hayGoogleAds(),
          zadarma: typeof soloEnPruebas.zadarmaActiva === 'function' ? soloEnPruebas.zadarmaActiva(env) : true,
        },
        globales: { monitask: await estadoDeMonitask(env) },
      },
    });
  } catch (err) { next(err); }
}
