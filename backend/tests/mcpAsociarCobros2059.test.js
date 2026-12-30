import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';

/**
 * Asociar un cobro de Stripe desde Claude (tarea 2059), contra la base de verdad.
 *
 * Lo que se defiende: solo entra lo claro, la cuota queda pagada, NUNCA sale una
 * factura, un cobro de otra persona no se toca y deshacer lo deja como estaba.
 */
let permisos = {};
vi.mock('../src/modules/permissions/permissions.service.js', async (original) => ({
  ...(await original()), explicarPermisos: async () => ({ mapa: permisos }),
}));
const facturar = vi.fn(async () => null);
vi.mock('../src/modules/invoices/factura-stripe.js', () => ({ facturarCobroDeStripe: facturar }));

const { query } = await import('../src/shared/config/db.js');
const { asociarPago, desasociarPago, puedeAsociarCobros, HERRAMIENTAS_COBROS } = await import('../src/modules/mcp/mcp.cobros.js');
const { manualLink } = await import('../src/modules/stripe-payments/stripe-payments.service.js');

const MARCA = `MC2059${Date.now().toString(36)}`;
const uno = async (sql, p) => (await query(sql, p)).rows[0];
const ids = { campus: [], leads: [] };
let ambito; let ana; let berta; let n = 0;

const campus = async (nombre) => {
  const { id } = await uno('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
    [`${MARCA} ${nombre}`, `${MARCA}-${nombre}`.toLowerCase(), `${MARCA}-${nombre}-key`]);
  ids.campus.push(id); return id;
};
const persona = async (nombre, campusId) => {
  const { id } = await uno(`INSERT INTO leads (project_id, nombre, email, status) VALUES ($1, $2, $3, 'convertido') RETURNING id`,
    [campusId, `${MARCA} ${nombre}`, `${nombre}.${MARCA}@prueba.test`.toLowerCase()]);
  ids.leads.push(id); return id;
};
const venta = async (leadId, total, cuotas = []) => {
  const { project_id: campusId } = await uno('SELECT project_id FROM leads WHERE id = $1', [leadId]);
  const { id } = await uno(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion)
     VALUES ($1, $2, 'Curso de prueba', $3, 0, CURRENT_DATE) RETURNING id`, [leadId, campusId, total]);
  const suyas = [];
  for (const [i, importe] of cuotas.entries()) {
    suyas.push((await uno(`INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento)
       VALUES ($1, $2, $3, CURRENT_DATE + $4::int) RETURNING id`, [id, i + 1, importe, i * 30])).id);
  }
  return { id, cuotas: suyas };
};
const cargo = async (importe, extra = {}) => {
  const c = { project_id: ids.campus[0], status: 'succeeded', refunded: false, refunded_amount: null, disputed: false, lead_id: null, ...extra };
  n += 1;
  const id = `ch_${MARCA}_${n}`;
  await query(`INSERT INTO stripe_payments (project_id, stripe_id, type, status, amount, currency, refunded, refunded_amount, disputed, lead_id, stripe_created_at)
     VALUES ($1, $2, 'charge', $3, $4, 'EUR', $5, $6, $7, $8, NOW())`,
  [c.project_id, id, c.status, importe, c.refunded, c.refunded_amount, c.disputed, c.lead_id]);
  return id;
};
const pagos = async (ventaId) => (await query('SELECT id, importe::float8 AS importe FROM conversion_payments WHERE conversion_id = $1', [ventaId])).rows;
const pedir = (cobro_id, prospecto_id, mas = {}) => asociarPago(ambito, { cobro_id, prospecto_id, motivo: 'mismo correo', ...mas });

beforeAll(async () => {
  const c1 = await campus('uno'); const c2 = await campus('dos');
  ids.user = (await uno(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'admin') RETURNING id`,
    [`${MARCA} Admin`, `admin.${MARCA}@prueba.test`.toLowerCase()])).id;
  ana = await persona('ana', c1); berta = await persona('berta', c1); ids.ajena = await persona('ajena', c2);
  ambito = { userId: ids.user, role: 'admin', soloLoSuyo: false, alcance: null, proyectos: [{ id: c1, sociedad_id: 1 }], projectIds: [c1] };
}, 60000);

beforeEach(async () => {
  permisos = { 'mcp.asociar_cobros': true, 'stripe.edit': true };
  facturar.mockClear();
  await query('DELETE FROM stripe_payments WHERE project_id = ANY($1)', [ids.campus]);
  await query('DELETE FROM conversions WHERE lead_id = ANY($1)', [ids.leads]);
});

afterAll(async () => {
  for (const [sql, v] of [
    ['DELETE FROM stripe_payments WHERE project_id = ANY($1)', ids.campus], ['DELETE FROM conversions WHERE lead_id = ANY($1)', ids.leads],
    ['DELETE FROM lead_interactions WHERE lead_id = ANY($1)', ids.leads], ['DELETE FROM leads WHERE id = ANY($1)', ids.leads],
    ['DELETE FROM projects WHERE id = ANY($1)', ids.campus], ['DELETE FROM users WHERE id = $1', ids.user],
  ]) { try { await query(sql, [v]); } catch { /* sigue limpiando */ } }
});

describe('quién puede', () => {
  it('sin el permiso propio no están; y hace falta también el de la pantalla', async () => {
    permisos = { 'stripe.edit': true };
    expect(await puedeAsociarCobros(ids.user)).toBe(false);
    permisos = { 'mcp.asociar_cobros': true };
    expect(await puedeAsociarCobros(ids.user)).toBe(true);
    await expect(pedir('ch_x', ana)).rejects.toMatchObject({ code: 'MCP_SIN_PERMISO' });
    expect(HERRAMIENTAS_COBROS.every((h) => h.soloLectura === false)).toBe(true);
  });
  it('un cobro o un prospecto de otro campus, no', async () => {
    const ajeno = await cargo(100, { project_id: ids.campus[1] });
    await expect(pedir(ajeno, ana)).rejects.toMatchObject({ code: 'MCP_COBRO_FUERA' });
    await expect(pedir(await cargo(100), ids.ajena)).rejects.toMatchObject({ code: 'MCP_PROSPECTO_FUERA' });
  });
});

describe('asociar', () => {
  it('la única cuota que encaja queda pagada, con nota y SIN factura', async () => {
    const v = await venta(ana, 300, [200, 100]);
    const c = await cargo(100.4);
    const r = await pedir(c, ana);
    expect(r).toMatchObject({ hecho: true, cobro: c, prospecto_id: ana, venta_id: v.id, cuota: { id: v.cuotas[1], numero: 2, estado: 'pagada' } });
    expect(r.factura).toMatch(/sin emitir/);
    expect(facturar).not.toHaveBeenCalled();
    expect(await pagos(v.id)).toHaveLength(1);
    const sp = await uno('SELECT link_method, linked_by FROM stripe_payments WHERE stripe_id = $1', [c]);
    expect(sp).toEqual({ link_method: 'claude', linked_by: ids.user });
    const nota = await uno(`SELECT nota FROM lead_interactions WHERE lead_id = $1 ORDER BY id DESC LIMIT 1`, [ana]);
    expect(nota.nota).toContain('Desde Claude (MCP)');
  });
  it('con varias cuotas iguales pregunta cuál; con «cuota_id» paga esa y no la primera', async () => {
    const v = await venta(ana, 300, [100, 100, 100]);
    const c = await cargo(100);
    await expect(pedir(c, ana)).rejects.toMatchObject({ code: 'MCP_VARIAS_CUOTAS' });
    expect(await pagos(v.id)).toHaveLength(0);
    expect((await uno('SELECT link_method FROM stripe_payments WHERE stripe_id = $1', [c])).link_method).toBeNull();
    expect((await pedir(c, ana, { cuota_id: v.cuotas[1] })).cuota).toMatchObject({ numero: 2, estado: 'pagada' });
  });
  it('con dos ventas pregunta cuál', async () => {
    await venta(ana, 100, [100]); const v2 = await venta(ana, 100, [100]);
    const c = await cargo(100);
    await expect(pedir(c, ana)).rejects.toMatchObject({ code: 'MCP_VARIAS_VENTAS' });
    expect((await pedir(c, ana, { venta_id: v2.id })).venta_id).toBe(v2.id);
  });
  it('un importe que no encaja, un reembolso, una disputa o un fallido: no', async () => {
    const v = await venta(ana, 100, [100]);
    await expect(pedir(await cargo(150), ana)).rejects.toMatchObject({ code: 'MCP_IMPORTE_NO_ENCAJA' });
    await expect(pedir(await cargo(150), ana, { cuota_id: v.cuotas[0] })).rejects.toMatchObject({ code: 'MCP_IMPORTE_NO_ENCAJA' });
    await expect(pedir(await cargo(100, { refunded_amount: 20 }), ana)).rejects.toMatchObject({ code: 'MCP_COBRO_REEMBOLSADO' });
    await expect(pedir(await cargo(100, { disputed: true }), ana)).rejects.toMatchObject({ code: 'MCP_COBRO_EN_DISPUTA' });
    await expect(pedir(await cargo(100, { status: 'failed' }), ana)).rejects.toMatchObject({ code: 'MCP_COBRO_NO_COBRADO' });
    expect(await pagos(v.id)).toHaveLength(0);
  });
  it('una venta sin plan de cuotas admite lo que le falta, no más', async () => {
    const v = await venta(ana, 100);
    await expect(pedir(await cargo(150), ana)).rejects.toMatchObject({ code: 'MCP_COBRO_DE_MAS' });
    expect(await pedir(await cargo(100), ana)).toMatchObject({ hecho: true, venta_id: v.id, cuota: null, venta_cobrado: 100 });
  });
  it('un cobro que ya es de otra persona no se toca; repetir el mismo no suma otra vez', async () => {
    const v = await venta(ana, 100, [100]); await venta(berta, 100, [100]);
    const c = await cargo(100);
    await pedir(c, ana);
    await expect(pedir(c, berta)).rejects.toMatchObject({ code: 'MCP_COBRO_YA_ASOCIADO' });
    expect(await pedir(c, ana)).toMatchObject({ sin_cambios: true });
    expect(await pagos(v.id)).toHaveLength(1);
    await expect(pedir(await cargo(100, { lead_id: ana }), berta)).rejects.toMatchObject({ code: 'MCP_COBRO_DE_OTRO' });
  });
  it('lo que ya se apuntó a mano se enlaza, no se suma', async () => {
    const v = await venta(ana, 100, [100]);
    await query(`INSERT INTO conversion_payments (conversion_id, importe, fecha) VALUES ($1, 100, CURRENT_DATE)`, [v.id]);
    const r = await pedir(await cargo(100), ana);
    expect(r.nota).toMatch(/ya estaba apuntado/);
    expect(await pagos(v.id)).toHaveLength(1);
  });
  it('dos peticiones a la vez dejan un solo pago', async () => {
    const v = await venta(ana, 100, [100]);
    const c = await cargo(100);
    await Promise.allSettled([pedir(c, ana), pedir(c, ana), pedir(c, ana)]);
    expect(await pagos(v.id)).toHaveLength(1);
  });
});

describe('deshacer', () => {
  it('quita el pago, la cuota vuelve a pendiente y el cobro queda sin asociar', async () => {
    const v = await venta(ana, 100, [100]);
    const c = await cargo(100);
    await pedir(c, ana);
    expect(await desasociarPago(ambito, { cobro_id: c, motivo: 'era de otra persona' })).toMatchObject({ hecho: true, venta_id: v.id });
    expect(await pagos(v.id)).toHaveLength(0);
    expect((await uno('SELECT fecha_cobro FROM conversion_installments WHERE id = $1', [v.cuotas[0]])).fecha_cobro).toBeNull();
    expect(Number((await uno('SELECT importe_pagado FROM conversions WHERE id = $1', [v.id])).importe_pagado)).toBe(0);
    expect(await uno('SELECT conversion_id, lead_id, link_method FROM stripe_payments WHERE stripe_id = $1', [c]))
      .toEqual({ conversion_id: null, lead_id: null, link_method: null });
  });
  it('lo que asoció una persona no se deshace desde Claude', async () => {
    const v = await venta(ana, 100, [100]);
    const c = await cargo(100);
    const { id } = await uno('SELECT id FROM stripe_payments WHERE stripe_id = $1', [c]);
    await manualLink(id, { leadId: ana, conversionId: v.id, userId: ids.user });
    expect(facturar).toHaveBeenCalledTimes(1); // la pantalla sigue facturando como hasta ahora
    await expect(desasociarPago(ambito, { cobro_id: c, motivo: 'prueba' })).rejects.toMatchObject({ code: 'MCP_NO_ES_DE_CLAUDE' });
    expect(await pagos(v.id)).toHaveLength(1);
  });
});
