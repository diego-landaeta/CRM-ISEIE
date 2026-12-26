import { describe, it, expect } from 'vitest';
import { chargeToPayment } from '../src/modules/stripe-payments/stripe-payments.service.js';

// El cobro automático guarda la «tarjeta» del pago si el link la guardaba. Pagado
// con Stripe Link no hay tarjeta (marca, últimos 4), pero sí método y cliente:
// también vale (ISEIE, 4 ventas que pagaron así se quedaron sin plan, 16/12).
const cargo = (detalles) => ({
  id: 'ch_prueba', amount: 10000, currency: 'eur', status: 'succeeded', created: 1797400000,
  customer: 'cus_prueba', payment_method: 'pm_prueba', payment_intent: 'pi_prueba',
  payment_method_details: detalles, metadata: {},
});

describe('chargeToPayment: con qué se pagó, para el cobro automático', () => {
  it('con tarjeta: marca, últimos 4 y caducidad', () => {
    const p = chargeToPayment(cargo({ type: 'card', card: { brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2030 } }), 1);
    expect(p.tarjeta).toEqual({ marca: 'visa', ultimos4: '4242', mes: 12, anio: 2030 });
    expect(p.stripe_payment_method_id).toBe('pm_prueba');
  });
  it('con Stripe Link: se guarda igual, como «link» y sin últimos 4', () => {
    const p = chargeToPayment(cargo({ type: 'link', link: {} }), 1);
    expect(p.tarjeta).toEqual({ marca: 'link', ultimos4: null, mes: null, anio: null });
    expect(p.payment_method).toBe('link');
    expect(p.customer_stripe_id).toBe('cus_prueba');
  });
  it('con otro método (transferencia, etc.): nada que guardar', () => {
    expect(chargeToPayment(cargo({ type: 'sepa_debit', sepa_debit: {} }), 1).tarjeta).toBeNull();
  });
});
