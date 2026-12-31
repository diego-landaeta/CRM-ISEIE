import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Buscar una factura por su código escrito entero («QA-2026-15»). El texto se pasa a
 * minúsculas y el código se comparaba tal cual: con letras en la serie, nunca salía.
 *
 *   npx vitest run tests/buscarFacturaPorCodigo1030.test.js
 */
const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../src/shared/config/db.js', async (original) => ({ ...(await original()), query }));

const { list } = await import('../src/modules/invoices/invoices.model.js');

beforeEach(() => { query.mockReset(); query.mockResolvedValue({ rows: [{ total: 0 }] }); });

describe('Facturas · buscar por código', () => {
  it('compara el código en minúsculas, como el resto', async () => {
    await list({ projectId: 1, search: ' QA-2026-15 ' });
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('LOWER(i.codigo) LIKE');
    expect(params).toContain('%qa-2026-15%');
  });
});
