import { AppError } from '../../shared/utils/AppError.js';
import * as service from './revision-formularios.service.js';
import { cruceSchema, exclusionSchema } from './revision-formularios.validation.js';

const validar = (schema, body) => {
  const r = schema.safeParse(body);
  if (!r.success) throw new AppError(r.error.issues[0]?.message || 'Datos inválidos', 400, 'VALIDATION_ERROR');
  return r.data;
};
const ruta = (fn) => async (req, res, next) => {
  try { res.json({ success: true, data: await fn(req) }); } catch (err) { next(err); }
};

export const ver = ruta((req) => service.pantalla(req.projectId));
export const revisar = ruta((req) => service.revisarCampus(req.projectId));
export const excluir = ruta((req) => service.excluir(req.projectId, validar(exclusionSchema, req.body), req.user.userId));
export const quitarExclusion = ruta((req) => {
  if (!/^[1-9]\d{0,8}$/.test(req.params.id)) throw new AppError('ID inválido', 400, 'INVALID_ID');
  return service.quitarExclusion(Number(req.params.id), req.projectId);
});
export const guardarCruce = ruta((req) => service.guardarCruce(req.projectId, validar(cruceSchema, req.body), req.user.userId));
