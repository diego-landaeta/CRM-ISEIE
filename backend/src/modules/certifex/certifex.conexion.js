import { query } from '../../shared/config/db.js';
import { decrypt } from '../../shared/utils/crypto.js';
import { logger } from '../../shared/utils/logger.js';

/**
 * LA CONEXIÓN CON CERTIFEX PUESTA EN LA PANTALLA (CRM#1206).
 *
 * Integraciones › Certifex, de todo el CRM. La clave del CRM y el secreto de
 * los avisos van cifrados en `api_credentials` (servicio `certifex`, sin
 * campus); las dos direcciones, en su `metadata`. Lo de la pantalla manda; el
 * `.env` (CERTIFEX_API_URL, CERTIFEX_CRM_CLAVE, CERTIFEX_PUBLICO_URL,
 * CERTIFEX_WEBHOOK_SECRETO) queda de reserva mientras convivan.
 *
 * Vive en memoria (se lee al arrancar, cada minuto y al guardar), como los
 * módulos de la pantalla (`modulosPantalla.js`): quien pregunta (`config()`,
 * `secretoValido()`) lo hace sin `await`. Así un cambio vale sin reiniciar.
 *
 * Nada de aquí sale de este servidor: la pantalla recibe el estado
 * (certifex.pantalla.js), nunca la clave ni el secreto.
 */

export const SERVICIO_CERTIFEX = 'certifex';

const sinBarra = (s) => String(s || '').trim().replace(/\/+$/, '');

/** Lo guardado: { url, publicoUrl, clave, secreto }, o null si no hay nada. */
let enPantalla = null;

export function conexionEnPantalla() {
  return enPantalla;
}

/** El JSON cifrado → { clave, secreto } (vacíos si no están). */
export function leerValor(texto) {
  try {
    const o = JSON.parse(String(texto || ''));
    return {
      clave: String(o?.clave || '').trim(),
      secreto: String(o?.webhook_secreto || '').trim(),
    };
  } catch {
    return { clave: '', secreto: '' };
  }
}

/** Para las pruebas y para `refrescarConexion`. */
export function ponerConexion(c) {
  if (!c) { enPantalla = null; return; }
  enPantalla = {
    url: sinBarra(c.url),
    publicoUrl: sinBarra(c.publicoUrl),
    clave: String(c.clave || '').trim(),
    secreto: String(c.secreto || '').trim(),
  };
}

/** La fila de `api_credentials` (sin descifrar), o null. `faltaMigracion` si el enum no tiene `certifex`. */
export async function filaDeLaConexion() {
  try {
    const { rows } = await query(
      `SELECT ac.id, ac.encrypted_value, ac.iv, ac.auth_tag, ac.metadata, ac.created_at, ac.updated_at,
              ac.last_tested_at, ac.last_test_result, u.nombre AS puesta_por
         FROM api_credentials ac
         LEFT JOIN users u ON u.id = (ac.metadata->>'updated_by')::int
        WHERE ac.service = $1 AND ac.project_id IS NULL AND ac.active = true
          AND COALESCE(ac.metadata->>'entorno', 'produccion') = 'produccion'
        ORDER BY ac.updated_at DESC NULLS LAST
        LIMIT 1`,
      [SERVICIO_CERTIFEX]
    );
    return { fila: rows[0] || null, faltaMigracion: false };
  } catch (err) {
    // 22P02: el enum aún no tiene `certifex` (migración 381 sin aplicar).
    if (err?.code === '22P02' || err?.code === '42P01') return { fila: null, faltaMigracion: true };
    throw err;
  }
}

/** Lee lo guardado y lo deja en memoria. Sin la migración, nada: manda el `.env`. */
export async function refrescarConexion() {
  try {
    const { fila } = await filaDeLaConexion();
    if (!fila) { ponerConexion(null); return false; }
    let valor = { clave: '', secreto: '' };
    try {
      valor = leerValor(decrypt(fila.encrypted_value, fila.iv, fila.auth_tag));
    } catch (err) {
      logger.error({ err: err.message }, 'Certifex: la conexión guardada no se puede descifrar');
    }
    ponerConexion({
      url: fila.metadata?.api_url,
      publicoUrl: fila.metadata?.publico_url,
      clave: valor.clave,
      secreto: valor.secreto,
    });
    return true;
  } catch (err) {
    logger.warn({ err: err.message }, 'Certifex: no se pudo leer la conexión de la pantalla');
    return false;
  }
}

let reloj = null;

/** Al arrancar: se lee ya y luego cada minuto (por si hay más de un proceso). */
export async function iniciarConexion({ cadaMs = 60_000 } = {}) {
  await refrescarConexion();
  if (reloj) clearInterval(reloj);
  reloj = setInterval(refrescarConexion, cadaMs);
  reloj.unref?.();
}

// ── De dónde sale cada cosa ────────────────────────────────────────────────

/**
 * La dirección y la clave con las que se habla con Certifex: las de la
 * pantalla si están las dos; si no, las del `.env`. → { url, clave, origen } o null.
 */
export function conexionEnUso(env = process.env) {
  const p = enPantalla;
  if (p?.url && p?.clave) return { url: p.url, clave: p.clave, publicoUrl: p.publicoUrl || '', origen: 'pantalla' };
  const url = sinBarra(env.CERTIFEX_API_URL);
  const clave = String(env.CERTIFEX_CRM_CLAVE || '').trim();
  if (url && clave) return { url, clave, publicoUrl: sinBarra(env.CERTIFEX_PUBLICO_URL), origen: 'servidor' };
  return null;
}

/** El secreto de los avisos: el de la pantalla si hay; si no, CERTIFEX_WEBHOOK_SECRETO. → { secreto, origen } */
export function secretoEnUso(env = process.env) {
  if (enPantalla?.secreto) return { secreto: enPantalla.secreto, origen: 'pantalla' };
  const s = String(env.CERTIFEX_WEBHOOK_SECRETO || '').trim();
  return s ? { secreto: s, origen: 'servidor' } : { secreto: '', origen: null };
}

// ── El último aviso que entró ──────────────────────────────────────────────

/**
 * Apunta que acaba de entrar un aviso de Certifex con el secreto bueno. Nunca
 * lanza ni hace esperar al aviso: si falla (sin la migración), se sigue.
 */
export function apuntarAviso(tipo) {
  query(
    `INSERT INTO certifex_avisos (id, ultimo_aviso_at, ultimo_aviso_tipo, updated_at)
     VALUES (1, NOW(), $1, NOW())
     ON CONFLICT (id) DO UPDATE SET ultimo_aviso_at = NOW(), ultimo_aviso_tipo = $1, updated_at = NOW()`,
    [String(tipo || '').slice(0, 40)]
  ).catch((err) => {
    if (err?.code !== '42P01') logger.warn({ err: err.message }, 'Certifex: no se pudo apuntar el último aviso');
  });
}

/** { at, tipo } del último aviso, o null. */
export async function ultimoAviso() {
  try {
    const { rows } = await query('SELECT ultimo_aviso_at, ultimo_aviso_tipo FROM certifex_avisos WHERE id = 1');
    return rows[0]?.ultimo_aviso_at ? { at: rows[0].ultimo_aviso_at, tipo: rows[0].ultimo_aviso_tipo } : null;
  } catch {
    return null;
  }
}
