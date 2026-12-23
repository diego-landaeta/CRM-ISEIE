import { describe, it, expect } from 'vitest';
import { quePaso, resultado, type PasoControl } from './QuienLoHaPedido';

const p = (x: Partial<PasoControl>): PasoControl => ({ cuando: '2026-12-23T06:30:00Z', persona: 'Ejemplo', que: 'lectura', veces: 3, fallos: 0, detalle: null, ...x });

describe('quién lo ha pedido: el resultado', () => {
  it('lecturas: correcto, a medias y rechazada con su motivo', () => {
    expect(resultado(p({}))).toBe('Correcto');
    expect(resultado(p({ fallos: 1 }))).toBe('1 de 3 fallaron');
    expect(resultado(p({ fallos: 3, detalle: 've más de una empresa' }))).toBe('No se le dejó: ve más de una empresa');
  });
  it('si se le negó, «intentó leer»', () => {
    expect(quePaso(p({ fallos: 3 }))).toMatch(/intentó leer/);
    expect(quePaso(p({ fallos: 1 }))).toMatch(/leyó/);
  });
  it('una URL anulada dice por qué; crearla no lleva resultado', () => {
    expect(resultado(p({ que: 'anulada', detalle: 'conector' }))).toBe('Se creó otra o se quitó la conexión');
    expect(resultado(p({ que: 'url' }))).toBe('');
  });
});
