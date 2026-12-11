import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import pool from '../src/shared/config/db.js';

/**
 * CRM-ISEIE#1024 (gemela de CRM#1433) · Ventas cobradas de más: filtro,
 * mover un cobro a otra venta y devolverlo.
 *
 * El QA del 07/12 encontró 10 ventas con más cobrado que su importe total.
 * Casi siempre, un cobro automático de Stripe que llegó de verdad por encima
 * del total (el camino manual ya bloquea esto con OVERPAY, CRM#692/#886).
 */

const request = supertest(app);
const MARCA = `CDM1024_${Date.now().toString(36)}`;
let PROYECTO, userId, token, leadId;
const createdConversionIds = [];

const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const auth = () => ({ Authorization: `Bearer ${token}` });

async function crearVenta({ total, pagado = 0 }) {
  const [conv] = await q(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, metodo_pago, fecha_conversion)
     VALUES ($1, $2, $3, $4, 'fraccionado', CURRENT_DATE) RETURNING id`,
    [leadId, PROYECTO, `Curso QA ${MARCA}`, total]
  );
  createdConversionIds.push(conv.id);
  if (pagado > 0) {
    await q(
      `INSERT INTO conversion_payments (conversion_id, importe, fecha, metodo) VALUES ($1, $2, CURRENT_DATE, 'transferencia')`,
      [conv.id, pagado]
    );
    await q(
      `UPDATE conversions SET importe_pagado = (SELECT COALESCE(SUM(importe), 0) FROM conversion_payments WHERE conversion_id = $1) WHERE id = $1`,
      [conv.id]
    );
  }
  return conv.id;
}

beforeAll(async () => {
  [{ id: PROYECTO }] = await q(
    'INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $2) RETURNING id',
    [MARCA, MARCA.toLowerCase()]);
  [{ id: userId }] = await q(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', 'superadmin', TRUE) RETURNING id`,
    [MARCA, `${MARCA.toLowerCase()}@prueba.test`]);
  token = jwt.sign({ userId, role: 'superadmin' }, process.env.JWT_SECRET, { expiresIn: '10m' });
  [{ id: leadId }] = await q(
    `INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [PROYECTO, `Lead ${MARCA}`, `lead-${MARCA.toLowerCase()}@prueba.test`, userId]);
});

afterAll(async () => {
  for (const id of createdConversionIds) {
    await q('DELETE FROM conversion_payments WHERE conversion_id = $1', [id]);
    await q('DELETE FROM conversions WHERE id = $1', [id]);
  }
  await q('DELETE FROM leads WHERE id = $1', [leadId]);
  await q('DELETE FROM users WHERE id = $1', [userId]);
  await q('DELETE FROM projects WHERE id = $1', [PROYECTO]);
  await pool.end();
});

describe('GET /api/conversions?cobradoDeMas=true', () => {
  it('solo devuelve ventas con más cobrado que su importe total', async () => {
    const deMasId = await crearVenta({ total: 500, pagado: 650 });
    const normalId = await crearVenta({ total: 500, pagado: 500 });

    const res = await request.get('/api/conversions')
      .query({ cobradoDeMas: 'true', leadId })
      .set(auth());

    expect(res.status).toBe(200);
    const ids = res.body.data.map((c) => c.id);
    expect(ids).toContain(deMasId);
    expect(ids).not.toContain(normalId);
  });
});

describe('GET /api/conversions/filas?cobradoDeMas=true', () => {
  it('solo devuelve la fila de la venta cobrada de más, no sus facturas', async () => {
    const deMasId = await crearVenta({ total: 500, pagado: 650 });
    const normalId = await crearVenta({ total: 500, pagado: 500 });
    const hoy = new Date().toISOString().slice(0, 10);

    const res = await request.get('/api/conversions/filas')
      .query({ cobradoDeMas: 'true', from: '2026-01-01', to: hoy })
      .set(auth());

    expect(res.status).toBe(200);
    const filas = res.body.data.filter((f) => f.venta_id === deMasId || f.venta_id === normalId);
    expect(filas.some((f) => f.venta_id === deMasId && f.tipo === 'venta')).toBe(true);
    expect(filas.some((f) => f.venta_id === normalId)).toBe(false);
  });
});

describe('PATCH /api/conversions/payments/:paymentId/mover/:destinoId', () => {
  it('mueve el cobro que sobra a otra venta con sitio', async () => {
    // El cobro normal (500) y, aparte, el que sobra (150): solo este último se mueve.
    const origenId = await crearVenta({ total: 500, pagado: 500 });
    await q(
      `INSERT INTO conversion_payments (conversion_id, importe, fecha, metodo) VALUES ($1, 150, CURRENT_DATE, 'transferencia')`,
      [origenId]
    );
    await q(
      `UPDATE conversions SET importe_pagado = (SELECT COALESCE(SUM(importe), 0) FROM conversion_payments WHERE conversion_id = $1) WHERE id = $1`,
      [origenId]
    );
    const destinoId = await crearVenta({ total: 300, pagado: 0 });

    const [pago] = await q(
      `SELECT id FROM conversion_payments WHERE conversion_id = $1 AND importe = 150`,
      [origenId]
    );

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoId}`).set(auth());

    expect(res.status).toBe(200);

    const [origen, destino] = await Promise.all([
      request.get(`/api/conversions/${origenId}`).set(auth()),
      request.get(`/api/conversions/${destinoId}`).set(auth()),
    ]);
    expect(Number(origen.body.data.importe_pagado)).toBe(500);
    expect(Number(destino.body.data.importe_pagado)).toBe(150);
  });

  it('no mueve el cobro si la venta destino no tiene sitio (OVERPAY)', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const destinoId = await crearVenta({ total: 100, pagado: 100 });

    const [pago] = await q(
      `SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`,
      [origenId]
    );

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoId}`).set(auth());

    expect(res.status).toBe(400);
    expect(res.body.error?.code || res.body.code).toBe('OVERPAY');
  });

  it('responde 404 si el cobro no existe', async () => {
    const destinoId = await crearVenta({ total: 300, pagado: 0 });
    const res = await request.patch(`/api/conversions/payments/999999999/mover/${destinoId}`).set(auth());
    expect(res.status).toBe(404);
  });
});
