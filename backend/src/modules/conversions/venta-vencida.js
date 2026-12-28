/*
  CUÁNDO ESTÁ VENCIDA UNA VENTA (CRM#1570).

  15/12: una venta de ISEIH cobrada con una suscripción de Stripe se registró
  como pago único, sin plan de cuotas. Al pasar su fecha de compromiso salía
  entera en rojo, «Vencido», aunque iba al día: Stripe cobraba cada mes y le
  quedaban 4 cuotas. La fecha de compromiso de una venta sin plan dice cuándo se
  paga TODO, y eso no vale para una venta que se cobra a plazos.

  Y al crearle el plan seguía en rojo: la ficha miraba la fecha de compromiso
  aunque la venta ya tuviera cuotas, cada una con la suya.

  Una sola regla, la misma en la ficha, en Ventas, en Por cobrar y en el panel:
    · con cuotas por cobrar, vencida si alguna pasó su fecha;
    · con el plan entero cobrado y dinero pendiente (se subió el total, una cuota
      se cobró por menos), por la fecha de compromiso: ya no hay cuota que lo diga;
    · sin plan, vencida si pasó la fecha de compromiso, salvo que se cobre por
      una suscripción de Stripe activa: entonces va al día, y lo que falta es el
      plan (la pantalla lo dice: «Suscripción sin plan de cuotas»).
  Que quede algo por cobrar lo mira cada sitio con lo cobrado de sus pagos (#692).

  Activa = `suscripcion_estado = 'activa'` (migración 256). Cancelada, cerrada o
  sin suscripción, la venta sin plan se mira por su compromiso, como siempre.
*/

const TIENE_PLAN = (a) => `EXISTS (SELECT 1 FROM conversion_installments ci_p WHERE ci_p.conversion_id = ${a}.id)`;
const SUSCRIPCION_ACTIVA = (a) => `(${a}.stripe_subscription_id IS NOT NULL AND ${a}.suscripcion_estado = 'activa')`;

/** Condición SQL: a la venta `a` le queda alguna cuota sin cobrar. */
export const CUOTA_SIN_COBRAR = (a = 'c') =>
  `EXISTS (SELECT 1 FROM conversion_installments ci_s WHERE ci_s.conversion_id = ${a}.id AND ci_s.fecha_cobro IS NULL)`;

/** Condición SQL: la venta `a` tiene suscripción activa y ninguna cuota. */
export const SUSCRIPCION_SIN_PLAN = (a = 'c') => `(${SUSCRIPCION_ACTIVA(a)} AND NOT ${TIENE_PLAN(a)})`;

/** Condición SQL: la venta `a` está vencida (no mira si queda algo por cobrar). */
export const VENTA_VENCIDA = (a = 'c') =>
  `(CASE WHEN ${CUOTA_SIN_COBRAR(a)}
        THEN EXISTS (SELECT 1 FROM conversion_installments ci_v
                      WHERE ci_v.conversion_id = ${a}.id AND ci_v.fecha_cobro IS NULL
                        AND ci_v.fecha_vencimiento < CURRENT_DATE)
        ELSE (${a}.fecha_compromiso_pago IS NOT NULL AND ${a}.fecha_compromiso_pago < CURRENT_DATE
              AND NOT ${SUSCRIPCION_SIN_PLAN(a)})
   END)`;

/** La fecha que vence primero en la venta `a`: su cuota sin cobrar más antigua o, sin cuotas por cobrar, la de la venta. */
export const PROXIMO_VENCIMIENTO = (a = 'c') =>
  `(CASE WHEN ${CUOTA_SIN_COBRAR(a)}
        THEN (SELECT MIN(ci_m.fecha_vencimiento) FROM conversion_installments ci_m
               WHERE ci_m.conversion_id = ${a}.id AND ci_m.fecha_cobro IS NULL)
        ELSE ${VENCE_LA_VENTA(a)} END)`;

/** La fecha en que vence la venta `a` sin cuotas: ninguna si se cobra por suscripción sin plan. */
export const VENCE_LA_VENTA = (a = 'c') =>
  `(CASE WHEN ${SUSCRIPCION_SIN_PLAN(a)} THEN NULL ELSE ${a}.fecha_compromiso_pago END)`;
