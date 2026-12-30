import { describe, it, expect } from 'vitest';
import { claveCorta } from './claveCorta';
import { cuantos } from './plural';

describe('claveCorta', () => {
  it('acorta el relleno y deja el principio y el final', () => {
    expect(claveCorta(`sk_t${'.'.repeat(99)}9fQ2`)).toBe('sk_t......9fQ2');
    expect(claveCorta(`re••••••••••••z`)).toBe('re••••••z');
  });
  it('lo que ya es corto, o no está, queda igual', () => {
    expect(claveCorta('EAAB…9f')).toBe('EAAB…9f');
    expect(claveCorta(null)).toBe('');
  });
});
describe('cuantos', () => {
  it('uno en singular; cero y varios, en plural', () => {
    expect([0, 1, 6].map((n) => cuantos(n, 'error', 'errores'))).toEqual(['0 errores', '1 error', '6 errores']);
  });
});
