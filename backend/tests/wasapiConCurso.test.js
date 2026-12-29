import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';

// 28/12/2026: el fichero para Wasapi salía sin curso en TODAS las filas. `findAll` lo llama
// `producto_interes` y la exportación leía `producto_nombre`, que ahí no existe (16/12).
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-de-pruebas';

vi.mock('../src/shared/config/db.js', () => ({ default: {}, getClient: vi.fn(), query: vi.fn(async () => ({ rows: [] })) }));
vi.mock('../src/modules/leads/lead.model.js', async (original) => ({
  ...(await original()),
  findAll: vi.fn(async () => ({ leads: [
    { nombre: 'Persona Inventada', email: 'a@ejemplo.test', telefono: '34600000001', status: 'contactado', producto_interes: 'Máster en Pruebas' },
    { nombre: 'Sin Curso', email: 'b@ejemplo.test', telefono: '34600000002', status: 'nuevo', producto_interes: null },
  ] })),
}));

const { exportWasapi } = await import('../src/modules/leads/lead.controller.js');

async function descargar(query = {}) {
  let cuerpo = null;
  const res = { setHeader() {}, send: (b) => { cuerpo = b; } };
  await exportWasapi({ user: { userId: 1, role: 'superadmin' }, query: { projectId: '1', format: 'csv', ...query } }, res, (e) => { throw e; });
  return cuerpo.replace('\uFEFF', '').trim().split('\r\n').map((l) => l.split(','));
}

describe('exportar para Wasapi', () => {
  it('cada fila lleva su curso, y la que no tiene sale vacía', async () => {
    const [cabecera, con, sin] = await descargar();
    const col = (n) => cabecera.indexOf(n);
    expect(con[col('Producto')]).toBe('en Pruebas');
    expect(con[col('Tipo + Producto')]).toBe('Máster en Pruebas');
    expect(sin[col('Tipo + Producto')]).toBe('');
  });

  it('el nombre que lee la exportación es el que devuelve `findAll` de verdad', () => {
    const modelo = fs.readFileSync(new URL('../src/modules/leads/lead.model.js', import.meta.url), 'utf8');
    const findAll = modelo.slice(modelo.indexOf('export async function findAll('), modelo.indexOf('export async function findById('));
    expect(findAll).toMatch(/prod\.nombre as producto_interes\b/);
  });
});
