import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';
import * as ritmo from '../../shared/services/moodle.ritmo.js';
import { estadoDelLimitador } from '../../shared/services/moodle.limitador.js';

/**
 * Integraciones › Moodle › «Ritmo de llamadas» (CRM-ISEIE#868, gemela de CRM#1244).
 *
 * El freno común a las llamadas del CRM a los Moodle (moodle.limitador.js), las
 * repeticiones cuando la base del campus no admite más conexiones y el desfase de las
 * tareas, desde la pantalla y sin `.env`. Es de TODO el CRM, no de un campus: por eso no
 * pasa por `projectAccess` ni por `config_public` de la integración.
 *
 *   GET  ver: los valores, de dónde sale cada uno y, de solo lectura, lo que está pasando
 *        (llamadas en la última hora, la cola y los «Database connection failed»).
 *   PUT  guardar `{ cambios: { CLAVE: número | null } }`: null vuelve al valor de serie.
 *        Pide `integrations.moodle_ritmo`. Cada cambio queda en el Registro.
 */

// GET /api/integrations/moodle/ritmo
export async function ver(_req, res, next) {
  try {
    const datos = await ritmo.leer();
    res.json({ success: true, data: { ...datos, estado: estadoDelLimitador() } });
  } catch (err) { next(err); }
}

const guardarSchema = z.object({
  cambios: z.record(z.string(), z.number().nullable()),
}).strict();

/** Anota el cambio en el Registro (`user_activity_log`). Nunca rompe el guardado. */
async function anotarCambio(req, details) {
  try {
    await query(
      `INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user?.userId || null, 'integracion.moodle.ritmo', JSON.stringify(details),
        req.ip || req.headers['x-forwarded-for'] || null]
    );
  } catch (err) {
    logger.error({ err: err.message }, 'Integraciones Moodle: no se pudo anotar el cambio del ritmo de llamadas');
  }
}

// PUT /api/integrations/moodle/ritmo  { cambios: { MOODLE_LLAMADAS_POR_SEGUNDO: 2, MOODLE_REINTENTO_MS: null } }
export async function guardar(req, res, next) {
  try {
    const d = guardarSchema.safeParse(req.body || {});
    if (!d.success) {
      throw new AppError('Los valores no son válidos: cada uno, un número entero o null para volver al valor de serie.', 400, 'VALIDATION_ERROR');
    }
    const cambios = await ritmo.guardar(d.data.cambios, req.user?.userId || null);
    if (cambios.length) await anotarCambio(req, { servicio: 'moodle', cambios });
    const datos = await ritmo.leer();
    res.json({ success: true, data: { ...datos, estado: estadoDelLimitador() }, cambios: cambios.length });
  } catch (err) { next(err); }
}
