import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * CRM#1339 (Soporte ISEIE #10, 27/11): la cuota 4 quedó cobrada dos veces. Entró por
 * Stripe un cargo que no se enlazó a la venta y, al día siguiente, la gestora pulsó
 * «Marcar pagada». Ahora la cuota pendiente dice qué cargo de Stripe puede ser ella.
 */
const query = vi.fn();
vi.mock('../src/shared/config/db.js', () => ({ query: (...a) => query(...a), getClient: vi.fn() }));

const { casarConCargos, cargosSinEnlazar, conPosibleStripe } = await import('../src/modules/conversions/cuota-ya-cobrada.js');

const cuota = (id, numero, importe_previsto, fecha_cobro = null) => ({ id, numero, importe_previsto, fecha_cobro });
const cargo = (id, importe, moneda = 'eur', fecha = '2026-11-25T10:00:00Z') => ({ id, importe, moneda, fecha });

describe('casar cuotas pendientes con cargos de Stripe sin enlazar (#1339)', () => {
  it('el caso de Soporte: la cuota 4 pendiente y un cargo de su importe', () => {
    const r = casarConCargos([cuota(1, 1, 150, '2026-09-25'), cuota(4, 4, 150)], [cargo(77, 150)], 1);
    expect(r.get(4)).toEqual({ cargo_id: 77, importe: 150, fecha: '2026-11-25T10:00:00Z' });
    expect(r.has(1)).toBe(false); // una pagada no se toca
  });

  it('dentro del margen de Cobros › Ajustes sí; fuera, no', () => {
    expect(casarConCargos([cuota(4, 4, 150)], [cargo(77, 149.2)], 1).has(4)).toBe(true);
    expect(casarConCargos([cuota(4, 4, 150)], [cargo(77, 148)], 1).has(4)).toBe(false);
  });

  it('un cargo sirve para una sola cuota: la primera por número', () => {
    const r = casarConCargos([cuota(6, 6, 100), cuota(5, 5, 100)], [cargo(77, 100)], 1);
    expect(r.get(5)?.cargo_id).toBe(77);
    expect(r.has(6)).toBe(false);
  });

  it('dos cargos, dos cuotas', () => {
    const r = casarConCargos([cuota(5, 5, 100), cuota(6, 6, 100)], [cargo(77, 100), cargo(78, 100)], 1);
    expect([r.get(5)?.cargo_id, r.get(6)?.cargo_id]).toEqual([77, 78]);
  });

  it('un cargo en otra moneda no se compara con euros', () => {
    expect(casarConCargos([cuota(4, 4, 150)], [cargo(77, 150, 'mxn')], 1).size).toBe(0);
  });

  it('un cargo devuelto entero (importe 0) no cuenta', () => {
    expect(casarConCargos([cuota(4, 4, 150)], [cargo(77, 0)], 1).size).toBe(0);
  });
});

describe('la consulta de los cargos (#1339)', () => {
  beforeEach(() => query.mockReset());

  it('solo cobrados, sin cobro hecho, de los últimos días y del mismo alumno (ficha, correo o pagador)', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await cargosSinEnlazar(547);
    const [sql, params] = query.mock.calls[0];
    const s = sql.replace(/\s+/g, ' ');
    expect(s).toMatch(/sp\.status = 'succeeded'/);
    expect(s).toMatch(/sp\.conversion_payment_id IS NULL/);
    expect(s).toMatch(/sp\.lead_id = l\.id/);
    expect(s).toMatch(/LOWER\(sp\.customer_email\) = LOWER\(l\.email\)/);
    expect(s).toMatch(/lead_pagadores/);
    expect(s).toMatch(/sp\.amount - COALESCE\(sp\.refunded_amount, 0\)/);
    expect(params).toEqual([547, 7]);
  });

  it('sin la tabla de pagadores (sin la 361) busca igual, sin ellos', async () => {
    query.mockRejectedValueOnce(Object.assign(new Error('no existe'), { code: '42P01' }))
      .mockResolvedValueOnce({ rows: [] });
    await cargosSinEnlazar(547);
    expect(query.mock.calls[1][0]).not.toMatch(/lead_pagadores/);
  });

  it('nunca rompe el listado de cuotas: si falla, salen sin el aviso', async () => {
    query.mockImplementationOnce(async () => { throw new Error('caída'); });
    const r = await conPosibleStripe(547, [cuota(4, 4, 150)]);
    expect(r).toEqual([{ ...cuota(4, 4, 150), posible_stripe: null }]);
  });

  it('sin cuotas pendientes ni pregunta a la base', async () => {
    const r = await conPosibleStripe(547, [cuota(1, 1, 150, '2026-09-25')]);
    expect(query).not.toHaveBeenCalled();
    expect(r[0].posible_stripe).toBeNull();
  });
});
