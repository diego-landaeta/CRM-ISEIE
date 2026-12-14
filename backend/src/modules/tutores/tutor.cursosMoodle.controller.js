import { z } from 'zod';
import { AppError } from '../../shared/utils/AppError.js';
import { query } from '../../shared/config/db.js';
import * as campusTutor from './tutor.campus.js';
import { misCampus, exigirTutorDeMisCampus } from './tutor.acceso.js';
import { campusParaVerCursos, cursosEnElCampus } from './tutor.cursosMoodle.js';

/*
  Los cursos de Moodle del tutor, con su rol (CRM#1426 / CRM-ISEIE#1018). La ruta pide
  `tutores.cursos_moodle`; aquí, DE QUIÉN y DE QUÉ CAMPUS: un tutor de mis campus, y solo
  sus campus que también son míos (como su cuenta de Moodle, #689 punto 2). Lo que no es
  mío es «no encontrado». Super admin y soporte, todo.
*/

const paginaSchema = z.object({
  pagina: z.coerce.number().int().min(1).max(1000).default(1),
  actualizar: z.enum(['0', '1']).optional(),
});

async function tutorDeLaRuta(req) {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('Tutor no encontrado', 404, 'NOT_FOUND');
  await exigirTutorDeMisCampus(req, id);
  if (!(await campusTutor.esTutor(id))) throw new AppError('Tutor no encontrado', 404, 'NOT_FOUND');
  return id;
}

// GET /api/tutores/:id/cursos-moodle — sus campus que puedo mirar (sin llamar a Moodle)
export async function campusConCursos(req, res, next) {
  try {
    const id = await tutorDeLaRuta(req);
    // `activo`: si está retirado, la ficha ofrece quitarle los cursos en Moodle (#1017).
    const { rows: [u] } = await query('SELECT active FROM users WHERE id = $1', [id]);
    res.json({ success: true, data: { campus: await campusParaVerCursos(id, await misCampus(req)), activo: u?.active !== false } });
  } catch (err) { next(err); }
}

// GET /api/tutores/:id/campus/:projectId/cursos-moodle?pagina=&actualizar=1 — sus cursos en ese campus, con su rol
export async function cursosDelCampus(req, res, next) {
  try {
    const id = await tutorDeLaRuta(req);
    const projectId = parseInt(req.params.projectId, 10);
    if (!Number.isInteger(projectId) || projectId <= 0) throw new AppError('Campus no válido', 400, 'VALIDATION_ERROR');
    const mios = await misCampus(req);
    if (mios !== null && !mios.includes(projectId)) throw new AppError('Campus no encontrado', 404, 'NOT_FOUND');
    const parsed = paginaSchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message || 'Datos no válidos', 400, 'VALIDATION_ERROR');
    const datos = await cursosEnElCampus(id, projectId, {
      pagina: parsed.data.pagina, actualizar: parsed.data.actualizar === '1',
    });
    res.json({ success: true, data: datos });
  } catch (err) { next(err); }
}
