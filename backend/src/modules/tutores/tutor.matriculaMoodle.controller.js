import { z } from 'zod';
import { AppError } from '../../shared/utils/AppError.js';
import { veTodoElCrm } from '../../shared/utils/ambito.js';
import * as campusTutor from './tutor.campus.js';
import { misCampus, exigirTutorDeMisCampus } from './tutor.acceso.js';
import {
  vistaPreviaMatricula, matricular, vistaPreviaQuitar, quitar, maxCursos,
} from './tutor.matriculaMoodle.js';

/*
  Matricular a un tutor como profesor en Moodle y quitárselo al retirarlo (CRM-ISEIE#1003
  y #1017). Las rutas piden `tutores.matricular_moodle`; aquí, DE QUIÉN y DE QUÉ CAMPUS,
  como sus cursos (#1018): un tutor de mis campus y solo sus campus que también son míos.
  Lo que no es mío es «no encontrado». Nadie se matricula ni se desmatricula a sí mismo.
*/

const ROL = z.string().trim().regex(/^[A-Za-z0-9_-]{1,100}$/, 'El rol no es válido.');
const cursosSchema = () => z.array(z.coerce.number().int().positive())
  .min(1, 'Elige al menos un curso.')
  .max(maxCursos(), `Como mucho ${maxCursos()} cursos de una vez, para no saturar el campus.`)
  .transform((xs) => [...new Set(xs)]);

async function tutorYCampus(req) {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('Tutor no encontrado', 404, 'NOT_FOUND');
  if (id === req.user?.userId && !veTodoElCrm(req.user)) {
    throw new AppError('No puedes cambiar tus propias matrículas de Moodle desde aquí.', 403, 'FORBIDDEN');
  }
  await exigirTutorDeMisCampus(req, id);
  if (!(await campusTutor.esTutor(id))) throw new AppError('Tutor no encontrado', 404, 'NOT_FOUND');
  const projectId = parseInt(req.params.projectId, 10);
  if (!Number.isInteger(projectId) || projectId <= 0) throw new AppError('Campus no válido', 400, 'VALIDATION_ERROR');
  const mios = await misCampus(req);
  if (mios !== null && !mios.includes(projectId)) throw new AppError('Campus no encontrado', 404, 'NOT_FOUND');
  return { id, projectId };
}

function valida(schema, datos) {
  const r = schema.safeParse(datos || {});
  if (!r.success) throw new AppError(r.error.issues[0]?.message || 'Datos no válidos', 400, 'VALIDATION_ERROR');
  return r.data;
}

const quien = (req) => ({
  porQuien: Number.isInteger(req.user?.userId) && req.user.userId > 0 ? req.user.userId : null,
  ip: req.ip || req.headers['x-forwarded-for'] || null,
});

// GET /api/tutores/:id/campus/:projectId/matricular-moodle — vista previa: cursos del campus, roles, en cuáles ya está
export async function verMatricula(req, res, next) {
  try {
    const { id, projectId } = await tutorYCampus(req);
    res.json({ success: true, data: await vistaPreviaMatricula(id, projectId) });
  } catch (err) { next(err); }
}

// POST /api/tutores/:id/campus/:projectId/matricular-moodle  { rol, cursos: [id] }
export async function hacerMatricula(req, res, next) {
  try {
    const { id, projectId } = await tutorYCampus(req);
    const d = valida(z.object({ rol: ROL, cursos: cursosSchema() }).strict(), req.body);
    res.json({ success: true, data: await matricular(id, projectId, { rol: d.rol, cursoIds: d.cursos }, quien(req)) });
  } catch (err) { next(err); }
}

// GET /api/tutores/:id/campus/:projectId/quitar-moodle — vista previa: qué se le quitaría y qué no
export async function verQuitar(req, res, next) {
  try {
    const { id, projectId } = await tutorYCampus(req);
    res.json({ success: true, data: await vistaPreviaQuitar(id, projectId) });
  } catch (err) { next(err); }
}

// POST /api/tutores/:id/campus/:projectId/quitar-moodle  { cursos: [id] } — solo a un tutor retirado
export async function hacerQuitar(req, res, next) {
  try {
    const { id, projectId } = await tutorYCampus(req);
    const d = valida(z.object({ cursos: cursosSchema() }).strict(), req.body);
    res.json({ success: true, data: await quitar(id, projectId, { cursoIds: d.cursos }, quien(req)) });
  } catch (err) { next(err); }
}
