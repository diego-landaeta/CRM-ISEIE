import { AppError } from '../../shared/utils/AppError.js';
import { tienePermiso } from '../../shared/middleware/permissions.js';
import * as service from './automatizaciones.service.js';
import { crearSchema, cambiarSchema } from './automatizaciones.validation.js';

const idDe = (v) => {
  if (!/^\d{1,9}$/.test(String(v))) throw new AppError('ID inválido', 400, 'INVALID_ID');
  return Number(v);
};
const validar = (schema, body) => {
  const r = schema.safeParse(body);
  if (!r.success) throw new AppError(r.error.issues[0]?.message || 'Datos inválidos', 400, 'VALIDATION_ERROR');
  return r.data;
};
const ruta = (fn, estado = 200) => async (req, res, next) => {
  try { res.status(estado).json({ success: true, data: await fn(req) ?? null }); } catch (err) { next(err); }
};

export const listar = ruta(async (req) => {
  const [reglas, opciones, puedeEditar] = await Promise.all([
    service.listar(req.projectId), service.opciones(req.projectId), tienePermiso(req, 'automatizaciones.edit'),
  ]);
  return { reglas, opciones, puede_editar: puedeEditar };
});
export const ejecuciones = ruta((req) => service.ejecuciones(idDe(req.params.id), req.projectId));
export const simular = ruta((req) => service.simular(idDe(req.params.id), req.projectId));
export const crear = ruta((req) => service.crear(req.projectId, validar(crearSchema, req.body), req.user.userId), 201);
export const cambiar = ruta((req) => service.cambiar(idDe(req.params.id), req.projectId, validar(cambiarSchema, req.body), req.user.userId));
export const borrar = ruta((req) => service.borrar(idDe(req.params.id), req.projectId));
export const reintentar = ruta((req) => service.reintentar(idDe(req.params.ejecucionId), req.projectId));
