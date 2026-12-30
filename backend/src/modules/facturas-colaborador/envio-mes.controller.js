import { z } from 'zod';
import { AppError } from '../../shared/utils/AppError.js';
import * as service from './envio-mes.js';

const id = z.number().int().positive().max(2147483647);
const fechaSchema = z.object({
  issuerId: id,
  // Hora de Madrid, tal como sale del campo; null = el último día a las 10:00.
  cuando: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/, 'Fecha u hora inválida').nullable(),
});
const personaSchema = z.object({ issuerId: id, colaboradorId: id, fuera: z.boolean() });
const ahoraSchema = z.object({ issuerId: id, colaboradorId: id.nullable().optional() });

function validar(schema, datos) {
  const r = schema.safeParse(datos ?? {});
  if (!r.success) throw new AppError(r.error.errors[0]?.message || 'Datos inválidos', 400, 'VALIDATION_ERROR');
  return r.data;
}

const accion = (fn) => async (req, res, next) => {
  try { res.json({ success: true, data: await fn(req) }); } catch (err) { next(err); }
};

export const ver = accion((req) => service.ver(req.user));
export const programar = accion((req) => service.programar(req.user, validar(fechaSchema, req.body)));
export const dejarFuera = accion((req) => service.dejarFuera(req.user, validar(personaSchema, req.body)));
export const enviarAhora = accion((req) => service.enviarAhora(req.user, validar(ahoraSchema, req.body)));
