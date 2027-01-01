import { AppError } from '../../shared/utils/AppError.js';
import { anoEnMadrid, DIA_DE_HOY_SQL } from '../../shared/utils/diaDeMadrid.js';

/*
  FACTURACIÓN DE UN AÑO Y DEL SIGUIENTE (Diego, 01/01/2027).

  «La vieja pon para que la puedan editar de los pagos recibidos de Stripe o
  manuales del 30-31 si faltan, y que salga: facturación 2026 y facturación 2027.»

  Cada año lleva su serie: la primera de 2027 es la 2027/0001. Un cobro del 30 o
  del 31 de diciembre que se factura ya en enero salía con número y fecha del año
  nuevo. Ahora esos dos días se facturan en su año, con el número siguiente de
  ese año y la fecha del cobro, y quien factura puede pasarlos al nuevo.

  Solo esos dos días. Un cobro anterior, o de este año, va con el año de hoy.
*/

/** El primer día que aún se puede facturar en el año anterior: su 30 de diciembre. */
export const DESDE_CIERRE_SQL = `make_date(EXTRACT(YEAR FROM ${DIA_DE_HOY_SQL})::int - 1, 12, 30)`;

/**
 * Desde qué día entran los cobros en la cola de un campus: el 1 de enero de su
 * ejercicio o, si es antes, el 30 de diciembre del año pasado. Sin esto, la
 * primera factura del año nuevo sacaba de la cola los del 30 y 31 sin facturar.
 */
export const DESDE_EJERCICIO_SQL = (campus) => `LEAST(make_date(
      (SELECT COALESCE(MAX(sq.ano), EXTRACT(YEAR FROM ${DIA_DE_HOY_SQL})::int)
         FROM invoice_sequences sq WHERE sq.project_id = ${campus}), 1, 1), ${DESDE_CIERRE_SQL})`;

const dos = (n) => String(n).padStart(2, '0');
const dia = (f) => (f instanceof Date
  ? `${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())}`
  : String(f || '').slice(0, 10));

/** Los años en los que se puede facturar un cobro de ese día. El primero es el suyo. */
export function anosDelCobro(fecha, hoy = anoEnMadrid()) {
  const d = dia(fecha);
  return d === `${hoy - 1}-12-30` || d === `${hoy - 1}-12-31` ? [hoy - 1, hoy] : [hoy];
}

/** El año de la factura de un cobro: el que elija quien factura, si se puede; si no dice nada, el suyo. */
export function anoDeLaFactura(fecha, pedido = null, hoy = anoEnMadrid()) {
  const anos = anosDelCobro(fecha, hoy);
  if (pedido == null) return anos[0];
  if (!anos.includes(Number(pedido))) {
    throw new AppError(
      `Ese cobro no se puede facturar en ${pedido}: en el año anterior solo van los cobros del 30 y el 31 de diciembre.`,
      400, 'ANO_NO_VALIDO');
  }
  return Number(pedido);
}

/** Los cobros de la cola que son los primeros de su año: cada año lleva su orden. */
export function primerosDeCadaAno(cola) {
  const primeros = new Map();
  for (const p of cola || []) {
    const ano = anoDeLaFactura(p.fecha);
    if (!primeros.has(ano)) primeros.set(ano, p.payment_id);
  }
  return new Set(primeros.values());
}
