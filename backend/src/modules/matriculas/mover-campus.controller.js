import * as service from './mover-campus.service.js';
import { moverCampusSchema } from './mover-campus.validation.js';
import { AppError } from '../../shared/utils/AppError.js';
import { veTodoElCrm, campusDeLaPersona } from '../../shared/utils/ambito.js';

async function campusPermitidosDe(req) {
  return veTodoElCrm(req.user) ? null : await campusDeLaPersona(req.user?.userId);
}

export async function vistaPrevia(req, res, next) {
  try {
    const matriculaId = parseInt(req.params.id, 10);
    const campusPermitidos = await campusPermitidosDe(req);
    const data = await service.vistaPrevia({ matriculaId, campusPermitidos });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function mover(req, res, next) {
  try {
    const matriculaId = parseInt(req.params.id, 10);
    const parsed = moverCampusSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message || 'Datos inválidos', 400, 'VALIDATION_ERROR');
    const campusPermitidos = await campusPermitidosDe(req);
    const data = await service.mover({
      matriculaId,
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
    const matriculaId = parseInt(req.params.id, 10);
    const data = await service.historialDeMovimientos({ matriculaId });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

