import { describe, it, expect, beforeAll, afterAll } from 'vitest';

/** La apostilla no da comisión al tutor (Diego, 23/12/2026). Contra la base local. */
const { default: pool } = await import('../src/shared/config/db.js');
const { reconciliar, simular } = await import('../src/modules/tutores/tutor.model.js');

const M = `TA${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
let P; let T; let CURSO; let APOSTILLA; let L; const ventas = [];

/** Una venta del curso con sus líneas y sus cobros `[importe, fecha, origen?]`. */
async function venta(items, cobros, producto = CURSO) {
  const total = items.reduce((s, i) => s + i[1], 0);
  const [v] = await q(`INSERT INTO conversions (lead_id, project_id, producto_contratado, producto_contratado_id, importe_total)
    VALUES ($1, $2, 'Curso', $3, $4) RETURNING id`, [L, P, producto, total]);
  ventas.push(v.id);
  for (const [pid, importe, aparte = false] of items) {
    await q(`INSERT INTO conversion_items (conversion_id, product_id, descripcion, cantidad, precio_unitario, subtotal, cobro_aparte)
      VALUES ($1, $2, 'linea', 1, $3, $3, $4)`, [v.id, pid, importe, aparte]);
  }
  for (const [importe, fecha, origen = null] of cobros) {
    await q(`INSERT INTO conversion_payments (conversion_id, importe, fecha${origen ? ', origen' : ''}) VALUES ($1, $2, $3${origen ? ', $4' : ''})`,
      [v.id, importe, fecha, ...(origen ? [origen] : [])]);
  }
  return v.id;
}
const bases = async (v) => (await q(`SELECT tc.base_calculo::float AS b, tc.importe::float AS i FROM tutor_commissions tc
  JOIN conversion_payments cp ON cp.id = tc.payment_id WHERE cp.conversion_id = $1 ORDER BY cp.fecha, cp.id`, [v])).map((r) => [r.b, r.i]);

beforeAll(async () => {
  [{ id: P }] = await q('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id', [M, M.toLowerCase(), M]);
  [{ id: T }] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'tutor') RETURNING id`, [M, `${M}@x.test`.toLowerCase()]);
  [{ id: CURSO }] = await q('INSERT INTO products (project_id, nombre, precio) VALUES ($1, $2, 1000) RETURNING id', [P, `${M} curso`]);
  [{ id: APOSTILLA }] = await q(`INSERT INTO products (project_id, nombre, precio, servicio) VALUES ($1, $2, 300, 'apostilla') RETURNING id`, [P, `${M} apostilla`]);
  [{ id: L }] = await q('INSERT INTO leads (project_id, nombre) VALUES ($1, $2) RETURNING id', [P, M]);
  for (const x of [CURSO, APOSTILLA]) {
    await q(`INSERT INTO tutor_collaborations (tutor_id, product_id, pct, vigente_desde, activa) VALUES ($1, $2, 10, '2026-01-01', true)`, [T, x]);
  }
});
afterAll(async () => {
  await q('DELETE FROM tutor_commissions WHERE tutor_id = $1', [T]);
  await q('DELETE FROM conversion_payments WHERE conversion_id = ANY($1::int[])', [ventas]);
  await q('DELETE FROM conversion_items WHERE conversion_id = ANY($1::int[])', [ventas]);
  await q('DELETE FROM conversions WHERE id = ANY($1::int[])', [ventas]);
  await q('DELETE FROM tutor_collaborations WHERE tutor_id = $1', [T]);
  await q('DELETE FROM leads WHERE id = $1', [L]);
  await q('DELETE FROM products WHERE project_id = $1', [P]);
  await q('DELETE FROM users WHERE id = $1', [T]);
  await q('DELETE FROM projects WHERE id = $1', [P]);
});

describe('la comisión del tutor, sin la apostilla', () => {
  it('sale solo de lo cobrado por la formación', async () => {
    const sin = await venta([[CURSO, 1000]], [[1000, '2027-01-10']]);
    const junta = await venta([[CURSO, 1000], [APOSTILLA, 300]], [[1300, '2027-01-10']]);
    const plazos = await venta([[CURSO, 1000], [APOSTILLA, 300]], [[200, '2027-01-10'], [600, '2027-01-11'], [500, '2027-01-12']]);
    const aparte = await venta([[CURSO, 1000], [APOSTILLA, 300, true]], [[1000, '2027-01-10'], [300, '2027-01-11', 'adicional']]);
    const sola = await venta([[APOSTILLA, 300]], [[300, '2027-01-10']], APOSTILLA);

    const [s] = await simular({ desde: '2027-01-01', hasta: '2027-01-31', tutorId: T });
    expect(Number(s.base)).toBe(4000);
    expect(Number(s.comision)).toBe(400);

    await reconciliar({ desde: '2027-01-01', hasta: '2027-01-31', projectId: P });
    expect(await bases(sin)).toEqual([[1000, 100]]);
    expect(await bases(junta)).toEqual([[1000, 100]]);
    expect(await bases(plazos)).toEqual([[500, 50], [500, 50]]);
    expect(await bases(aparte)).toEqual([[1000, 100]]);
    expect(await bases(sola)).toEqual([]);
  });
});
