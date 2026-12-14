import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';

/*
  LO QUE LE PASA A UNA CUOTA YA COBRADA (CRM#1438, punto 5).

  Un cobro de Stripe salda su cuota. Si después Stripe lo devuelve o el alumno
  lo disputa, la cuota seguía «cobrada» sin más: nadie lo veía al mirar el plan
  de pagos, y la suspensión por impago (CRM#1439) no podría saber que ese
  dinero ya no está.

  Aquí se anota en la cuota (migración 374): devuelta, devuelta en parte, en
  disputa, disputa perdida o disputa ganada, con la fecha y una nota. La cuota
  NO se reabre ni cambia su importe: lo cobrado fue cobrado, y qué hacer con
  ella (pedir el pago otra vez, dar de baja…) lo decide una persona.
*/

export const INCIDENCIAS = ['devuelta', 'devuelta_parcial', 'en_disputa', 'disputa_perdida', 'disputa_ganada'];

const ABIERTAS = ['warning_needs_response', 'warning_under_review', 'needs_response', 'under_review'];

/**
 * La incidencia que deja en la cuota el estado de una disputa de Stripe.
 * `undefined` = no cambiar nada; `null` = quitar la de «en disputa» (la
 * consulta de Stripe se cerró sin llegar a disputa).
 */
export function incidenciaDeLaDisputa(status) {
  if (ABIERTAS.includes(status)) return 'en_disputa';
  if (status === 'lost') return 'disputa_perdida';
  if (status === 'won') return 'disputa_ganada';
  if (status === 'charge_refunded') return 'devuelta';
  if (status === 'warning_closed' || status === 'prevented') return null;
  return undefined;
}

const e = (n) => Number(n).toFixed(2).replace('.', ',');

/** La nota de un reembolso: entero o en parte. */
export function incidenciaDelReembolso(devuelto, cobrado) {
  const d = Number(devuelto) || 0;
  const c = Number(cobrado) || 0;
  if (!(d > 0)) return null;
  const entera = c > 0 && d >= c - 0.005;
  return {
    incidencia: entera ? 'devuelta' : 'devuelta_parcial',
    nota: entera ? `Devuelta por Stripe: ${e(d)} €` : `Devueltos por Stripe ${e(d)} € de ${e(c)} €`,
  };
}

/**
 * Anota la incidencia en las cuotas que saldó ese cobro. `incidencia = null`
 * solo quita la de «en disputa». Devuelve las cuotas tocadas. Nunca lanza: un
 * fallo aquí no puede tumbar el aviso de Stripe que lo trajo.
 */
export async function marcarIncidencia(conversionPaymentId, incidencia, nota = null, { q = query } = {}) {
  if (!conversionPaymentId || incidencia === undefined) return [];
  if (incidencia !== null && !INCIDENCIAS.includes(incidencia)) return [];
  try {
    const { rows } = incidencia === null
      ? await q(
        `UPDATE conversion_installments
            SET incidencia = NULL, incidencia_at = NOW(), incidencia_nota = $2, updated_at = NOW()
          WHERE payment_id = $1 AND incidencia = 'en_disputa'
          RETURNING id, conversion_id, numero`,
        [conversionPaymentId, nota || 'La consulta del banco se cerró sin disputa'])
      : await q(
        `UPDATE conversion_installments
            SET incidencia = $2, incidencia_at = NOW(), incidencia_nota = $3, updated_at = NOW()
          WHERE payment_id = $1 AND (incidencia IS DISTINCT FROM $2 OR incidencia_nota IS DISTINCT FROM $3)
          RETURNING id, conversion_id, numero`,
        [conversionPaymentId, incidencia, nota]);
    return rows;
  } catch (err) {
    // Sin la 374 todavía (42703: no está la columna), como antes: nada.
    if (err?.code !== '42703') {
      logger.warn({ err: err.message, conversionPaymentId, incidencia }, 'cuota: no se pudo anotar la incidencia');
    }
    return [];
  }
}

/**
 * Los reembolsos que entraron por el sondeo y no por el aviso de Stripe (un
 * campus sin webhook, o un aviso perdido): la cuota de un cargo devuelto que
 * aún no lo dice. Se llama al final de cada sincronización. Nunca lanza.
 */
export async function ponerAlDiaDevoluciones(projectIds, { q = query } = {}) {
  const ids = (Array.isArray(projectIds) ? projectIds : [projectIds]).map(Number).filter(Boolean);
  if (!ids.length) return 0;
  try {
    const { rowCount } = await q(
      `UPDATE conversion_installments ci
          SET incidencia = CASE WHEN sp.refunded_amount >= sp.amount - 0.005 THEN 'devuelta' ELSE 'devuelta_parcial' END,
              incidencia_at = NOW(),
              incidencia_nota = CASE WHEN sp.refunded_amount >= sp.amount - 0.005
                THEN 'Devuelta por Stripe: ' || replace(to_char(sp.refunded_amount, 'FM999999990.00'), '.', ',') || ' €'
                ELSE 'Devueltos por Stripe ' || replace(to_char(sp.refunded_amount, 'FM999999990.00'), '.', ',') || ' € de '
                     || replace(to_char(sp.amount, 'FM999999990.00'), '.', ',') || ' €' END,
              updated_at = NOW()
         FROM stripe_payments sp
        WHERE ci.payment_id = sp.conversion_payment_id
          AND sp.project_id = ANY($1::int[])
          AND COALESCE(sp.refunded_amount, 0) > 0
          AND UPPER(COALESCE(sp.currency, 'EUR')) = 'EUR'
          AND (ci.incidencia IS NULL OR ci.incidencia = 'devuelta_parcial')
          AND ci.incidencia_nota IS DISTINCT FROM (CASE WHEN sp.refunded_amount >= sp.amount - 0.005
                THEN 'Devuelta por Stripe: ' || replace(to_char(sp.refunded_amount, 'FM999999990.00'), '.', ',') || ' €'
                ELSE 'Devueltos por Stripe ' || replace(to_char(sp.refunded_amount, 'FM999999990.00'), '.', ',') || ' € de '
                     || replace(to_char(sp.amount, 'FM999999990.00'), '.', ',') || ' €' END)`,
      [ids]);
    return rowCount || 0;
  } catch (err) {
    if (err?.code !== '42703') logger.warn({ err: err.message }, 'cuotas: no se pudieron poner al día las devoluciones');
    return 0;
  }
}
