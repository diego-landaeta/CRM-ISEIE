import * as conversionService from './conversion.service.js';
import * as conversionModel from './conversion.model.js';
import * as installmentsModel from './installments.model.js';
import {
  createConversionSchema,
  updateConversionSchema,
  createPaymentSchema,
  listConversionsSchema,
  payInstallmentSchema,
  editPaidInstallmentSchema,
  cuotasAMedidaSchema,
  cuotasIgualesSchema,
  mensajeDeCuotas,
} from './conversion.validation.js';
import { METODOS_QUE_DISPARAN } from '../webhooks-salientes/webhooks-salientes.validation.js';
import { AppError } from '../../shared/utils/AppError.js';
import { exigirNifEscrito } from '../../shared/utils/nifCliente.js';
import { z } from 'zod';
import { documentoAlCobrar, documentosDeLasCuotas } from './documento-del-cobro.js';
import { alcanceComercial, personasDentro, dentroDelAlcance } from '../../shared/utils/roles.js';
import { campusParaRecortar, proyectosDelAmbito } from '../../shared/utils/ambito.js';
import { posiblesRepetidas as gruposRepetidos } from './venta-repetida.js';
import { leerCompartidas } from './compartidas.js';
import { exigirFechaSiTieneCurso, exigirAlQuitarla, productosConCurso, ventasSinFecha } from './fecha-inicio.js';

export async function create(req, res, next) {
  try {
    const parsed = createConversionSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    // «Enviar factura automáticamente»: solo quien tiene `facturas.envio_auto` (25/11).
    const { quitarSiNoPuede } = await import('../factura-automatica/factura-automatica.envio.js');
    await quitarSiNoPuede(req, parsed.data);
    // Con curso de Moodle, sin fecha de inicio no se cierra la venta (#455, gemela de CRM#1036).
    await exigirFechaSiTieneCurso(parsed.data);
    // El NIF que escribe la gestora en «Datos de la persona» (gemela de CRM#1396).
    exigirNifEscrito(parsed.data.datos_fiscales?.nif, undefined, parsed.data.datos_fiscales?.pais);
    const conversion = await conversionService.create(parsed.data, req.user.userId);
    const cargo_inicial = await unirLaInicialDeStripe(req, parsed.data, conversion);
    res.status(201).json({ success: true, data: cargo_inicial ? { ...conversion, cargo_inicial } : conversion });
  } catch (err) { next(err); }
}

/*
  «LINK DE PAGO USADO» (CRM-ISEIE#762, gemela de CRM#1107): la inicial ya se pagó con otro link o con
  Stripe y la gestora pegó el link (buy.stripe.com/…, plink_, cs_, pi_ o ch_). El
  cargo se busca en Stripe y se une a ESTE pago inicial, sin crear otro cobro. Si
  no se puede, la referencia queda como estaba y se dice por qué. La venta ya está
  creada: esto nunca la tumba.
*/
async function unirLaInicialDeStripe(req, data, conversion) {
  if (!conversion?._initial_payment_id || !data.referencia_pago_inicial) return null;
  const { leerReferencia, unirCargoDeLaReferencia } = await import('../links-pago/links-pago.referencia.js');
  const ref = leerReferencia(data.referencia_pago_inicial);
  // Una dirección que no es de Stripe solo se busca si la inicial se pagó con Stripe.
  if (!ref || (ref.tipo === 'url' && !ref.deStripe && data.metodo_pago_inicial !== 'tarjeta_stripe')) return null;
  const { tienePermiso } = await import('../../shared/middleware/permissions.js');
  if (!(await tienePermiso(req, 'links_pago.crear'))) return null;
  return unirCargoDeLaReferencia({
    projectId: Number(conversion.project_id), referencia: data.referencia_pago_inicial,
    importe: Number(conversion._initial_payment_importe), conversionId: Number(conversion.id),
    conversionPaymentId: Number(conversion._initial_payment_id), userId: Number(req.user.userId),
  });
}

// GET /api/conversions/productos-con-curso?projectId=
//
// Los productos del campus unidos a un curso de Moodle (ids). Los formularios
// de venta lo piden para saber si la fecha de inicio es obligatoria (gemela de
// CRM#1036). Fuera de los campus de quien pide, lista vacía.
export async function productosConCursoMoodle(req, res, next) {
  try {
    const pid = /^[1-9]\d{0,9}$/.test(String(req.query.projectId ?? '')) ? Number(req.query.projectId) : null;
    if (!pid) throw new AppError('projectId requerido', 400, 'VALIDATION_ERROR');
    const suyos = await campusParaRecortar(req);
    const data = suyos && !suyos.includes(pid) ? [] : await productosConCurso(pid);
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// GET /api/conversions/sin-fecha-inicio?projectId=|issuerId=
//
// Las ventas ya hechas sin fecha de inicio cuyo producto tiene curso de Moodle,
// para completarlas (gemela de CRM#1036). Por campus o empresa, solo en los de
// quien pide; una gestora (o quien lleva un equipo), solo las suyas.
export async function sinFechaInicio(req, res, next) {
  try {
    const { projectId, projectIds } = await proyectosDelAmbito(req);
    const campus = projectId ? [projectId] : projectIds;
    const personas = await alcanceComercial(req.user);
    const data = await ventasSinFecha({ projectIds: campus, personas });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// GET /api/conversions/posibles-repetidas?projectId=
//
// Los grupos de ventas del mismo alumno y programa en el mismo campus
// (CRM#898). Solo en los campus de quien pide; una gestora, los grupos donde
// hay alguna venta suya. Sin `projectId`, todos sus campus.
export async function posiblesRepetidas(req, res, next) {
  try {
    const pid = /^[1-9]\d{0,9}$/.test(String(req.query.projectId ?? '')) ? Number(req.query.projectId) : null;
    if (req.query.projectId != null && req.query.projectId !== '' && !pid) {
      throw new AppError('projectId no válido', 400, 'VALIDATION_ERROR');
    }
    const suyos = await campusParaRecortar(req);
    let campus = suyos;
    if (pid) campus = !suyos || suyos.includes(pid) ? [pid] : [-1];
    const personas = await alcanceComercial(req.user);
    const grupos = await gruposRepetidos({ campus, personas });
    res.json({ success: true, data: grupos });
  } catch (err) { next(err); }
}

export async function list(req, res, next) {
  try {
    const parsed = listConversionsSchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    // Un campus, una empresa entera o todos (#73, como en el 360): se resuelve
    // aquí, siempre dentro de los campus de quien pide, y el modelo recibe ya la
    // lista. Antes iba con el `projectId` de la dirección sin mirar de quién era
    // y, sin él, con las ventas de todo el CRM.
    const filters = { ...parsed.data, ...(await proyectosDelAmbito(req)) };
    // SEGURIDAD: gestor solo ve sus propias ventas, ignora filtro responsableId externo.
    // Con equipo comercial (09/11/2026), las suyas y las de sus gestoras.
    const alcance = await alcanceComercial(req.user);
    if (alcance) filters.responsableId = personasDentro(alcance, filters.responsableId);
    const result = await conversionService.list(filters);
    res.json({
      success: true,
      data: result.conversions,
      totales: result.totales,
      pagination: { total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages },
    });
  } catch (err) { next(err); }
}

// GET /api/conversions/cuotas?from=&to=&projectId=
//
// Las cuotas cobradas en ese periodo, una por una y con su factura. Un total sin
// desglose no se puede comprobar, y sobre todo no dice QUE FALTA POR FACTURAR.
export async function cuotas(req, res, next) {
  try {
    const fecha = /^\d{4}-\d{2}-\d{2}$/;
    const from = fecha.test(req.query.from || '') ? req.query.from : null;
    const to = fecha.test(req.query.to || '') ? req.query.to : null;
    if (!from || !to) throw new AppError('Hacen falta las dos fechas', 400, 'VALIDATION_ERROR');

    let responsableId = req.query.responsableId ? parseInt(req.query.responsableId, 10) : null;
    const alcance = await alcanceComercial(req.user);
    if (alcance) responsableId = personasDentro(alcance, responsableId);

    const data = await conversionModel.cuotasDelPeriodo({
      ...(await proyectosDelAmbito(req)), from, to, responsableId,
      // #163: el mismo «Reparto» que la lista. Validado con Zod (#186).
      compartidas: leerCompartidas(req.query.compartidas),
    });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// GET /api/conversions/filas?from=&to=&projectId=&issuerId=&page=&limit=
//
// La lista de Ventas con fechas: ventas del periodo + cuotas facturadas del
// periodo, cada fila etiquetada. Es lo que se ve abajo cuando hay filtro.
export async function filas(req, res, next) {
  try {
    const fecha = /^\d{4}-\d{2}-\d{2}$/;
    const from = fecha.test(req.query.from || '') ? req.query.from : null;
    const to = fecha.test(req.query.to || '') ? req.query.to : null;
    if (!from || !to) throw new AppError('Hacen falta las dos fechas', 400, 'VALIDATION_ERROR');
    let responsableId = req.query.responsableId ? parseInt(req.query.responsableId, 10) : null;
    // Igual que en el listado: una gestora ve lo suyo, escriba lo que escriba.
    const alcance = await alcanceComercial(req.user);
    if (alcance) responsableId = personasDentro(alcance, responsableId);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const r = await conversionModel.filasDelPeriodo({
      ...(await proyectosDelAmbito(req)), from, to, responsableId,
      producto: req.query.producto ? String(req.query.producto) : null,
      compartidas: leerCompartidas(req.query.compartidas),
      // CRM-ISEIE#1024: ventas con más cobrado que su total, para revisarlas.
      cobradoDeMas: req.query.cobradoDeMas === 'true' ? 'true' : null,
      page, limit,
    });
    res.json({ success: true, data: r.filas,
      pagination: { total: r.total, page, limit, totalPages: Math.max(1, Math.ceil(r.total / limit)) } });
  } catch (err) { next(err); }
}

export async function getById(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const conv = await conversionService.getById(id);
    res.json({ success: true, data: conv });
  } catch (err) { next(err); }
}

export async function listByLead(req, res, next) {
  try {
    const leadId = parseInt(req.params.leadId);
    if (isNaN(leadId)) throw new AppError('leadId no válido', 400, 'INVALID_ID');
    const conversions = await conversionService.listByLead(leadId);
    res.json({ success: true, data: conversions });
  } catch (err) { next(err); }
}

export async function update(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const parsed = updateConversionSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    // Quitar la fecha de inicio de una venta con curso de Moodle, no (gemela de CRM#1036).
    if (parsed.data.fecha_inicio === null) await exigirAlQuitarla(id);
    const updated = await conversionService.update(id, parsed.data);
    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
}

export async function addPayment(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const parsed = createPaymentSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const result = await conversionService.addPayment(id, parsed.data, { userId: req.user.userId });
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function removePayment(req, res, next) {
  try {
    const paymentId = parseInt(req.params.paymentId);
    if (isNaN(paymentId)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    // RBAC: gestor solo puede borrar pagos de leads asignados a él.
    const alcance = await alcanceComercial(req.user);
    if (alcance) {
      const { getPaymentOwnership } = await import('./conversion.model.js');
      const own = await getPaymentOwnership(paymentId);
      if (!own) throw new AppError('Pago no encontrado', 404, 'PAYMENT_NOT_FOUND');
      if (!dentroDelAlcance(alcance, own.responsable_id)) {
        throw new AppError('Solo puedes borrar pagos de tus propios clientes', 403, 'FORBIDDEN_PAYMENT');
      }
    }
    const result = await conversionService.removePayment(paymentId, { userId: req.user?.userId ?? null, ip: req.ip || null });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

const movePaymentSchema = z.object({
  comentario: z.string().trim().min(3, 'Di por qué se mueve este cobro: es obligatorio.').max(500),
});

export async function movePayment(req, res, next) {
  try {
    const paymentId = parseInt(req.params.paymentId);
    const destinoId = parseInt(req.params.destinoId);
    if (isNaN(paymentId) || isNaN(destinoId)) throw new AppError('ID invalido', 400, 'INVALID_ID');
    const parsed = movePaymentSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const result = await conversionService.movePayment(paymentId, destinoId, {
      comentario: parsed.data.comentario, userId: req.user?.userId ?? null, ip: req.ip || null,
    });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

const buscarDestinoSchema = z.object({
  q: z.string().trim().min(2, 'Escribe al menos 2 letras para buscar.').max(100),
});

// GET /api/conversions/payments/:paymentId/buscar-destino?q= — CRM-ISEIE#1143:
// ventas de CUALQUIER alumno del mismo campus que este cobro, para elegir
// destino al mover. El acceso al cobro de origen ya lo exige la guardia de
// la ruta (`:paymentId`).
export async function buscarDestino(req, res, next) {
  try {
    const paymentId = parseInt(req.params.paymentId);
    if (isNaN(paymentId)) throw new AppError('ID invalido', 400, 'INVALID_ID');
    const parsed = buscarDestinoSchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const alcance = await alcanceComercial(req.user);
    const result = await conversionService.buscarDestino(paymentId, parsed.data.q, { responsableIds: alcance });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

const refundExcessSchema = z.object({
  comentario: z.string().trim().max(500).optional().nullable(),
});

// PATCH /api/conversions/payments/:paymentId/devolver-exceso — CRM#1433/CRM-ISEIE#1024
// (revisión del equipo, 28/12): reduce el cobro a lo que de verdad
// corresponde en vez de borrarlo entero.
export async function refundExcess(req, res, next) {
  try {
    const paymentId = parseInt(req.params.paymentId);
    if (isNaN(paymentId)) throw new AppError('ID invalido', 400, 'INVALID_ID');
    const parsed = refundExcessSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const result = await conversionService.refundExcess(paymentId, {
      userId: req.user?.userId ?? null, ip: req.ip || null, comentario: parsed.data.comentario || null,
    });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

const DELETE_REASONS = ['duplicada', 'error_carga', 'anulacion_cliente', 'otro'];

export async function remove(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const reason = String(req.body?.reason || '').toLowerCase().trim();
    const motivo = req.body?.motivo ? String(req.body.motivo).trim() : null;
    if (!DELETE_REASONS.includes(reason)) {
      throw new AppError(`Motivo requerido (${DELETE_REASONS.join(', ')})`, 400, 'REASON_REQUIRED');
    }
    if (reason === 'otro' && (!motivo || motivo.length < 3)) {
      throw new AppError('Detalle del motivo requerido cuando reason=otro', 400, 'MOTIVO_REQUIRED');
    }
    // RBAC: gestor solo puede borrar conversiones de sus propios leads
    const existing = await conversionService.getById(id);
    if (!existing) throw new AppError('Conversión no encontrada', 404, 'CONVERSION_NOT_FOUND');
    const alcance = await alcanceComercial(req.user);
    if (alcance) {
      const { rows } = await (await import('../../shared/config/db.js')).query(
        `SELECT responsable_id FROM leads WHERE id = $1`, [existing.lead_id]
      );
      if (!dentroDelAlcance(alcance, rows[0]?.responsable_id)) {
        throw new AppError('Solo puedes borrar conversiones de tus propios clientes', 403, 'FORBIDDEN_CONVERSION');
      }
    }
    const result = await conversionService.remove(id, { reason, motivo, userId: req.user.userId });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// ===== INSTALLMENTS (CRM-183) =====

// ─── Qué documento sale y cuál tiene cada cuota (CRM#1338) ──────────────────
const documentoAlCobrarSchema = z.object({
  importe: z.coerce.number().positive('El importe tiene que ser mayor que 0').max(10000000),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha AAAA-MM-DD').optional(),
});

/** GET /:id/documento-al-cobrar?importe&fecha — qué saldrá al guardar un cobro. Solo lee. */
export async function documentoAlCobrarVenta(req, res, next) {
  try {
    const p = documentoAlCobrarSchema.safeParse(req.query || {});
    if (!p.success) throw new AppError(p.error.issues[0]?.message || 'Datos no válidos', 400, 'VALIDATION_ERROR');
    const { tienePermiso } = await import('../../shared/middleware/permissions.js');
    const puedeEmitir = await tienePermiso(req, 'facturas.cola');
    const data = await documentoAlCobrar(parseInt(req.params.id), { ...p.data, puedeEmitir });
    if (!data) throw new AppError('Venta no encontrada', 404, 'NOT_FOUND');
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

/** GET /:id/documentos-cuotas — el documento de cada cuota, para la ficha de la venta. */
export async function documentosCuotasVenta(req, res, next) {
  try {
    const { tienePermiso } = await import('../../shared/middleware/permissions.js');
    const puedeEmitir = await tienePermiso(req, 'facturas.cola');
    const data = await documentosDeLasCuotas(parseInt(req.params.id), { puedeEmitir });
    if (!data) throw new AppError('Venta no encontrada', 404, 'NOT_FOUND');
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function listInstallments(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    const rows = await installmentsModel.listByConversion(id);
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

export async function generateInstallments(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    const body = req.body || {};
    // Se valida TODO antes de tocar la base (CRM#923): el modelo borra las cuotas
    // no cobradas antes de crear las nuevas, y un cuerpo mal escrito daba 500 o,
    // con `num_cuotas: "abc"`, dejaba la venta sin plan.
    // Modo "cuotas a medida": el cliente manda cada cuota con su importe y su fecha.
    if (Array.isArray(body.installments) && body.installments.length > 0) {
      const parsed = cuotasAMedidaSchema.safeParse(body);
      if (!parsed.success) throw new AppError(mensajeDeCuotas(parsed.error), 400, 'VALIDATION_ERROR');
      const { installments, concepto } = parsed.data;
      const rows = await installmentsModel.generateInstallments(id, null, null, null, installments, concepto);
      return res.json({ success: true, data: rows });
    }
    // Modo "auto": N cuotas iguales mensuales desde fecha_inicio
    const parsed = cuotasIgualesSchema.safeParse(body);
    if (!parsed.success) throw new AppError(mensajeDeCuotas(parsed.error), 400, 'VALIDATION_ERROR');
    const { num_cuotas, importe_total, fecha_inicio, concepto } = parsed.data;
    const rows = await installmentsModel.generateInstallments(id, num_cuotas, importe_total, fecha_inicio, null, concepto);
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

export async function updateInstallment(req, res, next) {
  try {
    const instId = parseInt(req.params.instId);
    const r = await installmentsModel.update(instId, req.body);
    if (!r) throw new AppError('Cuota no encontrada', 404, 'NOT_FOUND');
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
}

export async function payInstallment(req, res, next) {
  try {
    const instId = parseInt(req.params.instId);
    const parsed = payInstallmentSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const { fecha_cobro, importe_cobrado, metodo, notas, referencia, confirmar } = parsed.data;
    const r = await installmentsModel.markPaid(instId, { fecha_cobro, importe_cobrado, metodo, notas, referencia },
      { confirmar: !!confirmar });
    if (!r) throw new AppError('Cuota no encontrada', 404, 'NOT_FOUND');
    // Ya estaba pagada, o hay que preguntar antes de apuntarla (CRM#888).
    const euros = (n) => Number(n).toFixed(2);
    if (r.ya_pagada) {
      const cp = r.cobro;
      throw new AppError(
        `Esta cuota ya está pagada${cp ? `: la salda el cobro de ${euros(cp.importe)} EUR del ${cp.fecha}${cp.factura ? ` (factura ${cp.factura})` : ''}` : ''}. `
        + 'No se ha apuntado nada.', 409, 'CUOTA_YA_PAGADA', { cuota: r.numero, cobro: cp });
    }
    if (r.aviso === 'CARGO_STRIPE_SUELTO') {
      throw new AppError(
        `Ese pago ya entró por Stripe: un cargo de ${euros(r.cargo.importe)} EUR el ${r.cargo.fecha} de este cliente, `
        + 'sin enlazar. Enlázalo desde la ficha de la venta en vez de apuntarlo otra vez.',
        409, 'DUPLICATE_PAYMENT', { cargo: r.cargo });
    }
    if (r.aviso === 'PAGO_DE_MAS') {
      throw new AppError(
        `La venta ya tiene cobrados ${euros(r.cobrado)} EUR de ${euros(r.total)}: con esta cuota se cobraría de más. `
        + 'Puede que esta cuota ya esté pagada.', 409, 'DUPLICATE_PAYMENT', { total: r.total, cobrado: r.cobrado });
    }
    // Auto-factura POR PAGO: cobrar una cuota genera su factura por el importe
    // de ESA cuota (no una general por el total).
    if (r.conversion_id && r.payment_id) {
      conversionService.autoInvoice(r.conversion_id, req.user?.userId || null,
        { paymentId: r.payment_id, importe: Number(r.importe_cobrado) });
      // Cuota cobrada por transferencia o depósito: el webhook (206).
      conversionService.cobroApuntado(r.payment_id, { userId: req.user?.userId || null, metodo: r.metodo });
    }
    res.json({ success: true, data: r });
  } catch (err) {
    if (err.message === 'Cuota ya cobrada') return next(new AppError(err.message, 400, 'ALREADY_PAID'));
    next(err);
  }
}

export async function deleteInstallment(req, res, next) {
  try {
    const instId = parseInt(req.params.instId);
    await installmentsModel.remove(instId);
    res.json({ success: true });
  } catch (err) { next(err); }
}

// PATCH /installments/:instId/paid  { fecha_cobro?, importe_cobrado?, metodo?, referencia? }
// Edita un pago YA realizado (no marcar pagada de nuevo, eso es payInstallment).
export async function editPaidInstallment(req, res, next) {
  try {
    const instId = parseInt(req.params.instId);
    const parsed = editPaidInstallmentSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const r = await installmentsModel.editPaid(instId, parsed.data);
    if (!r) throw new AppError('Cuota no encontrada', 404, 'NOT_FOUND');
    // Si el cobro acaba de pasar A transferencia o depósito, el webhook (206).
    // Cambiar solo el importe o la fecha de uno que ya lo era no avisa otra vez:
    // lo avisado es que entró la transferencia, y eso no ha cambiado.
    const pasaATransferencia = METODOS_QUE_DISPARAN.includes(r.metodo)
      && !METODOS_QUE_DISPARAN.includes(r.metodo_antes);
    if (r.payment_id && pasaATransferencia) {
      conversionService.cobroApuntado(r.payment_id, { userId: req.user?.userId || null, metodo: r.metodo });
    }
    res.json({ success: true, data: r });
  } catch (err) {
    if (err.message === 'Cuota no pagada') return next(new AppError(err.message, 400, 'NOT_PAID'));
    next(err);
  }
}

// POST /installments/:instId/unpay
// Deshace el pago, devuelve la cuota a pendiente.
export async function unpayInstallment(req, res, next) {
  try {
    const instId = parseInt(req.params.instId);
    const r = await conversionService.unpayInstallment(instId, { userId: req.user?.userId ?? null, ip: req.ip || null });
    if (!r) throw new AppError('Cuota no encontrada', 404, 'NOT_FOUND');
    res.json({ success: true, data: r });
  } catch (err) {
    if (err.message === 'Cuota no estaba pagada') return next(new AppError(err.message, 400, 'NOT_PAID'));
    next(err);
  }
}

export async function listProductos(req, res, next) {
  try {
    const { projectId, projectIds } = await proyectosDelAmbito(req);
    let responsableId = req.query.responsableId ? parseInt(req.query.responsableId) : null;
    const alcance = await alcanceComercial(req.user);
    if (alcance) responsableId = personasDentro(alcance, responsableId);
    const data = await conversionService.listProductos({ projectId, projectIds, responsableId });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}
