import { describe, it, expect } from 'vitest';
import { esAltaAutomatica, sinGestor } from './altaAutomatica';

describe('cliente automático por WordPress', () => {
  it('se dice donde iría el gestor', () => {
    expect(sinGestor({ alta_automatica: 'wordpress' })).toBe('Cliente automático por WordPress · Sin gestor');
  });
  it('lo demás sigue como estaba', () => {
    expect(sinGestor({ alta_automatica: null })).toBe('Sin asignar');
    expect(sinGestor(null, '')).toBe('');
    expect(esAltaAutomatica({})).toBe(false);
  });
});
