import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import pool from '../src/shared/config/db.js';

/**
 * CRM#1433 (gemela CRM-ISEIE#1024) · «Ventas cobradas de más: aviso y lista
 * para revisarlas». El QA del 07/12 encontró ventas con más cobrado que su
 * importe total (cobros reales de Stripe/PayPal/banco que entran aunque se
 * pasen del total, a propósito — ver cobrado-de-mas.js). Esta lista las
 * junta en un solo sitio para revisarlas a mano.
 *
 * Contra Postgres de verdad: `cobrado` es la suma de `conversion_payments`
 * (COBRADO_DE, #692), no el `importe_pagado` guardado en la venta.
 */

const request = supertest(app);
const MARCA = `CM${Date.now().toString(36)}`;
const FECHA = '2026-12-01';
let PROYECTO;
let superId;
let token;
let producto;
let lead;
let ventaConMas;
let ventaNormal;
let ventaSinPagos;

const auth = () => ({ Authorization: `Bearer ${token}` });
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);

async function crearVenta({ total, pagos = [] }) {
  const [c] = await q(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, producto_contratado_id, importe_total, importe_pagado, fecha_conversion)
     VALUES ($1, $2, $3, $4, $5, 0, $6) RETURNING id`,
    [lead.id, PROYECTO, `Diplomado ${MARCA}`, producto, total, FECHA]);
  for (const importe of pagos) {
    await q('INSERT INTO conversion_payments (conversion_id, importe, fecha) VALUES ($1, $2, $3)', [c.id, importe, FECHA]);
  }
  return c.id;
}

beforeAll(async () => {
  [{ id: PROYECTO }] = await q(
    'INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $2) RETURNING id',
    [MARCA, MARCA.toLowerCase()]);
  [{ id: superId }] = await q(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', 'superadmin', TRUE) RETURNING id`,
    [MARCA, `${MARCA.toLowerCase()}@prueba.test`]);
  token = jwt.sign({ userId: superId, role: 'superadmin' }, process.env.JWT_SECRET, { expiresIn: '10m' });
  [{ id: producto }] = await q(
    `INSERT INTO products (project_id, nombre, precio, active) VALUES ($1, $2, 500, TRUE) RETURNING id`,
    [PROYECTO, `Diplomado ${MARCA}`]);
  [lead] = await q(
    `INSERT INTO leads (project_id, nombre, email, status, responsable_id, created_at, fecha_solicitud)
     VALUES ($1, 'Ana Gómez', $2, 'convertido', $3, $4, $4) RETURNING id`,
    [PROYECTO, `ana-${MARCA.toLowerCase()}@prueba.test`, superId, `${FECHA} 09:00`]);

  // Dos pagos que juntos pasan el total (el caso real: Stripe + a mano).
  ventaConMas = await crearVenta({ total: 500, pagos: [300, 300] });
  // Pagada del todo, sin exceso.
  ventaNormal = await crearVenta({ total: 500, pagos: [500] });
  // Sin pagos.
  ventaSinPagos = await crearVenta({ total: 500, pagos: [] });
}, 30000);

afterAll(async () => {
  if (PROYECTO) {
    const ventas = `SELECT id FROM conversions WHERE project_id = ${Number(PROYECTO)}`;
    await q(`DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`).catch(() => {});
    await q('DELETE FROM conversions WHERE project_id = $1', [PROYECTO]).catch(() => {});
    await q('DELETE FROM leads WHERE project_id = $1', [PROYECTO]).catch(() => {});
    await q('DELETE FROM products WHERE project_id = $1', [PROYECTO]).catch(() => {});
  }
  if (superId) {
    await q('DELETE FROM user_activity_log WHERE user_id = $1', [superId]).catch(() => {});
    await q('DELETE FROM users WHERE id = $1', [superId]).catch(() => {});
  }
  if (PROYECTO) await q('DELETE FROM projects WHERE id = $1', [PROYECTO]).catch(() => {});
  await pool.end();
});

describe('#1433 · GET /api/conversions/cobradas-de-mas', () => {
  it('solo trae la venta con más cobrado que su total, con el importe de más correcto', async () => {
    const r = await request.get(`/api/conversions/cobradas-de-mas?projectId=${PROYECTO}`).set(auth());
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const ids = r.body.data.map((v) => v.id);
    expect(ids).toContain(ventaConMas);
    expect(ids).not.toContain(ventaNormal);
    expect(ids).not.toContain(ventaSinPagos);

    const fila = r.body.data.find((v) => v.id === ventaConMas);
    expect(fila).toMatchObject({ total: 500, cobrado: 600, cobrado_de_mas: 100, alumno: 'Ana Gómez' });
  });

  it('sin el permiso de editar ventas, 403', async () => {
    const [{ id: gestoraSin }] = await q(
      `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', 'tutor', TRUE) RETURNING id`,
      [`${MARCA} tutor`, `${MARCA.toLowerCase()}-tutor@prueba.test`]);
    try {
      const t = jwt.sign({ userId: gestoraSin, role: 'tutor' }, process.env.JWT_SECRET, { expiresIn: '10m' });
      const r = await request.get(`/api/conversions/cobradas-de-mas?projectId=${PROYECTO}`).set({ Authorization: `Bearer ${t}` });
      expect(r.status).toBe(403);
    } finally {
      await q('DELETE FROM users WHERE id = $1', [gestoraSin]).catch(() => {});
    }
  });
});
