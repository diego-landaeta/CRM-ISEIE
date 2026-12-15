import { z } from 'zod';
import { AppError } from '../../shared/utils/AppError.js';
import * as service from './novedades.service.js';
import { PARA, rolesDePara } from './novedades.para.js';
import { rolesDe } from '../../shared/utils/roles.js';

// GET /api/novedades — todas las versiones, la actual primero. Cualquiera con sesión.
export async function listar(_req, res, next) {
  try { res.json({ success: true, data: service.listar() }); } catch (e) { next(e); }
}

// GET /api/novedades/:version/pdf
export async function pdf(req, res, next) {
  try {
    // «PDF para…»: un rol, `todo` (la versión entera) o, sin nada, los roles de quien lo baja.
    const para = String(req.query.para || '').trim();
    if (para && para !== 'todo' && !PARA[para]) throw new AppError('Ese destinatario no existe', 400, 'VALIDATION_ERROR');
    const { nombre, buffer } = await service.pdf(req.params.version, para ? rolesDePara(para) : rolesDe(req.user));
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="${nombre}"`);
    res.send(buffer);
  } catch (e) { next(e); }
}

// GET /api/novedades/:version/envios — a quién y cuándo se mandó.
export async function envios(req, res, next) {
  try { res.json({ success: true, data: await service.envios(req.params.version) }); } catch (e) { next(e); }
}

const enviarSchema = z.object({
  alcance: z.enum(['prueba', 'equipo']),
  correo: z.string().email().max(255).optional().nullable(),
  para: z.enum(Object.keys(PARA)).optional().nullable(),
});

const idsSchema = z.object({ ids: z.array(z.number().int().positive()).min(1) });

// POST /api/novedades/:version/enviar — «mándamelo a mí» o «al equipo».
export async function enviar(req, res, next) {
  try {
    const parsed = enviarSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError('Datos no válidos', 400, 'VALIDATION_ERROR');
    const r = await service.enviar(req.params.version, { ...parsed.data, userId: req.user.userId });
    res.json({ success: true, data: r });
  } catch (e) { next(e); }
}

// GET /api/novedades/:version/gestoras — gestoras y líderes activas, para elegir a quién mandárselo.
export async function gestoras(req, res, next) {
  try { res.json({ success: true, data: await service.candidatasGestoras(req.params.version) }); } catch (e) { next(e); }
}

// POST /api/novedades/:version/gestoras/preview — la vista previa, una por marca.
export async function previsualizarGestoras(req, res, next) {
  try {
    const parsed = idsSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError('Datos no válidos', 400, 'VALIDATION_ERROR');
    res.json({ success: true, data: await service.previsualizarGestoras(req.params.version, parsed.data.ids) });
  } catch (e) { next(e); }
}

// POST /api/novedades/:version/gestoras/enviar — a las elegidas que no lo tengan ya.
export async function enviarGestoras(req, res, next) {
  try {
    const parsed = idsSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError('Datos no válidos', 400, 'VALIDATION_ERROR');
    const r = await service.enviarGestoras(req.params.version, { ids: parsed.data.ids, userId: req.user.userId });
    res.json({ success: true, data: r });
  } catch (e) { next(e); }
}
