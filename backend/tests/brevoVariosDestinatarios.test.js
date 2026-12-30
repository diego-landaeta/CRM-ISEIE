import { describe, it, expect } from 'vitest';
import { listaParaBrevo } from '../src/shared/services/brevo.service.js';

/** Los avisos a varios administradores van como una cadena con comas; Brevo los rechazaba enteros. */
describe('a quién va cada correo', () => {
  it('varias direcciones juntas salen una a una', () => {
    expect(listaParaBrevo('uno@ejemplo.com,dos@ejemplo.com, tres@ejemplo.com,')).toEqual([
      { email: 'uno@ejemplo.com' }, { email: 'dos@ejemplo.com' }, { email: 'tres@ejemplo.com' }]);
  });
  it('una sola, un objeto o una lista siguen igual', () => {
    expect(listaParaBrevo('uno@ejemplo.com')).toEqual([{ email: 'uno@ejemplo.com' }]);
    expect(listaParaBrevo({ email: 'uno@ejemplo.com', name: 'Uno' })).toEqual([{ email: 'uno@ejemplo.com', name: 'Uno' }]);
    const lista = [{ email: 'uno@ejemplo.com', name: 'Uno' }];
    expect(listaParaBrevo(lista)).toBe(lista);
  });
});
