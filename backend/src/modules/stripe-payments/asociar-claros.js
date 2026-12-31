import { query } from '../../shared/config/db.js';
import { conPantalla } from '../../shared/config/modulosPantalla.js';
import { diaDeMadrid } from '../../shared/utils/diaDeMadrid.js';
import { logger } from '../../shared/utils/logger.js';
import { candidatas, elegirProbables } from './aviso-comercial.js';

/**
 * Asociar solos los cobros CLAROS (tarea 2024, 28/12/2026).
 *
 * En cada pasada (9:00, 16:00 y 21:00), antes de mandar el correo, un cobro suelto
 * se apunta solo si se cumplen las tres cosas:
 *   · hay UNA venta posible, por el correo (o el de otro pagador) o por el nombre;
 *   · la venta no está de baja;
 *   · el importe encaja (±1 €) con una cuota pendiente. Con varias iguales, la que
 *     vence antes, como «Asociar». Sin plan de cuotas: por correo, si no pasa de lo
 *     que falta; por nombre, solo si es justo lo que falta.
 *
 * Si la venta ya tiene un cobro parecido apuntado a mano, tampoco: lo mira una persona.
 * Que solo cuadre el importe NO basta: dos alumnos pagan lo mismo. Eso va al correo.
 *
 * NO emite factura (queda en la cola) ni crea ventas. Queda como `auto_claro`, con
 * el motivo en la ficha, y «Desasociar» devuelve la cuota a pendiente.
 */
export const METODO_CLARO = 'auto_claro';
const MARGEN = 1;
const DIAS_APUNTADO_A_MANO = 20;
const POR = { 1: 'mismo correo', 2: 'mismo nombre' };
const encaja = (a, b) => Math.abs(Number(a) - Number(b)) <= MARGEN + 0.001;

export function asociarClarosActivo(env = process.env) {
  return conPantalla('STRIPE_ASOCIAR_CLAROS_ACTIVO',
    () => ['1', 'true'].includes(String(env.STRIPE_ASOCIAR_CLAROS_ACTIVO || '').trim().toLowerCase()));
}

/** Qué cuota paga: { cuotaId } (null = venta sin plan), o null si no está claro. */
export function cuotaQuePaga({ venta, cuotas, importe, nivel }) {
  if (!cuotas.length) {
    const falta = venta.total - venta.cobrado;
    const vale = nivel === 1 ? importe <= falta + MARGEN : encaja(importe, falta);
    return vale ? { cuotaId: null } : null;
  }
  const posibles = cuotas.filter((c) => !c.cobrada && encaja(c.importe, importe));
  return posibles.length ? { cuotaId: posibles[0].id, numero: posibles[0].numero } : null;
}

async function asociarUno(e) {
  const { conElCargoReservado, manualLink } = await import('./stripe-payments.service.js');
  const { findPagoDuplicado } = await import('./stripe-payments.model.js');
  const { rows: [visto] } = await query('SELECT * FROM stripe_payments WHERE id = $1', [e.cargo_id]);
  if (!visto) return null;

  return conElCargoReservado(visto, async (cargo) => {
    // Se vuelve a mirar con el cargo reservado: ha podido cambiar desde la búsqueda.
    if (cargo.status !== 'succeeded' || cargo.refunded || Number(cargo.refunded_amount) > 0 || cargo.disputed) return null;
    if (String(cargo.currency || 'EUR').toUpperCase() !== 'EUR') return null;
    if (cargo.conversion_id || (cargo.lead_id && Number(cargo.lead_id) !== Number(e.lead_id))) return null;

    const { rows: [venta] } = await query(
      `SELECT id, project_id, baja_fecha, importe_total::float8 AS total, COALESCE(importe_pagado, 0)::float8 AS cobrado
         FROM conversions WHERE id = $1 AND lead_id = $2`, [e.conversion_id, e.lead_id]);
    if (!venta || venta.baja_fecha || Number(venta.project_id) !== Number(cargo.project_id)) return null;

    const importe = Number(cargo.amount);
    // Si ese dinero ya está apuntado a mano, puede ser el mismo o no: lo mira una persona.
    if (await findPagoDuplicado(venta.id, importe, diaDeMadrid(cargo.stripe_created_at), cargo.stripe_id)) return null;
    // Y no solo a 3 días (30/12): un cargo del 23 apuntado a mano el 28 no se veía, y
    // el dinero contaba dos veces. Un cobro parecido SIN cargo de Stripe, a 20 días o
    // menos, puede ser este mismo. El de otra cuota ya tiene su cargo y no estorba.
    const { rows: [sinCargo] } = await query(
      `SELECT cp.id FROM conversion_payments cp
        WHERE cp.conversion_id = $1 AND ABS(cp.importe - $2::numeric) <= $3
          AND ABS(cp.fecha - $4::date) <= $5
          AND NOT EXISTS (SELECT 1 FROM stripe_payments sp
                           WHERE sp.conversion_payment_id = cp.id AND sp.status = 'succeeded')
        LIMIT 1`,
      [venta.id, importe, MARGEN, diaDeMadrid(cargo.stripe_created_at), DIAS_APUNTADO_A_MANO]);
    if (sinCargo) return null;

    const { rows: cuotas } = await query(
      `SELECT id, numero, importe_previsto::float8 AS importe, fecha_cobro IS NOT NULL AS cobrada
         FROM conversion_installments WHERE conversion_id = $1
        ORDER BY fecha_vencimiento NULLS LAST, numero, id`, [venta.id]);
    const cuota = cuotaQuePaga({ venta, cuotas, importe, nivel: e.nivel });
    if (!cuota) return null;

    await manualLink(cargo.id, {
      leadId: e.lead_id, conversionId: venta.id, userId: null,
      cuotaId: cuota.cuotaId, sinFactura: true, metodo: METODO_CLARO,
    });
    const euros = importe.toFixed(2).replace('.', ',');
    await query(
      `INSERT INTO lead_interactions (lead_id, tipo, nota, created_by, fecha) VALUES ($1, 'nota', $2, NULL, NOW())`,
      [e.lead_id, `Cobro de Stripe de ${euros} € asociado solo a su venta${cuota.numero ? `, cuota ${cuota.numero}` : ''} (${POR[e.nivel]} e importe). Sin emitir factura.`],
    ).catch((err) => logger.warn({ err: err.message, cargo: cargo.id }, 'cobro asociado solo: no se pudo dejar la nota en la ficha'));
    return { cargo_id: cargo.id, lead_id: e.lead_id, alumno: e.alumno, importe, por: POR[e.nivel] };
  }, { ocupado: null });
}

/** Asocia los claros de esos campus. Un fallo en uno no para los demás. */
export async function asociarClaros(projectIds, margen) {
  if (!projectIds.length) return [];
  const elegidas = elegirProbables(await candidatas(projectIds, margen, { conAvisados: true })).filter((e) => e.nivel <= 2);
  const hechos = [];
  for (const e of elegidas) {
    try {
      const r = await asociarUno(e);
      if (r) hechos.push(r);
    } catch (err) {
      logger.error({ err: err.message, cargo: e.cargo_id }, 'cobro claro: no se pudo asociar solo');
    }
  }
  return hechos;
}
