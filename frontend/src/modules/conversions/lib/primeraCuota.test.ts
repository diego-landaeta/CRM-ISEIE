import { describe, expect, it } from 'vitest';
import { fechasMensuales, primeraCuotaPorDefecto } from './primeraCuota';

describe('la primera cuota por defecto (CRM#1570)', () => {
  it('sin pago inicial, la primera cuota es hoy', () => {
    expect(primeraCuotaPorDefecto('2026-09-25', false)).toBe('2026-09-25');
  });

  it('con pago inicial el día de la venta, la primera cuota va un mes después (el caso de la venta 608)', () => {
    expect(primeraCuotaPorDefecto('2026-09-25', true, '2026-09-25')).toBe('2026-10-25');
  });

  it('con pago inicial y sin fecha de venta, un mes después de hoy', () => {
    expect(primeraCuotaPorDefecto('2026-12-19', true)).toBe('2027-01-19');
  });

  it('nunca propone una fecha ya pasada: una venta antigua va al siguiente mes con su mismo día (el de Stripe)', () => {
    expect(primeraCuotaPorDefecto('2026-12-19', true, '2026-09-25')).toBe('2026-12-25');
    expect(primeraCuotaPorDefecto('2026-12-19', true, '2026-09-19')).toBe('2026-12-19');
    expect(primeraCuotaPorDefecto('2026-12-19', true, '2026-09-10')).toBe('2027-01-10');
  });

  it('las fechas siguientes, el mismo día de cada mes y sin moverse por la zona horaria', () => {
    expect(fechasMensuales('2026-10-25', 3)).toEqual(['2026-10-25', '2026-11-25', '2026-12-25']);
    expect(fechasMensuales('2026-03-01', 2)).toEqual(['2026-03-01', '2026-04-01']);
    expect(fechasMensuales('2026-03-01', 0)).toEqual([]);
  });

  it('a fin de mes no se salta ninguno: del 31 al último día del mes corto', () => {
    expect(primeraCuotaPorDefecto('2027-01-31', true, '2027-01-31')).toBe('2027-02-28');
    expect(fechasMensuales('2027-01-31', 4)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('con pago inicial, las cuotas vuelven al día de la venta tras el mes corto', () => {
    expect(fechasMensuales('2027-02-28', 3, '2027-01-31')).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
    // Una primera cuota puesta a mano otro día manda ella.
    expect(fechasMensuales('2027-02-15', 3, '2027-01-31')).toEqual(['2027-02-15', '2027-03-15', '2027-04-15']);
  });
});
