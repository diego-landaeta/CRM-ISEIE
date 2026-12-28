import * as service from '../matriculas/mover-campus.service.js';
import { moverCampusSchema } from '../matriculas/mover-campus.validation.js';
import { AppError } from '../../shared/utils/AppError.js';
import { veTodoElCrm, campusDeLaPersona } from '../../shared/utils/ambito.js';
import { findByConversion } from '../matriculas/matricula.model.js';

/**
 * «Mover a otro campus» desde la ficha de la VENTA (CRM-ISEIE#845): mueve la
 * venta y su matrícula asociada. Si la venta no tiene matrícula, no hay nada
 * que mover por aquí (no es «mover una venta suelta»).
 */
async function campusPermitidosDe(req) {
  return veTodoElCrm(req.user) ? null : await campusDeLaPersona(req.user?.userId);
}

async function matriculaDeLaVenta(conversionId) {
  const m = await findByConversion(conversionId);
  if (!m) throw new AppError('Esta venta no tiene una matrícula asociada: no hay nada que mover', 404, 'SIN_MATRICULA');
  return m;
}

export async function vistaPrevia(req, res, next) {
  try {
    const conversionId = parseInt(req.params.id, 10);
    const m = await matriculaDeLaVenta(conversionId);
    const campusPermitidos = await campusPermitidosDe(req);
    const data = await service.vistaPrevia({ matriculaId: m.id, campusPermitidos });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function mover(req, res, next) {
  try {
    const conversionId = parseInt(req.params.id, 10);
    const m = await matriculaDeLaVenta(conversionId);
    const parsed = moverCampusSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message || 'Datos inválidos', 400, 'VALIDATION_ERROR');
    const campusPermitidos = await campusPermitidosDe(req);
    const data = await service.mover({
      matriculaId: m.id,
      campusDestinoId: parsed.data.campus_destino_id,
      motivo: parsed.data.motivo,
      abonarFacturaIds: parsed.data.abonar_facturas,
      userId: req.user?.userId ?? null,
      campusPermitidos,
    });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function movimientos(req, res, next) {
  try {
    const conversionId = parseInt(req.params.id, 10);
    const data = await service.historialDeMovimientos({ conversionId });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

