// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { proximoIntento } from '@/modules/accounting/pages/IntegrationsPage';

// Revisión de Novedades (04/12): el aviso del token decía «Próximo intento: no antes de
// 03 dic, 10:54» cuando ya era 04/12. Pasada la espera, no hay fecha que dar.
describe('aviso del token rechazado · próximo intento', () => {
  const ahora = new Date('2026-12-04T12:00:00Z');

  it('con la espera aún por cumplir, da la fecha', () => {
    expect(proximoIntento('2026-12-04T18:00:00Z', ahora)).toMatch(/^no antes de /);
  });

  it('con la espera ya cumplida, no da una fecha pasada', () => {
    expect(proximoIntento('2026-12-03T10:54:00Z', ahora)).toBe('en la próxima lectura del campus');
  });

  it('sin espera apuntada, cuando se renueve el token', () => {
    expect(proximoIntento(null, ahora)).toBe('cuando se renueve el token');
    expect(proximoIntento(undefined, ahora)).toBe('cuando se renueve el token');
  });
});
