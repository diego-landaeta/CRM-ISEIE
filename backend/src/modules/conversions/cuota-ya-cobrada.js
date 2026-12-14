/*
  ¿ESTA CUOTA YA LA COBRÓ STRIPE? (CRM#1339, gemela CRM-ISEIE#953)

  Soporte ISEIE #10 (27/11): la cuota 4 de una venta quedó cobrada dos veces. Entró
  el cargo de Stripe del 25/11, que no se enlazó a la venta, y el 26/11 la gestora
  pulsó «Marcar pagada» porque en la cuota no se veía nada.

  Desde la CRM#1438 un cargo de Stripe que se enlaza a la venta salda su cuota solo,
  y entonces «Marcar pagada» ya no sale. Lo que queda es el cargo que NO se enlazó
  (por un correo distinto, otra ficha…). Para cada cuota pendiente se busca:

    · un cargo de Stripe cobrado (`succeeded`) en los últimos 7 días;
    · que no haya dado aún ningún cobro (`conversion_payment_id` vacío);
    · del mismo alumno: su ficha, su correo o uno de sus pagadores (CRM#1438);
    · en euros (las cuotas van en euros) y que, quitando lo devuelto, case con lo
      previsto de la cuota dentro del margen de Cobros › Ajustes.

  Solo avisa: la pantalla pide revisarlo en Conciliación antes de apuntar el cobro a
  mano. No se bloquea, porque puede ser otro pago de verdad.
*/
import { query } from '../../shared/config/db.js';
import { margenDeCuota } from './saldar-cuotas.js';

/** Días hacia atrás en los que se busca el cargo (lo que pide la tarea). */
export const DIAS = 7;

const r2 = (n) => Math.round(Number(n) * 100) / 100;

/**
 * La decisión, sin base de datos: el cargo de `cargos` que casa con la cuota, o null.
 * Solo para cuotas pendientes; un cargo sirve para una sola cuota (la primera por número).
 *
 * @param {Array<{id, numero, importe_previsto, fecha_cobro}>} cuotas
 * @param {Array<{id, importe, moneda, fecha}>} cargos  ya filtrados por alumno y fecha
 * @param {number} margen  euros de tolerancia
 * @returns {Map<number, {cargo_id, importe, fecha}>}  por id de cuota
 */
export function casarConCargos(cuotas, cargos, margen) {
  const usados = new Set();
  const out = new Map();
  const pendientes = [...cuotas].filter((c) => !c.fecha_cobro && c.id)
    .sort((a, b) => (Number(a.numero) || 0) - (Number(b.numero) || 0));
  for (const c of pendientes) {
    const previsto = Number(c.importe_previsto);
    if (!Number.isFinite(previsto) || previsto <= 0) continue;
    const cargo = cargos.find((g) => !usados.has(g.id)
      && String(g.moneda || 'EUR').toUpperCase() === 'EUR'
      && Number(g.importe) > 0
      && Math.abs(r2(g.importe) - r2(previsto)) <= margen + 0.005);
    if (!cargo) continue;
    usados.add(cargo.id);
    out.set(Number(c.id), { cargo_id: cargo.id, importe: r2(cargo.importe), fecha: cargo.fecha });
  }
  return out;
}

/** Los cargos de Stripe del alumno de la venta que no han dado ningún cobro, de los últimos días. */
export async function cargosSinEnlazar(conversionId, { dias = DIAS } = {}) {
  const sql = (conPagadores) => `
    SELECT sp.id, (sp.amount - COALESCE(sp.refunded_amount, 0))::float8 AS importe,
           sp.currency AS moneda, sp.stripe_created_at AS fecha
      FROM conversions c
      JOIN leads l ON l.id = c.lead_id
      JOIN stripe_payments sp ON sp.project_id = c.project_id
     WHERE c.id = $1
       AND sp.status = 'succeeded'
       AND sp.conversion_payment_id IS NULL
       AND sp.stripe_created_at >= NOW() - make_interval(days => $2::int)
       AND (sp.lead_id = l.id
            OR (sp.customer_email IS NOT NULL AND (
                  LOWER(sp.customer_email) = LOWER(l.email)
                  ${conPagadores ? 'OR LOWER(sp.customer_email) IN (SELECT LOWER(lp.email) FROM lead_pagadores lp WHERE lp.lead_id = l.id)' : ''})))
     ORDER BY sp.stripe_created_at DESC`;
  try {
    return (await query(sql(true), [conversionId, dias])).rows;
  } catch (err) {
    // Sin la 361 (lead_pagadores) se busca igual, sin los pagadores.
    if (err?.code !== '42P01') throw err;
    return (await query(sql(false), [conversionId, dias])).rows;
  }
}

/**
 * Añade a cada cuota pendiente `posible_stripe` (o null): el cargo de Stripe que
 * puede ser ella. Nunca rompe el listado de cuotas: si falla, sale sin el aviso.
 */
export async function conPosibleStripe(conversionId, cuotas) {
  if (!cuotas.some((c) => !c.fecha_cobro)) return cuotas.map((c) => ({ ...c, posible_stripe: null }));
  try {
    const cargos = await cargosSinEnlazar(conversionId);
    if (!cargos.length) return cuotas.map((c) => ({ ...c, posible_stripe: null }));
    const margen = await margenDeCuota(query);
    const casadas = casarConCargos(cuotas, cargos, margen);
    return cuotas.map((c) => ({ ...c, posible_stripe: casadas.get(Number(c.id)) || null }));
  } catch {
    return cuotas.map((c) => ({ ...c, posible_stripe: null }));
  }
}
