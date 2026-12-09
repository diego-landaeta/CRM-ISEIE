import { describe, it, expect } from 'vitest';

/**
 * 09/12/2026 · Fecha de emisión = fecha del pago. Cuando el orden de la serie
 * obliga a otra, se dice sin bloquear (Diego): «El pago es del 06/12, pero la
 * última factura de la serie es del 07/12: sale con fecha 07/12».
 * Sin base de datos: solo el texto. Con base, `facturaFechaDelCobro.test.js`.
 */
const { avisoDeFechaMovida } = await import('../src/modules/invoices/invoices.model.js');

describe('09/12 · el aviso cuando la factura no puede llevar la fecha del pago', () => {
  it('con la fecha del pago, nada que avisar', () => {
    expect(avisoDeFechaMovida('2026-12-06', '2026-12-06')).toBeNull();
    expect(avisoDeFechaMovida(null, '2026-12-06')).toBeNull();
  });

  it('pago anterior a la última de la serie: dice las dos fechas y con cuál sale', () => {
    expect(avisoDeFechaMovida('2026-12-06', '2026-12-07'))
      .toBe('El pago es del 06/12, pero la última factura de la serie es del 07/12: sale con fecha 07/12.');
  });

  it('si no cabe ninguna, sale con la de hoy y también se dice', () => {
    expect(avisoDeFechaMovida('2026-12-06', null))
      .toBe('El pago es del 06/12, pero esa fecha no cabe en el orden de la serie: sale con la fecha de hoy.');
  });
});
