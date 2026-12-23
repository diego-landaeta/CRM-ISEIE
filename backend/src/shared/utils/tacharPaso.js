import { query } from '../config/db.js';
import { PASO_CERRADO, INICIO_TACHADO } from './pasoCerrado.js';
import { EN_EL_PROCESO } from './enElProceso.js';
import { logger } from './logger.js';

/**
 * Registrar un contacto tacha el paso del proceso que toca.
 *
 * Diego, 22/12: «ponen interacción y no se tacha la interacción del proceso de
 * ventas para darlo listo; hay que ponerlo en automático cuando lo registren, y
 * si se registran dos seguidas el mismo día, no cuenta a los demás».
 *
 * Va en dos partes porque la regla de los contactos (pasoCerrado.js) puede
 * contar el que se está apuntando: qué paso toca se mira ANTES de apuntarlo, y
 * se tacha DESPUÉS. Ninguna de las dos puede tumbar el contacto: si fallan, se
 * queda apuntado y el paso se marca en la ficha.
 */

/** El paso que toca ahora: el primero por hacer. `null` si no queda ninguno. */
export async function pasoQueToca(leadId) {
  try {
    const { rows } = await query(
      `SELECT ls.id FROM lead_steps ls JOIN leads l ON l.id = ls.lead_id
        WHERE ls.lead_id = $1 AND ls.estado = 'pendiente'
          AND ${EN_EL_PROCESO('l')}
          AND NOT ${PASO_CERRADO('ls')}
        ORDER BY ls.orden LIMIT 1`,
      [leadId]
    );
    return rows[0]?.id || null;
  } catch (err) {
    logger.warn({ err: err.message, leadId }, 'No se pudo mirar el paso que toca');
    return null;
  }
}

/**
 * Tacha `pasoId` por el contacto `interaccionId`, si es el primero de su día
 * (en hora de Madrid): ni otro contacto anterior ni otro paso ya marcado.
 * La fecha del tachado es la del contacto.
 * @returns {Promise<number|null>} el paso tachado
 */
export async function tacharPaso(pasoId, interaccionId) {
  if (!pasoId || !interaccionId) return null;
  try {
    const { rows } = await query(
      `UPDATE lead_steps ls
          SET estado = 'hecho',
              hecho_at = GREATEST(LEAST(li.fecha, NOW()), TIMESTAMPTZ '${INICIO_TACHADO}'),
              hecho_por = li.created_by,
              updated_at = NOW()
         FROM lead_interactions li
        WHERE ls.id = $1 AND li.id = $2
          AND li.lead_id = ls.lead_id AND li.tipo <> 'nota' AND ls.estado = 'pendiente'
          AND NOT EXISTS (
            SELECT 1 FROM lead_interactions otra
             WHERE otra.lead_id = li.lead_id AND otra.id < li.id AND otra.tipo <> 'nota'
               AND (otra.fecha AT TIME ZONE 'Europe/Madrid')::date = (li.fecha AT TIME ZONE 'Europe/Madrid')::date)
          AND NOT EXISTS (
            SELECT 1 FROM lead_steps h
             WHERE h.lead_id = li.lead_id AND h.estado = 'hecho'
               AND (h.hecho_at AT TIME ZONE 'Europe/Madrid')::date = (li.fecha AT TIME ZONE 'Europe/Madrid')::date)
        RETURNING ls.id`,
      [pasoId, interaccionId]
    );
    return rows[0]?.id || null;
  } catch (err) {
    logger.warn({ err: err.message, pasoId, interaccionId }, 'No se pudo tachar el paso del contacto');
    return null;
  }
}
