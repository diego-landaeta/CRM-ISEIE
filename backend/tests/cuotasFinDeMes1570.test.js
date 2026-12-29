import { describe, it, expect } from 'vitest';

/** Plan sin fechas propias (CRM#1570): con el día 31 no se salta los meses cortos. */
const { sumarMeses } = await import('../src/modules/conversions/installments.model.js');
const plan = (inicio, n) => Array.from({ length: n }, (_, i) => sumarMeses(inicio, i));

describe('fechas de un plan de cuotas mensual', () => {
  it('31/01: febrero cae en su último día y marzo vuelve al 31', () => {
    expect(plan('2027-01-31', 4)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    expect(sumarMeses('2028-01-31', 1)).toBe('2028-02-29');
  });
  it('un día normal, igual que siempre, y cruza de año', () => {
    expect(plan('2026-11-15', 3)).toEqual(['2026-11-15', '2026-12-15', '2027-01-15']);
  });
  it('admite la fecha con hora o como Date', () => {
    expect(sumarMeses('2027-01-31T10:00:00Z', 1)).toBe('2027-02-28');
    expect(sumarMeses(new Date('2027-01-31T00:00:00Z'), 1)).toBe('2027-02-28');
  });
});
