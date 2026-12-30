/*
  UN BUZÓN QUE DEJA DE LEERSE (CRM-ISEIE#879 · gemela de CRM#1261).

  Si cambia la contraseña de un buzón de Hostinger o su servidor no contesta, la lectura
  programada (`correoEntranteScheduler`) fallaba cada media hora y no se enteraba nadie: lo que
  llegaba a ese buzón dejaba de entrar en la Bandeja, sin más señal que una línea en el registro.
  Aquí se hace lo que faltaba, con el mismo patrón que el token de Moodle rechazado
  (`moodle.tokenRechazado.js`) y el aviso de un Moodle caído (`moodleAvisosScheduler.js`):

    · APUNTAR: cada lectura deja en `correo_buzones` cómo fue: la última buena, desde cuándo
      falla, cuántas veces seguidas y por qué (`clave`: usuario o contraseña rechazados;
      `conexion`: servidor caído, no encontrado, TLS…). Migración 366 (en el 360, la 359).
    · AVISAR: a los FALLOS_PARA_AVISAR fallos seguidos (uno solo puede ser un tropiezo), por la
      campana a quien gestiona los buzones de ese campus (`correos.buzones` y `correos.view`, en
      su alcance), con el buzón, el motivo y qué hacer. Uno y solo uno: no se repite mientras
      siga abierto, ni en HORAS_SIN_REPETIR desde el último (un buzón que va y viene no llena la
      campana). El enlace abre Correos › Buzones con ese buzón señalado, donde están «Probar» y
      «Cambiar» (para la contraseña nueva).
    · ESPACIAR: desde el 2.º fallo, la lectura PROGRAMADA espera 1 h, luego 2 h, hasta 4 h. No se
      insiste con una contraseña mala contra Hostinger, que acaba bloqueando la IP. «Traer del
      buzón» (a mano) no espera: quien pulsa quiere saberlo ya.
    · RETIRAR: en cuanto el buzón se lee bien, el estado se limpia y el aviso se retira solo
      (`resolverAvisos`). También si se quita el buzón.

  La contraseña NUNCA sale: ni en el aviso, ni en el estado, ni en los registros. Del error del
  servidor de correo solo se guarda el texto de `motivoDeFallo` («El usuario o la contraseña no
  son correctos.»), nunca el mensaje crudo.
*/
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { notifyUsers, resolverAvisos } from '../notifications/notifications.service.js';
import { explicarPermisos } from '../permissions/permissions.service.js';

export const TIPO = 'buzon_sin_leer';
/** Lecturas seguidas con fallo para avisar (una sola puede ser un tropiezo de la red). */
export const FALLOS_PARA_AVISAR = 2;
/** Tras retirarse un aviso, no se pone otro del mismo buzón antes de esto. */
export const HORAS_SIN_REPETIR = 24;
/** Espera de la lectura programada tras el 2.º fallo, en minutos; se dobla hasta el tope. */
export const MINUTOS_BASE = 60;
export const MINUTOS_TOPE = 240;
/** Dos fallos en el mismo minuto (el cron y «Traer del buzón» a la vez) cuentan como uno. */
const SEGUNDOS_ENTRE_FALLOS = 60;

/** Minutos que espera la lectura programada con esos fallos seguidos. 0 = sin espera. */
export function esperaTrasFallos(fallos) {
  if (!(fallos >= FALLOS_PARA_AVISAR)) return 0;
  return Math.min(MINUTOS_BASE * 2 ** Math.min(fallos - FALLOS_PARA_AVISAR, 10), MINUTOS_TOPE);
}

/** `clave` si el servidor rechaza el usuario o la contraseña; `conexion` para todo lo demás. */
export function tipoDeFallo(err) {
  return err?.authenticationFailed ? 'clave' : 'conexion';
}

/** Correos › Buzones, con ese buzón señalado. La ruta es la misma en los dos CRM. */
export const enlaceDelBuzon = (id) => `/correos?buzones=${Number(id)}`;

// Solo el día: la hora exacta, en la hora de quien mira, la da la pantalla de Buzones (el aviso se
// escribe en el servidor y la gente está en España y en América).
const fechaYHora = (d) => new Date(d).toLocaleDateString('es-ES', {
  day: 'numeric', month: 'long', timeZone: 'Europe/Madrid',
});

/**
 * El título y el texto del aviso: qué buzón, qué pasa, desde cuándo y qué hacer. Sin la
 * contraseña, claro: solo el nombre y la dirección del buzón, que son públicos.
 */
export function explicar({ nombre, direccion, tipo, motivo, desde }) {
  const cuando = desde ? `Desde el ${fechaYHora(desde)}, ` : '';
  const sinEntrar = 'Mientras siga así, lo que llegue a ese buzón no entra en la Bandeja.';
  const seQuita = 'El aviso se quita solo en cuanto el buzón vuelva a leerse.';
  if (tipo === 'clave') {
    return {
      title: `El buzón «${nombre}» no se puede leer: la contraseña ya no vale`,
      message: `${cuando}el servidor de correo rechaza el usuario o la contraseña de ${direccion}; `
        + `lo normal es que se haya cambiado en Hostinger. ${sinEntrar} `
        + 'Qué hacer: en Sistema › Correos › Buzones, pulsa «Cambiar» en ese buzón, escribe la contraseña nueva, '
        + `pulsa «Probar conexión» y guarda. ${seQuita}`,
    };
  }
  return {
    title: `El buzón «${nombre}» no se puede leer: su servidor no contesta`,
    message: `${cuando}el CRM no consigue conectar con el servidor de correo de ${direccion}`
      + `${motivo ? ` (${motivo.replace(/\.$/, '').toLowerCase()})` : ''}. ${sinEntrar} `
      + 'Qué hacer: en Sistema › Correos › Buzones, pulsa «Probar» en ese buzón. Si tampoco conecta, mira si Hostinger '
      + 'tiene una incidencia o si el servidor o el puerto han cambiado («Cambiar» › Servidor). '
      + `El CRM lo reintenta cada vez más espaciado. ${seQuita}`,
  };
}

/**
 * A quién avisar: quien puede gestionar los buzones de ese campus (`correos.buzones`, y
 * `correos.view` para poder abrir la pantalla), con su alcance. Un buzón de todos los campus
 * (`projectId` null) solo lo toca quien ve el CRM entero (superadmin y soporte).
 */
export async function quienGestionaBuzones(projectId) {
  const { rows } = await query(
    `SELECT u.id FROM users u
      WHERE u.active AND (u.role IN ('superadmin', 'soporte')
         OR ($1::int IS NOT NULL AND EXISTS (
              SELECT 1 FROM user_projects up WHERE up.user_id = u.id AND up.project_id = $1::int AND up.active)))
      ORDER BY u.id`, [projectId ?? null]);
  const out = [];
  for (const { id } of rows) {
    try {
      const e = await explicarPermisos(id);
      if (e?.mapa?.['correos.buzones'] === true && e?.mapa?.['correos.view'] === true) out.push(Number(id));
    } catch (err) {
      logger.warn({ err: err.message, userId: id }, 'Correo entrante: no se pudieron leer los permisos de un destinatario del aviso');
    }
  }
  return out;
}

/** Retira de la campana los avisos abiertos de ese buzón. Devuelve cuántos. */
export async function retirarAvisos(buzonId, motivo, ahora = new Date()) {
  if (!buzonId) return 0;
  const { rows } = await query(
    `SELECT id FROM admin_notifications
      WHERE type = $1 AND metadata->>'buzon_id' = $2 AND NOT (metadata ? 'resuelta_at')`,
    [TIPO, String(buzonId)]);
  return resolverAvisos(rows.map((r) => Number(r.id)), motivo, ahora);
}

/**
 * El buzón se ha leído bien: estado limpio y, si había aviso, se retira. NUNCA lanza.
 * El del `.env` (sin id) no tiene fila ni aviso.
 */
export async function lecturaBuena(buzon, { ahora = new Date() } = {}) {
  if (!buzon?.id) return { retirados: 0 };
  try {
    await query(
      `UPDATE correo_buzones
          SET ultima_lectura_at = $2, ultima_lectura_ok_at = $2, ultimo_resultado = 'ok', ultimo_error = NULL,
              tipo_fallo = NULL, falla_desde = NULL, fallos_seguidos = 0, proximo_intento_at = NULL
        WHERE id = $1`, [buzon.id, ahora]);
    const retirados = await retirarAvisos(buzon.id, 'lee_bien', ahora);
    if (retirados) logger.info({ buzon: buzon.id, retirados }, 'Correo entrante: el buzón vuelve a leerse, se retira su aviso');
    return { retirados };
  } catch (err) {
    logger.warn({ err: err.message, buzon: buzon.id }, 'Correo entrante: no se pudo anotar la lectura buena');
    return { retirados: 0, error: err.message };
  }
}

/**
 * La lectura de un buzón ha fallado: se apunta y, a los FALLOS_PARA_AVISAR seguidos, se avisa.
 * NUNCA lanza: es un aviso, no puede tumbar la lectura de los demás buzones.
 *
 * @param {{ id: number|null }} buzon
 * @param {{ tipo: 'clave'|'conexion', motivo: string }} fallo  `motivo`, el de `motivoDeFallo`
 * @param {{ ahora?: Date, destinatarios?: number[]|null }} [opciones]  solo para las pruebas
 */
export async function lecturaFallida(buzon, { tipo, motivo }, { ahora = new Date(), destinatarios = null } = {}) {
  if (!buzon?.id) return { contado: false };
  try {
    const { rows } = await query(
      `WITH antes AS (
         SELECT id,
                (ultimo_resultado = 'error' AND ultima_lectura_at > $2::timestamptz - make_interval(secs => $8::int)) AS repetido,
                fallos_seguidos
           FROM correo_buzones WHERE id = $1 FOR UPDATE
       ), n AS (
         SELECT id, repetido, fallos_seguidos + CASE WHEN repetido THEN 0 ELSE 1 END AS fallos FROM antes
       )
       UPDATE correo_buzones b
          SET ultima_lectura_at = $2, ultimo_resultado = 'error', ultimo_error = $3, tipo_fallo = $4,
              falla_desde = COALESCE(b.falla_desde, $2::timestamptz),
              fallos_seguidos = n.fallos,
              -- El repetido no cuenta: tampoco mueve la espera (la de quien contó, o ninguna).
              proximo_intento_at = CASE WHEN n.repetido THEN b.proximo_intento_at
                WHEN n.fallos >= $5::int
                THEN $2::timestamptz + make_interval(mins => LEAST($6::int * (2 ^ LEAST(n.fallos - $5::int, 10))::int, $7::int))
                ELSE NULL END
         FROM n
        WHERE b.id = n.id
        RETURNING b.id, b.nombre, b.direccion, b.project_id, b.fallos_seguidos, b.falla_desde,
                  b.tipo_fallo, b.proximo_intento_at, n.repetido`,
      [buzon.id, ahora, motivo || null, tipo, FALLOS_PARA_AVISAR, MINUTOS_BASE, MINUTOS_TOPE, SEGUNDOS_ENTRE_FALLOS]);
    const b = rows[0];
    if (!b) return { contado: false };
    if (b.repetido) return { contado: false, fallos: b.fallos_seguidos, avisado: false };
    logger.warn({ buzon: b.id, tipo, fallos: b.fallos_seguidos, proximo: b.proximo_intento_at },
      'Correo entrante: la lectura del buzón falla');
    if (b.fallos_seguidos < FALLOS_PARA_AVISAR) return { contado: true, fallos: b.fallos_seguidos, avisado: false };
    const avisado = await avisar(b, { motivo, ahora, destinatarios });
    return { contado: true, fallos: b.fallos_seguidos, avisado };
  } catch (err) {
    logger.warn({ err: err.message, buzon: buzon.id }, 'Correo entrante: no se pudo anotar el fallo de lectura');
    return { contado: false, error: err.message };
  }
}

async function avisar(b, { motivo, ahora, destinatarios }) {
  // Uno y solo uno: ni con uno abierto, ni si hubo otro en las últimas HORAS_SIN_REPETIR.
  const { rows: previos } = await query(
    `SELECT 1 FROM admin_notifications
      WHERE type = $1 AND metadata->>'buzon_id' = $2
        AND (NOT (metadata ? 'resuelta_at') OR created_at > $3::timestamptz - make_interval(hours => $4::int))
      LIMIT 1`, [TIPO, String(b.id), ahora, HORAS_SIN_REPETIR]);
  if (previos.length) return false;
  const para = destinatarios ?? await quienGestionaBuzones(b.project_id);
  if (!para.length) {
    logger.warn({ buzon: b.id }, 'Correo entrante: el buzón no se lee y nadie puede arreglarlo: sin aviso');
    return false;
  }
  const { title, message } = explicar({
    nombre: b.nombre, direccion: b.direccion, tipo: b.tipo_fallo, motivo, desde: b.falla_desde,
  });
  const n = await notifyUsers({
    targetUserIds: para,
    type: TIPO,
    title,
    message,
    link_path: enlaceDelBuzon(b.id),
    metadata: {
      buzon_id: Number(b.id),
      campus_id: b.project_id == null ? null : Number(b.project_id),
      tipo_fallo: b.tipo_fallo,
      desde: b.falla_desde,
    },
  });
  if (n) logger.warn({ buzon: b.id, tipo: b.tipo_fallo, destinatarios: para.length }, 'Correo entrante: el buzón no se lee, se avisa');
  return Boolean(n);
}

/**
 * Quita la espera de la lectura programada: el siguiente pase lo intenta. Tras cambiar la
 * conexión, o tras un «Probar» que entra con lo guardado. NUNCA lanza.
 */
export async function quitarEspera(buzonId) {
  try {
    await query('UPDATE correo_buzones SET proximo_intento_at = NULL WHERE id = $1', [Number(buzonId)]);
  } catch (err) {
    logger.warn({ err: err.message, buzon: buzonId }, 'Correo entrante: no se pudo quitar la espera del buzón');
  }
}

/** Si la lectura programada tiene que esperar con este buzón (su `proximo_intento_at`). */
export function enEspera(buzon, ahora = new Date()) {
  if (!buzon?.proximo_intento_at) return false;
  const hasta = new Date(buzon.proximo_intento_at);
  return Number.isFinite(hasta.getTime()) && hasta > ahora;
}
