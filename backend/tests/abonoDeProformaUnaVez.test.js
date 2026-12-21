import { describe, it, expect, vi, beforeEach } from 'vitest';

/*
  UN ABONO, UNA VEZ (21/12/2026, abono 1654 de la proforma 1645).

  `createRectificativa` solo miraba `anulada_at`: una proforma ya abonada entera
  se podía abonar otra vez (quedaba en negativo) y seguía «viva» (se podía
  convertir en factura al cobrarla). Ahora:
    · 409 YA_ABONADA si sus abonos vivos ya cubren el total;
    · 409 ABONO_SUPERA_PENDIENTE si el abono parcial pasa de lo que queda;
    · la proforma abonada ENTERA queda anulada en la misma transacción.
*/

const estado = { orig: null, abonado: 0, consultas: [] };

const client = {
  query: vi.fn(async (sql, params = []) => {
    estado.consultas.push({ sql, params });
    if (/FOR UPDATE/.test(sql)) return { rows: estado.orig ? [estado.orig] : [] };
    if (/AS abonado/.test(sql)) return { rows: [{ abonado: String(estado.abonado) }] };
    if (/AS usado/.test(sql)) return { rows: [{ usado: 0 }] };
    if (/^\s*INSERT INTO invoices \(/.test(sql)) return { rows: [{ id: 9001, tipo: 'rectificativa', total: params[20] }] };
    return { rows: [] };
  }),
  release: vi.fn(),
};

vi.mock('../src/shared/config/db.js', () => {
  const query = vi.fn(async () => ({ rows: [] }));
  return { query, getClient: vi.fn(async () => client), default: { query } };
});

const { createRectificativa } = await import('../src/modules/invoices/invoices.model.js');

const PROFORMA = {
  id: 1645, tipo: 'proforma', estado: 'emitida', codigo: '2026/1065', serie: 'ISEIE', total: '300.00',
  base_imponible: '300.00', iva_importe: '0', project_id: 1, issuer_id: null, anulada_at: null,
  items: [{ concepto: 'Curso', cantidad: 1, precio_unitario: 300, subtotal: 300 }],
};
const FACTURA = { ...PROFORMA, id: 1700, tipo: 'normal', codigo: '2026/1100' };

const sqls = () => estado.consultas.map((c) => c.sql);
const marcaAnulada = () => estado.consultas.find((c) => /SET anulada_at = NOW\(\)/.test(c.sql));
const insertoAbono = () => sqls().some((s) => /^\s*INSERT INTO invoices \(/.test(s));

beforeEach(() => {
  estado.consultas.length = 0;
  estado.abonado = 0;
  estado.orig = null;
  client.query.mockClear();
});

describe('no se abona dos veces', () => {
  it('una proforma ya abonada entera: 409 YA_ABONADA y no sale otro abono', async () => {
    estado.orig = { ...PROFORMA };
    estado.abonado = -300;
    await expect(createRectificativa(1645, { motivo: 'Otra vez', userId: 5 }))
      .rejects.toMatchObject({ statusCode: 409, code: 'YA_ABONADA' });
    expect(insertoAbono()).toBe(false);
    expect(sqls()).toContain('ROLLBACK');
  });

  it('una factura normal ya abonada entera, igual', async () => {
    estado.orig = { ...FACTURA };
    estado.abonado = -300;
    await expect(createRectificativa(1700, { motivo: 'Otra vez', userId: 5 }))
      .rejects.toMatchObject({ statusCode: 409, code: 'YA_ABONADA' });
  });

  it('un abono parcial que pasa de lo que queda: 409 ABONO_SUPERA_PENDIENTE', async () => {
    estado.orig = { ...FACTURA };
    estado.abonado = -200;
    await expect(createRectificativa(1700, { motivo: 'Parcial', userId: 5, parcial: 150 }))
      .rejects.toMatchObject({ statusCode: 409, code: 'ABONO_SUPERA_PENDIENTE' });
    expect(insertoAbono()).toBe(false);
  });

  it('lo que queda sí se puede abonar', async () => {
    estado.orig = { ...FACTURA };
    estado.abonado = -200;
    const abono = await createRectificativa(1700, { motivo: 'Parcial', userId: 5, parcial: 100 });
    expect(abono.id).toBe(9001);
    expect(Number(abono.total)).toBe(-100);
    // Una factura normal no se marca anulada aquí (eso es «Anular», CRM#793).
    expect(marcaAnulada()).toBeUndefined();
  });
});

describe('la proforma abonada entera queda anulada', () => {
  it('abono por el total: se marca anulada con su abono, en la misma transacción', async () => {
    estado.orig = { ...PROFORMA };
    const abono = await createRectificativa(1645, { motivo: 'No paga', userId: 5 });
    const upd = marcaAnulada();
    expect(upd).toBeTruthy();
    expect(upd.params).toEqual([1645, 5, 'No paga', abono.id]);
    expect(upd.sql).toMatch(/anulada_abono_id = \$4/);
    const orden = sqls();
    expect(orden.indexOf(upd.sql)).toBeLessThan(orden.indexOf('COMMIT'));
  });

  it('el abono parcial que la completa también la anula', async () => {
    estado.orig = { ...PROFORMA };
    estado.abonado = -100;
    await createRectificativa(1645, { motivo: 'Resto', userId: 5, parcial: 200 });
    expect(marcaAnulada()).toBeTruthy();
  });

  it('un abono parcial que no la completa la deja como está', async () => {
    estado.orig = { ...PROFORMA };
    await createRectificativa(1645, { motivo: 'Descuento', userId: 5, parcial: 50 });
    expect(marcaAnulada()).toBeUndefined();
  });

  it('una anulada sigue sin poder abonarse (YA_ANULADA)', async () => {
    estado.orig = { ...PROFORMA, anulada_at: '2026-12-21T10:00:00Z' };
    await expect(createRectificativa(1645, { motivo: 'x', userId: 5 }))
      .rejects.toMatchObject({ statusCode: 409, code: 'YA_ANULADA' });
  });
});
