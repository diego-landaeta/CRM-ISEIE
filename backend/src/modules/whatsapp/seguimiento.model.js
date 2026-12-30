/**
 * El seguimiento de WhatsApp de cada comercial (CRM-ISEIE#1186, gemela de CRM#1572): la foto del día en
 * `wa_seguimiento` (migración 393) y la lista que ve cada uno.
 *
 * La foto se hace UNA vez al día (la vuelta nocturna o, si aún no la hay, al abrir
 * la lista) y no se rehace: es «lo que tenías que hacer esta mañana». Lo que ya
 * se ha hecho se ve al momento, porque «hecho» se mira en vivo (un mensaje del
 * comercial a ese chat después de la foto), y la vuelta del día siguiente lo deja
 * escrito en `hecho_at` para el resumen de Dirección.
 *
 * La cuenta está en seguimiento.calculo.js; aquí solo se lee y se guarda.
 */
import { query } from '../../shared/config/db.js';
import { instanciaDe } from './evolution.client.js';
import { cifrasDelChat, queToca, DIAS_VENTANA, SALE_HOY } from './seguimiento.calculo.js';

/** Cuánto se guardan las fotos. Los mensajes siguen en wa_mensajes con su propio plazo. */
export const DIAS_CONSERVACION = 90;

/** El día de Madrid de una fecha, AAAA-MM-DD. */
export function diaDeMadrid(fecha = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(fecha);
}

// Lo que entra: chats de esa persona, unidos a un prospecto vivo, que no son
// grupos ni están marcados «no escribir», con algo en la última semana. Quien dijo
// que no le interesa tampoco: no se le persigue.
//
// Y el equipo tampoco (Diego, 23/12/2026): hay móviles de compañeros dados de alta
// como prospecto (pruebas, altas a mano) y ese chat es interno. Se reconoce a la
// persona por su móvil de la ficha de usuario o por su correo.
const CIFRAS = (x) => `regexp_replace(COALESCE(${x}, ''), '[^0-9]', '', 'g')`;
export const ES_DEL_EQUIPO = `EXISTS (
  SELECT 1 FROM users e
   WHERE lower(e.email) = lower(l.email)
      OR (length(${CIFRAS('e.whatsapp_phone')}) >= 9
          AND right(${CIFRAS('e.whatsapp_phone')}, 9) IN (right(${CIFRAS('l.telefono')}, 9),
              CASE WHEN c.jid LIKE '%@s.whatsapp.net' THEN right(${CIFRAS('c.telefono')}, 9) END)))`;

const CHATS = `
  SELECT c.id, c.lead_id, COALESCE(l.project_id, c.project_id) AS project_id, l.status
    FROM wa_conversaciones c
    JOIN leads l ON l.id = c.lead_id AND l.deleted_at IS NULL
   WHERE c.instancia = $1
     AND c.jid NOT LIKE '%@g.us'
     AND NOT c.no_escribir
     AND c.ultimo_at >= $2::timestamptz - make_interval(days => $3)
     AND l.status <> 'no_interesado'
     AND NOT ${ES_DEL_EQUIPO}`;

/**
 * Calcula la foto de hoy de una persona y la guarda, si aún no está. Devuelve
 * `{ fecha, creada, filas }` (filas = cuántos chats se miraron).
 */
export async function fotoDelDia(userId, { ahora = new Date() } = {}) {
  const fecha = diaDeMadrid(ahora);
  const ya = await query('SELECT 1 FROM wa_seguimiento WHERE user_id = $1 AND fecha = $2 LIMIT 1', [userId, fecha]);
  if (ya.rows.length) return { fecha, creada: false, filas: null };

  const { rows: chats } = await query(CHATS, [instanciaDe(userId), ahora, DIAS_VENTANA]);
  if (!chats.length) return { fecha, creada: true, filas: 0 };

  // El doble de la ventana: para saber cuándo empezó el último turno aunque venga
  // de antes (los intentos de seguimiento pueden arrancar antes de la semana).
  const { rows: mensajes } = await query(
    `SELECT conversacion_id, direccion, tipo, ts
       FROM wa_mensajes
      WHERE conversacion_id = ANY($1::int[])
        AND ts >= $2::timestamptz - make_interval(days => $3)
        AND ts <= $2::timestamptz
      ORDER BY conversacion_id, ts`,
    [chats.map((c) => c.id), ahora, DIAS_VENTANA * 2]);
  const porChat = new Map();
  for (const m of mensajes) {
    if (!porChat.has(m.conversacion_id)) porChat.set(m.conversacion_id, []);
    porChat.get(m.conversacion_id).push(m);
  }

  let guardadas = 0;
  for (const c of chats) {
    const cifras = cifrasDelChat(porChat.get(c.id) || [], ahora);
    if (!cifras) continue;
    const t = queToca(cifras, { estadoLead: c.status });
    await query(
      `INSERT INTO wa_seguimiento
         (fecha, user_id, conversacion_id, lead_id, project_id, que_toca, prioridad, motivo,
          ultimo_de, ultimo_at, parada_horas, espera_horas, primera_respuesta_min,
          mediana_respuesta_min, respuestas, intentos, tipos, mensajes_ventana, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
       ON CONFLICT (fecha, conversacion_id) DO NOTHING`,
      [fecha, userId, c.id, c.lead_id, c.project_id, t.queToca, t.prioridad, t.motivo,
        cifras.ultimoDe, cifras.ultimoAt, cifras.paradaHoras, cifras.esperaHoras,
        cifras.primeraRespuestaMin, cifras.medianaRespuestaMin, cifras.respuestas,
        cifras.intentos, JSON.stringify(cifras.tipos), cifras.mensajesVentana, ahora]);
    guardadas += 1;
  }
  return { fecha, creada: true, filas: guardadas };
}

// «Hecho»: el comercial escribió a ese chat después de la foto.
const HECHO = `COALESCE(s.hecho_at, (SELECT MIN(m.ts) FROM wa_mensajes m
                 WHERE m.conversacion_id = s.conversacion_id AND m.direccion = 'saliente' AND m.ts > s.created_at))`;

/** La lista de un día de una persona, lo que toca primero arriba. */
export async function lista(userId, fecha) {
  const { rows } = await query(
    `SELECT s.id, s.conversacion_id, s.lead_id, s.project_id, p.nombre AS campus,
            l.nombre AS lead_nombre, l.status AS lead_estado,
            s.que_toca, s.prioridad, s.motivo, s.ultimo_de, s.ultimo_at,
            s.parada_horas::float AS parada_horas, s.espera_horas::float AS espera_horas,
            s.primera_respuesta_min, s.mediana_respuesta_min, s.respuestas, s.intentos,
            s.tipos, s.mensajes_ventana, s.ia_punto, s.ia_objecion, s.ia_mensaje, s.ia_evaluado_at,
            ${HECHO} AS hecho_at, s.created_at AS foto_at
       FROM wa_seguimiento s
       LEFT JOIN leads l ON l.id = s.lead_id
       LEFT JOIN projects p ON p.id = s.project_id
      WHERE s.user_id = $1 AND s.fecha = $2
      ORDER BY s.prioridad DESC, s.ultimo_at ASC`, [userId, fecha]);

  const hoy = rows.filter((r) => SALE_HOY.includes(r.que_toca));
  const medianas = rows.map((r) => r.mediana_respuesta_min).filter((v) => v != null).sort((a, b) => a - b);
  return {
    fecha,
    foto_at: rows[0]?.foto_at || null,
    filas: hoy,
    resumen: {
      contestar: hoy.filter((r) => r.que_toca === 'contestar').length,
      volver_a_escribir: hoy.filter((r) => r.que_toca === 'volver_a_escribir').length,
      hechos: hoy.filter((r) => r.hecho_at).length,
      esperando_respuesta: rows.filter((r) => r.que_toca === 'esperar').length,
      dejar_descansar: rows.filter((r) => r.que_toca === 'dejar_descansar').length,
      chats_semana: rows.length,
      // La mediana de las medianas de cada chat: «sueles contestar en X».
      mediana_respuesta_min: medianas.length ? medianas[Math.floor(medianas.length / 2)] : null,
    },
  };
}

/** Las personas con número enlazado que han tenido chats en la última semana. */
export async function personasConChats({ ahora = new Date() } = {}) {
  const { rows } = await query(
    `SELECT DISTINCT NULLIF(substring(c.instancia from '-u([0-9]+)$'), '')::int AS user_id
       FROM wa_conversaciones c
      WHERE c.ultimo_at >= $1::timestamptz - make_interval(days => $2)
        AND c.lead_id IS NOT NULL`, [ahora, DIAS_VENTANA]);
  return rows.map((r) => r.user_id).filter((id) => Number.isInteger(id) && id > 0);
}

/** Deja escrito `hecho_at` en las fotos de días anteriores y borra las viejas. */
export async function cerrarDias({ ahora = new Date() } = {}) {
  const hoy = diaDeMadrid(ahora);
  const hechos = await query(
    `UPDATE wa_seguimiento s SET hecho_at = ${HECHO}
      WHERE s.fecha < $1 AND s.hecho_at IS NULL AND s.fecha >= $1::date - 14
        AND ${HECHO} IS NOT NULL`, [hoy]);
  const borradas = await query(
    'DELETE FROM wa_seguimiento WHERE fecha < $1::date - $2::int', [hoy, DIAS_CONSERVACION]);
  return { hechos: hechos.rowCount, borradas: borradas.rowCount };
}
