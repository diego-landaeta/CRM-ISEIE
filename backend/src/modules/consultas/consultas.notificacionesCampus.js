/*
  LAS NOTIFICACIONES DEL CAMPUS DE CADA TUTORA (CRM-ISEIE#1057, gemela de CRM#1360).

  Un tutor: «las notificaciones que veo en Moodle no aparecen en el CRM». La campana de
  Moodle (entregas nuevas, mensajes en foros, cuestionarios enviados, avisos del curso) no
  son mensajes: cada módulo las guarda en `notifications` y lanzan `notification_sent`,
  que el plugin no escuchaba. Desde su siguiente versión libre, el plugin local_crm las
  manda por el MISMO aviso firmado que los mensajes (`POST /api/moodle-avisos/:projectId`),
  con `evento: 'notificacion'`, y solo las que recibe una tutora del curso.

  Aquí:
    · se guarda UNA fila por notificación de Moodle (`UNIQUE (project_id, moodle_id)`):
      el reintento del plugin, o el mismo aviso dos veces, no la duplica ni vuelve a avisar;
    · va a la usuaria del CRM con esa cuenta de Moodle en ese campus (`tutor_campus`). Si
      aún no la tiene enlazada, se guarda sin asignar (administración la ve así) y se le
      asigna sola en cuanto se enlaza;
    · la campana NO lleva una por notificación —un foro con movimiento la inundaría—: lleva
      UN aviso por tutora, campus y curso, «N avisos nuevos del campus», que se pone al día
      con cada una y se retira solo cuando las marca leídas en Consultas › Avisos del campus.

  No manda correos ni toca nada en Moodle (marcarla leída allí sería la fase 2).
*/
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { textoDeMoodle } from '../../shared/services/moodle.client.js';
import { notifyUsers, resolverAvisos, avisosAbiertos } from '../notifications/notifications.service.js';
import { tutoresDelCampus } from './consultas.service.js';
import { notificacionSchema } from './consultas.validation.js';

/** El tipo del aviso de la campana (notifications/tipos.js). */
export const TIPO_CAMPANA = 'moodle_avisos_campus';
/** Adónde lleva la campana. */
export const RUTA = '/consultas/avisos';

// ─── ¿Está la tabla? (migración 386) ──────────────────────────────────────────
// Solo se recuerda el «sí»: cuando Diego aplique la migración, funciona sin reiniciar.
let hayTabla = false;
export function _olvidarTabla() { hayTabla = false; }
export async function tablaLista() {
  if (hayTabla) return true;
  try {
    const { rows } = await query(`SELECT to_regclass('public.moodle_notificaciones') IS NOT NULL AS hay`);
    hayTabla = Boolean(rows[0]?.hay);
  } catch (err) {
    logger.warn({ err: err.message }, 'avisos del campus: no se ha podido mirar si está la tabla');
    hayTabla = false;
  }
  return hayTabla;
}

/** Solo un enlace http(s): lo que se pinta en «Abrir en Moodle» no puede ser `javascript:`. */
export function enlaceSeguro(url) {
  if (!url) return null;
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString().slice(0, 2000) : null;
  } catch { return null; }
}

const recortar = (s, max) => {
  const t = textoDeMoodle(s).replace(/\s+\n/g, '\n').trim();
  return t ? t.slice(0, max) : null;
};

/**
 * Lo que llega del plugin. 400 si no tiene la forma (el plugin no lo reintenta), 503 si
 * falta la migración (lo reintenta más tarde: no se pierde nada).
 */
export async function recibirNotificacion(projectId, avisoRecibido) {
  const valido = notificacionSchema.safeParse(avisoRecibido);
  if (!valido.success) {
    const fallo = valido.error.issues[0];
    const donde = fallo?.path?.length ? ` (${fallo.path.join('.')})` : '';
    throw new AppError(`Aviso incompleto o no válido${donde}: ${fallo?.message || 'formato'}`, 400, 'VALIDATION_ERROR');
  }
  if (!(await tablaLista())) {
    throw new AppError('Falta preparar la base para las notificaciones del campus', 503, 'MIGRACION_PENDIENTE');
  }
  const { notificacion: n, para, curso } = valido.data;
  const pid = Number(projectId);
  const tutora = (await tutoresDelCampus(pid)).find((t) => t.moodleId === Number(para.id));
  const userId = tutora?.tutorId ?? null;
  const cursoId = curso?.id ?? n.curso_id ?? null;

  const { rows } = await query(
    `INSERT INTO moodle_notificaciones
       (project_id, moodle_id, user_id, destinatario_moodle_id, destinatario_nombre, destinatario_email,
        componente, tipo, asunto, texto, curso_moodle_id, curso_nombre, url, creada_en_moodle_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, to_timestamp($14))
     ON CONFLICT ON CONSTRAINT moodle_notificaciones_unica DO NOTHING
     RETURNING id`,
    [pid, n.id, userId, para.id, para.nombre ? String(para.nombre).slice(0, 200) : null, para.email || null,
      n.componente, n.tipo || null, recortar(n.asunto, 500) || 'Aviso del campus', recortar(n.texto, 5000),
      cursoId, curso?.nombre ? recortar(curso.nombre, 255) : null, enlaceSeguro(n.url),
      n.fecha || Math.floor(Date.now() / 1000)]);
  if (!rows.length) return { resultado: 'repetido' };
  const id = Number(rows[0].id);
  if (!userId) {
    logger.info({ projectId: pid, moodleId: n.id }, 'avisos del campus: sin cuenta enlazada, se guarda sin asignar');
    return { resultado: 'sin_asignar', id };
  }
  // Las que llegaron antes de enlazar su cuenta, ahora también suyas.
  const asignadas = await asignarPendientes(userId, pid, Number(para.id));
  await ponerAlDiaLaCampana(userId, pid, cursoId, { hayNuevas: true });
  for (const c of asignadas) if (c !== (cursoId ?? null)) await ponerAlDiaLaCampana(userId, pid, c, { hayNuevas: true });
  return { resultado: 'notificacion', id };
}

/** Asigna a la tutora las que esperaban su cuenta de Moodle en ese campus. Devuelve sus cursos. */
async function asignarPendientes(userId, projectId, moodleId) {
  const { rows } = await query(
    `UPDATE moodle_notificaciones SET user_id = $1
      WHERE user_id IS NULL AND project_id = $2 AND destinatario_moodle_id = $3
      RETURNING curso_moodle_id`, [userId, projectId, moodleId]);
  return [...new Set(rows.map((r) => (r.curso_moodle_id == null ? null : Number(r.curso_moodle_id))))];
}

/**
 * Lo mismo, para todas las cuentas de esa persona (al abrir su lista): si se enlazó la
 * cuenta después de que llegaran, no tiene que esperar a la siguiente.
 */
export async function asignarLasSuyas(userId) {
  if (!(await tablaLista())) return 0;
  const { rowCount } = await query(
    `UPDATE moodle_notificaciones mn SET user_id = tc.tutor_id
       FROM tutor_campus tc
      WHERE mn.user_id IS NULL AND tc.tutor_id = $1 AND tc.estado = 'activa'
        AND tc.project_id = mn.project_id AND tc.moodle_user_id = mn.destinatario_moodle_id`, [userId]);
  return rowCount || 0;
}

const claveDe = (projectId, cursoId) => `${projectId}:${cursoId ?? 0}`;

/**
 * UN aviso abierto por tutora, campus y curso con las que tiene sin leer. Lo crea, lo pone
 * al día (si entra otra vuelve a salir como no leído) o lo retira si ya no queda ninguna.
 * Nunca falla hacia fuera: el aviso es accesorio, la notificación ya está guardada.
 */
export async function ponerAlDiaLaCampana(userId, projectId, cursoId, { hayNuevas = false, ahora = new Date() } = {}) {
  try {
    const clave = claveDe(projectId, cursoId);
    const { rows: [r] } = await query(
      `SELECT COUNT(mn.id)::int AS n, MAX(mn.curso_nombre) AS curso, p.nombre AS campus,
              (ARRAY_AGG(mn.asunto ORDER BY mn.creada_en_moodle_at DESC, mn.id DESC))[1] AS ultimo
         FROM projects p
         LEFT JOIN moodle_notificaciones mn
           ON mn.project_id = p.id AND mn.user_id = $1 AND mn.leida_at IS NULL
          AND mn.curso_moodle_id IS NOT DISTINCT FROM $3::bigint
        WHERE p.id = $2
        GROUP BY p.nombre`, [userId, projectId, cursoId ?? null]);
    const total = r?.n || 0;
    const abiertos = (await avisosAbiertos(userId, TIPO_CAMPANA)).filter((a) => a.metadata?.clave === clave);
    const [actual, ...sobran] = abiertos.sort((a, b) => b.id - a.id);
    if (sobran.length) await resolverAvisos(sobran.map((a) => a.id), 'duplicado', ahora);
    if (!total) {
      if (actual) await resolverAvisos([actual.id], 'leidas', ahora);
      return null;
    }
    const title = total === 1 ? '1 aviso nuevo del campus' : `${total} avisos nuevos del campus`;
    const message = `${r.campus || 'Campus'} · ${r.curso || 'Sin curso'} · el último: ${r.ultimo || 'aviso del campus'}`.slice(0, 1000);
    const metadata = { project_id: projectId, curso_moodle_id: cursoId ?? null, clave, total };
    if (!actual) {
      return await notifyUsers({ targetUserIds: [userId], type: TIPO_CAMPANA, title, message, link_path: RUTA, metadata });
    }
    await query(
      `UPDATE admin_notifications
          SET title = $2, message = $3, metadata = metadata || $4::jsonb,
              read_by_user_ids = CASE WHEN $5::boolean THEN array_remove(read_by_user_ids, $6::int) ELSE read_by_user_ids END,
              created_at = CASE WHEN $5::boolean THEN $7::timestamptz ELSE created_at END
        WHERE id = $1`,
      [actual.id, title, message, JSON.stringify(metadata), hayNuevas, userId, ahora]);
    return { id: actual.id };
  } catch (err) {
    logger.warn({ userId, projectId, cursoId, err: err.message }, 'avisos del campus: no se ha podido poner al día la campana');
    return null;
  }
}

const LIMITE = 200;

/**
 * La lista. `userId`: las de esa tutora. `projectIds` (administración): las de esos campus
 * (null = todos), con las sin asignar. `estado`: 'nuevas' (sin leer, de serie) o 'todas'.
 */
export async function listar({ userId = null, projectIds = null, estado = 'nuevas', sinAsignar = false } = {}) {
  if (!(await tablaLista())) return { avisos: [], total: 0, sinAsignar: 0, preparada: false };
  const p = [];
  const where = [];
  if (userId) { p.push(userId); where.push(`mn.user_id = $${p.length}`); }
  if (projectIds) { p.push(projectIds); where.push(`mn.project_id = ANY($${p.length}::int[])`); }
  if (sinAsignar) where.push('mn.user_id IS NULL');
  if (estado !== 'todas') where.push('mn.leida_at IS NULL');
  p.push(LIMITE);
  const { rows } = await query(
    `SELECT mn.id, mn.project_id, p.nombre AS campus, mn.user_id, u.nombre AS tutora,
            mn.destinatario_nombre, mn.componente, mn.tipo, mn.asunto, mn.texto,
            mn.curso_moodle_id, mn.curso_nombre, mn.url, mn.creada_en_moodle_at, mn.leida_at,
            COUNT(*) OVER () AS total
       FROM moodle_notificaciones mn
       JOIN projects p ON p.id = mn.project_id
       LEFT JOIN users u ON u.id = mn.user_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY mn.creada_en_moodle_at DESC, mn.id DESC
      LIMIT $${p.length}`, p);
  let pendientes = 0;
  if (!userId) {
    const q = [];
    const w = ['user_id IS NULL'];
    if (projectIds) { q.push(projectIds); w.push(`project_id = ANY($${q.length}::int[])`); }
    const { rows: [c] } = await query(`SELECT COUNT(*)::int AS n FROM moodle_notificaciones WHERE ${w.join(' AND ')}`, q);
    pendientes = c?.n || 0;
  }
  return {
    avisos: rows.map(({ total: _total, ...r }) => ({
      ...r, id: Number(r.id), project_id: Number(r.project_id), user_id: r.user_id == null ? null : Number(r.user_id),
      curso_moodle_id: r.curso_moodle_id == null ? null : Number(r.curso_moodle_id),
    })),
    total: rows.length ? Number(rows[0].total) : 0,
    sinAsignar: pendientes,
    preparada: true,
  };
}

/**
 * Marca leídas las SUYAS (ids, o todas con `todas`). Las de otra tutora no se tocan aunque
 * lleguen sus ids. Pone al día la campana de cada curso afectado. Devuelve cuántas.
 */
export async function marcarLeidas(userId, { ids = null, todas = false } = {}) {
  if (!(await tablaLista())) return 0;
  if (!todas && !(Array.isArray(ids) && ids.length)) return 0;
  const { rows } = await query(
    `UPDATE moodle_notificaciones SET leida_at = NOW()
      WHERE user_id = $1 AND leida_at IS NULL AND ($2::boolean OR id = ANY($3::int[]))
      RETURNING project_id, curso_moodle_id`,
    [userId, Boolean(todas), todas ? [] : ids]);
  const tocados = new Map();
  for (const r of rows) {
    const pid = Number(r.project_id);
    const cid = r.curso_moodle_id == null ? null : Number(r.curso_moodle_id);
    tocados.set(claveDe(pid, cid), [pid, cid]);
  }
  for (const [pid, cid] of tocados.values()) await ponerAlDiaLaCampana(userId, pid, cid);
  return rows.length;
}
