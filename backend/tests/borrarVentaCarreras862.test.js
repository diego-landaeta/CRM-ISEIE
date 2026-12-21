import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

/**
 * CRM-ISEIE#862 (gemela CRM#1234) · lo que encontró el QA de código en la PR:
 *
 *   1. Una comisión que se paga A LA VEZ que se borra la venta (o el cobro).
 *      La comprobación miraba las comisiones con un recuento sin bloquear: el
 *      pago a medias (aún sin confirmar) no se veía, el borrado seguía y la
 *      cascada se llevaba la comisión recién pagada. Ahora se bloquean sus
 *      filas antes de contar: el pago termina primero y el borrado da 409.
 *   2. Stripe sin tiempo límite dentro de la transacción: si no contestaba, la
 *      venta, sus cobros y sus facturas se quedaban bloqueados sin fin. Ahora
 *      corta a los 10 s (aquí, `STRIPE_TIMEOUT_MS`) y da un 409 claro, sin
 *      borrar nada. Y un interbloqueo con otro cambio, también 409 y no un 500.
 *
 *   npx vitest run tests/borrarVentaCarreras862.test.js
 */

process.env.STRIPE_TIMEOUT_MS = '150';

const h = vi.hoisted(() => ({ stripe: null }));

// La clave de escritura del campus, sin cifrar nada.
vi.mock('../src/modules/links-pago/links-pago.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  claveDeEscritura: async () => 'clave-de-mentira',
}));

// Stripe de mentira. 'cuelga' = no contesta nunca (solo se va si se corta la llamada).
const llamadas = [];
const conSenal = []; // por cada llamada: ¿lleva tiempo límite?
const fetchOriginal = globalThis.fetch;
globalThis.fetch = vi.fn((url, opciones = {}) => {
  const metodo = (opciones.method || 'GET').toUpperCase();
  const ruta = new URL(String(url)).pathname;
  llamadas.push(`${metodo} ${ruta}`);
  conSenal.push(!!opciones.signal);
  const r = h.stripe(metodo, ruta);
  if (r === 'cuelga') {
    return new Promise((_, rechazar) => {
      opciones.signal?.addEventListener('abort', () => rechazar(opciones.signal.reason));
    });
  }
  return Promise.resolve({ ok: r.status < 400, status: r.status, json: async () => r.body });
});

const { default: pool } = await import('../src/shared/config/db.js');
const conversionModel = await import('../src/modules/conversions/conversion.model.js');
const conversionService = await import('../src/modules/conversions/conversion.service.js');
const installmentsModel = await import('../src/modules/conversions/installments.model.js');
const stripeApi = await import('../src/modules/links-pago/links-pago.stripe.js');

const MARCA = `C862${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const existeVenta = async (id) => !!(await one('SELECT 1 FROM conversions WHERE id = $1', [id]));
const existeCobro = async (id) => !!(await one('SELECT 1 FROM conversion_payments WHERE id = $1', [id]));
const fallo = (p) => p.then(() => null, (e) => e);

let P; let GESTORA; let TUTOR; let lead;

const venta = () => conversionModel.create({
  lead_id: lead.id, project_id: P, producto_contratado: `${MARCA} curso`,
  importe_total: 300, importe_pagado: 0, metodo_pago: 'transferencia', fecha_conversion: '2026-11-02', iva_incluido: true,
});
const cobro = async (v, importe = 100) => {
  const r = await conversionModel.addPayment(v.id, { importe, fecha: '2026-11-03', metodo: 'transferencia' }, { allowDuplicate: true });
  expect(r.error).toBeUndefined();
  return r.payment;
};
const comisionTutor = (pago) => one(
  `INSERT INTO tutor_commissions (payment_id, tutor_id, base_calculo, pct, importe, estado, periodo)
   VALUES ($1, $2, 100, 10, 10, 'pendiente', '2026-11') RETURNING id`, [pago.id, TUTOR.id]);
const comisionGestora = (v) => one(
  `INSERT INTO commissions (conversion_id, user_id, importe_base, pct, importe_comision, estado)
   VALUES ($1, $2, 100, 10, 10, 'pendiente') RETURNING id`, [v.id, GESTORA.id]);
const borrar = (v) => conversionService.remove(v.id, { reason: 'duplicada', userId: GESTORA.id });

// Lo mismo que `payCommission` (commission.model.js) y `liquidar` (tutor.model.js).
const PAGAR_GESTORA = `UPDATE commissions SET estado = 'pagado', fecha_pago = DATE '2026-11-20', updated_at = NOW()
                        WHERE id = $1 AND estado = 'pendiente'`;
const PAGAR_TUTOR = `UPDATE tutor_commissions SET estado = 'pagada', fecha_liquidacion = CURRENT_DATE, updated_at = NOW()
                      WHERE id = $1 AND estado NOT IN ('pagada', 'revertida')`;

/** Espera a que alguna conexión de esta base esté parada esperando un bloqueo. */
async function hastaQueEspere() {
  for (let i = 0; i < 100; i += 1) {
    const r = await one(`SELECT COUNT(*)::int AS n FROM pg_stat_activity
                          WHERE datname = current_database() AND wait_event_type = 'Lock'`);
    if (r.n > 0) return;
    await new Promise((ok) => setTimeout(ok, 30));
  }
  throw new Error('nadie se ha quedado esperando el bloqueo');
}

/**
 * Otra conexión empieza a pagar la comisión (sin confirmar) y, mientras tanto,
 * `accion()` intenta borrar. El borrado tiene que quedarse esperando; luego se
 * confirma el pago y se devuelve lo que pasó con el borrado.
 */
async function pagandoALaVez(sqlPago, id, accion) {
  const otra = await pool.connect();
  try {
    await otra.query('BEGIN');
    expect((await otra.query(sqlPago, [id])).rowCount).toBe(1);
    let acabado = false;
    const borrado = fallo(accion()).then((e) => { acabado = true; return e; });
    await hastaQueEspere();
    expect(acabado).toBe(false);
    await otra.query('COMMIT');
    return await borrado;
  } finally {
    try { await otra.query('ROLLBACK'); } catch { /* ya confirmada */ }
    otra.release();
  }
}

beforeAll(async () => {
  P = (await one(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} campus`, MARCA.toLowerCase(), `${MARCA}-k`])).id;
  GESTORA = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id`,
    [`${MARCA} gestora`, `gestora@${MARCA.toLowerCase()}.test`]);
  TUTOR = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id`,
    [`${MARCA} tutor`, `tutor@${MARCA.toLowerCase()}.test`]);
  lead = await one(`INSERT INTO leads (nombre, project_id, responsable_id) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} alumno`, P, GESTORA.id]);
}, 60000);

afterAll(async () => {
  globalThis.fetch = fetchOriginal;
  const ventas = `SELECT id FROM conversions WHERE project_id = ${Number(P)}`;
  for (const sql of [
    `DELETE FROM tutor_commissions WHERE tutor_id = ${Number(TUTOR?.id || 0)}`,
    `DELETE FROM commissions WHERE conversion_id IN (${ventas})`,
    `DELETE FROM conversion_cobro_auto WHERE project_id = ${Number(P)}`,
    `DELETE FROM conversion_installments WHERE conversion_id IN (${ventas})`,
    `DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`,
    `DELETE FROM conversion_items WHERE conversion_id IN (${ventas})`,
    `DELETE FROM conversions WHERE project_id = ${Number(P)}`,
    `DELETE FROM user_activity_log WHERE user_id IN (${Number(GESTORA?.id || 0)}, ${Number(TUTOR?.id || 0)})`,
    `DELETE FROM lead_interactions WHERE lead_id = ${Number(lead?.id || 0)}`,
    `DELETE FROM lead_status_history WHERE lead_id = ${Number(lead?.id || 0)}`,
    `DELETE FROM leads WHERE project_id = ${Number(P)}`,
    `DELETE FROM users WHERE id IN (${Number(GESTORA?.id || 0)}, ${Number(TUTOR?.id || 0)})`,
    `DELETE FROM projects WHERE id = ${Number(P)}`,
  ]) {
    try { await q(sql); } catch { /* sigue limpiando */ }
  }
  await pool.end();
}, 60000);

describe('#862 · una comisión que se paga mientras se borra', () => {
  it('la de la gestora: el borrado de la venta espera al pago y da 409; la comisión pagada sigue', async () => {
    const v = await venta();
    await cobro(v);
    const c = await comisionGestora(v);
    const err = await pagandoALaVez(PAGAR_GESTORA, c.id, () => borrar(v));
    expect(err).toMatchObject({ statusCode: 409, code: 'SALE_HAS_PAID_COMMISSION' });
    expect(await existeVenta(v.id)).toBe(true);
    expect(await one('SELECT estado FROM commissions WHERE id = $1', [c.id])).toEqual({ estado: 'pagado' });
  });

  it('la de un tutor: el borrado de la venta espera a la liquidación y da 409; la comisión sigue', async () => {
    const v = await venta();
    const tc = await comisionTutor(await cobro(v));
    const err = await pagandoALaVez(PAGAR_TUTOR, tc.id, () => borrar(v));
    expect(err).toMatchObject({ statusCode: 409, code: 'SALE_HAS_PAID_COMMISSION' });
    expect(await existeVenta(v.id)).toBe(true);
    expect(await one('SELECT estado FROM tutor_commissions WHERE id = $1', [tc.id])).toEqual({ estado: 'pagada' });
  });

  it('la de un tutor al borrar solo el cobro: espera y da 409; el cobro y la comisión siguen', async () => {
    const v = await venta();
    const p = await cobro(v);
    const tc = await comisionTutor(p);
    const err = await pagandoALaVez(PAGAR_TUTOR, tc.id, () => conversionService.removePayment(p.id, { userId: GESTORA.id }));
    expect(err).toMatchObject({ statusCode: 409, code: 'PAYMENT_HAS_PAID_COMMISSION' });
    expect(await existeCobro(p.id)).toBe(true);
    expect(await one('SELECT estado FROM tutor_commissions WHERE id = $1', [tc.id])).toEqual({ estado: 'pagada' });
  });

  it('un interbloqueo con otro cambio a la vez: 409 claro (no un 500) y la venta sigue', async () => {
    const v = await venta();
    await cobro(v);
    const c = await comisionGestora(v);
    const otra = await pool.connect();
    let err;
    try {
      await otra.query('BEGIN');
      await otra.query(`UPDATE commissions SET notas = 'otro cambio' WHERE id = $1`, [c.id]);
      const borrado = fallo(borrar(v));
      await hastaQueEspere();
      // La otra conexión quiere ahora la venta, que el borrado ya tiene: se cruzan.
      const suya = otra.query('SELECT 1 FROM conversions WHERE id = $1 FOR UPDATE', [v.id]).catch((e) => e);
      err = await borrado;
      await suya;
      await otra.query('ROLLBACK');
    } finally {
      try { await otra.query('ROLLBACK'); } catch { /* ya cerrada */ }
      otra.release();
    }
    expect(err).toMatchObject({ statusCode: 409, code: 'VENTA_OCUPADA' });
    expect(err.message).toMatch(/inténtalo de nuevo/i);
    expect(await existeVenta(v.id)).toBe(true);
  }, 15000);
});

describe('#862 · Stripe que no contesta, dentro del borrado', () => {
  const conCobroAuto = async () => {
    const v = await venta();
    await cobro(v);
    await q(`INSERT INTO conversion_cobro_auto (conversion_id, project_id, activo, activado_el, stripe_schedule_id)
             VALUES ($1, $2, true, NOW(), $3)`, [v.id, P, `sub_sched_${MARCA}_${v.id}`]);
    return v;
  };
  const cancelaciones = () => llamadas.filter((l) => l.endsWith('/cancel'));

  beforeEach(() => { llamadas.length = 0; });

  it('si no contesta al mirar el calendario: 409 «Stripe no responde», nada cancelado y la venta sigue', async () => {
    const v = await conCobroAuto();
    h.stripe = () => 'cuelga';
    const err = await fallo(borrar(v));
    expect(err).toMatchObject({ statusCode: 409, code: 'STRIPE_NO_RESPONDE' });
    expect(err.message).toMatch(/^Stripe no responde, inténtalo de nuevo/);
    expect(cancelaciones()).toEqual([]);
    expect(await existeVenta(v.id)).toBe(true);
  }, 5000);

  it('si no contesta al cancelar: 409 y la venta sigue; al reintentar, ya cancelado en Stripe, se borra', async () => {
    const v = await conCobroAuto();
    h.stripe = (metodo, ruta) => (metodo === 'POST' && ruta.endsWith('/cancel')
      ? 'cuelga'
      : { status: 200, body: { id: 'sched', status: 'active' } });
    const err = await fallo(borrar(v));
    expect(err).toMatchObject({ statusCode: 409, code: 'STRIPE_NO_RESPONDE' });
    expect(cancelaciones()).toHaveLength(1);
    expect(await existeVenta(v.id)).toBe(true);
    // Lo que no se sabe es si Stripe llegó a cancelarlo: el reintento lo mira y
    // no repite la cancelación si ya lo está.
    llamadas.length = 0;
    h.stripe = () => ({ status: 200, body: { id: 'sched', status: 'canceled' } });
    await borrar(v);
    expect(cancelaciones()).toEqual([]);
    expect(await existeVenta(v.id)).toBe(false);
  }, 5000);
});

describe('#862 · el tiempo límite es solo de las llamadas del borrado (revisión de Diego, 01/12)', () => {
  beforeEach(() => { llamadas.length = 0; conSenal.length = 0; h.stripe = () => ({ status: 200, body: { id: 'x', status: 'canceled' } }); });

  it('crear precios y demás llamadas a Stripe NO llevan límite (no tienen clave de idempotencia, un reintento duplicaría)', async () => {
    await stripeApi.crearPrecio('k', { importe: 10, moneda: 'EUR', nombre: 'x', metadata: {}, idempotencia: null });
    await stripeApi.verCalendario('k', 'sched_1');
    await stripeApi.cancelarCalendario('k', 'sched_1');
    expect(conSenal).toEqual([false, false, false]);
  });

  it('verCalendario y cancelarCalendario llevan límite solo si se les pide', async () => {
    await stripeApi.verCalendario('k', 'sched_1', { limiteMs: 5000 });
    await stripeApi.cancelarCalendario('k', 'sched_1', { limiteMs: 5000 });
    expect(conSenal).toEqual([true, true]);
  });

  it('al borrar la venta, las dos llamadas a Stripe llevan límite', async () => {
    const v = await venta();
    await cobro(v);
    await q(`INSERT INTO conversion_cobro_auto (conversion_id, project_id, activo, activado_el, stripe_schedule_id)
             VALUES ($1, $2, true, NOW(), $3)`, [v.id, P, `sub_sched_${MARCA}_${v.id}`]);
    h.stripe = (metodo) => ({ status: 200, body: { id: 'sched', status: metodo === 'GET' ? 'active' : 'canceled' } });
    await borrar(v);
    expect(llamadas).toHaveLength(2);
    expect(conSenal).toEqual([true, true]);
    expect(await existeVenta(v.id)).toBe(false);
  });
});

// Un fallo del DELETE con el código del interbloqueo (40P01), a voluntad.
async function fallaAlBorrar(tabla, id, fn) {
  const nombre = `t862_${tabla}_${id}`;
  await q(`CREATE OR REPLACE FUNCTION ${nombre}() RETURNS trigger LANGUAGE plpgsql AS $$
           BEGIN IF OLD.id = ${Number(id)} THEN RAISE EXCEPTION 'deadlock de mentira' USING ERRCODE = '40P01'; END IF; RETURN OLD; END $$`);
  await q(`CREATE TRIGGER ${nombre} BEFORE DELETE ON ${tabla} FOR EACH ROW EXECUTE FUNCTION ${nombre}()`);
  try { return await fn(); } finally {
    await q(`DROP TRIGGER IF EXISTS ${nombre} ON ${tabla}`);
    await q(`DROP FUNCTION IF EXISTS ${nombre}()`);
  }
}

describe('#862 · el DELETE falla después de cancelar en Stripe (revisión de Diego, 01/12)', () => {
  beforeEach(() => { llamadas.length = 0; conSenal.length = 0; });

  it('el 409 dice que las cuotas de Stripe ya están canceladas; al reintentar, se borra sin repetir la cancelación', async () => {
    const v = await venta();
    await cobro(v);
    await q(`INSERT INTO conversion_cobro_auto (conversion_id, project_id, activo, activado_el, stripe_schedule_id)
             VALUES ($1, $2, true, NOW(), $3)`, [v.id, P, `sub_sched_${MARCA}_${v.id}`]);
    h.stripe = (metodo) => ({ status: 200, body: { id: 'sched', status: metodo === 'GET' ? 'active' : 'canceled' } });
    const err = await fallaAlBorrar('conversions', v.id, () => fallo(borrar(v)));
    expect(err).toMatchObject({ statusCode: 409, code: 'VENTA_OCUPADA' });
    expect(err.message).toMatch(/no se ha borrado/i);
    expect(err.message).toMatch(/Stripe/);
    expect(err.message).toMatch(/ya (est[aá]n|se han) cancelad/i);
    expect(llamadas.filter((l) => l.endsWith('/cancel'))).toHaveLength(1);
    expect(await existeVenta(v.id)).toBe(true);
    // Reintento: Stripe ya la tiene cancelada, no se repite y la venta se borra.
    llamadas.length = 0;
    h.stripe = () => ({ status: 200, body: { id: 'sched', status: 'canceled' } });
    await borrar(v);
    expect(llamadas.filter((l) => l.endsWith('/cancel'))).toEqual([]);
    expect(await existeVenta(v.id)).toBe(false);
  });

  it('sin cobro automático en Stripe, el 409 del interbloqueo no habla de Stripe', async () => {
    const v = await venta();
    await cobro(v);
    const err = await fallaAlBorrar('conversions', v.id, () => fallo(borrar(v)));
    expect(err).toMatchObject({ statusCode: 409, code: 'VENTA_OCUPADA' });
    expect(err.message).not.toMatch(/Stripe/);
  });
});

describe('#862 · «Eliminar pago» y «Deshacer el pago» con un interbloqueo (revisión de Diego, 01/12)', () => {
  it('«Eliminar pago»: 409 claro (no un 500) y el cobro sigue', async () => {
    const v = await venta();
    const p = await cobro(v);
    const err = await fallaAlBorrar('conversion_payments', p.id, () => fallo(conversionService.removePayment(p.id, { userId: GESTORA.id })));
    expect(err).toMatchObject({ statusCode: 409, code: 'COBRO_OCUPADO' });
    expect(err.message).toMatch(/inténtalo de nuevo/i);
    expect(await existeCobro(p.id)).toBe(true);
  });

  it('«Deshacer el pago» de una cuota: 409 claro (no un 500) y el cobro y la cuota siguen', async () => {
    const v = await venta();
    const [c] = await q(`INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento)
                         VALUES ($1, 1, 100, '2026-11-03') RETURNING id`, [v.id]);
    await installmentsModel.markPaid(c.id, { fecha_cobro: '2026-11-03', importe_cobrado: 100, metodo: 'transferencia' });
    const { payment_id: pagoId } = await one('SELECT payment_id FROM conversion_installments WHERE id = $1', [c.id]);
    const err = await fallaAlBorrar('conversion_payments', pagoId, () => fallo(conversionService.unpayInstallment(c.id, { userId: GESTORA.id })));
    expect(err).toMatchObject({ statusCode: 409, code: 'COBRO_OCUPADO' });
    expect(await existeCobro(pagoId)).toBe(true);
    expect((await one('SELECT payment_id FROM conversion_installments WHERE id = $1', [c.id])).payment_id).toBe(pagoId);
  });
});
