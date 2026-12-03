/*
  CONSULTAS · un solo aviso de plazo por tutora y campus (CRM#1254 / CRM-ISEIE#872).

  Antes, cada consulta cerca del plazo creaba su propio «Un alumno espera respuesta», y una
  tutora con muchas acumulaba la campana. Ahora:

    · «cerca del plazo» (al tutor): UN aviso abierto por tutor y campus, «Tienes N consultas
      cerca del plazo», con la lista. Metadata: { project_id, tutor_id, consulta_ids, total }.
    · «fuera de plazo» (a administración): UN aviso abierto por campus, con la lista y el
      tutor de cada una. Metadata: { project_id, consulta_ids, total }.

  El aviso se calcula siempre desde la base: las consultas abiertas, pasadas del umbral. Así
  el mismo código sirve para crearlo, ponerlo al día (entran más, o se responde una) y
  retirarlo (no queda ninguna, con `resolverAvisos` y su motivo). Si entran consultas nuevas
  vuelve a salir como no leído; si solo salen, se actualiza sin molestar.

  Nunca falla hacia fuera: quien llama (responder, cerrar) no puede romperse por el aviso.
*/
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { notifyUsers, resolverAvisos } from '../notifications/notifications.service.js';

export const ESPERA = 'COALESCE(c.espera_desde, c.entrada_at)';

/** Cuántas consultas se nombran en el texto del aviso; el resto, «y N más». */
const EN_EL_TEXTO = 5;

export const horasTexto = (h) => (h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} días`);

/** Las abiertas con tutor, pasadas del umbral del recordatorio, de ese tutor y campus. */
export async function pendientesDelTutor(tutorId, projectId, ahora, horas) {
  const { rows } = await query(
    `SELECT c.id, c.alumno_nombre, c.curso_nombre, ${ESPERA} AS espera,
            EXTRACT(EPOCH FROM ($3::timestamptz - ${ESPERA})) / 3600.0 AS horas
       FROM consultas c
      WHERE c.estado = 'abierta' AND c.tutor_id = $1 AND c.project_id = $2
        AND ${ESPERA} <= $3::timestamptz - make_interval(secs => $4::float8 * 3600)
      ORDER BY ${ESPERA}, c.id`,
    [tutorId, projectId, ahora, horas]);
  return rows.map((r) => ({ ...r, id: Number(r.id), horas: Number(r.horas) }));
}

/** Las abiertas (con o sin tutor) pasadas del umbral de administración de ese campus. */
export async function pendientesDelCampus(projectId, ahora, horas) {
  const { rows } = await query(
    `SELECT c.id, c.alumno_nombre, c.curso_nombre, c.tutor_id, u.nombre AS tutor_nombre, ${ESPERA} AS espera,
            EXTRACT(EPOCH FROM ($2::timestamptz - ${ESPERA})) / 3600.0 AS horas
       FROM consultas c
       LEFT JOIN users u ON u.id = c.tutor_id
      WHERE c.estado = 'abierta' AND c.project_id = $1
        AND ${ESPERA} <= $2::timestamptz - make_interval(secs => $3::float8 * 3600)
      ORDER BY ${ESPERA}, c.id`,
    [projectId, ahora, horas]);
  return rows.map((r) => ({ ...r, id: Number(r.id), horas: Number(r.horas) }));
}

const nombre = (c) => c.alumno_nombre || 'Un alumno';

function lista(cs, linea) {
  const vistas = cs.slice(0, EN_EL_TEXTO).map(linea).join('; ');
  return cs.length > EN_EL_TEXTO ? `${vistas}; y ${cs.length - EN_EL_TEXTO} más` : vistas;
}

/** El texto del aviso al tutor. */
export function textoCerca(cs, campus, plazoHoras) {
  const n = cs.length;
  const pasadas = cs.filter((c) => c.horas >= plazoHoras).length;
  return {
    title: n === 1 ? 'Tienes 1 consulta cerca del plazo' : `Tienes ${n} consultas cerca del plazo`,
    message: `${campus} · ${lista(cs, (c) => `${nombre(c)} (${horasTexto(c.horas)})`)}`
     
      + (pasadas ? `. ${pasadas === 1 ? 'Una ya pasa' : `${pasadas} ya pasan`} del plazo de ${plazoHoras} h` : `. Plazo: ${plazoHoras} h`),
    link_path: n === 1 ? `/consultas/${cs[0].id}` : '/consultas',
  };
}

/** El texto del aviso a administración. */
export function textoFuera(cs, campus, plazoHoras) {
  const n = cs.length;
  return {
    title: n === 1 ? 'Hay 1 consulta fuera de plazo' : `Hay ${n} consultas fuera de plazo`,
    message: `${campus} · ${lista(cs, (c) => `${nombre(c)} (${c.tutor_nombre ? `tutor: ${c.tutor_nombre}` : 'sin tutor'}, ${horasTexto(c.horas)})`)}`
      + `. Plazo ${plazoHoras} h; puedes reasignarlas.`,
    link_path: n === 1 ? `/consultas/${cs[0].id}` : '/consultas',
  };
}

/** Los avisos agrupados abiertos de ese tipo y clave (el más reciente primero). */
async function abiertosDe(type, projectId, tutorId) {
  const { rows } = await query(
    `SELECT id, metadata FROM admin_notifications
      WHERE type = $1 AND metadata ? 'consulta_ids' AND NOT (metadata ? 'resuelta_at')
        AND (metadata->>'project_id')::int = $2
        AND ($3::int IS NULL OR (metadata->>'tutor_id')::int = $3)
      ORDER BY id DESC`,
    [type, projectId, tutorId]);
  return rows.map((r) => ({ id: Number(r.id), metadata: r.metadata || {} }));
}

/**
 * Pone al día el aviso agrupado: lo crea si hace falta, lo actualiza si ya hay uno o lo
 * retira si no queda ninguna consulta. Devuelve el aviso (o null).
 *   type, projectId, tutorId (solo el «cerca»), consultas (las pendientes ahora),
 *   destinatarios, texto ({title, message, link_path}), motivoSiVacio.
 */
export async function sincronizarAviso({
  type, projectId, tutorId = null, consultas, destinatarios, texto, ahora = new Date(), motivoSiVacio = 'al_dia', hayNuevas = false,
}) {
  try {
    const abiertos = await abiertosDe(type, projectId, tutorId);
    const [actual, ...sobrantes] = abiertos;
    if (sobrantes.length) await resolverAvisos(sobrantes.map((a) => a.id), 'duplicado', ahora);
    if (!consultas.length || !destinatarios.length) {
      if (actual) await resolverAvisos([actual.id], motivoSiVacio, ahora);
      return null;
    }
    const idsAhora = consultas.map((c) => c.id);
    const metadata = {
      project_id: projectId, ...(tutorId ? { tutor_id: tutorId } : {}), consulta_ids: idsAhora, total: idsAhora.length,
    };
    if (!actual) {
      return await notifyUsers({
        targetUserIds: destinatarios, type, title: texto.title, message: texto.message, link_path: texto.link_path, metadata,
      });
    }
    const antes = new Set((actual.metadata.consulta_ids || []).map(Number));
    const entranNuevas = hayNuevas || idsAhora.some((id) => !antes.has(id));
    // Si entran más, vuelve a salir como no leído y sube; si solo salen, se queda como estaba.
    await query(
      `UPDATE admin_notifications
          SET title = $2, message = $3, link_path = $4, target_user_ids = $5::int[],
              metadata = metadata || $6::jsonb,
              read_by_user_ids = CASE WHEN $7::boolean THEN '{}'::int[] ELSE read_by_user_ids END,
              created_at = CASE WHEN $7::boolean THEN $8::timestamptz ELSE created_at END
        WHERE id = $1`,
      [actual.id, texto.title, texto.message, texto.link_path, destinatarios, JSON.stringify(metadata), entranNuevas, ahora]);
    return { id: actual.id };
  } catch (err) {
    logger.warn({ type, projectId, tutorId, err: err.message }, 'consultas: no se ha podido poner al día el aviso de plazo');
    return null;
  }
}

/** Los avisos agrupados abiertos que nombran a esa consulta. */
export async function gruposConConsulta(consultaId) {
  const { rows } = await query(
    `SELECT id, type, metadata FROM admin_notifications
      WHERE type = ANY($1::text[]) AND metadata ? 'consulta_ids' AND NOT (metadata ? 'resuelta_at')
        AND metadata->'consulta_ids' @> to_jsonb($2::int)`,
    [['consulta_cerca_del_plazo', 'consulta_fuera_de_plazo'], consultaId]);
  return rows.map((r) => ({ id: Number(r.id), type: r.type, metadata: r.metadata || {} }));
}
