import { getDecryptedValue, list as listCredenciales } from './credentials.model.js';
import { logger } from '../../shared/utils/logger.js';

/**
 * LA CLAVE DE IA (Claude), en un solo sitio (CRM#893).
 *
 * Hasta el 19/11 había cuatro copias de esto (chat, informes, «Preguntar» y la
 * lectura semanal) y las cuatro buscaban la credencial como `anthropic`. Pero la
 * pantalla la guarda como `claude`, y `anthropic` ni siquiera existe en el enum
 * `api_service` de la base (migración 001): la consulta fallaba, el `catch` se
 * lo tragaba y solo funcionaba ANTHROPIC_API_KEY del servidor. Lo que se pegaba
 * en «APIs globales» no lo usaba nadie, y nadie se enteraba.
 *
 * El orden: la del campus, la global de la web y, por último, la del servidor.
 * Devuelve también DE DÓNDE sale, para que la pantalla diga cuál se está usando
 * (sin enseñarla).
 */

/** El tipo con el que la guarda la pantalla (y el único que admite la base). */
export const SERVICIO_IA = 'claude';

/**
 * Para los avisos: dónde se pone, en vez de nombrar la variable del servidor.
 * En ISEIE no hay «Claves y variables» (la de un campus, en MultiCRM): solo la
 * global de «APIs globales».
 */
export const DONDE_SE_CONFIGURA = 'Configuración › APIs globales';

export const ORIGENES = {
  campus: 'la del campus',
  global: 'la global de la web',
  servidor: 'la del servidor (ANTHROPIC_API_KEY)',
};

async function leerGuardada(projectId, leer, marcar) {
  try {
    // Solo la de producción: la de «pruebas» es para la paridad (#80), no se usa.
    return (await leer(SERVICIO_IA, projectId, { marcar, soloProduccion: true })) || null;
  } catch (err) {
    // Ya no se calla: una clave que no se puede leer es algo que hay que ver.
    logger.warn({ err: err.message, projectId }, 'Clave de IA: no se pudo leer la guardada');
    return null;
  }
}

/**
 * `{ clave, origen }`, con `origen` = 'campus' | 'global' | 'servidor', o
 * `{ clave: null, origen: null }` si no hay ninguna. Sin campus, se empieza por
 * la global.
 *
 * `soloMirar: true` para quien solo quiere saber cuál hay (estado, pantallas):
 * no sella el «último uso» de la credencial, que es lo que en «Claves» delata la
 * que ya no usa nadie. `leer` y `env` solo los cambian las pruebas.
 */
export async function claveDeIA(projectId = null, { leer = getDecryptedValue, env = process.env, soloMirar = false } = {}) {
  const marcar = !soloMirar;
  if (projectId) {
    const delCampus = await leerGuardada(projectId, leer, marcar);
    if (delCampus) return { clave: delCampus, origen: 'campus' };
  }
  const global = await leerGuardada(null, leer, marcar);
  if (global) return { clave: global, origen: 'global' };
  if (env.ANTHROPIC_API_KEY) return { clave: env.ANTHROPIC_API_KEY, origen: 'servidor' };
  return { clave: null, origen: null };
}

/** Solo la clave (o null), para quien no necesita saber de dónde sale. */
export async function soloLaClave(projectId = null, opciones) {
  return (await claveDeIA(projectId, opciones)).clave;
}

/**
 * «Probar» de verdad una clave de Claude (CRM#893). Antes «Probar» decía «ok» a
 * cualquier cosa que se pegara: ni la descifraba. Pide la lista de modelos, que
 * comprueba la clave sin gastar tokens.
 *
 * Devuelve `{ result: 'ok' | 'failed', message }`. `fetch` solo lo cambian las
 * pruebas.
 */
export async function probarClaveDeIA(clave, { fetch: pedir = fetch } = {}) {
  let res;
  try {
    res = await pedir('https://api.anthropic.com/v1/models?limit=1', {
      headers: { 'x-api-key': clave, 'anthropic-version': '2023-06-01' },
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    return { result: 'failed', message: `No se pudo hablar con Anthropic: ${err.message}` };
  }
  if (res.ok) return { result: 'ok', message: 'Anthropic acepta la clave.' };
  if (res.status === 401) return { result: 'failed', message: 'Anthropic rechaza la clave: no es válida o está revocada.' };
  if (res.status === 403) return { result: 'failed', message: 'Anthropic acepta la clave, pero no le deja usar la API.' };
  return { result: 'failed', message: `Anthropic contestó ${res.status}: inténtalo de nuevo en un rato.` };
}

/**
 * LOS AJUSTES DE LA IA (gemela de CRM#1211 / #843): tope de gasto, preguntas
 * por minuto, análisis semanal, modelo y tope de mensajes del chat. Antes los
 * cinco solo existían en el `.env` del servidor; ahora manda lo guardado
 * desde la pantalla, y si no hay nada guardado, el `.env` de siempre.
 *
 * Viven en `metadata.ajustes` de la MISMA fila de la clave global de Claude
 * (`service='claude', project_id=null`): no son un secreto, pero viajan junto
 * al secreto al que ajustan, y así no hace falta ni tabla ni migración nueva.
 * Se leen frescos en cada llamada, igual que la propia clave — ningún ajuste
 * se cachea.
 */
export async function ajustesDeIAConDb({ listar = listCredenciales, env = process.env } = {}) {
  let fila = null;
  try {
    const filas = await listar({ projectId: null, service: SERVICIO_IA });
    fila = filas[0] || null;
  } catch (err) {
    logger.warn({ err: err.message }, 'Ajustes de IA: no se pudo leer la fila guardada');
  }
  const a = fila?.metadata?.ajustes || {};

  // `Number('')` da 0, no NaN: una variable puesta pero vacía en el .env
  // (`IA_TOPE_MENSUAL_USD=` sin nada detrás) se colaba como "0" en vez de
  // caer al valor de serie — encontrado en local el 2026-12-04.
  const numEnv = (v) => (v === undefined || v === '' ? NaN : Number(v));
  const topeEnv = numEnv(env.IA_TOPE_MENSUAL_USD);
  const preguntasEnv = numEnv(env.IA_PREGUNTAS_POR_MINUTO);
  const chatEnv = numEnv(env.CHAT_MAX_MESSAGES_PER_HOUR);

  return {
    tope_mensual_usd: a.tope_mensual_usd ?? (Number.isFinite(topeEnv) ? topeEnv : 20),
    preguntas_por_minuto: a.preguntas_por_minuto ?? (Number.isFinite(preguntasEnv) ? preguntasEnv : 8),
    analisis_semanal: a.analisis_semanal ?? (env.IA_ANALISIS_SEMANAL === '1'),
    modelo: a.modelo || env.CLAUDE_MODEL || 'claude-sonnet-4-5',
    chat_max_mensajes_hora: a.chat_max_mensajes_hora ?? (Number.isFinite(chatEnv) ? chatEnv : 20),
  };
}

