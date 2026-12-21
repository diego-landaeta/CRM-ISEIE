import { tienePermiso } from '../../shared/middleware/permissions.js';
import { z } from 'zod';
import { AppError } from '../../shared/utils/AppError.js';
import * as Formacion from './formacion.service.js';
import {
  campusConectado, comprobarDesbloqueo, desbloqueoGuardado, diferenciasDelCampus, enlaceAlCurso, llevarAMoodle as llevar,
  moodleDisponible, traerDesbloqueoDeMoodle, vistaPrevia,
} from './formacion.moodle.js';

/**
 * Productos › Formaciones (CRM#1113): crear y editar una formación con sus
 * módulos desde una sola pantalla. El campus lo fija `projectAccess` (solo los
 * de quien pide) y el servicio comprueba que la formación sea de ese campus.
 */

const ver = async (req, id) => {
  const [formacion, puedeMoodle, conectado] = await Promise.all([
    Formacion.verFormacion(id, req.projectId, { conPorcentajes: await tienePermiso(req, 'tutores.gestionar') }),
    tienePermiso(req, 'moodle.crear_cursos'),
    campusConectado(req.projectId),
  ]);
  // Fase 2: si se puede llevar a Moodle desde aquí (interruptor + plugin + permiso) y si el
  // campus tiene su Moodle conectado. La pantalla solo enseña el botón con las dos cosas.
  // Con la dirección del campus, el enlace a cada curso unido.
  const disponible = moodleDisponible() && puedeMoodle;
  return {
    ...formacion,
    cursos_moodle: formacion.cursos_moodle.map((c) => ({ ...c, url: enlaceAlCurso(conectado.url, Number(c.curso_moodle_id)) })),
    moodle: { disponible, conectado: conectado.conectado },
    // CRM#873: lo último leído en Moodle de los días de «se desbloquea», comparado con los de
    // aquí, para avisar en cada módulo. Sin preguntar a Moodle; null sin un único curso unido.
    desbloqueo_moodle: disponible ? await desbloqueoGuardado(id, req.projectId, formacion.modulos) : null,
  };
};

// GET /api/products/:id/formacion?projectId=
export async function verFormacion(req, res, next) {
  try {
    res.json({ success: true, data: await ver(req, Number(req.params.id)) });
  } catch (err) { next(err); }
}

// POST /api/products/formacion  { projectId, nombre, tipo_formacion, …, modulos: [] }
export async function crearFormacion(req, res, next) {
  try {
    const id = await Formacion.crearFormacion(req.projectId, req.body, { userId: req.user?.userId, ip: req.ip });
    res.status(201).json({ success: true, data: await ver(req, id) });
  } catch (err) { next(err); }
}

// PUT /api/products/:id/formacion  { projectId, nombre, …, modulos: [{ id?, titulo, horas, descripcion }] }
export async function guardarFormacion(req, res, next) {
  try {
    const id = Number(req.params.id);
    await Formacion.guardarFormacion(id, req.projectId, req.body, { userId: req.user?.userId, ip: req.ip });
    res.json({ success: true, data: await ver(req, id) });
  } catch (err) { next(err); }
}

// Lo que se puede elegir en la ficha antes de crear: la categoría (0 = la de por defecto del
// Moodle) y el nombre corto. Sin ellos, los del campus (Integraciones) y la regla.
const moodleSchema = z.object({
  categoria: z.coerce.number().int().nonnegative().max(2147483647).nullable().optional(),
  nombre_corto: z.string().trim().max(250).nullable().optional(),
});

// GET /api/products/:id/formacion/moodle?projectId=
// Fase 2: qué se va a crear o actualizar en Moodle, antes de pulsar. Solo lee.
export async function verMoodle(req, res, next) {
  try {
    res.json({ success: true, data: await vistaPrevia(Number(req.params.id), req.projectId) });
  } catch (err) { next(err); }
}

// POST /api/products/:id/formacion/moodle  { projectId, categoria?, nombre_corto? }
// Fase 2 (CRM#1113): crea o actualiza su curso de Moodle, con una sección por módulo.
export async function llevarAMoodle(req, res, next) {
  try {
    const d = moodleSchema.safeParse(req.body || {});
    if (!d.success) throw new AppError('La categoría o el nombre corto no son válidos', 400, 'VALIDATION_ERROR');
    const id = Number(req.params.id);
    const curso = await llevar(id, req.projectId, {
      categoria: d.data.categoria ?? null, nombreCorto: d.data.nombre_corto || null, userId: req.user?.userId, ip: req.ip,
    });
    res.json({ success: true, data: { curso, formacion: await ver(req, id) } });
  } catch (err) { next(err); }
}

// POST /api/products/:id/formacion/moodle/desbloqueo  { projectId }
// CRM#873 · «Comprobar ahora»: vuelve a leer en Moodle los días de «se desbloquea» y los apunta.
export async function comprobarDesbloqueoMoodle(req, res, next) {
  try {
    res.json({ success: true, data: await comprobarDesbloqueo(Number(req.params.id), req.projectId) });
  } catch (err) { next(err); }
}

const traerSchema = z.object({
  modulo_ids: z.array(z.coerce.number().int().positive()).min(1).max(100).nullable().optional(),
});

// POST /api/products/:id/formacion/moodle/desbloqueo/traer  { projectId, modulo_ids? }
// CRM#873 · «Traer lo de Moodle»: copia al CRM los días que tienen en Moodle esos módulos (o todos
// los distintos). Cambia la formación, no Moodle.
export async function traerDesbloqueoMoodle(req, res, next) {
  try {
    const d = traerSchema.safeParse(req.body || {});
    if (!d.success) throw new AppError('Los módulos no son válidos', 400, 'VALIDATION_ERROR');
    const id = Number(req.params.id);
    const traidos = await traerDesbloqueoDeMoodle(id, req.projectId, {
      moduloIds: d.data.modulo_ids ?? null, userId: req.user?.userId, ip: req.ip,
    });
    res.json({ success: true, data: { traidos, formacion: await ver(req, id) } });
  } catch (err) { next(err); }
}

// GET /api/products/formaciones/desbloqueo?projectId=
// CRM#873 · El listado: cuántos módulos tienen otros días en Moodle, por formación, según lo
// último leído. No pregunta a Moodle.
export async function diferenciasDesbloqueoDelCampus(req, res, next) {
  try {
    res.json({ success: true, data: await diferenciasDelCampus(req.projectId) });
  } catch (err) { next(err); }
}
