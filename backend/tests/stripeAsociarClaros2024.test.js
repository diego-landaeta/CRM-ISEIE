import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';

/** Asociar solos los cobros claros (tarea 2024), contra la base de verdad: solo lo claro y sin factura. */
const facturar = vi.fn(async () => null);
vi.mock('../src/modules/invoices/factura-stripe.js', () => ({ facturarCobroDeStripe: facturar }));
const { query } = await import('../src/shared/config/db.js');
const { asociarClaros, cuotaQuePaga } = await import('../src/modules/stripe-payments/asociar-claros.js');
const { deshacerAsociacion } = await import('../src/modules/stripe-payments/stripe-payments.service.js');

const MARCA = `AC2024${Date.now().toString(36)}`;
const uno = async (sql, p) => (await query(sql, p)).rows[0];
let campus; let user; let n = 0;
const persona = async (nombre) => {
  const email = `${nombre}.${MARCA}@prueba.test`.toLowerCase();
  const { id } = await uno(`INSERT INTO leads (project_id, nombre, email, status) VALUES ($1, $2, $3, 'convertido') RETURNING id`, [campus, `${nombre} ${MARCA} Apellido`, email]);
  return { id, email, nombre: `${nombre} ${MARCA} Apellido` };
};
const venta = async (lead, total, cuotas = []) => {
  const { id } = await uno(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion)
     VALUES ($1, $2, 'Curso de prueba', $3, 0, CURRENT_DATE) RETURNING id`, [lead.id, campus, total]);
  for (const [i, importe] of cuotas.entries()) {
    await query(`INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento) VALUES ($1, $2, $3, CURRENT_DATE + $4::int)`, [id, i + 1, importe, i * 30]);
  }
  return id;
};
const cargo = async (importe, { email = null, nombre = null, refunded = false, disputed = false } = {}) => {
  n += 1;
  return (await uno(`INSERT INTO stripe_payments (project_id, stripe_id, type, status, amount, currency, refunded, disputed, customer_email, customer_name, stripe_created_at)
     VALUES ($1, $2, 'charge', 'succeeded', $3, 'EUR', $4, $5, $6, $7, NOW() - interval '3 hours') RETURNING id`, [campus, `ch_${MARCA}_${n}`, importe, refunded, disputed, email, nombre])).id;
};
const ver = (id) => uno('SELECT * FROM stripe_payments WHERE id = $1', [id]);
const pagadas = async (v) => (await query('SELECT numero FROM conversion_installments WHERE conversion_id = $1 AND fecha_cobro IS NOT NULL ORDER BY numero', [v])).rows.map((r) => r.numero);
const pasada = () => asociarClaros([campus], 1);
const limpiar = async () => {
  await query('DELETE FROM stripe_payments WHERE project_id = $1', [campus]);
  await query('DELETE FROM conversions WHERE project_id = $1', [campus]);
  await query('DELETE FROM leads WHERE project_id = $1', [campus]);
};

beforeAll(async () => {
  campus = (await uno('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id', [MARCA, MARCA.toLowerCase(), `${MARCA}-key`])).id;
  user = (await uno(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'admin') RETURNING id`, [MARCA, `admin.${MARCA}@prueba.test`.toLowerCase()])).id;
}, 60000);
beforeEach(async () => { facturar.mockClear(); await limpiar(); });
afterAll(async () => { await limpiar(); await query('DELETE FROM users WHERE id = $1', [user]).catch(() => {}); await query('DELETE FROM projects WHERE id = $1', [campus]).catch(() => {}); });

describe('asociar solos los cobros claros', () => {
  it('mismo correo e importe de cuota: paga la que vence antes, sin factura, y no repite', async () => {
    const ana = await persona('ana'); const v = await venta(ana, 300, [100, 100, 100]);
    const id = await cargo(100, { email: ana.email });
    expect(await pasada()).toMatchObject([{ cargo_id: id, lead_id: ana.id, por: 'mismo correo' }]);
    expect(await ver(id)).toMatchObject({ conversion_id: v, link_method: 'auto_claro' });
    expect(await pagadas(v)).toEqual([1]);
    expect(facturar).not.toHaveBeenCalled();
    expect(await pasada()).toEqual([]);
    expect(await pagadas(v)).toEqual([1]);
  });
  it('también si ya se avisó a la comercial', async () => {
    const ana = await persona('ana'); const v = await venta(ana, 100, [100]);
    const id = await cargo(100, { email: ana.email });
    await query('UPDATE stripe_payments SET aviso_comercial_at = NOW(), aviso_comercial_conversion_id = $2 WHERE id = $1', [id, v]);
    expect(await pasada()).toHaveLength(1);
  });
  it('por el nombre, si el importe encaja', async () => {
    const ana = await persona('ana'); const v = await venta(ana, 100, [100]);
    await cargo(100, { nombre: ana.nombre, email: 'otro@prueba.test' });
    expect(await pasada()).toMatchObject([{ por: 'mismo nombre' }]);
    expect(await pagadas(v)).toEqual([1]);
  });
  it('lo dudoso no se toca: solo el importe, dos ventas, importe que no encaja, baja, reembolso y disputa', async () => {
    const ana = await persona('ana'); await venta(ana, 100, [100]);
    const dos = await persona('dos'); await venta(dos, 100, [100]); await venta(dos, 100, [100]);
    const baja = await persona('baja'); const vb = await venta(baja, 100, [100]);
    await query("UPDATE conversions SET baja_fecha = CURRENT_DATE, baja_motivo = 'impago' WHERE id = $1", [vb]);
    const cargos = [
      await cargo(100, { email: 'nadie@prueba.test' }), await cargo(100, { email: dos.email }), await cargo(55, { email: ana.email }),
      await cargo(100, { email: baja.email }), await cargo(100, { email: ana.email, refunded: true }), await cargo(100, { email: ana.email, disputed: true }),
    ];
    expect(await pasada()).toEqual([]);
    for (const id of cargos) expect(await ver(id)).toMatchObject({ conversion_id: null, conversion_payment_id: null, link_method: null });
  });
  it('si ese dinero ya está apuntado a mano, lo mira una persona', async () => {
    const ana = await persona('ana'); const v = await venta(ana, 200, [100, 100]);
    await query(`INSERT INTO conversion_payments (conversion_id, importe, fecha) VALUES ($1, 100, CURRENT_DATE)`, [v]);
    await cargo(100, { email: ana.email });
    expect(await pasada()).toEqual([]);
  });
  it('apuntado a mano días después también cuenta; a más de 20 días o con su propio cargo, no estorba', async () => {
    const pago = (v, dias) => uno(`INSERT INTO conversion_payments (conversion_id, importe, fecha, metodo) VALUES ($1, 100, CURRENT_DATE + $2::int, 'tarjeta_stripe') RETURNING id`, [v, dias]);
    const ana = await persona('ana'); const va = await venta(ana, 300, [100, 100, 100]);
    await pago(va, 5);
    const dudoso = await cargo(100, { email: ana.email });
    const eva = await persona('eva'); const ve = await venta(eva, 300, [100, 100, 100]);
    await pago(ve, -30);
    const claro = await cargo(100, { email: eva.email });
    const luz = await persona('luz'); const vl = await venta(luz, 300, [100, 100, 100]);
    const { id: suyo } = await pago(vl, -10);
    const anterior = await cargo(100, { email: luz.email });
    await query('UPDATE stripe_payments SET lead_id = $2, conversion_id = $3, conversion_payment_id = $4 WHERE id = $1', [anterior, luz.id, vl, suyo]);
    const siguiente = await cargo(100, { email: luz.email });

    expect((await pasada()).map((r) => r.cargo_id).sort((x, y) => x - y)).toEqual([claro, siguiente]);
    expect(await ver(dudoso)).toMatchObject({ conversion_id: null, conversion_payment_id: null });
  });
  it('se deshace: el pago sale de la venta y la cuota vuelve a pendiente', async () => {
    const ana = await persona('ana'); const v = await venta(ana, 100, [100]);
    const id = await cargo(100, { email: ana.email });
    await pasada();
    expect(await deshacerAsociacion(await ver(id), { userId: user })).toEqual({ cobroBorrado: true });
    expect(await pagadas(v)).toEqual([]);
    expect((await ver(id)).conversion_id).toBeNull();
  });
  it('venta sin plan: por correo hasta lo que falta; por nombre, solo lo justo', () => {
    const venta1 = { total: 300, cobrado: 100 };
    const q = (importe, nivel) => cuotaQuePaga({ venta: venta1, cuotas: [], importe, nivel });
    expect(q(50, 1)).toEqual({ cuotaId: null }); expect(q(250, 1)).toBeNull();
    expect(q(50, 2)).toBeNull(); expect(q(200, 2)).toEqual({ cuotaId: null });
  });
});
