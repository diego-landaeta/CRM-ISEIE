import { AppError } from '../../shared/utils/AppError.js';
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import * as ajustes from './avisos.ajustes.js';
import { avisosSchema } from './avisos.validation.js';

/**
 * Configuración → «Avisos del sistema» (gemela de CRM#1275): a quién llegan
 * los avisos de soporte y suscripciones, y la lista blanca de pruebas. Solo
 * super admin (`avisos_sistema.view`/`.edit`).
 */

function validar(schema, datos) {
  const r = schema.safeParse(datos);
  if (!r.success) throw new AppError(r.error.errors[0].message, 400, 'VALIDATION_ERROR');
  return r.data;
}

/** GET /api/avisos-sistema — cada aviso con su valor y de dónde sale. */
export async function verAvisos(req, res, next) {
  try {
    res.json({ success: true, data: await ajustes.leer() });
  } catch (err) { next(err); }
}

/**
 * PUT /api/avisos-sistema — guarda los cambios ({ cambios: { CLAVE: valor | null } });
 * null quita el de la pantalla y vuelve a mandar el servidor. Queda en el
 * Registro qué avisos se tocaron y quién, sin los valores.
 */
export async function guardarAvisos(req, res, next) {
  try {
    const { cambios } = validar(avisosSchema, req.body);
    const cambiadas = await ajustes.guardar(cambios, req.user.userId);
    if (cambiadas.length) {
      await anotarCambio(req, cambiadas);
      logger.info({ userId: req.user.userId, claves: cambiadas }, 'Avisos del sistema: cambiados desde la pantalla');
    }
    res.json({ success: true, data: { ...(await ajustes.leer()), cambiadas } });
  } catch (err) { next(err); }
}

/** El Registro (user_activity_log): qué avisos y quién. Nunca lanza. */
async function anotarCambio(req, claves) {
  try {
    await query(
      `INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, 'avisos_sistema.editar', $2, $3)`,
      [req.user?.userId || null, JSON.stringify({ claves }), req.ip || req.headers['x-forwarded-for'] || null]
    );
  } catch (err) {
    logger.error({ err: err.message }, 'Avisos del sistema: no se pudo anotar en el Registro');
  }
}