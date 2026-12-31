import { AppError } from '../../shared/utils/AppError.js';
import { tienePermiso } from '../../shared/middleware/permissions.js';
import * as servicio from './horas.service.js';
import * as v from './horas.validation.js';
import { instaladores as losInstaladores } from './horas.instalador.js';

function validar(schema, datos, status = 400) {
  const r = schema.safeParse(datos);
  if (!r.success) throw new AppError(r.error.errors[0].message, status, 'VALIDATION_ERROR');
  return r.data;
}

const responder = (fn) => async (req, res, next) => {
  try {
    res.json({ success: true, data: await fn(req) });
  } catch (err) { next(err); }
};

// ── El contador ────────────────────────────────────────────────────────────
export const ensayoDeBorrado = responder((req) => servicio.ensayoDeBorrado(req.user));
export const entrar = responder((req) => servicio.entrar({ ...validar(v.entrarSchema, req.body || {}), ip: req.ip }));
export const salir = responder(async (req) => { await servicio.salir(req.horas); return null; });
export const estado = responder((req) => servicio.estado(req.horas));
export const aceptar = responder(async (req) => {
  await servicio.aceptar(req.horas, { ...validar(v.aceptarSchema, req.body || {}), ip: req.ip });
  return null;
});
// 422 y no 400: con 409 y 422 el contador aparta ese envío y sigue.
export const tramo = responder((req) => servicio.guardarTramo(req.horas, validar(v.tramoSchema, req.body || {}, 422)));
export const captura = responder(async (req) => {
  const datos = validar(v.capturaSchema, { ...req.query, id: req.params.id }, 422);
  await servicio.guardarCaptura(req.horas, datos, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
  return null;
});

export const instaladores = responder(async () => losInstaladores());

// ── Tareas propias ─────────────────────────────────────────────────────────
// Las mismas para el contador (`req.horas`) y para la sesión del CRM (`req.user`).
const quien = (req) => req.horas || req.user;
export const misTareas = responder((req) => servicio.misTareas(quien(req)));
export const crearTarea = responder((req) => servicio.crearTarea(quien(req), validar(v.tareaSchema, req.body || {}, 422)));
export const cambiarTarea = responder((req) => servicio.cambiarTarea(
  quien(req), validar(v.idSchema, req.params, 422).id, validar(v.cambioDeTareaSchema, req.body || {}, 422),
));
export const quitarTarea = responder((req) => servicio.quitarTarea(quien(req), validar(v.idSchema, req.params, 422).id));
export const tareas = responder(async (req) => servicio.verTareas(
  req.user, validar(v.tareasSchema, req.query), await tienePermiso(req, 'horas.view'),
));

// ── Con sesión del CRM ─────────────────────────────────────────────────────
export const tramos = responder(async (req) => servicio.verTramos(
  req.user, validar(v.tramosSchema, req.query), await tienePermiso(req, 'horas.view'),
));
export const equipo = responder((req) => servicio.verEquipo(req.user, validar(v.tramosSchema, req.query)));
export const ahora = responder((req) => servicio.verAhora(req.user));
export async function equipoExcel(req, res, next) {
  try {
    const periodo = validar(v.tramosSchema, req.query);
    const libro = await servicio.excelEquipo(req.user, periodo);
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', `attachment; filename="horas_${periodo.desde}_${periodo.hasta}.xlsx"`);
    res.set('Cache-Control', 'private, no-store');
    res.send(libro);
  } catch (err) { next(err); }
}
export const proyectos = responder((req) => servicio.misProyectos(req.user));
export const capturas = responder(async (req) => servicio.verCapturas(
  req.user, validar(v.capturasSchema, req.query), await tienePermiso(req, 'horas.capturas'),
));

export async function imagen(req, res, next) {
  try {
    const { id } = validar(v.capturaIdSchema, req.params);
    const archivo = await servicio.imagenDeCaptura(req.user, id, await tienePermiso(req, 'horas.capturas'));
    res.set('Content-Type', 'image/webp');
    res.set('Cache-Control', 'private, no-store');
    archivo.body.on?.('error', next);
    archivo.body.pipe(res);
  } catch (err) { next(err); }
}

export const ajustes = responder((req) => servicio.verAjustes(req.user));
export const guardarAjustes = responder((req) => servicio.guardarAjustesGenerales(
  req.user, validar(v.ajustesGeneralesSchema, req.body || {}),
));
export const personas = responder((req) => servicio.verPersonas(req.user));
export const ajustesDePersona = responder((req) => servicio.verAjustesDePersona(req.user, validar(v.personaSchema, req.params).userId));
export const guardarAjustesDePersona = responder((req) => servicio.guardarAjustesDePersona(
  req.user, validar(v.personaSchema, req.params).userId, validar(v.ajustesPersonaSchema, req.body || {}),
));
