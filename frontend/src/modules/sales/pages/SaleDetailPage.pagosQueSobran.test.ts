// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { pagosQueSobran } from './SaleDetailPage';

// CRM#1433 / CRM-ISEIE#1024: qué pago(s) sobran cuando la suma de los cobros
// pasa del total de la venta.
describe('pagosQueSobran', () => {
  it('marca solo el pago que hace que la suma pase del total, no los anteriores', () => {
    const pagos = [
      { id: 1, importe: 300, fecha: '2026-01-01', notas: null, metodo: null, cuota_numero: null },
      { id: 2, importe: 300, fecha: '2026-02-01', notas: null, metodo: null, cuota_numero: null },
      { id: 3, importe: 200, fecha: '2026-03-01', notas: null, metodo: null, cuota_numero: null },
    ];
    // Total 600: los dos primeros pagos (300+300=600) cuadran justo; el tercero sobra entero.
    const sobran = pagosQueSobran(pagos as any, 600);
    expect(sobran.has(1)).toBe(false);
    expect(sobran.has(2)).toBe(false);
    expect(sobran.has(3)).toBe(true);
  });

  it('marca desde el primer pago que pasa del total en adelante, aunque lleguen más después', () => {
    const pagos = [
      { id: 1, importe: 300, fecha: '2026-01-01', notas: null, metodo: null, cuota_numero: null },
      { id: 2, importe: 400, fecha: '2026-02-01', notas: null, metodo: null, cuota_numero: null },
      { id: 3, importe: 100, fecha: '2026-03-01', notas: null, metodo: null, cuota_numero: null },
    ];
    // Total 600: el segundo pago (300+400=700) ya pasa; el tercero, que llega después, también sobra.
    const sobran = pagosQueSobran(pagos as any, 600);
    expect(sobran.has(1)).toBe(false);
    expect(sobran.has(2)).toBe(true);
    expect(sobran.has(3)).toBe(true);
  });

  it('no marca nada si los pagos no pasan del total', () => {
    const pagos = [
      { id: 1, importe: 300, fecha: '2026-01-01', notas: null, metodo: null, cuota_numero: null },
      { id: 2, importe: 200, fecha: '2026-02-01', notas: null, metodo: null, cuota_numero: null },
    ];
    const sobran = pagosQueSobran(pagos as any, 600);
    expect(sobran.size).toBe(0);
  });

  it('ordena por fecha antes de acumular, sin importar el orden de llegada', () => {
    const pagos = [
      { id: 3, importe: 200, fecha: '2026-03-01', notas: null, metodo: null, cuota_numero: null },
      { id: 1, importe: 300, fecha: '2026-01-01', notas: null, metodo: null, cuota_numero: null },
      { id: 2, importe: 300, fecha: '2026-02-01', notas: null, metodo: null, cuota_numero: null },
    ];
    const sobran = pagosQueSobran(pagos as any, 600);
    expect(sobran.has(1)).toBe(false);
    expect(sobran.has(2)).toBe(false);
    expect(sobran.has(3)).toBe(true);
  });
});
