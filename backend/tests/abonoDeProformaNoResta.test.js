import { describe, it, expect, vi, beforeEach } from 'vitest';

/*
  EL ABONO DE UNA PROFORMA NO RESTA (21/12/2026, abono 1654 de la proforma 1645).

  `FACTURA_REAL` deja fuera las proformas (son presupuestos), pero contaba sus
  abonos: con el abono de la proforma vinculado a la venta, la venta salía con
  menos facturado que su factura de verdad (y como «facturada» aunque solo
  tuviera ese abono). Ahora el abono de una proforma tampoco cuenta allí donde
  la proforma no cuenta. La serie fiscal no cambia.
*/

const consultas = [];
vi.mock('../src/shared/config/db.js', () => {
  const query = vi.fn(async (sql, params) => {
    consultas.push({ sql, params });
    return { rows: [{ total_venta: '100', cobrado: '100', facturado: '100' }] };
  });
  return { query, getClient: vi.fn(), default: { query } };
});

const { FACTURA_REAL, CLASE_FACTURA, SOSPECHA_DUPLICADA, NO_ES_ABONO_DE_PROFORMA } = await import('../src/modules/invoices/clase.sql.js');
const { cuadreDeVenta } = await import('../src/modules/invoices/invoices.model.js');

const SIN_ABONO_DE_PROFORMA = (a) => new RegExp(
  `NOT \\(${a}\\.tipo = 'rectificativa' AND EXISTS \\(\\s*SELECT 1 FROM invoices po WHERE po\\.id = ${a}\\.rectifica_id AND po\\.tipo = 'proforma'\\)\\)`);

beforeEach(() => { consultas.length = 0; });

describe('el abono de una proforma no cuenta como factura', () => {
  it('FACTURA_REAL: ni proformas, ni canceladas, ni abonos de proforma', () => {
    expect(FACTURA_REAL).toContain("i.tipo <> 'proforma'");
    expect(FACTURA_REAL).toContain("i.estado <> 'cancelada'");
    expect(FACTURA_REAL).toMatch(SIN_ABONO_DE_PROFORMA('i'));
  });

  it('el filtro va con el alias que se le dé', () => {
    expect(NO_ES_ABONO_DE_PROFORMA('x')).toMatch(SIN_ABONO_DE_PROFORMA('x'));
    expect(NO_ES_ABONO_DE_PROFORMA()).toMatch(SIN_ABONO_DE_PROFORMA('i'));
  });

  it('la clase de la factura y la sospecha de duplicada no lo cuentan como factura anterior ni como facturado', () => {
    expect(CLASE_FACTURA).toMatch(SIN_ABONO_DE_PROFORMA('x'));
    expect(SOSPECHA_DUPLICADA).toMatch(SIN_ABONO_DE_PROFORMA('x'));
  });

  it('lo facturado de una venta (para no facturar de más) no lo resta', async () => {
    await cuadreDeVenta(786);
    const sql = consultas.map((c) => c.sql).join('\n');
    expect(sql).toMatch(/i\.tipo IN \('normal', 'rectificativa'\)/);
    expect(sql).toMatch(SIN_ABONO_DE_PROFORMA('i'));
  });

  it('una rectificativa de una factura normal sigue restando', () => {
    // El filtro solo mira las que rectifican una proforma.
    expect(FACTURA_REAL).not.toMatch(/tipo <> 'rectificativa'/);
    expect(NO_ES_ABONO_DE_PROFORMA('i')).toContain("po.tipo = 'proforma'");
  });
});

describe('las pantallas que cuentan facturas usan la misma regla', () => {
  it('ventas («facturadas» y «pendientes de facturar»), el informe de cobros sin factura y el MCP', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const leer = (f) => readFileSync(resolve(__dirname, '../src/modules', f), 'utf8');
    const ventas = leer('conversions/conversion.model.js');
    expect(ventas).not.toMatch(/AND i\.tipo <> 'proforma' AND i\.estado <> 'cancelada'/);
    expect(ventas.match(/\$\{FACTURA_REAL\}/g).length).toBeGreaterThanOrEqual(6);
    for (const f of ['reports/report.model.js', 'mcp/mcp.model.js']) {
      const s = leer(f);
      expect(s).toContain("import { FACTURA_REAL } from '../invoices/clase.sql.js';");
      expect(s).not.toMatch(/WHERE i\.tipo <> 'proforma' AND i\.estado <> 'cancelada'/);
    }
  });
});
