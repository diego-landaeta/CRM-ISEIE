import { describe, it, expect } from 'vitest';
import { planificar, notaDeDiferencia, MARGEN } from '../src/modules/conversions/saldar-cuotas.js';
import { incidenciaDeLaDisputa, incidenciaDelReembolso } from '../src/modules/conversions/incidencias-cuota.js';
import { elegirProbables } from '../src/modules/stripe-payments/aviso-comercial.js';

/** CRM#1438: las decisiones, sin base de datos. */

const tres = [
  { id: 1, numero: 1, importe_previsto: 100 },
  { id: 2, numero: 2, importe_previsto: 100 },
  { id: 3, numero: 3, importe_previsto: 100 },
];

describe('tolerancia de la cuota (CRM#1438)', () => {
  it('sin decir nada, el euro de siempre: 97 € no salda una cuota de 100, la parte', () => {
    const { acciones } = planificar({ total: 300, cuotas: tres, sueltos: [{ id: 9, importe: 97, fecha: '2026-12-01' }] });
    expect(MARGEN).toBe(1);
    expect(acciones[0]).toMatchObject({ tipo: 'partir', cobrado: 97, resto: 3 });
  });

  it('con 5 € de tolerancia, 97 € salda la cuota entera con lo cobrado', () => {
    const { acciones } = planificar({ total: 300, cuotas: tres, sueltos: [{ id: 9, importe: 97, fecha: '2026-12-01' }], margen: 5 });
    expect(acciones).toEqual([expect.objectContaining({ tipo: 'saldar', cuotaId: 1, cobrado: 97, previsto: 100 })]);
  });

  it('la tolerancia no toca la matrícula: lo de fuera del plan sigue con el euro', () => {
    // Total 350 con plan de 300: 50 € fuera del plan. Un primer cobro de 53 € no cabe en ellos.
    const { fuera } = planificar({ total: 350, cuotas: tres, sueltos: [{ id: 9, importe: 53, fecha: '2026-12-01' }], margen: 5 });
    expect(fuera).toEqual([]);
  });

  it('una tolerancia rara (negativa o texto) vuelve al euro', () => {
    for (const margen of [-3, 'mucho', null]) {
      const { acciones } = planificar({ total: 300, cuotas: tres, sueltos: [{ id: 9, importe: 97, fecha: '2026-12-01' }], margen });
      expect(acciones[0].tipo).toBe('partir');
    }
  });

  it('la nota de la diferencia, con coma y signo; sin diferencia, nada', () => {
    expect(notaDeDiferencia(97, 100)).toBe('Cobrada con -3,00 € de diferencia (prevista 100,00 €, cobrada 97,00 €)');
    expect(notaDeDiferencia(100.4, 100)).toBe('Cobrada con +0,40 € de diferencia (prevista 100,00 €, cobrada 100,40 €)');
    expect(notaDeDiferencia(100, 100)).toBeNull();
    expect(notaDeDiferencia(100.001, 100)).toBeNull();
  });
});

describe('lo que le pasa a la cuota cobrada (CRM#1438)', () => {
  it('cada estado de la disputa de Stripe', () => {
    expect(incidenciaDeLaDisputa('needs_response')).toBe('en_disputa');
    expect(incidenciaDeLaDisputa('warning_needs_response')).toBe('en_disputa');
    expect(incidenciaDeLaDisputa('under_review')).toBe('en_disputa');
    expect(incidenciaDeLaDisputa('lost')).toBe('disputa_perdida');
    expect(incidenciaDeLaDisputa('won')).toBe('disputa_ganada');
    expect(incidenciaDeLaDisputa('charge_refunded')).toBe('devuelta');
    expect(incidenciaDeLaDisputa('warning_closed')).toBeNull();
    expect(incidenciaDeLaDisputa('lo_que_sea')).toBeUndefined();
  });

  it('el reembolso, entero o en parte', () => {
    expect(incidenciaDelReembolso(100, 100)).toEqual({ incidencia: 'devuelta', nota: 'Devuelta por Stripe: 100,00 €' });
    expect(incidenciaDelReembolso(40, 100)).toEqual({ incidencia: 'devuelta_parcial', nota: 'Devueltos por Stripe 40,00 € de 100,00 €' });
    expect(incidenciaDelReembolso(0, 100)).toBeNull();
  });
});

describe('la venta más probable de un pago sin asociar (CRM#1438)', () => {
  it('gana el mejor nivel; con dos ventas en ese nivel, no se adivina', () => {
    const elegidas = elegirProbables([
      { cargo_id: 1, conversion_id: 10, nivel: 3 },
      { cargo_id: 1, conversion_id: 11, nivel: 1 },
      { cargo_id: 2, conversion_id: 20, nivel: 3 },
      { cargo_id: 2, conversion_id: 21, nivel: 3 },
      { cargo_id: 3, conversion_id: 30, nivel: 2 },
      { cargo_id: 3, conversion_id: 30, nivel: 2 },
    ]);
    expect(elegidas.map((e) => [e.cargo_id, e.conversion_id])).toEqual([[1, 11], [3, 30]]);
  });
});
