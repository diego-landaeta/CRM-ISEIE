import { describe, it, expect, beforeEach, vi } from 'vitest';

/** El historial del teléfono (Diego, 23/12/2026): de quién son las llamadas que se ven. La base, simulada. */
const base = vi.hoisted(() => ({ consultas: [], ambito: null }));
vi.mock('../src/shared/config/db.js', () => {
  const query = async (sql, p) => { base.consultas.push({ sql, p }); return { rows: [], rowCount: 0 }; };
  return { default: { query, connect: async () => ({ query, release() {} }) }, query };
});
vi.mock('../src/modules/reports/report.controller.js', () => ({ ambitoDeActividad: async () => base.ambito, periodoDeActividad: () => ({}) }));
const { historial } = await import('../src/modules/zadarma/zadarma.controller.js');

const pedir = async (query, userId = 7) => {
  let cuerpo = null; let error = null;
  await historial({ query, user: { userId, role: 'gestor' } }, { json: (b) => { cuerpo = b; } }, (e) => { error = e; });
  return { cuerpo, error };
};
const consulta = () => base.consultas.find((c) => /FROM llamadas ll/.test(c.sql));
beforeEach(() => { base.consultas = []; });

describe('GET /api/zadarma/historial', () => {
  it('una gestora recibe solo lo suyo, pida lo que pida', async () => {
    base.ambito = { projectIds: [4], responsableId: 7 };
    expect((await pedir({ issuerId: '9', mias: '0' })).cuerpo.data).toEqual({ ve_mas: false, llamadas: [] });
    expect(consulta().p).toEqual([[4], [7]]);
    expect(consulta().sql).toMatch(/ll\.user_id = ANY\(\$2/);
  });
  it('quien lleva un equipo, el suyo; con «mías», solo las propias', async () => {
    base.ambito = { projectIds: [4], responsableId: [7, 8] };
    expect((await pedir({ issuerId: '9', mias: '0' })).cuerpo.data.ve_mas).toBe(true);
    expect(consulta().p).toEqual([[4], [7, 8]]);
    base.consultas = [];
    await pedir({ issuerId: '9', mias: '1' });
    expect(consulta().p).toEqual([[4], [7]]);
  });
  it('un admin, las de todos en sus campus, también las que no tienen dueña', async () => {
    base.ambito = { projectIds: [4, 5], responsableId: null };
    expect((await pedir({ projectId: '4', mias: '0' })).cuerpo.data.ve_mas).toBe(true);
    expect(consulta().p).toEqual([[4, 5]]);
    expect(consulta().sql).not.toMatch(/user_id = ANY/);
  });
  it('sin empresa ni campus, o con uno que no es un número, 400', async () => {
    base.ambito = { projectIds: [4], responsableId: null };
    expect((await pedir({})).error).toMatchObject({ statusCode: 400 });
    expect((await pedir({ issuerId: 'x' })).error).toMatchObject({ statusCode: 400 });
    expect(consulta()).toBeUndefined();
  });
});
