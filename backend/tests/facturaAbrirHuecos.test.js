/**
 * Abrir huecos en la serie al numerar a mano (Diego, 14/12/2026).
 *
 * La factura automática de un cobro de Stripe salió con la 2026/0357, la última
 * de la serie CEDIA. Faltaban facturas de días anteriores, y para meterlas con su
 * fecha había que adelantar esa a la 0361 y dejar la 0357-0360 libres. El CRM lo
 * rechazaba («una serie fiscal no se salta números»): la regla del 19/11 era para
 * un 27500 escrito por error, no para esto.
 *
 * Ahora: hasta HUECO_MAXIMO números libres, sí; más, sigue siendo un error.
 */
import { describe, it, expect } from 'vitest';
import { reservarNumero, HUECO_MAXIMO } from '../src/modules/invoices/invoices.model.js';

/** Un cliente de base que solo sabe lo que pregunta reservarNumero. */
function clienteFalso({ usado, ocupados = {} }) {
  const llamadas = [];
  return {
    llamadas,
    async query(sql, params = []) {
      llamadas.push({ sql, params });
      if (/pg_advisory_xact_lock/.test(sql)) return { rows: [] };
      if (/FROM invoices WHERE ano = \$1 AND serie = \$2 AND numero = \$3/.test(sql)) {
        const o = ocupados[params[2]];
        return { rows: o ? [o] : [] };
      }
      if (/GREATEST/.test(sql)) return { rows: [{ usado }] };
      if (/UPDATE invoice_sequences/.test(sql)) return { rows: [], rowCount: 1 };
      throw new Error('consulta inesperada: ' + sql);
    },
  };
}

describe('Numerar a mano: abrir huecos en la serie', () => {
  it('el tope es de 20 números libres', () => {
    expect(HUECO_MAXIMO).toBe(20);
  });

  it('el caso de CEDIA: última la 0357, se puede pasar a la 0361 (deja 0358-0360 libres)', async () => {
    // La propia factura cuenta en el máximo: siguiente = 358, y 361 está a 3 de distancia.
    const c = clienteFalso({ usado: 357 });
    await expect(reservarNumero(c, 1, 8, 2026, 'CEDIA', 361)).resolves.toBe(361);
    const sube = c.llamadas.find((l) => /UPDATE invoice_sequences/.test(l.sql));
    expect(sube.params).toEqual([361, 2026, 'CEDIA']);
  });

  it('justo en el tope (siguiente + 20) vale', async () => {
    const c = clienteFalso({ usado: 357 });
    await expect(reservarNumero(c, 1, 8, 2026, 'CEDIA', 358 + HUECO_MAXIMO)).resolves.toBe(378);
  });

  it('uno más allá del tope, no: dice hasta cuál se puede', async () => {
    const c = clienteFalso({ usado: 357 });
    await expect(reservarNumero(c, 1, 8, 2026, 'CEDIA', 379)).rejects.toMatchObject({
      code: 'NUMERO_SALTA',
      message: expect.stringContaining('2026/0378'),
    });
    expect(c.llamadas.some((l) => /UPDATE invoice_sequences/.test(l.sql))).toBe(false);
  });

  it('el error de tecleo del 19/11 (un 27500) sigue parado', async () => {
    const c = clienteFalso({ usado: 357 });
    await expect(reservarNumero(c, 1, 8, 2026, 'CEDIA', 27500)).rejects.toMatchObject({ code: 'NUMERO_SALTA' });
  });

  it('rellenar un hueco de antes sigue valiendo y no baja el contador', async () => {
    const c = clienteFalso({ usado: 361 });
    await expect(reservarNumero(c, 1, 8, 2026, 'CEDIA', 358)).resolves.toBe(358);
    const sube = c.llamadas.find((l) => /UPDATE invoice_sequences/.test(l.sql));
    expect(sube.sql).toMatch(/GREATEST\(ultimo_numero, \$1\)/);
  });

  it('un número ya cogido sigue siendo un error, aunque esté dentro del tope', async () => {
    const c = clienteFalso({ usado: 361, ocupados: { 360: { codigo: '2026/0360', cliente_nombre: 'X', total: 10, fecha: '2026-12-12' } } });
    await expect(reservarNumero(c, 1, 8, 2026, 'CEDIA', 360)).rejects.toMatchObject({ code: 'NUMBER_TAKEN' });
  });
});
