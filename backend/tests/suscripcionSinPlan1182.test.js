import { describe, it, expect, beforeAll, afterAll } from 'vitest';

/**
 * ISEIE#1182 (gemela de CRM#1570) · Cuándo está vencida una venta: con plan, por sus cuotas; sin plan, por el
 * compromiso, salvo que se cobre por una suscripción de Stripe activa.
 * Contra la base local de verdad.
 *
 * 15/12: una venta de ISEIH cobrada por suscripción de Stripe, registrada como pago
 * único, salía entera en rojo al pasar su fecha de compromiso aunque iba al día.
 *
 *   · suscripción activa, sin cuotas y compromiso pasado → no sale en «vencidas» de
 *     Ventas, ni en lo vencido de Por cobrar, y en los próximos cobros va sin fecha;
 *     la venta lleva `suscripcion_sin_plan` para que la pantalla lo diga;
 *   · con plan de cuotas → mandan sus cuotas, no el compromiso viejo: al día no está
 *     vencida; con una cuota pasada y sin cobrar, sí;
 *   · suscripción cancelada en Stripe → vencida como cualquier otra;
 *   · sin suscripción → vencida como siempre.
 *
 *   npx vitest run tests/suscripcionSinPlan1570.test.js
 */

process.env.LOG_LEVEL = 'silent';
const { default: pool } = await import('../src/shared/config/db.js');
const conversionModel = await import('../src/modules/conversions/conversion.model.js');
const accounting = await import('../src/modules/accounting/accounting.model.js');

const MARCA = `SSP1570${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
let P;
const v = {};

async function venta(nombre, { sub = null, estado = null, cuotas = 0, primeraVencida = false, cobradas = false } = {}) {
  const lead = (await one('INSERT INTO leads (project_id, nombre, email, status) VALUES ($1, $2, $3, \'nuevo\') RETURNING id',
    [P, `${MARCA} ${nombre}`, `${nombre}.${MARCA.toLowerCase()}@ejemplo.test`])).id;
  const id = (await one(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion,
                              fecha_compromiso_pago, stripe_subscription_id, suscripcion_estado)
     VALUES ($1, $2, $3, 835, 167, CURRENT_DATE - 90, CURRENT_DATE - 30, $4, $5) RETURNING id`,
    [lead, P, `${MARCA} curso`, sub, estado])).id;
  await q('INSERT INTO conversion_payments (conversion_id, importe, fecha) VALUES ($1, 167, CURRENT_DATE - 90)', [id]);
  for (let i = 1; i <= cuotas; i += 1) {
    await q('INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento) VALUES ($1, $2, 167, CURRENT_DATE + $3::int)',
      [id, i, primeraVencida && i === 1 ? -5 : i * 30]);
  }
  if (cobradas) await q('UPDATE conversion_installments SET fecha_cobro = CURRENT_DATE - 40 WHERE conversion_id = $1', [id]);
  return id;
}

beforeAll(async () => {
  P = (await one('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
    [MARCA, MARCA.toLowerCase(), `${MARCA}-k`])).id;
  v.sinPlan = await venta('sinplan', { sub: `sub_${MARCA}_1`, estado: 'activa' });
  v.conPlan = await venta('conplan', { sub: `sub_${MARCA}_2`, estado: 'activa', cuotas: 4 });
  v.cuotaVencida = await venta('cuotavencida', { cuotas: 4, primeraVencida: true });
  v.cancelada = await venta('cancelada', { sub: `sub_${MARCA}_3`, estado: 'cancelada_en_stripe' });
  v.normal = await venta('normal');
  // Todas las cuotas cobradas y aún falta dinero (se subió el total).
  v.planCobrado = await venta('plancobrado', { cuotas: 2, cobradas: true });
});

afterAll(async () => {
  await q('DELETE FROM conversion_installments WHERE conversion_id IN (SELECT id FROM conversions WHERE project_id = $1)', [P]);
  await q('DELETE FROM conversion_payments WHERE conversion_id IN (SELECT id FROM conversions WHERE project_id = $1)', [P]);
  await q('DELETE FROM conversions WHERE project_id = $1', [P]);
  await q('DELETE FROM leads WHERE project_id = $1', [P]);
  await q('DELETE FROM projects WHERE id = $1', [P]);
  await pool.end();
});

describe('venta con suscripción de Stripe y sin plan de cuotas (CRM#1570)', () => {
  it('Ventas › vencidas: no sale la que se cobra por suscripción sin plan; sí la cancelada y la normal', async () => {
    const r = await conversionModel.findAll({ projectId: P, vencido: 'true', page: 1, limit: 50 });
    const ids = (r.data || r.rows || r.conversions || r).map?.((x) => x.id) ?? [];
    expect(ids).not.toContain(v.sinPlan);
    expect(ids).toContain(v.cancelada);
    expect(ids).toContain(v.normal);
    // Con plan mandan sus cuotas: al día no sale aunque su compromiso viejo haya pasado.
    expect(ids).not.toContain(v.conPlan);
    expect(ids).toContain(v.cuotaVencida);
  });

  it('cada venta dice si está vencida, con la misma regla (la ficha la usa)', async () => {
    const vencida = async (id) => (await conversionModel.findById(id)).vencida;
    expect(await vencida(v.sinPlan)).toBe(false);
    expect(await vencida(v.conPlan)).toBe(false);
    expect(await vencida(v.cuotaVencida)).toBe(true);
    expect(await vencida(v.cancelada)).toBe(true);
    expect(await vencida(v.normal)).toBe(true);
    const enLaFicha = await conversionModel.findByLead((await one('SELECT lead_id FROM conversions WHERE id = $1', [v.sinPlan])).lead_id);
    expect(enLaFicha[0]).toMatchObject({ vencida: false, suscripcion_sin_plan: true });
  });

  it('con el plan entero cobrado y dinero pendiente, manda la fecha de compromiso', async () => {
    expect((await conversionModel.findById(v.planCobrado)).vencida).toBe(true);
    const d = await accounting.getDashboardStats({ projectId: P });
    expect(d.cuentas_por_cobrar.find((x) => x.id === v.planCobrado).vencido).toBe(true);
    const r = await accounting.getReceivable({ projectId: P });
    expect(r.items.find((x) => x.conversion_id === v.planCobrado).vencido).toBe(true);
  });

  it('el motivo de una suspensión de Moodle sigue la misma regla', async () => {
    const { hechosDeCobro } = await import('../src/modules/consultas/consultas.estadoAlumno.js');
    const pendiente = async (id) => {
      const { lead_id: leadId } = await one('SELECT lead_id FROM conversions WHERE id = $1', [id]);
      return (await hechosDeCobro({ projectId: P, leadId, email: null, fecha: new Date().toISOString() })).ventaPendiente;
    };
    expect(await pendiente(v.sinPlan)).toBeNull();
    expect(await pendiente(v.conPlan)).toBeNull();
    expect(await pendiente(v.planCobrado)).toMatchObject({ cuantas: 1 });
    expect(await pendiente(v.cancelada)).toMatchObject({ cuantas: 1 });
    expect(await pendiente(v.normal)).toMatchObject({ cuantas: 1 });
  });

  it('la venta lleva la marca para la pantalla', async () => {
    expect((await conversionModel.findById(v.sinPlan)).suscripcion_sin_plan).toBe(true);
    expect((await conversionModel.findById(v.conPlan)).suscripcion_sin_plan).toBe(false);
    expect((await conversionModel.findById(v.cancelada)).suscripcion_sin_plan).toBe(false);
    expect((await conversionModel.findById(v.normal)).suscripcion_sin_plan).toBe(false);
  });

  it('Por cobrar: no cuenta como vencida, pero sigue pendiente', async () => {
    const d = await accounting.getDashboardStats({ projectId: P });
    const fila = (id) => d.cuentas_por_cobrar.find((x) => x.id === id);
    expect(fila(v.sinPlan)).toBeTruthy();
    expect(fila(v.sinPlan).vencido).toBe(false);
    expect(fila(v.sinPlan).suscripcion_sin_plan).toBe(true);
    expect(fila(v.cancelada).vencido).toBe(true);
    expect(fila(v.normal).vencido).toBe(true);
    expect(fila(v.conPlan).vencido).toBe(false);
    expect(fila(v.cuotaVencida).vencido).toBe(true);
  });

  it('Por cobrar enseña la fecha que manda: la de su cuota sin cobrar o la de la venta', async () => {
    const d = await accounting.getDashboardStats({ projectId: P });
    const dias = async (id) => {
      const { vence } = d.cuentas_por_cobrar.find((x) => x.id === id);
      return vence && (await one('SELECT ($1::date - CURRENT_DATE) AS n', [vence])).n;
    };
    expect(await dias(v.cuotaVencida)).toBe(-5);
    expect(await dias(v.conPlan)).toBe(30);
    expect(await dias(v.normal)).toBe(-30);
    expect(await dias(v.planCobrado)).toBe(-30);
    expect(await dias(v.sinPlan)).toBeNull();
  });

  it('próximos cobros: la venta sin plan va sin fecha (no vencida); la normal, vencida', async () => {
    const r = await accounting.getReceivable({ projectId: P });
    const venta = (id) => r.items.find((x) => x.tipo === 'venta' && x.conversion_id === id);
    expect(venta(v.sinPlan).vence).toBeNull();
    expect(venta(v.sinPlan).vencido).toBe(false);
    expect(venta(v.normal).vencido).toBe(true);
    expect(venta(v.cancelada).vencido).toBe(true);
    // Con plan, mandan sus cuotas (ninguna vencida): la venta no sale como fila suelta.
    expect(venta(v.conPlan)).toBeUndefined();
    expect(r.items.filter((x) => x.conversion_id === v.conPlan && x.vencido)).toHaveLength(0);
  });
});
