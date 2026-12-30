import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { alcanceComercial, dentroDelAlcance } from '../../shared/utils/roles.js';
import { exigirCampusSuyo, campusDeTodos } from '../../shared/utils/ambito.js';
import { hoyEnMadrid } from '../../shared/utils/diaDeMadrid.js';
import { logger } from '../../shared/utils/logger.js';
import * as model from './impagos.model.js';
import * as service from './impagos.service.js';
import { acuerdoValido, MODOS, fechaLarga } from './impagos.reglas.js';

/*
  IMPAGO (CRM-ISEIE#1028, gemela de CRM#1439): lo que se ve y se toca desde la pantalla.

    · GET  /impagos/resumen            Finanzas › Impagos y suspensiones (una gestora, lo suyo)
    · GET  /impagos/ajustes            cómo va cada campus
    · PUT  /impagos/ajustes/:projectId encenderlo, días, tope y correo de facturación
    · GET  /impagos/ajustes/:projectId/correo  vista previa del correo al alumno (suspendido o reactivado)
    · GET  /impagos/ficha/:leadId      en la ficha: suspendido o no, cuotas e historial
    · POST /impagos/cuotas/:id/acuerdo acordar otra fecha (aplaza aviso y suspensión)
    · DELETE /impagos/cuotas/:id/acuerdo
    · POST /impagos/cuotas/:id/revisar volver a mirar una cuota que se dejó sin suspender
    · POST /impagos/cuotas/:id/suspender suspender ya, sin esperar a la vuelta

  Cada ruta pide su permiso (`puede`); aquí, además, el campus y el alcance.
*/

const id = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new AppError('ID inválido', 400, 'INVALID_ID');
  return n;
};

/** La cuota, de un campus y una venta del alcance de quien pide. */
async function cuotaSuya(req) {
  const c = await model.cuotaConFicha(id(req.params.id));
  if (!c) throw new AppError('Cuota no encontrada', 404, 'NOT_FOUND');
  await exigirCampusSuyo(req, c.project_id, 'Cuota no encontrada');
  const alcance = await alcanceComercial(req.user);
  if (!dentroDelAlcance(alcance, c.vendedora_id || c.responsable_id) && !dentroDelAlcance(alcance, c.responsable_id)) {
    throw new AppError('Esa venta es de otra gestora', 403, 'NO_ES_TUYO');
  }
  return c;
}

export async function resumen(req, res, next) {
  try {
    const todos = await campusDeTodos(req);
    const pedido = req.query.projectId ? [Number(req.query.projectId)] : todos;
    const campus = pedido.filter((p) => todos.includes(p));
    if (req.query.projectId && !campus.length) throw new AppError('No tienes acceso a ese campus', 403, 'FORBIDDEN');
    const data = await model.resumen(campus.length ? campus : [-1], hoyEnMadrid(), await alcanceComercial(req.user));
    res.json({ success: true, data: { hoy: hoyEnMadrid(), ...data } });
  } catch (err) { next(err); }
}

export async function verAjustes(req, res, next) {
  try {
    const data = await model.ajustes(await campusDeTodos(req));
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// Vista previa del correo que recibe el alumno (Diego, 09/12: «un aviso de mail al estudiante como llegaría»).
// El mismo `correoAlAlumno` que se manda de verdad, con un nombre de ejemplo. `correo`: el que se está
// escribiendo en el ajuste y aún no se ha guardado.
const VISTA_CORREO = z.object({
  tipo: z.enum(['suspendido', 'reactivado']).default('suspendido'),
  correo: z.union([z.literal(''), z.string().trim().max(255).email('Ese correo no es válido')]).optional(),
});

export async function verCorreo(req, res, next) {
  try {
    const projectId = id(req.params.projectId);
    if (!(await campusDeTodos(req)).map(Number).includes(projectId)) throw new AppError('Campus no encontrado', 404, 'NOT_FOUND');
    const q = VISTA_CORREO.safeParse(req.query);
    if (!q.success) throw new AppError(q.error.issues[0].message, 400, 'VALIDATION_ERROR');
    const campus = await model.campusParaCorreo(projectId);
    if (!campus) throw new AppError('Campus no encontrado', 404, 'NOT_FOUND');
    const facturacion = q.data.correo || campus.correo_facturacion || null;
    const reactivado = q.data.tipo === 'reactivado';
    const c = service.correoAlAlumno({ ...campus, correo_facturacion: facturacion || 'facturacion@…' }, { alumno: 'Laura Ejemplo', reactivado });
    res.json({
      success: true,
      data: {
        tipo: q.data.tipo, asunto: c.asunto, html: c.htmlContent, texto: c.textContent,
        de: campus.nombre, responderA: facturacion, sinCorreoFacturacion: !facturacion,
        diasGracia: campus.dias_gracia, modo: campus.modo,
      },
    });
  } catch (err) { next(err); }
}

const AJUSTES = z.object({
  modo: z.enum(MODOS),
  diasGracia: z.coerce.number().int().min(1, 'Como poco, 1 día').max(30, 'Como mucho, 30 días'),
  topeDiario: z.coerce.number().int().min(1).max(500).default(20),
  correoFacturacion: z.union([z.literal(''), z.string().trim().max(255).email('Ese correo no es válido')]).nullable().optional(),
});

export async function guardarAjustes(req, res, next) {
  try {
    const projectId = id(req.params.projectId);
    await exigirCampusSuyo(req, projectId, 'Campus no encontrado');
    const p = AJUSTES.safeParse(req.body || {});
    if (!p.success) throw new AppError(p.error.issues[0]?.message || 'Datos no válidos', 400, 'VALIDATION');
    await model.guardarAjustes(projectId, p.data, req.user.userId, hoyEnMadrid());
    const [fila] = await model.ajustes([projectId]);
    res.json({ success: true, data: fila });
  } catch (err) { next(err); }
}

export async function verFicha(req, res, next) {
  try {
    const leadId = id(req.params.leadId);
    const { rows: [l] } = await query('SELECT id, project_id, responsable_id FROM leads WHERE id = $1 AND deleted_at IS NULL', [leadId]);
    if (!l) throw new AppError('Contacto no encontrado', 404, 'NOT_FOUND');
    await exigirCampusSuyo(req, l.project_id, 'Contacto no encontrado');
    const alcance = await alcanceComercial(req.user);
    if (!dentroDelAlcance(alcance, l.responsable_id)) throw new AppError('Ese contacto es de otra gestora', 403, 'NO_ES_TUYO');
    res.json({ success: true, data: { hoy: hoyEnMadrid(), ...(await model.ficha(leadId)) } });
  } catch (err) { next(err); }
}

const ACUERDO = z.object({
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha del acuerdo no es válida'),
  nota: z.string().trim().max(300, 'La nota, como mucho 300 caracteres').optional().default(''),
});

export async function acordar(req, res, next) {
  try {
    const c = await cuotaSuya(req);
    if (c.fecha_cobro) throw new AppError('Esa cuota ya está cobrada', 409, 'YA_COBRADA');
    if (c.baja_fecha) throw new AppError('La venta está de baja', 409, 'DE_BAJA');
    const p = ACUERDO.safeParse(req.body || {});
    if (!p.success) throw new AppError(p.error.issues[0]?.message || 'Datos no válidos', 400, 'VALIDATION');
    const mal = acuerdoValido(p.data.fecha, hoyEnMadrid());
    if (mal) throw new AppError(mal, 400, 'VALIDATION');
    await model.guardarAcuerdo(c.id, p.data, req.user.userId);
    await model.evento({
      projectId: c.project_id, leadId: c.lead_id, conversionId: c.conversion_id, installmentId: c.id,
      tipo: 'acuerdo', detalle: `Nueva fecha: ${fechaLarga(p.data.fecha)}${p.data.nota ? ` · ${p.data.nota}` : ''}`, userId: req.user.userId,
    });
    // Si estaba suspendido por esta cuota, se reactiva ya (sin esperar a la vuelta de la
    // hora) y la ficha que se devuelve lo cuenta. Si Moodle falla, lo reintenta la vuelta.
    await service.revisarAlumno(c.project_id, c.lead_id).catch((err) => logger.warn({ err: err.message }, 'Impago: revisar tras el acuerdo'));
    res.json({ success: true, data: await model.ficha(c.lead_id) });
  } catch (err) { next(err); }
}

export async function quitarAcuerdo(req, res, next) {
  try {
    const c = await cuotaSuya(req);
    if (!c.acuerdo_fecha) throw new AppError('Esa cuota no tiene acuerdo', 409, 'SIN_ACUERDO');
    await model.quitarAcuerdo(c.id);
    await model.evento({
      projectId: c.project_id, leadId: c.lead_id, conversionId: c.conversion_id, installmentId: c.id,
      tipo: 'acuerdo_quitado', detalle: `Quitado el acuerdo del ${fechaLarga(c.acuerdo_fecha)}`, userId: req.user.userId,
    });
    res.json({ success: true, data: await model.ficha(c.lead_id) });
  } catch (err) { next(err); }
}

// Botón de la ficha (tarea 2085): suspender ya por una cuota vencida, sin esperar a la vuelta.
export async function suspenderAhora(req, res, next) {
  try {
    const c = await cuotaSuya(req);
    const r = await service.suspenderAhora(c, req.user.userId);
    if (r.estado === 'no') throw new AppError(r.motivo, 409, 'NO_SUSPENDIDA');
    res.json({ success: true, data: { ...r, ficha: await model.ficha(c.lead_id) } });
  } catch (err) { next(err); }
}

export async function revisarOtraVez(req, res, next) {
  try {
    const c = await cuotaSuya(req);
    await model.volverARevisar(c.id);
    await model.evento({
      projectId: c.project_id, leadId: c.lead_id, conversionId: c.conversion_id, installmentId: c.id,
      tipo: 'revisar', detalle: 'Se vuelve a revisar en la siguiente vuelta', userId: req.user.userId,
    });
    res.json({ success: true, data: { id: c.id } });
  } catch (err) { next(err); }
}
