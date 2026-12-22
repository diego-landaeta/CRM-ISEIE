/** Buscar por el ID de la ficha en los buscadores (3.1.13, Diego 22/12). */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const consultas = vi.hoisted(() => []);
vi.mock('../src/shared/config/db.js', () => {
  const query = vi.fn(async (sql, params) => { consultas.push({ sql, params }); return { rows: [] }; });
  return { query, default: { query }, pool: { query }, getClient: vi.fn(), transaction: vi.fn() };
});

import { idDeFicha } from '../src/shared/utils/idDeFicha.js';
import { condicionDeBusqueda } from '../src/modules/leads/lead.model.js';
import { buscarVentas } from '../src/modules/links-pago/links-pago.externos.model.js';

beforeEach(() => { consultas.length = 0; });

describe('idDeFicha', () => {
  it('entiende «1234», «#1234» y espacios de más', () => {
    expect(idDeFicha('1234')).toBe(1234);
    expect(idDeFicha(' #1234 ')).toBe(1234);
    expect(idDeFicha(1234)).toBe(1234);
  });
  it('no se confunde con textos, facturas, teléfonos largos ni inyecciones', () => {
    for (const t of ['', null, undefined, '0', 'Ana 3', 'F-2026/123', '+34626276414', '9999999999', '1 OR 1=1', '12.5']) {
      expect(idDeFicha(t)).toBeNull();
    }
  });
});

describe('los buscadores', () => {
  it('Prospectos y Clientes: la ficha exacta, sin dejar de buscar por teléfono', () => {
    const c = condicionDeBusqueda('#1234', { col: 'l.', idx: 3 });
    expect(c.sql).toContain('l.id = 1234');
    expect(condicionDeBusqueda('1234', { idx: 1 }).sql).toMatch(/telefono[\s\S]* OR id = 1234/);
  });
  it('un nombre no busca por ID', () => {
    expect(condicionDeBusqueda('gonzalez', { col: 'l.', idx: 1 }).sql).not.toContain('l.id =');
  });
  it('la venta se encuentra por la ficha de su cliente', async () => {
    await buscarVentas(1, '#1234');
    expect(consultas[0].sql).toContain('c.lead_id = $2::int');
    expect(consultas[0].params[1]).toBe(1234);
  });
});
