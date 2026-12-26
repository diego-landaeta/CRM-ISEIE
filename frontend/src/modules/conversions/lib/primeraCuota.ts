import { sumarMeses } from '@/shared/lib/fechas';

/*
  LA PRIMERA CUOTA, UN MES DESPUÉS DEL PAGO INICIAL (CRM#1570).

  15/12: una venta de Fono Aprende con pago inicial y 11 cuotas tenía la
  cuota 1 el mismo día que el pago inicial (25/09). Stripe empezó a cobrar un
  mes después (25/10), así que cada cobro saldaba la cuota anterior a la suya:
  la cuota 3 salió «vencida» el 25/11 cuando vencía el 25/12, la gestora la
  marcó pagada y se apuntó un cobro repetido de 200 €.

  Cuando las cuotas reparten lo que QUEDA tras un pago inicial, ese pago ya es
  el de este mes: la primera cuota va al mes siguiente. Si no hay pago inicial,
  la primera cuota es la de hoy, como siempre. La fecha se ve y se cambia en el
  diálogo; esto solo es lo que se propone.
*/

/**
 * La fecha que se propone para la primera cuota del plan.
 * @param hoy        día de hoy, «AAAA-MM-DD» (en Madrid).
 * @param hayPagoInicial si ya hay (o habrá hoy) un pago que no es cuota.
 * @param fechaVenta  día de la venta: con pago inicial, el plan cuenta desde ella,
 *                    un mes después. Si eso ya pasó (una venta antigua que se
 *                    fracciona ahora), el siguiente mes con el mismo día que no
 *                    haya pasado: es el día en que cobra Stripe una suscripción.
 */
export function primeraCuotaPorDefecto(hoy: string, hayPagoInicial: boolean, fechaVenta?: string | null): string {
  if (!hayPagoInicial) return hoy;
  const desde = String(fechaVenta || '').slice(0, 10) || hoy;
  let meses = 1;
  let propuesta = sumarMeses(desde, meses);
  // Tope de 10 años por si llega una fecha absurda: nunca un bucle sin fin.
  while (propuesta < hoy && meses < 120) propuesta = sumarMeses(desde, ++meses);
  return propuesta < hoy ? hoy : propuesta;
}

/**
 * N fechas mensuales desde la primera, sin pasar por la zona del navegador.
 * @param fechaVenta  día del que sale el plan (con pago inicial). Si la primera cayó
 *   en el último día de un mes corto por él (venta del 31/01, cuota del 28/02), las
 *   demás vuelven a su día: 31/03, 30/04… como cobra Stripe, no el 28 para siempre.
 */
export function fechasMensuales(primera: string, n: number, fechaVenta?: string | null): string[] {
  const venta = String(fechaVenta || '').slice(0, 10);
  let desde = primera;
  let salto = 0;
  if (venta && venta < primera) {
    const [a, m] = venta.split('-').map(Number);
    const [a1, m1] = primera.split('-').map(Number);
    const meses = (a1 - a) * 12 + (m1 - m);
    if (sumarMeses(venta, meses) === primera) { desde = venta; salto = meses; }
  }
  return Array.from({ length: Math.max(0, n) }, (_, i) => sumarMeses(desde, salto + i));
}
