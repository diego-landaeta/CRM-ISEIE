/*
  UN CAMPUS QUE DEJA DE ACEPTAR EL TOKEN DEL CRM (CRM#1253 · CRM-ISEIE#871).

  El resumen del 28/11 (CRM#588) lo contó: el CRM fallaba el login del web service de ISSLOGG
  cada 5 minutos (`webservice_login_failed`) porque el token había caducado, y nadie se enteraba
  salvo leyendo el log de Moodle. Aquí se hace lo que faltaba:

    · DETECTAR: cuando una llamada con el token de Integraciones › Moodle vuelve con
      `invalidtoken` (o `tokenexpired` / `invalidlogin`, que para el CRM es lo mismo), se apunta.
      Pasa por `llamar` (shared/services/moodle.client.js) con un observador, así que vale para
      todas las tareas a la vez: consultas, repaso del plugin, «Mi campus», matrícula…
    · ESPACIAR: desde el 2.º fallo seguido, `conexionDelCampus` deja de dar la conexión durante
      15 min, luego 30, 1 h, 2 h… hasta 6 h (no insiste en el campus ni llena su log). Dentro de
      una misma vuelta, tras el primer rechazo, el resto de llamadas con esa conexión ni salen.
    · AVISAR: en la campana, UNA vez, a quien puede reconectar ese campus (`integrations.edit`
      en su alcance). El enlace lleva a Integraciones › Moodle de ese campus.
    · RETIRAR: cuando una llamada vuelve a ir bien, o se guarda un token nuevo o se vuelve a
      conectar con el plugin, el estado se borra y el aviso se retira con `resolverAvisos`.

  El estado vive en `project_integrations.config_public.token_rechazado` (JSONB que ya existe):
  `{ desde, fallos, ultimo_at, codigo, proximo_at, avisado_at }`. No hace falta migración. NUNCA
  guarda el token: ni aquí, ni en el aviso, ni en los registros (solo el código de Moodle).
*/
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { MoodleError, observarConexiones } from '../../shared/services/moodle.client.js';
import { notifyUsers, resolverAvisos } from '../notifications/notifications.service.js';
import { explicarPermisos } from '../permissions/permissions.service.js';
import { enlaceDelCampus } from '../consultas/consultas.actualizacion.js';

export const TIPO = 'moodle_token_rechazado';
/** Fallos seguidos para darlo por «el token no vale» (uno solo puede ser un tropiezo). */
export const FALLOS_PARA_AVISAR = 2;
/** Espera tras el 2.º fallo, en minutos; se dobla en cada fallo siguiente hasta el tope. */
export const MINUTOS_BASE = 15;
export const MINUTOS_TOPE = 360;
/** Las llamadas de una misma vuelta (un fallo por tutora) cuentan como un solo fallo. */
const SEGUNDOS_ENTRE_FALLOS = 60;

// Donde se ve: Integraciones, con el campus elegido y bajando a su tarjeta Moodle (el mismo enlace
// que el aviso de «actualización pendiente»; la ruta es distinta en cada CRM).
export { enlaceDelCampus };

/** Cuánto se espera (minutos) antes de volver a llamar, según los fallos seguidos. 0 = sin espera. */
export function esperaTrasFallos(fallos) {
  if (!(fallos >= FALLOS_PARA_AVISAR)) return 0;
  return Math.min(MINUTOS_BASE * 2 ** Math.min(fallos - FALLOS_PARA_AVISAR, 10), MINUTOS_TOPE);
}

/** Lo que cuenta como «el campus no acepta este token» (los códigos, en moodle.client.js). */
export const esTokenRechazado = (err) => err instanceof MoodleError && err.codigo === 'TOKEN';

const fechaLarga = (d) => new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' });

/** Lo que se le dice a quien lo lee: qué pasa y cómo renovar el token. Sin el token, claro. */
export function explicar({ desde } = {}) {
  return `Moodle rechaza el token que el CRM tiene guardado${desde ? ` (desde el ${fechaLarga(desde)})` : ''}: ha caducado, se ha revocado o se cambió en el campus. `
    + 'El CRM ha dejado de insistir: espera cada vez más entre intentos, y mientras tanto no lee sus consultas ni su campus. '
    + 'Para renovarlo, entra en Alumnos y campus › Cursos de Moodle › Conexión del campus, con ese campus elegido. Con el plugin local_crm: «Volver a conectar» y pega el código en el Moodle '
    + '(Extensiones › Extensiones locales › Conectar con el CRM). A mano: en el Moodle, Administración del sitio › Servidor › Servicios web › '
    + 'Administrar tokens, crea uno para el servicio del CRM, pégalo en «Token del campus», guarda y pulsa «Probar conexión».';
}

/**
 * Si el campus está en espera: el estado guardado, o null. `config` es su `config_public`.
 */
export function enEspera(config, ahora = new Date()) {
  const t = config?.token_rechazado;
  if (!t?.proximo_at) return null;
  const hasta = new Date(t.proximo_at);
  return Number.isFinite(hasta.getTime()) && hasta > ahora ? t : null;
}

/** El mensaje de una conexión en espera (lo ve quien abre «Mi campus», o el registro de una tarea). */
export function mensajeDeEspera(t) {
  return `El campus rechaza el token del CRM${t?.desde ? ` desde el ${fechaLarga(t.desde)}` : ''}, así que el CRM espera antes de volver a intentarlo. `
    + 'Se renueva en Alumnos y campus › Cursos de Moodle › Conexión del campus, con este campus elegido.';
}

/** A quién avisar: quien puede reconectar ese campus (`integrations.edit`), con su alcance. */
export async function quienPuedeReconectar(projectId) {
  const { rows } = await query(
    `SELECT u.id FROM users u
      WHERE u.active AND (u.role IN ('superadmin', 'soporte')
         OR EXISTS (SELECT 1 FROM user_projects up WHERE up.user_id = u.id AND up.project_id = $1 AND up.active))
      ORDER BY u.id`, [projectId]);
  const out = [];
  for (const { id } of rows) {
    try {
      const e = await explicarPermisos(id);
      if (e?.mapa?.['integrations.edit'] === true) out.push(Number(id));
    } catch (err) {
      logger.warn({ err: err.message, userId: id }, 'Moodle: no se pudieron leer los permisos de un destinatario del aviso del token');
    }
  }
  return out;
}

const FALLOS_ACTUALES = `COALESCE((config_public->'token_rechazado'->>'fallos')::int, 0)`;

/** Retira de la campana los avisos abiertos de ese campus. Devuelve cuántos. */
async function retirarAvisos(projectId, motivo) {
  const { rows } = await query(
    `SELECT id FROM admin_notifications
      WHERE type = $1 AND metadata->>'campus_id' = $2 AND NOT (metadata ? 'resuelta_at')`,
    [TIPO, String(projectId)]);
  return resolverAvisos(rows.map((r) => Number(r.id)), motivo);
}

/**
 * Apunta que el campus ha rechazado el token. Avisa la primera vez que llega al umbral.
 * Nunca falla: es un aviso, no puede tumbar la tarea que lo ha visto.
 *
 * @param {number} projectId
 * @param {{ errorcode?: string|null }} err el MoodleError de la llamada
 * @param {{ ahora?: Date, destinatarios?: number[]|null }} [opciones] solo para las pruebas
 */
export async function registrarRechazo(projectId, err, { ahora = new Date(), destinatarios = null } = {}) {
  try {
    const iso = ahora.toISOString();
    const codigo = String(err?.errorcode || 'invalidtoken').slice(0, 40);
    const { rows } = await query(
      `UPDATE project_integrations
          SET config_public = jsonb_set(COALESCE(config_public, '{}'::jsonb), '{token_rechazado}',
                COALESCE(config_public->'token_rechazado', '{}'::jsonb) || jsonb_build_object(
                  'desde', COALESCE(config_public->'token_rechazado'->>'desde', $2::text),
                  'fallos', ${FALLOS_ACTUALES} + 1,
                  'ultimo_at', $2::text,
                  'codigo', $3::text,
                  'proximo_at', CASE WHEN ${FALLOS_ACTUALES} + 1 >= $4::int
                    THEN ($2::timestamptz + make_interval(mins => LEAST($5::int * (2 ^ LEAST(${FALLOS_ACTUALES} + 1 - $4::int, 10))::int, $6::int)))::text
                    ELSE NULL END))
        WHERE project_id = $1 AND provider = 'moodle'
          AND (config_public->'token_rechazado'->>'ultimo_at' IS NULL
               OR (config_public->'token_rechazado'->>'ultimo_at')::timestamptz < $2::timestamptz - make_interval(secs => $7::int))
        RETURNING config_public->'token_rechazado' AS t`,
      [projectId, iso, codigo, FALLOS_PARA_AVISAR, MINUTOS_BASE, MINUTOS_TOPE, SEGUNDOS_ENTRE_FALLOS]);
    const t = rows[0]?.t;
    if (!t) return { contado: false };
    logger.warn({ projectId, codigo, fallos: t.fallos, proximo_at: t.proximo_at }, 'Moodle: el campus rechaza el token del CRM');
    if (t.fallos < FALLOS_PARA_AVISAR) return { contado: true, fallos: t.fallos, avisado: false };

    // Una sola vez: quien marca `avisado_at` es quien avisa (atómico, aunque lleguen dos a la vez).
    const { rowCount } = await query(
      `UPDATE project_integrations
          SET config_public = jsonb_set(config_public, '{token_rechazado,avisado_at}', to_jsonb($2::text))
        WHERE project_id = $1 AND provider = 'moodle'
          AND config_public->'token_rechazado' IS NOT NULL
          AND NOT (config_public->'token_rechazado' ? 'avisado_at')`, [projectId, iso]);
    if (!rowCount) return { contado: true, fallos: t.fallos, avisado: false };
    const avisado = await avisar(projectId, t, destinatarios);
    return { contado: true, fallos: t.fallos, avisado };
  } catch (e) {
    logger.warn({ projectId, err: e.message }, 'Moodle: no se ha podido anotar el rechazo del token');
    return { contado: false, error: e.message };
  }
}

async function avisar(projectId, t, destinatarios) {
  const para = destinatarios ?? await quienPuedeReconectar(projectId);
  if (!para.length) {
    // Nadie a quien decírselo: se deja sin marcar para intentarlo en la siguiente.
    await query(
      `UPDATE project_integrations SET config_public = config_public #- '{token_rechazado,avisado_at}'
        WHERE project_id = $1 AND provider = 'moodle'`, [projectId]);
    logger.warn({ projectId }, 'Moodle: el campus rechaza el token pero nadie puede reconectarlo: sin aviso');
    return false;
  }
  const { rows: abiertos } = await query(
    `SELECT 1 FROM admin_notifications
      WHERE type = $1 AND metadata->>'campus_id' = $2 AND NOT (metadata ? 'resuelta_at') LIMIT 1`, [TIPO, String(projectId)]);
  if (abiertos.length) return false;
  const { rows: [p] } = await query('SELECT nombre FROM projects WHERE id = $1', [projectId]);
  await notifyUsers({
    targetUserIds: para,
    type: TIPO,
    title: `El Moodle de ${p?.nombre || `el campus ${projectId}`} ya no acepta el token del CRM`,
    message: explicar(t),
    link_path: enlaceDelCampus(projectId),
    metadata: { campus_id: projectId, codigo: t.codigo || null },
  });
  logger.warn({ projectId, destinatarios: para.length }, 'Moodle: token rechazado, se avisa a quien puede reconectar el campus');
  return true;
}

/**
 * El token vuelve a valer (una llamada fue bien, o se guardó uno nuevo): se borra el estado
 * y el aviso se retira de la campana. Devuelve cuántos avisos retiró, o null si no había estado.
 */
export async function levantarRechazo(projectId, motivo = 'token_ok') {
  try {
    const { rowCount } = await query(
      `UPDATE project_integrations SET config_public = config_public - 'token_rechazado'
        WHERE project_id = $1 AND provider = 'moodle' AND config_public ? 'token_rechazado'`, [projectId]);
    if (!rowCount) return null;
    const retirados = await retirarAvisos(projectId, motivo);
    logger.info({ projectId, retirados, motivo }, 'Moodle: el campus vuelve a aceptar el token, se retira su aviso');
    return retirados;
  } catch (e) {
    logger.warn({ projectId, err: e.message }, 'Moodle: no se ha podido retirar el aviso del token');
    return null;
  }
}

// Lo que ve `llamar` de cada llamada con una conexión de un campus (la que da `conexionDelCampus`).
observarConexiones({
  async rechazo(conexion, err) {
    if (conexion?.projectId) await registrarRechazo(conexion.projectId, err);
  },
  async acierto(conexion) {
    if (!conexion?.projectId || !conexion.rechazo) return;
    conexion.rechazo = null; // las demás llamadas de esta vuelta no repiten la escritura
    await levantarRechazo(conexion.projectId, 'token_ok');
  },
});
