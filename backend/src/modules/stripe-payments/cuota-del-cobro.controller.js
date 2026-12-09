import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { alcanceComercial, dentroDelAlcance } from '../../shared/utils/roles.js';
import { exigirCampusSuyo } from '../../shared/utils/ambito.js';
import { MARGEN } from '../conversions/saldar-cuotas.js';
import * as service from './stripe-payments.service.js';
import { sugeridosDeLaFicha } from './aviso-comercial.js';

/*
  CADA COBRO A SU CUOTA (CRM#1438). Lo que se toca desde la pantalla:

    · Otros pagadores de la ficha (familiar, empresa): GET/POST/DELETE.
      Al añadir uno, sus pagos sin asociar de antes se asocian ya.
    · Pagos que parecen de la ficha (el aviso a la comercial): verlos,
      apuntarlos en su venta con un clic o decir que no son suyos.
    · La tolerancia con la que un cobro salda su cuota (Conciliación).

  Cada ruta pide su permiso (`puede`) y aquí se comprueba además que la ficha
  sea del campus y del alcance de quien pide: una gestora solo la suya.
*/

const FORMA_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** La ficha, del campus y del alcance de quien pide. */
async function fichaSuya(req, leadId) {
  const id = Number(leadId);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('ID inválido', 400, 'INVALID_ID');
  const { rows: [l] } = await query(
    'SELECT id, project_id, responsable_id, email FROM leads WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!l) throw new AppError('Contacto no encontrado', 404, 'NOT_FOUND');
  await exigirCampusSuyo(req, l.project_id, 'Contacto no encontrado');
  const alcance = await alcanceComercial(req.user);
  if (!dentroDelAlcance(alcance, l.responsable_id)) throw new AppError('Ese contacto es de otra gestora', 403, 'NO_ES_TUYO');
  return l;
}

async function listaDePagadores(leadId) {
  const { rows } = await query(
    `SELECT lp.id, lp.email, lp.nota, lp.created_at, u.nombre AS creado_por
       FROM lead_pagadores lp LEFT JOIN users u ON u.id = lp.created_by
      WHERE lp.lead_id = $1 ORDER BY lp.id`, [leadId]);
  return rows;
}

export async function verPagadores(req, res, next) {
  try {
    const l = await fichaSuya(req, req.params.id);
    res.json({ success: true, data: { pagadores: await listaDePagadores(l.id), sugeridos: await sugeridosDeLaFicha(l.id) } });
  } catch (e) { next(e); }
}

const pagadorSchema = z.object({
  email: z.string().trim().toLowerCase().max(255).regex(FORMA_CORREO, 'Eso no parece un correo'),
  nota: z.string().trim().max(120).optional().nullable(),
});

export async function anadirPagador(req, res, next) {
  try {
    const l = await fichaSuya(req, req.params.id);
    const p = pagadorSchema.safeParse(req.body || {});
    if (!p.success) throw new AppError(p.error.issues[0]?.message || 'Datos no válidos', 400, 'VALIDATION_ERROR');
    if (l.email && l.email.trim().toLowerCase() === p.data.email) {
      throw new AppError('Ese es el correo de la ficha: sus pagos ya se asocian solos', 400, 'ES_EL_DE_LA_FICHA');
    }
    const { rows: [nuevo] } = await query(
      `INSERT INTO lead_pagadores (lead_id, email, nota, created_by) VALUES ($1, $2, $3, $4)
       ON CONFLICT (lead_id, LOWER(email)) DO NOTHING RETURNING id`,
      [l.id, p.data.email, p.data.nota || null, req.user?.userId || null]);
    if (!nuevo) throw new AppError('Ese correo ya está en la ficha', 409, 'YA_ESTA');
    // Sus pagos de antes, ya. Si falla, se asociarán en la próxima sincronización.
    let asociados = 0;
    try { asociados = await service.asociarCargosDelCorreo(l.project_id, p.data.email); } catch { /* en la próxima */ }
    res.status(201).json({ success: true, data: { pagadores: await listaDePagadores(l.id), asociados } });
  } catch (e) { next(e); }
}

export async function quitarPagador(req, res, next) {
  try {
    const l = await fichaSuya(req, req.params.id);
    const { rowCount } = await query('DELETE FROM lead_pagadores WHERE id = $1 AND lead_id = $2', [Number(req.params.pagadorId), l.id]);
    if (!rowCount) throw new AppError('No está en la ficha', 404, 'NOT_FOUND');
    res.json({ success: true, data: { pagadores: await listaDePagadores(l.id) } });
  } catch (e) { next(e); }
}

/** El cargo avisado y su venta, si quien pide puede tocarlos. */
async function sugeridoSuyo(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('ID inválido', 400, 'INVALID_ID');
  const { rows: [s] } = await query(
    `SELECT sp.id, sp.project_id, sp.conversion_payment_id, c.id AS conversion_id, c.lead_id
       FROM stripe_payments sp
       JOIN conversions c ON c.id = sp.aviso_comercial_conversion_id
      WHERE sp.id = $1`, [id]);
  if (!s) throw new AppError('Ese pago ya no está pendiente de apuntar', 404, 'NOT_FOUND');
  await fichaSuya(req, s.lead_id);
  if (s.conversion_payment_id) throw new AppError('Ese pago ya está apuntado', 409, 'YA_APUNTADO');
  return s;
}

export async function apuntarSugerido(req, res, next) {
  try {
    const s = await sugeridoSuyo(req);
    await service.manualLink(s.id, { leadId: s.lead_id, conversionId: s.conversion_id, userId: req.user?.userId });
    res.json({ success: true, data: { sugeridos: await sugeridosDeLaFicha(s.lead_id) } });
  } catch (e) { next(e); }
}

export async function noEsSuyo(req, res, next) {
  try {
    const s = await sugeridoSuyo(req);
    // Sigue en Conciliación para administración; ya no se vuelve a avisar.
    await query('UPDATE stripe_payments SET aviso_comercial_conversion_id = NULL WHERE id = $1', [s.id]);
    res.json({ success: true, data: { sugeridos: await sugeridosDeLaFicha(s.lead_id) } });
  } catch (e) { next(e); }
}

async function ajustes() {
  try {
    const { rows: [a] } = await query(
      `SELECT ca.margen_cuota::float8 AS margen, ca.updated_at, u.nombre AS cambiado_por
         FROM cobros_ajustes ca LEFT JOIN users u ON u.id = ca.updated_by WHERE ca.id = 1`);
    return { margen: a ? a.margen : MARGEN, cambiadoPor: a?.cambiado_por || null, cambiadoAt: a?.updated_at || null };
  } catch (err) {
    if (err?.code === '42P01') return { margen: MARGEN, cambiadoPor: null, cambiadoAt: null };
    throw err;
  }
}

export async function verAjustes(req, res, next) {
  try { res.json({ success: true, data: await ajustes() }); } catch (e) { next(e); }
}

const ajustesSchema = z.object({ margen: z.coerce.number().min(0, 'No puede ser negativa').max(50, 'Como mucho 50 €') });

export async function guardarAjustes(req, res, next) {
  try {
    const p = ajustesSchema.safeParse(req.body || {});
    if (!p.success) throw new AppError(p.error.issues[0]?.message || 'Datos no válidos', 400, 'VALIDATION_ERROR');
    const margen = Math.round(p.data.margen * 100) / 100;
    await query(
      `INSERT INTO cobros_ajustes (id, margen_cuota, updated_by, updated_at) VALUES (1, $1, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET margen_cuota = EXCLUDED.margen_cuota, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [margen, req.user?.userId || null]);
    res.json({ success: true, data: await ajustes() });
  } catch (e) { next(e); }
}
