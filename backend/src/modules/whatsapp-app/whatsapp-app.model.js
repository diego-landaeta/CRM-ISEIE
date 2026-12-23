import crypto from 'node:crypto';
import { query } from '../../shared/config/db.js';

/**
 * La app de escritorio de WhatsApp (CRM#1572): su clave y su estado.
 *
 * La clave se guarda como sha256 (`token_hash`): quien lea la base no puede
 * entrar con ella. Se enseña UNA vez, al generarla; si se pierde, se genera
 * otra y la anterior deja de valer (una viva por persona, migración 399 en ISEIE).
 */

export const PREFIJO_CLAVE = 'wap_';

export const huella = (clave) => crypto.createHash('sha256').update(String(clave)).digest('hex');

/** Que tenga forma de clave de la app, antes de ir a la base. */
export const pareceClave = (clave) => typeof clave === 'string' && /^wap_[A-Za-z0-9_-]{40,60}$/.test(clave);

/**
 * Genera la clave de una persona. Revoca la que tuviera: la app que la usaba
 * deja de entrar en ese mismo momento. Devuelve la clave en claro (solo aquí).
 */
export async function crearClave(userId, creadaPor) {
  const clave = `${PREFIJO_CLAVE}${crypto.randomBytes(32).toString('base64url')}`;
  await query('UPDATE wa_app_claves SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
  const { rows: [c] } = await query(
    `INSERT INTO wa_app_claves (user_id, token_hash, prefijo, creada_por)
     VALUES ($1, $2, $3, $4) RETURNING id, prefijo, created_at`,
    [userId, huella(clave), clave.slice(0, 10), creadaPor || null]
  );
  return { clave, ...c };
}

export async function revocarClave(userId) {
  const { rowCount } = await query(
    'UPDATE wa_app_claves SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
  await query('UPDATE wa_app_estado SET vinculada = FALSE, updated_at = NOW() WHERE user_id = $1', [userId]);
  return rowCount > 0;
}

/** De quién es una clave viva, con lo que hace falta para mirar sus permisos. */
export async function duenoDeLaClave(clave) {
  if (!pareceClave(clave)) return null;
  const { rows: [r] } = await query(
    `SELECT k.id AS clave_id, u.id, u.nombre, u.email, u.role, u.active, u.gestor_colaboraciones
       FROM wa_app_claves k
       JOIN users u ON u.id = k.user_id
      WHERE k.token_hash = $1 AND k.revoked_at IS NULL`,
    [huella(clave)]
  );
  return r || null;
}

export const marcarUso = (claveId) =>
  query('UPDATE wa_app_claves SET last_used_at = NOW() WHERE id = $1', [claveId]);

/** El estado de la app de una persona, con su clave (sin el valor). */
export async function estadoDe(userId) {
  const { rows: [r] } = await query(
    `SELECT u.id AS user_id, u.nombre,
            k.prefijo, k.created_at AS clave_creada_at, k.last_used_at,
            e.version, e.equipo, COALESCE(e.vinculada, FALSE) AS vinculada, e.numero,
            e.ultimo_latido_at, e.ultimo_envio_at, e.ultimo_envio_mensajes,
            e.ultimo_envio_archivos, e.ultimo_error
       FROM users u
       LEFT JOIN wa_app_claves k ON k.user_id = u.id AND k.revoked_at IS NULL
       LEFT JOIN wa_app_estado e ON e.user_id = u.id
      WHERE u.id = $1`,
    [userId]
  );
  return r || null;
}

/** El de todas las personas que tienen o han tenido la app, para quien supervisa. */
export async function estados(userIds = null) {
  const { rows } = await query(
    `SELECT u.id AS user_id, u.nombre,
            k.prefijo, k.created_at AS clave_creada_at, k.last_used_at,
            e.version, e.equipo, COALESCE(e.vinculada, FALSE) AS vinculada, e.numero,
            e.ultimo_latido_at, e.ultimo_envio_at, e.ultimo_envio_mensajes,
            e.ultimo_envio_archivos, e.ultimo_error
       FROM users u
       LEFT JOIN wa_app_claves k ON k.user_id = u.id AND k.revoked_at IS NULL
       LEFT JOIN wa_app_estado e ON e.user_id = u.id
      WHERE (k.id IS NOT NULL OR e.user_id IS NOT NULL)
        AND u.active IS NOT FALSE
        AND ($1::int[] IS NULL OR u.id = ANY($1::int[]))
      ORDER BY u.nombre`,
    [userIds]
  );
  return rows;
}

/** Lo que cuenta la app cada vez que da señales de vida. */
export async function apuntarLatido(userId, { version, equipo, vinculada, numero, error }) {
  await query(
    `INSERT INTO wa_app_estado (user_id, version, equipo, vinculada, numero, ultimo_latido_at, ultimo_error, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW(), $6, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       version = EXCLUDED.version, equipo = EXCLUDED.equipo, vinculada = EXCLUDED.vinculada,
       numero = COALESCE(EXCLUDED.numero, wa_app_estado.numero),
       ultimo_latido_at = NOW(), ultimo_error = EXCLUDED.ultimo_error, updated_at = NOW()`,
    [userId, version || null, equipo || null, Boolean(vinculada), numero || null, error || null]
  );
}

/** Al terminar un envío: cuándo y cuánto. */
export async function apuntarEnvio(userId, { mensajes, archivos }) {
  await query(
    `INSERT INTO wa_app_estado (user_id, ultimo_envio_at, ultimo_envio_mensajes, ultimo_envio_archivos, updated_at)
     VALUES ($1, NOW(), $2, $3, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       ultimo_envio_at = NOW(), ultimo_envio_mensajes = EXCLUDED.ultimo_envio_mensajes,
       ultimo_envio_archivos = EXCLUDED.ultimo_envio_archivos, updated_at = NOW()`,
    [userId, mensajes ?? null, archivos ?? null]
  );
}

/**
 * Un mensaje de ESTA instancia por su wa_id, para colgarle el archivo. Nunca uno
 * de otra persona: la app solo puede tocar lo de su dueño.
 */
export async function mensajeDeLaInstancia(instancia, waId, jid) {
  const { rows: [m] } = await query(
    `SELECT m.id, m.tipo, m.media_url, m.media_mime, m.nombre_archivo
       FROM wa_mensajes m
       JOIN wa_conversaciones c ON c.id = m.conversacion_id
      WHERE c.instancia = $1 AND m.wa_id = $2 AND ($3::text IS NULL OR c.jid = $3 OR c.lid = $3)
      ORDER BY m.id DESC
      LIMIT 1`,
    [instancia, waId, jid || null]
  );
  return m || null;
}

/** Un archivo que la app no pudo mandar (demasiado grande o ya no se puede bajar). */
export async function marcarSinArchivo(mensajeId) {
  await query(
    `UPDATE wa_mensajes SET media_irrecuperable = TRUE WHERE id = $1 AND media_url IS NULL`, [mensajeId]);
}
