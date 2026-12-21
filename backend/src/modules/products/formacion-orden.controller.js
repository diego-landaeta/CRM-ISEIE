import { z } from 'zod';
import { AppError } from '../../shared/utils/AppError.js';
import { campusParaRecortar } from '../../shared/utils/ambito.js';
import * as Orden from './formacion-orden.service.js';

/**
 * Productos › Formaciones · «Ordenar 1…n» (CRM-ISEIE#876, gemela de CRM#1258). Permiso propio,
 * `products.ordenar_modulos`. Alcance: sus campus (`user_projects`); super admin
 * y soporte, todos. Lo de otros campus ni se cuenta ni se toca.
 */

// La pantalla manda `{ confirmar: true }`: sin eso no se renumera nada (la confirmación
// está en la pantalla, y esto evita que un POST vacío lo haga sin querer).
const ordenarSchema = z.object({ confirmar: z.literal(true) }).passthrough();

// GET /api/products/formaciones/orden-modulos
export async function verFueraDeOrden(req, res, next) {
  try {
    res.json({ success: true, data: await Orden.formacionesFueraDeOrden(await campusParaRecortar(req)) });
  } catch (err) { next(err); }
}

// POST /api/products/formaciones/orden-modulos  { confirmar: true }
export async function ordenarModulos(req, res, next) {
  try {
    if (!ordenarSchema.safeParse(req.body || {}).success) {
      throw new AppError('Falta confirmar la renumeración', 400, 'VALIDATION_ERROR');
    }
    const campus = await campusParaRecortar(req);
    const hecho = await Orden.ordenarModulos(campus, { userId: req.user?.userId, ip: req.ip });
    res.json({ success: true, data: { ...hecho, quedan: await Orden.formacionesFueraDeOrden(campus) } });
  } catch (err) { next(err); }
}
