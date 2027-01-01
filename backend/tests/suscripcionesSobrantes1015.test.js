import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

/**
 * #1015 · Las demás suscripciones de una venta, contra la base de verdad y con
 * Stripe simulado. Sin base levantada se salta.
 */
const { query } = await import('../src/shared/config/db.js');
const hayBase = await query('SELECT 1 FROM suscripciones_sobrantes LIMIT 1').then(() => true, () => false);
const S = await import('../src/modules/stripe-payments/suscripciones.service.js');

const M = `s1015${Date.now().toString(36)}`;
const uno = async (sql, v) => (await query(sql, v)).rows[0];

describe.skipIf(!hayBase)('#1015 · suscripciones sobrantes, en la base', () => {
  let proyecto; let lead; let n = 0;
  const vivas = new Set();
  const llamar = vi.fn(async (_k, metodo, ruta) => {
    const sub = ruta.split('/').at(-1);
    if (metodo === 'DELETE') vivas.delete(sub);
    return { id: sub, status: vivas.has(sub) ? 'active' : 'canceled' };
  });
  const deps = () => ({ activo: () => true, clave: async () => 'inventada', llamar, avisar: vi.fn(async () => null) });
  const sub = (x) => { const s = `sub_${M}_${x}`; vivas.add(s); return s; };
  const venta = async (total, principal) => (await uno(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion, stripe_subscription_id, suscripcion_estado)
     VALUES ($1, $2, 'Curso de prueba', $3, 0, CURRENT_DATE, $4, 'activa') RETURNING id`, [lead, proyecto, total, principal])).id;
  const cobro = async (v, importe, s) => {
    await query('INSERT INTO conversion_payments (conversion_id, importe, fecha) VALUES ($1, $2, CURRENT_DATE)', [v, importe]);
    return (await uno(
      `INSERT INTO stripe_payments (project_id, stripe_id, type, amount, currency, status, conversion_id, stripe_subscription_id, suscripcion_buscada, stripe_created_at)
       VALUES ($1, $2, 'charge', $3, 'eur', 'succeeded', $4, $5, true, NOW()) RETURNING id`, [proyecto, `ch_${M}_${n += 1}`, importe, v, s])).id;
  };
  const guardadas = async (v) => (await query('SELECT stripe_subscription_id AS s, estado FROM suscripciones_sobrantes WHERE conversion_id = $1 ORDER BY 1', [v])).rows;

  beforeAll(async () => {
    proyecto = (await uno("INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $1, $1) RETURNING id", [M])).id;
    lead = (await uno('INSERT INTO leads (project_id, nombre, email) VALUES ($1, $2, $3) RETURNING id', [proyecto, 'Alumna de prueba', `${M}@example.test`])).id;
  });
  afterAll(async () => {
    await query('DELETE FROM stripe_payments WHERE project_id = $1', [proyecto]);
    await query('DELETE FROM conversions WHERE project_id = $1', [proyecto]);
    await query('DELETE FROM leads WHERE project_id = $1', [proyecto]);
    await query('DELETE FROM projects WHERE id = $1', [proyecto]);
  });

  it('a medio pagar no cancela ninguna; pagada, cancela las dos y no repite', async () => {
    const [a, b] = [sub('a'), sub('b')];
    const v = await venta(200, a);
    await cobro(v, 100, a);
    expect((await S.revisarVenta(v, deps())).resultado).toBe('falta');
    expect(vivas.has(a) && vivas.has(b)).toBe(true);
    await cobro(v, 100, b);
    expect(await S.revisarVenta(v, deps())).toMatchObject({ resultado: 'cancelada', sobrantes: [{ sub: b, resultado: 'cancelada' }] });
    expect(vivas.has(a) || vivas.has(b)).toBe(false);
    expect(await guardadas(v)).toEqual([{ s: b, estado: 'cancelada' }]);
    llamar.mockClear();
    await S.revisarVenta(v, deps());
    expect(llamar).not.toHaveBeenCalled();
  });

  it('la que también cobra en otra venta sigue viva y se avisa una sola vez', async () => {
    const [a, b] = [sub('c'), sub('d')];
    const v = await venta(200, a);
    const w = await venta(500, b);
    await cobro(v, 100, a);
    await cobro(v, 100, b);
    await cobro(w, 100, b);
    const d = deps();
    await S.revisarVenta(v, d);
    await S.revisarVenta(v, d);
    expect(vivas.has(b)).toBe(true);
    expect(d.avisar.mock.calls.filter(([, tipo]) => tipo === 'compartida')).toHaveLength(1);
    expect(await guardadas(v)).toEqual([{ s: b, estado: 'compartida' }]);
  });

  it('la segunda suscripción se avisa la primera vez que cobra', async () => {
    const [a, b] = [sub('e'), sub('f')];
    const v = await venta(900, a);
    const [c1, c2] = [await cobro(v, 100, b), await cobro(v, 100, b)];
    await query('UPDATE stripe_payments SET suscripcion_buscada = false, stripe_subscription_id = NULL WHERE id = ANY($1::int[])', [[c1, c2]]);
    const d = { ...deps(), delCargo: async () => b };
    await S.apuntarSuscripcion(c1, d);
    await S.apuntarSuscripcion(c2, d);
    expect(d.avisar.mock.calls.map(([x, tipo]) => [x.otra, tipo])).toEqual([[b, 'segunda']]);
    expect(await guardadas(v)).toEqual([{ s: b, estado: 'vista' }]);
  });
});
