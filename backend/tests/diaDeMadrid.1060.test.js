import { describe, it, expect } from 'vitest';
import { diaDeMadrid, hoyEnMadrid, anoEnMadrid, DIA_DE_HOY_SQL } from '../src/shared/utils/diaDeMadrid.js';

// CRM-ISEIE#1060 / CRM#1449: el día del cobro y de la factura, en hora de España.
describe('diaDeMadrid (CRM-ISEIE#1060)', () => {
  it('un pago a las 00:30 de España en invierno es de ESE día, no del anterior (UTC)', () => {
    // 6 de diciembre, 23:30 UTC = 7 de diciembre, 00:30 en Madrid (UTC+1).
    expect(diaDeMadrid('2026-12-06T23:30:00Z')).toBe('2026-12-07');
    expect(new Date('2026-12-06T23:30:00Z').toISOString().slice(0, 10)).toBe('2026-12-06');
  });

  it('en verano la diferencia es de dos horas', () => {
    expect(diaDeMadrid('2026-07-27T22:15:00Z')).toBe('2026-07-28');
    expect(diaDeMadrid('2026-07-27T21:59:00Z')).toBe('2026-07-27');
  });

  it('acepta los segundos de Stripe', () => {
    const s = Date.UTC(2026, 11, 6, 23, 30) / 1000;
    expect(diaDeMadrid(s, { segundos: true })).toBe('2026-12-07');
    expect(diaDeMadrid(String(s), { segundos: true })).toBe('2026-12-07');
  });

  it('acepta un Date y deja un día suelto tal cual', () => {
    expect(diaDeMadrid(new Date('2026-12-07T10:00:00Z'))).toBe('2026-12-07');
    expect(diaDeMadrid('2026-12-07')).toBe('2026-12-07');
  });

  it('sin valor o con un valor que no es fecha devuelve null', () => {
    expect(diaDeMadrid(null)).toBeNull();
    expect(diaDeMadrid('')).toBeNull();
    expect(diaDeMadrid('no es fecha')).toBeNull();
  });

  it('hoy y el año, en hora de España: la Nochevieja ya es año nuevo', () => {
    const nochevieja = new Date('2026-12-31T23:30:00Z');
    expect(hoyEnMadrid(nochevieja)).toBe('2027-01-01');
    expect(anoEnMadrid(nochevieja)).toBe(2027);
  });

  it('en SQL, hoy se calcula en hora de España y no con CURRENT_DATE', () => {
    expect(DIA_DE_HOY_SQL).toContain("AT TIME ZONE 'Europe/Madrid'");
    expect(DIA_DE_HOY_SQL).not.toContain('CURRENT_DATE');
  });
});
