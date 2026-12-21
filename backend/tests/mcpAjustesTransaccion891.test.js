import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Guardar la seguridad del MCP es TODO O NADA (#891, gemela de CRM#1286).
 *
 * Si `guardar()` escribiera clave a clave con `query`, sin transacción: si
 * fallaba la segunda, la primera ya estaba puesta y la seguridad quedaba a
 * medias. Aquí la segunda escritura revienta y se comprueba que hay ROLLBACK,
 * que todo fue por el MISMO cliente y que el cliente se suelta.
 */

const llamadas = [];
const cliente = {
  query: vi.fn(async (sql) => {
    llamadas.push(sql.trim().split(/\s+/)[0]);
    if (/INSERT INTO mcp_ajustes/.test(sql) && llamadas.filter((s) => s === 'INSERT').length === 2) {
      throw new Error('se cayó la base');
    }
    return { rows: [], rowCount: 1 };
  }),
  release: vi.fn(),
};
const query = vi.fn(async () => ({ rows: [] }));
vi.mock('../src/shared/config/db.js', () => ({
  query: (...a) => query(...a),
  getClient: async () => cliente,
  default: { query: (...a) => query(...a) },
}));

const { guardar, iniciarAjustes } = await import('../src/modules/mcp/mcp.ajustes.js');

beforeEach(() => {
  llamadas.length = 0;
  cliente.query.mockClear();
  cliente.release.mockClear();
  query.mockClear();
});

describe('guardar() de la seguridad del MCP', () => {
  it('si falla una clave, no se queda ninguna: ROLLBACK y el cliente suelto', async () => {
    await expect(guardar({ MCP_MAX_FILAS: 40, MCP_TOKEN_DIAS: 7 }, 1)).rejects.toThrow('se cayó la base');
    expect(llamadas[0]).toBe('BEGIN');
    expect(llamadas).toContain('ROLLBACK');
    expect(llamadas).not.toContain('COMMIT');
    expect(cliente.release).toHaveBeenCalledTimes(1);
    // Ninguna escritura salió por `query` (otra conexión, fuera de la transacción).
    expect(query.mock.calls.some(([sql]) => /INSERT|DELETE/.test(sql))).toBe(false);
  });

  it('bien: BEGIN, las escrituras y COMMIT por el mismo cliente', async () => {
    const r = await guardar({ MCP_MAX_FILAS: 40 }, 1);
    expect(r).toEqual(['MCP_MAX_FILAS']);
    expect(llamadas).toEqual(['BEGIN', 'INSERT', 'COMMIT']);
    expect(cliente.release).toHaveBeenCalledTimes(1);
  });

  it('el máximo de filas desde la pantalla es 500 (antes 5000)', async () => {
    await expect(guardar({ MCP_MAX_FILAS: 501 }, 1)).rejects.toThrow(/500/);
    await expect(guardar({ MCP_MAX_FILAS: 500 }, 1)).resolves.toEqual(['MCP_MAX_FILAS']);
  });
});

describe('iniciarAjustes()', () => {
  it('devuelve la primera lectura, para que el arranque la espere', async () => {
    query.mockResolvedValueOnce({ rows: [{ clave: 'MCP_CODIGO_OBLIGATORIO', valor: '1' }] });
    const p = iniciarAjustes({ cadaMs: 3_600_000 });
    expect(p).toBeInstanceOf(Promise);
    await expect(p).resolves.toBe(1);
  });
});

