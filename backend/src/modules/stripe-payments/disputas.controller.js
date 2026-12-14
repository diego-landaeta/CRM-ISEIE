import { z } from 'zod';
import { proyectosDelAmbito, campusDeTodos } from '../../shared/utils/ambito.js';
import { AppError } from '../../shared/utils/AppError.js';
import { valorEnPantalla } from '../../shared/config/modulosPantalla.js';
import * as model from './disputas.model.js';
import * as service from './disputas.service.js';

/*
  Disputas de Stripe (#396). Solo lectura: la respuesta se da en Stripe.

  Quien: `stripe.edit` (admin, super admin y soporte de serie: «llevar las
  disputas» ya era suyo). Que: lo de sus campus. El ambito sale de
  `proyectosDelAmbito`, el mismo de Pagos Stripe: `?issuerId=` (una empresa),
  `?projectId=` (un campus) o nada (todos los suyos). Un admin de CEDIA no ve
  las de ICTESS ni cambiando la URL; super admin y soporte, todas.
*/

const fechaDia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const filtros = z.object({
  estado: z.enum(['abiertas', 'cerradas', 'todas']).default('abiertas'),
  // Carlos (CRM#1437): «las que vencen en 3 días».
  dias: z.coerce.number().int().min(1).max(60).default(3),
  desde: fechaDia.optional(),
  hasta: fechaDia.optional(),
});

/** El mismo ambito que la lista de Pagos Stripe: sin pedir nada, todos los campus de quien mira. */
async function ambito(req) {
  const a = await proyectosDelAmbito(req);
  if (!a.projectId && !a.projectIds) return { projectId: null, projectIds: await campusDeTodos(req) };
  return a;
}

export async function listar(req, res, next) {
  try {
    const f = filtros.safeParse(req.query);
    if (!f.success) throw new AppError('Filtro no valido', 400, 'VALIDATION_ERROR');
    const { estado, dias, desde = null, hasta = null } = f.data;
    const a = await ambito(req);
    // El resumen de arriba cuenta las abiertas del periodo elegido.
    const abiertas = await model.listar({ ...a, estado: 'abiertas', desde, hasta });
    const filas = estado === 'abiertas' ? abiertas : await model.listar({ ...a, estado, desde, hasta });
    const conEnlace = (d) => ({ ...d, stripe_url: service.enlaceEnStripe(d.dispute_id, d.livemode) });
    // Cada cuenta con lo que le pasa: una desconectada o que falla se ve como error, no como «0 disputas».
    const sondeoEncendido = service.disputasActivas();
    const sondeo = (await model.estadoDelSondeo(a.projectId ? [a.projectId] : a.projectIds))
      .map((s) => ({ ...s, problema: service.problemaDeLaCuenta(s, { sondeoEncendido }) }));
    res.json({
      success: true,
      data: {
        disputas: filas.map(conEnlace),
        resumen: service.resumir(abiertas, { dias }),
        sondeo,
      },
    });
  } catch (e) { next(e); }
}

/** Traerlas ahora de UNA cuenta (la del campus), sin esperar a la vuelta del sondeo. */
export async function sincronizar(req, res, next) {
  try {
    const pid = Number(req.body?.projectId || req.query?.projectId);
    if (!pid) throw new AppError('projectId requerido', 400, 'BAD_REQUEST');
    const r = await service.sincronizar(pid);
    res.json({ success: true, data: r });
  } catch (e) { next(e); }
}

/* ─── Lo que lleva el CRM de cada disputa (CRM#1437) ─────────────────────── */

/** La disputa, si es de los campus de quien pide; si no, 404 (no se dice que existe). */
async function disputaDelAmbito(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('Disputa no encontrada', 404, 'NOT_FOUND');
  const d = await model.porId(id);
  if (!d) throw new AppError('Disputa no encontrada', 404, 'NOT_FOUND');
  const mios = await campusDeTodos(req, { sinRecorte: false });
  if (!mios.includes(Number(d.project_id))) throw new AppError('Disputa no encontrada', 404, 'NOT_FOUND');
  return d;
}

/** El historial (notas y cambios) y quien puede llevarla. */
export async function detalle(req, res, next) {
  try {
    const d = await disputaDelAmbito(req);
    const [historial, candidatos] = await Promise.all([model.historial(d.id), model.candidatos(d.project_id)]);
    res.json({ success: true, data: { id: d.id, responsable_id: d.responsable_id, respondida_at: d.respondida_at, historial, candidatos } });
  } catch (e) { next(e); }
}

const cambios = z.object({
  responsableId: z.number().int().positive().nullable().optional(),
  respondida: z.boolean().optional(),
}).refine((v) => v.responsableId !== undefined || v.respondida !== undefined, { message: 'Nada que cambiar' });

/** Responsable y «respondida». Cada cambio queda en el historial con quien lo hizo. */
export async function gestionar(req, res, next) {
  try {
    const p = cambios.safeParse(req.body || {});
    if (!p.success) throw new AppError(p.error.issues[0]?.message || 'Datos no validos', 400, 'VALIDATION_ERROR');
    const d = await disputaDelAmbito(req);
    const quien = req.user.userId;
    const { responsableId, respondida } = p.data;
    if (responsableId !== undefined && responsableId !== d.responsable_id) {
      let nombre = null;
      if (responsableId !== null) {
        const c = (await model.candidatos(d.project_id)).find((u) => Number(u.id) === responsableId);
        if (!c) throw new AppError('Esa persona no lleva las disputas de este campus', 400, 'RESPONSABLE_NO_VALIDO');
        nombre = c.nombre;
      }
      await model.ponerResponsable(d.id, responsableId);
      await model.anotar(d.id, quien, 'responsable', nombre);
    }
    if (respondida !== undefined && respondida !== Boolean(d.respondida_at)) {
      await model.ponerRespondida(d.id, quien, respondida);
      await model.anotar(d.id, quien, respondida ? 'respondida' : 'no_respondida');
    }
    req.params.id = String(d.id);
    return detalle(req, res, next);
  } catch (e) { next(e); }
}

const notaNueva = z.object({ texto: z.string().trim().min(1, 'Escribe la nota').max(2000, 'La nota no puede pasar de 2000 caracteres') });

/** Una nota interna. No se manda a Stripe ni al cliente. */
export async function anotar(req, res, next) {
  try {
    const p = notaNueva.safeParse(req.body || {});
    if (!p.success) throw new AppError(p.error.issues[0]?.message || 'Datos no validos', 400, 'VALIDATION_ERROR');
    const d = await disputaDelAmbito(req);
    await model.anotar(d.id, req.user.userId, 'nota', p.data.texto);
    req.params.id = String(d.id);
    return detalle(req, res, next);
  } catch (e) { next(e); }
}

/* ─── A quien mas va el correo (direccion) ───────────────────────────────── */

const correoValido = z.string().trim().toLowerCase().email('Hay un correo que no es valido');
const ajustesNuevos = z.object({ correos: z.array(correoValido).max(20, 'Como mucho 20 correos') });

function ajustesParaPantalla(a) {
  return {
    correos: a.correos || [],
    cambiadoPor: a.cambiado_por || null,
    cambiadoAt: a.updated_at || null,
    // El correo se enciende en Configuración › Módulos («Disputas: aviso por correo»).
    correoActivo: service.correoActivo(),
    correoDesdePantalla: valorEnPantalla('DISPUTAS_CORREO_ACTIVO') !== undefined,
    diasDelSegundoAviso: service.diasDelSegundoAviso(),
  };
}

export async function verAjustes(req, res, next) {
  try {
    res.json({ success: true, data: ajustesParaPantalla(await model.ajustes()) });
  } catch (e) { next(e); }
}

export async function guardarAjustes(req, res, next) {
  try {
    const p = ajustesNuevos.safeParse(req.body || {});
    if (!p.success) throw new AppError(p.error.issues[0]?.message || 'Datos no validos', 400, 'VALIDATION_ERROR');
    const correos = [...new Set(p.data.correos)];
    res.json({ success: true, data: ajustesParaPantalla(await model.guardarAjustes(correos, req.user.userId)) });
  } catch (e) { next(e); }
}
