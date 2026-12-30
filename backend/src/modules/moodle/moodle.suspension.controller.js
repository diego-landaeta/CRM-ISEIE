import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { alcanceComercial, dentroDelAlcance } from '../../shared/utils/roles.js';
import { campusDeLaPersona, campusDeTodos, exigirCampusSuyo, veTodoElCrm } from '../../shared/utils/ambito.js';
import { logger } from '../../shared/utils/logger.js';
import * as leadModel from '../leads/lead.model.js';
import * as service from './moodle.suspension.service.js';

const campus = z.number().int().positive();
export const suspenderSchema = z.object({
  project_id: campus,
  motivo: z.string({ required_error: 'Escribe el motivo' }).trim().min(5, 'Escribe el motivo').max(300, 'El motivo, como mucho 300 caracteres'),
}).strict();
export const reactivarSchema = z.object({ project_id: campus }).strict();
export const ajusteSchema = z.object({ activo: z.boolean() }).strict();

const leer = (schema, datos) => {
  const r = schema.safeParse(datos ?? {});
  if (!r.success) throw new AppError(r.error.issues[0]?.message || 'Datos no válidos', 400, 'VALIDATION_ERROR');
  return r.data;
};
const numero = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new AppError('ID no válido', 400, 'INVALID_ID');
  return n;
};

/** El alumno, si es de un campus y de una gestora que le tocan a quien pide. */
async function suAlumno(req) {
  const { rows: [l] } = await query(
    'SELECT id, project_id, responsable_id, email FROM leads WHERE id = $1 AND deleted_at IS NULL', [numero(req.params.leadId)]);
  if (!l) throw new AppError('Contacto no encontrado', 404, 'NOT_FOUND');
  await exigirCampusSuyo(req, l.project_id, 'Contacto no encontrado');
  if (!dentroDelAlcance(await alcanceComercial(req.user), l.responsable_id)) throw new AppError('Ese contacto es de otra gestora', 403, 'NO_ES_TUYO');
  return l;
}

/** En la ficha y en el registro. Ya está hecho en Moodle: si no se puede apuntar, se avisa y se sigue. */
async function anotar(req, lead, projectId, accion, nota) {
  try {
    await leadModel.createInteraction(lead.id, 'nota', nota, req.user.userId, null);
    await query('INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user.userId, accion, JSON.stringify({ lead_id: lead.id, project_id: projectId }), req.ip || null]);
  } catch (err) {
    logger.error({ err: err.message, leadId: lead.id, accion }, 'Suspensión manual: no se pudo anotar');
  }
}

export async function ver(req, res, next) {
  try {
    const lead = await suAlumno(req);
    const permitidos = veTodoElCrm(req.user) ? null : await campusDeLaPersona(req.user.userId);
    res.json({ success: true, data: await service.delAlumno(lead, permitidos) });
  } catch (err) { next(err); }
}

export async function suspender(req, res, next) {
  try {
    const lead = await suAlumno(req);
    const d = leer(suspenderSchema, req.body);
    await exigirCampusSuyo(req, d.project_id, 'Campus no encontrado');
    const r = await service.suspender({ lead, projectId: d.project_id, motivo: d.motivo, userId: req.user.userId });
    await anotar(req, lead, d.project_id, 'moodle.suspender', `Cuenta suspendida en Moodle desde el CRM. Motivo: ${d.motivo}`);
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
}

export async function reactivar(req, res, next) {
  try {
    const lead = await suAlumno(req);
    const d = leer(reactivarSchema, req.body);
    await exigirCampusSuyo(req, d.project_id, 'Campus no encontrado');
    const r = await service.reactivar({ lead, projectId: d.project_id, userId: req.user.userId });
    if (r.estado === 'reactivada') await anotar(req, lead, d.project_id, 'moodle.reactivar', 'Cuenta reactivada en Moodle desde el CRM.');
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
}

export async function verAjustes(req, res, next) {
  try { res.json({ success: true, data: await service.ajustes(await campusDeTodos(req)) }); } catch (err) { next(err); }
}

export async function guardarAjuste(req, res, next) {
  try {
    const projectId = numero(req.params.projectId);
    await exigirCampusSuyo(req, projectId, 'Campus no encontrado');
    const { activo } = leer(ajusteSchema, req.body);
    await service.guardarAjuste(projectId, activo, req.user.userId);
    res.json({ success: true, data: await service.ajustes(await campusDeTodos(req)) });
  } catch (err) { next(err); }
}
