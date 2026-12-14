/*
  EL DÍA EN HORA DE ESPAÑA (CRM-ISEIE#1060, gemela de CRM#1449, 07/12/2026).

  La base y el servidor trabajan en UTC. Sacar el día con
  `new Date(x).toISOString().slice(0, 10)` da el día UTC: un pago hecho en
  España entre las 00:00 y las 01:00 (02:00 en verano) quedaba con el día
  ANTERIOR. En producción eran 19 de 347 cobros de Stripe desde junio, y la
  fecha de la factura no cuadraba con la que enseña Stripe.

  Todo lo que convierte un instante (un cargo de Stripe o de PayPal, «ahora»)
  en un DÍA de cobro o de factura pasa por aquí. Las fechas que ya son días
  ('2026-12-07') no se tocan.

  En SQL, lo mismo es `DIA_DE_HOY_SQL` en lugar de `CURRENT_DATE`.
*/

export const ZONA = () => process.env.APP_TIMEZONE || 'Europe/Madrid';

/** Hoy en SQL, en hora de España. Para cambiar `CURRENT_DATE` sin tocar la sesión. */
export const DIA_DE_HOY_SQL = "(NOW() AT TIME ZONE 'Europe/Madrid')::date";

/**
 * El día ('AAAA-MM-DD') en hora de España de un instante.
 * Acepta un Date, una cadena con hora, o los segundos de Stripe (`segundos: true`).
 * Un día suelto ('2026-12-07') se devuelve tal cual. Sin valor → null.
 */
export function diaDeMadrid(valor, { segundos = false } = {}) {
  if (valor == null || valor === '') return null;
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor;
  const d = valor instanceof Date ? valor : new Date(segundos ? Number(valor) * 1000 : valor);
  if (Number.isNaN(d.getTime())) return null;
  // 'sv-SE' escribe la fecha como AAAA-MM-DD.
  return d.toLocaleDateString('sv-SE', { timeZone: ZONA() });
}

/** Hoy en hora de España ('AAAA-MM-DD'). */
export const hoyEnMadrid = (ahora = new Date()) => diaDeMadrid(ahora);

/** El año de hoy en hora de España: el de la serie de una factura que se emite ahora. */
export const anoEnMadrid = (ahora = new Date()) => Number(diaDeMadrid(ahora).slice(0, 4));

/**
 * La hora ('HH:MM') en hora de España de un instante (CRM#1450): la de un cargo
 * de Stripe en la cola de facturación. Sin valor → null.
 */
export function horaDeMadrid(valor) {
  if (valor == null || valor === '') return null;
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString('es-ES', { timeZone: ZONA(), hour: '2-digit', minute: '2-digit', hour12: false });
}
