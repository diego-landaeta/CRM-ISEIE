import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { exigirCampusSuyo } from '../../shared/utils/ambito.js';
import { logger } from '../../shared/utils/logger.js';
import * as service from './campanas-control.service.js';
import { PLATAFORMAS } from './plataformas.js';

const plataforma = z.enum(Object.keys(PLATAFORMAS), { errorMap: () => ({ message: 'Esa plataforma no se puede tocar desde este CRM' }) });

export const ajustesSchema = z.object({ plataforma, activo: z.boolean() }).strict();
export const cambioSchema = z.object({
  plataforma,
  campaign_id: z.string().regex(/^\d{5,30}$/, 'El identificador de la campaña no es válido'),
  accion: z.enum(['pausar', 'activar']),
  // Lo que veía quien pulsa. Si en la plataforma ya es otra cosa, no se toca.
  estado_visto: z.enum(['activa', 'pausada']),
  motivo: z.string().trim().max(300, 'El motivo, como mucho 300 caracteres').optional().default(''),
}).strict();

const leer = (schema, datos) => {
  const r = schema.safeParse(datos ?? {});
  if (!r.success) throw new AppError(r.error.issues[0]?.message || 'Datos no válidos', 400, 'VALIDATION_ERROR');
  return r.data;
};

async function campusDe(req) {
  const id = Number(req.params.projectId);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('Campus no válido', 400, 'INVALID_ID');
  await exigirCampusSuyo(req, id, 'Campus no encontrado');
  return id;
}

/** También en el registro general: quién, qué campaña y qué. Sin claves. */
async function anotar(req, accion, detalles) {
  try {
    await query('INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user.userId, accion, JSON.stringify(detalles), req.ip || null]);
  } catch (err) {
    logger.error({ err: err.message, accion }, 'Control de campañas: no se pudo anotar en el registro');
  }
}

/** GET /:projectId — qué está encendido y los últimos cambios. */
export async function ver(req, res, next) {
  try {
    res.json({ success: true, data: await service.ver(await campusDe(req)) });
  } catch (err) { next(err); }
}

/** PUT /:projectId/ajustes — enciende o apaga una plataforma en el campus. */
export async function guardarAjustes(req, res, next) {
  try {
    const projectId = await campusDe(req);
    const d = leer(ajustesSchema, req.body);
    await service.guardarAjuste(projectId, d.plataforma, d.activo, req.user.userId);
    await anotar(req, 'campanas.ajuste', { project_id: projectId, plataforma: d.plataforma, activo: d.activo });
    res.json({ success: true, data: await service.ver(projectId) });
  } catch (err) { next(err); }
}

/** POST /:projectId/cambios — pausa o activa UNA campaña. */
export async function cambiar(req, res, next) {
  try {
    const projectId = await campusDe(req);
    const d = leer(cambioSchema, req.body);
    const r = await service.cambiarEstado({
      projectId, plataforma: d.plataforma, campaignId: d.campaign_id, accion: d.accion,
      estadoVisto: d.estado_visto, motivo: d.motivo || null, userId: req.user.userId,
    });
    if (r.cambiada) await anotar(req, 'campanas.cambio', { project_id: projectId, plataforma: d.plataforma, campaign_id: d.campaign_id, accion: d.accion });
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
}
