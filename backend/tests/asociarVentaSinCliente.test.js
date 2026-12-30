import { describe, it, expect, vi, beforeEach } from 'vitest';

/*
  ASOCIAR UNA FACTURA SIN CLIENTE A SU VENTA (21/12/2026, abono 1654).

  Una factura sin cliente ni venta (el abono de una proforma suelta) no es de
  nadie: para la gestora, la que manda es la venta a la que se asocia, que ha
  de llevarla ella. Las facturas con cliente siguen con su regla de siempre.
*/

const estado = { factura: null, ventaEsSuya: false, facturaEsSuya: false, consultas: [] };

vi.mock('../src/shared/config/db.js', () => {
  const query = vi.fn(async (sql, params) => {
    estado.consultas.push({ sql, params });
    if (/SELECT lead_id, conversion_id FROM invoices/.test(sql)) return { rows: estado.factura ? [estado.factura] : [] };
    if (/FROM conversions c\s+LEFT JOIN leads l/.test(sql)) return { rows: estado.ventaEsSuya ? [{ '?column?': 1 }] : [] };
    if (/FROM invoices i\s+LEFT JOIN conversions cv/.test(sql)) return { rows: estado.facturaEsSuya ? [{ '?column?': 1 }] : [] };
    return { rows: [] };
  });
  return { query, getClient: vi.fn(), default: { query } };
});
vi.mock('../src/modules/invoices/invoices.alcance.js', () => ({
  tieneAccesoFacturacion: vi.fn(async () => false),
  alcanceDeFacturas: vi.fn(async () => [7]),
}));
vi.mock('../src/shared/utils/roles.js', async (orig) => ({ ...(await orig()), gestorasACargo: vi.fn(async () => []) }));

const { esFacturaQueGestiona } = await import('../src/modules/invoices/invoices.model.js');
const { condicionDeBusqueda } = await import('../src/modules/leads/lead.model.js');

beforeEach(() => {
  estado.consultas.length = 0;
  estado.factura = null;
  estado.ventaEsSuya = false;
  estado.facturaEsSuya = false;
});

describe('factura sin cliente: manda la venta destino', () => {
  it('la gestora puede si la venta es suya', async () => {
    estado.factura = { lead_id: null, conversion_id: null };
    estado.ventaEsSuya = true;
    expect(await esFacturaQueGestiona(7, 'gestor', 1654, { ventaDestino: 786 })).toBe(true);
    const venta = estado.consultas.find((c) => /FROM conversions c/.test(c.sql));
    expect(venta.params).toEqual([786, [7]]);
    expect(venta.sql).toMatch(/c\.vendedora_id = ANY\(\$2::int\[\]\) OR l\.responsable_id = ANY\(\$2::int\[\]\)/);
    expect(venta.sql).toMatch(/conversion_reparto/);
  });

  it('y no puede si la venta es de otra, aunque la factura sin cliente sea de su campus', async () => {
    estado.factura = { lead_id: null, conversion_id: null };
    estado.facturaEsSuya = true;
    estado.ventaEsSuya = false;
    expect(await esFacturaQueGestiona(7, 'gestor', 1654, { ventaDestino: 999 })).toBe(false);
  });
});

describe('factura con cliente: la regla de siempre', () => {
  it('la venta destino no abre una factura ajena', async () => {
    estado.factura = { lead_id: 50, conversion_id: null };
    estado.ventaEsSuya = true;
    estado.facturaEsSuya = false;
    expect(await esFacturaQueGestiona(7, 'gestor', 1700, { ventaDestino: 786 })).toBe(false);
    expect(estado.consultas.some((c) => /FROM conversions c\s+LEFT JOIN leads l/.test(c.sql))).toBe(false);
  });

  it('sin venta destino (corregir, abonar…) no cambia nada', async () => {
    estado.facturaEsSuya = true;
    expect(await esFacturaQueGestiona(7, 'gestor', 1700)).toBe(true);
    expect(estado.consultas.some((c) => /SELECT lead_id, conversion_id FROM invoices/.test(c.sql))).toBe(false);
  });

  it('el super admin, cualquiera', async () => {
    expect(await esFacturaQueGestiona(1, 'superadmin', 1654, { ventaDestino: 786 })).toBe(true);
    expect(estado.consultas).toHaveLength(0);
  });
});

describe('buscar al cliente por su NIF', () => {
  it('la búsqueda de prospectos mira el NIF solo si se pide', () => {
    const c = condicionDeBusqueda('X1234567L', { col: 'l.', idx: 3, conNif: true });
    expect(c.sql).toContain('l.identificacion_fiscal ILIKE $3');
    expect(c.params).toEqual(['%X1234567L%']);
  });

  it('por defecto no (el MCP usa la misma búsqueda y nunca toca el NIF)', () => {
    expect(condicionDeBusqueda('X1234567L', { col: 'l.', idx: 3 }).sql).not.toContain('identificacion_fiscal');
  });
});
