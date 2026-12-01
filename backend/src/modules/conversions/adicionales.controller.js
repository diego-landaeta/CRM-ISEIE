/*
  Adicionales de la venta (CRM#1298): ver adicionales.js. La venta ya viene
  comprobada por `ventaPorId` (campus y alcance de la gestora).
*/
import { z } from 'zod';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { query } from '../../shared/config/db.js';
import * as adicionales from './adicionales.js';
import * as conversionService from './conversion.service.js';
import { programarAlta } from '../apostillas/apostillas.alta.js';
import { PAYMENT_METHODS } from './conversion.validation.js';

const id = (v) => {
  const n = parseInt(v, 10);
  if (!Number.isInteger(n) || n <= 0) throw new AppError('ID inválido', 400, 'INVALID_ID');
  return n;
};

const anadirSchema = z.object({
  servicio: z.enum(['apostilla']).default('apostilla'),
  importe: z.number({ invalid_type_error: 'El importe tiene que ser un número' })
    .positive('El importe tiene que ser mayor que cero')
    .max(100000, 'Ese importe es demasiado alto')
    .refine((n) => Math.round(n * 100) === n * 100 || Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'Como mucho 2 decimales (céntimos)'),
});

const cobroSchema = z.object({
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato fecha: AAAA-MM-DD').optional(),
  metodo: z.enum(PAYMENT_METHODS).optional().nullable(),
  referencia: z.string().trim().max(200).optional().nullable(),
});

const datos = (schema, body) => {
  const r = schema.safeParse(body || {});
  if (!r.success) throw new AppError(r.error.errors[0].message, 400, 'VALIDATION_ERROR');
  return r.data;
};

/** GET /conversions/:id/adicionales — los de la venta y el precio por defecto del campus. */
export async function listar(req, res, next) {
  try {
    const conversionId = id(req.params.id);
    const { rows: [venta] } = await query('SELECT project_id FROM conversions WHERE id = $1', [conversionId]);
    const [lineas, producto] = await Promise.all([
      adicionales.resumen(conversionId),
      venta ? adicionales.productoDelAdicional(venta.project_id, 'apostilla') : null,
    ]);
    res.json({
      success: true,
      data: {
        adicionales: lineas,
        disponibles: producto
          ? [{ servicio: 'apostilla', nombre: producto.nombre, precio: Number(producto.precio) || 0 }]
          : [],
      },
    });
  } catch (err) { next(err); }
}

/** POST /conversions/:id/adicionales — añadirlo a una venta ya creada. */
export async function anadir(req, res, next) {
  try {
    const conversionId = id(req.params.id);
    const d = datos(anadirSchema, req.body);
    const r = await adicionales.anadir(conversionId, d, req.user.userId);
    // Su ficha en «Apostillas», como al venderla.
    programarAlta(conversionId);
    logger.info({ conversionId, item: r.item_id, aparte: r.cobro_aparte, user: req.user.userId }, 'adicional añadido a la venta');
    res.status(201).json({ success: true, data: r });
  } catch (err) { next(err); }
}

/** DELETE /conversions/:id/adicionales/:itemId — quitarlo (si no está facturado ni cobrado aparte). */
export async function quitar(req, res, next) {
  try {
    const r = await adicionales.quitar(id(req.params.id), id(req.params.itemId), req.user.userId);
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
}

/**
 * POST /conversions/:id/adicionales/:itemId/cobro — el cobro propio de un
 * adicional añadido a una venta ya facturada. Va por lo que le falta y su
 * factura es solo ese adicional.
 */
export async function cobrar(req, res, next) {
  try {
    const conversionId = id(req.params.id);
    const itemId = id(req.params.itemId);
    const d = datos(cobroSchema, req.body);
    const a = (await adicionales.resumen(conversionId)).find((x) => x.id === itemId);
    if (!a) throw new AppError('Ese adicional no está en esta venta.', 404, 'NOT_FOUND');
    if (!a.cobro_aparte) {
      throw new AppError('Este adicional se cobra con la venta: apunta el cobro de la venta como siempre.', 409, 'SE_COBRA_CON_LA_VENTA');
    }
    if (!(a.pendiente_de_cobro > 0)) throw new AppError('Este adicional ya está cobrado.', 409, 'YA_COBRADO');
    const r = await conversionService.addPayment(conversionId, {
      importe: a.pendiente_de_cobro,
      fecha: d.fecha,
      metodo: d.metodo || null,
      referencia: d.referencia || null,
      notas: `Cobro de «${a.descripcion}»`,
      origen: 'adicional',
      origen_ref: String(a.id),
    }, { userId: req.user.userId });
    res.status(201).json({ success: true, data: r });
  } catch (err) { next(err); }
}
