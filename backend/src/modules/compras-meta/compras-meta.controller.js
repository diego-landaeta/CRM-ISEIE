import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { exigirCampusSuyo } from '../../shared/utils/ambito.js';
import { logger } from '../../shared/utils/logger.js';
import * as service from './compras-meta.service.js';

export const ajustesSchema = z.object({
  activo: z.boolean().optional(),
  pixel_id: z.string().trim().regex(/^\d{8,25}$/, 'El ID del píxel son solo números').optional(),
  token: z.string().trim().min(20, 'Ese token no parece completo').max(1000).regex(/^\S+$/, 'El token no lleva espacios').optional(),
  moneda: z.string().regex(/^[A-Z]{3}$/, 'La moneda, con sus tres letras').optional(),
  privacidad_confirmada: z.literal(true).optional(),
}).strict();
export const pruebaSchema = z.object({ codigo: z.string().trim().regex(/^[A-Za-z0-9]{4,30}$/, 'Copia el código de «Probar eventos» de Meta') }).strict();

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

async function anotar(req, projectId, detalles) {
  try {
    await query('INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user.userId, 'compras_meta.ajustes', JSON.stringify({ project_id: projectId, ...detalles }), req.ip || null]);
  } catch (err) {
    logger.error({ err: err.message }, 'Compras a Meta: no se pudo anotar el cambio');
  }
}

export async function ver(req, res, next) {
  try { res.json({ success: true, data: await service.ver(await campusDe(req)) }); } catch (err) { next(err); }
}

export async function guardar(req, res, next) {
  try {
    const id = await campusDe(req);
    const d = leer(ajustesSchema, req.body);
    await service.guardar(id, d, req.user.userId);
    // El token, nunca: solo que se cambió.
    await anotar(req, id, { ...d, ...(d.token ? { token: 'cambiado' } : {}) });
    res.json({ success: true, data: await service.ver(id) });
  } catch (err) { next(err); }
}

export async function probar(req, res, next) {
  try {
    const id = await campusDe(req);
    res.json({ success: true, data: await service.probar(id, leer(pruebaSchema, req.body).codigo) });
  } catch (err) { next(err); }
}

export async function reenviar(req, res, next) {
  try {
    const id = await campusDe(req);
    const r = await service.reenviar(id);
    res.json({ success: true, data: { ...(await service.ver(id)), reenviadas: r } });
  } catch (err) { next(err); }
}
