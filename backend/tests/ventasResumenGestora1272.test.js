import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * Gemela de diego-landaeta/CRM#1272 · A la gestora `/ventas/resumen` le daba 403 (pedía
 * `ventas.view_equipo`) y las cinco tarjetas de Ventas se quedaban cargando
 * para siempre. Ahora lo pide con `ventas.view` y el controlador la recorta a
 * lo suyo (`filtrosDeQuery` → `alcanceComercial`), como la serie o el desglose.
 * Lo del equipo entero (por asesora, la tabla, sin formación) sigue cerrado.
 *
 * Contra la base LOCAL (tests/setup.js).
 *
 *   npx vitest run tests/ventasResumenGestora1272.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: sales } = await import('../src/modules/sales/index.js');

const app = express();
app.use(express.json());
app.use(sales.prefix, sales.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `VRG${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], leads: [], ventas: [] };
let CAMPUS; let ADMIN; let G1; let G2;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const pedir = (u, ruta) => request.get(ruta).set(como(u));

beforeAll(async () => {
  CAMPUS = (await one(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} campus`, `${MARCA.toLowerCase()}-campus`, `${MARCA}-k`])).id;
  const persona = async (n, role) => {
    const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
      [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, role]);
    ids.users.push(u.id);
    await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, CAMPUS]);
    return u;
  };
  ADMIN = await persona('admin', 'admin');
  G1 = await persona('g1', 'gestor');
  G2 = await persona('g2', 'gestor');

  const venta = async (n, vendedora, importe) => {
    const l = await one(`INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id`,
      [CAMPUS, `${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, vendedora.id]);
    ids.leads.push(l.id);
    const v = await one(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, vendedora_id)
                         VALUES ($1, $2, 'Curso', $3, $4) RETURNING id`, [l.id, CAMPUS, importe, vendedora.id]);
    ids.ventas.push(v.id);
  };
  await venta('l1', G1, 100);
  await venta('l2', G2, 300);
  await venta('l3', G2, 500);
}, 60000);

afterAll(async () => {
  await q('DELETE FROM conversion_payments WHERE conversion_id = ANY($1::int[])', [ids.ventas]).catch(() => {});
  await q('DELETE FROM conversions WHERE id = ANY($1::int[])', [ids.ventas]);
  await q('DELETE FROM lead_status_history WHERE lead_id = ANY($1::int[])', [ids.leads]).catch(() => {});
  await q('DELETE FROM leads WHERE id = ANY($1::int[])', [ids.leads]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM projects WHERE id = $1', [CAMPUS]);
  await pool.end();
}, 60000);

describe('el resumen de Ventas a la gestora (#1272)', () => {
  it('la gestora lo pide sin 403 y ve solo lo suyo', async () => {
    const r = await pedir(G1, `/api/ventas/resumen?projectId=${CAMPUS}`);
    expect(r.status).toBe(200);
    expect(Number(r.body.data.ventas)).toBe(1);
    expect(Number(r.body.data.importe)).toBe(100);
  });

  it('aunque pida las de otra (responsableId), sigue viendo solo lo suyo', async () => {
    const r = await pedir(G1, `/api/ventas/resumen?projectId=${CAMPUS}&responsableId=${G2.id}`);
    expect(r.status).toBe(200);
    expect(Number(r.body.data.ventas)).toBe(1);
    expect(Number(r.body.data.importe)).toBe(100);
  });

  it('el admin ve el campus entero', async () => {
    const r = await pedir(ADMIN, `/api/ventas/resumen?projectId=${CAMPUS}`);
    expect(r.status).toBe(200);
    expect(Number(r.body.data.ventas)).toBe(3);
    expect(Number(r.body.data.importe)).toBe(900);
  });

  it('lo del equipo entero sigue cerrado a la gestora', async () => {
    for (const ruta of ['por-asesora', 'gestores-stats', 'sin-formacion']) {
      const r = await pedir(G1, `/api/ventas/${ruta}?projectId=${CAMPUS}`);
      expect(r.status, ruta).toBe(403);
    }
  });
});
