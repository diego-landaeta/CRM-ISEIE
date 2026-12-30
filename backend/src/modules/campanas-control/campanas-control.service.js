import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { PLATAFORMAS } from './plataformas.js';

/**
 * PAUSAR Y ACTIVAR CAMPAÑAS desde el CRM.
 *
 * Es dinero de verdad: un clic puede encender un gasto o parar las altas. Por eso:
 *   · nace apagado y se enciende por campus y por plataforma, desde la pantalla;
 *   · se toca UNA campaña cada vez, y solo su estado (ni presupuesto ni borrar);
 *   · antes se lee en la plataforma: si no está como la veía quien pulsa, no se toca;
 *   · después se vuelve a leer: «hecho» es que la plataforma lo dice, no que aceptó;
 *   · todo queda apuntado, también lo que falla, con quién y cuándo.
 */

const COLUMNA = { meta: 'meta_activo', google: 'google_activo' };
const RESULTADO = { pausar: 'pausada', activar: 'activa' };

async function ajustesDe(projectId) {
  const { rows } = await query('SELECT meta_activo, google_activo FROM campana_control_ajustes WHERE project_id = $1', [projectId]);
  return Object.fromEntries(Object.keys(PLATAFORMAS).map((p) => [p, rows[0]?.[COLUMNA[p]] === true]));
}

export async function ver(projectId) {
  const [activo, { rows: cambios }] = await Promise.all([
    ajustesDe(projectId),
    query(
      `SELECT c.id, c.plataforma, c.campaign_id, c.campaign_nombre, c.accion, c.motivo, c.resultado, c.error, c.created_at, u.nombre AS por
         FROM campana_control_cambios c LEFT JOIN users u ON u.id = c.user_id
        WHERE c.project_id = $1 ORDER BY c.id DESC LIMIT 50`, [projectId]),
  ]);
  return { activo, cambios };
}

export async function guardarAjuste(projectId, plataforma, activo, userId) {
  const col = COLUMNA[plataforma]; // de una lista cerrada: nunca llega texto de fuera
  await query(
    `INSERT INTO campana_control_ajustes (project_id, ${col}, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (project_id) DO UPDATE SET ${col} = EXCLUDED.${col}, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [projectId, activo, userId]
  );
}

/** Abre la línea del cambio. Una sola a la vez por campaña (índice único parcial). */
async function empezar({ projectId, plataforma, c, accion, motivo, userId }) {
  // Una que se quedó a medias (el proceso se reinició) no bloquea para siempre.
  await query(
    `UPDATE campana_control_cambios SET resultado = 'sin_confirmar', error = 'Se cortó a medias', terminado_at = NOW()
      WHERE plataforma = $1 AND campaign_id = $2 AND resultado = 'en_curso' AND created_at < NOW() - INTERVAL '3 minutes'`,
    [plataforma, c.campaign_id]);
  try {
    const { rows } = await query(
      `INSERT INTO campana_control_cambios (project_id, plataforma, campaign_id, campaign_nombre, accion, motivo, user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [projectId, plataforma, c.campaign_id, c.nombre, accion, motivo, userId]);
    return rows[0].id;
  } catch (err) {
    if (err.code === '23505') throw new AppError('Alguien está cambiando esta campaña ahora mismo. Espera un momento.', 409, 'CAMBIO_EN_CURSO');
    throw err;
  }
}

const terminar = (id, resultado, error = null) => query(
  'UPDATE campana_control_cambios SET resultado = $2, error = $3, terminado_at = NOW() WHERE id = $1',
  [id, resultado, error ? String(error).slice(0, 500) : null]);

/** Lo del CRM es un reflejo: si falla, el cambio está hecho igual y lo trae la sincronización. */
async function reflejar(p, c, estado) {
  try { await p.apuntar(c, estado); } catch (err) {
    logger.warn({ err: err.message, campaignId: c.campaign_id }, 'Control de campañas: no se pudo reflejar el estado');
  }
}

export async function cambiarEstado({ projectId, plataforma, campaignId, accion, estadoVisto, motivo = null, userId }) {
  const p = PLATAFORMAS[plataforma];
  if (!p) throw new AppError('Esa plataforma no se puede tocar desde este CRM', 400, 'PLATAFORMA');
  if (!(await ajustesDe(projectId))[plataforma]) {
    throw new AppError(`Pausar y activar campañas de ${p.nombre} está apagado en este campus.`, 409, 'CONTROL_APAGADO');
  }
  const c = await p.campana(projectId, campaignId);
  if (!c) throw new AppError('Campaña no encontrada en este campus', 404, 'NOT_FOUND');

  const quiero = RESULTADO[accion];
  const id = await empezar({ projectId, plataforma, c, accion, motivo, userId });
  let enviado = false;
  try {
    const conexion = await p.abrir(c);
    const antes = await p.leer(conexion, c);
    if (antes === 'otra') throw new AppError('La campaña está archivada o borrada en la plataforma: no se puede cambiar desde aquí.', 409, 'CAMPANA_NO_CAMBIABLE');
    if (antes === quiero) {
      await terminar(id, 'sin_cambio');
      await reflejar(p, c, antes);
      return { cambiada: false, estado: antes, mensaje: `Ya estaba ${antes}.` };
    }
    if (antes !== estadoVisto) throw new AppError(`En ${p.nombre} la campaña está ${antes}, no como la veías. Actualiza y vuelve a mirar.`, 409, 'ESTADO_DISTINTO');

    enviado = true;
    let falloAlPoner = null;
    try { await p.poner(conexion, c, quiero); } catch (err) { falloAlPoner = err; }
    // Un «no contesta» puede haber entrado: manda lo que diga la plataforma ahora.
    const seSabeQueNo = falloAlPoner && falloAlPoner.statusCode !== 504;
    if (seSabeQueNo) { enviado = false; throw falloAlPoner; }
    const despues = await p.leer(conexion, c);
    if (despues !== quiero) throw falloAlPoner || new AppError(`${p.nombre} aceptó el cambio, pero la campaña sigue ${despues}. Compruébalo allí.`, 502, 'SIN_CONFIRMAR');
    await terminar(id, 'hecho');
    enviado = false;
    await reflejar(p, c, despues);
    return { cambiada: true, estado: despues, mensaje: `Campaña ${despues}.` };
  } catch (err) {
    // Enviado y sin una respuesta clara: no se puede decir ni que sí ni que no.
    await terminar(id, enviado ? 'sin_confirmar' : 'error', err.message)
      .catch((e) => logger.error({ err: e.message, id }, 'Control de campañas: no se pudo cerrar la línea'));
    if (enviado) throw new AppError(`No se sabe si el cambio entró: míralo en ${p.nombre} antes de repetirlo. (${err.message})`, 502, 'SIN_CONFIRMAR');
    throw err;
  }
}
