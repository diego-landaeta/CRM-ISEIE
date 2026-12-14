import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

const { default: pool } = await import('../src/shared/config/db.js');
const { default: modulo } = await import('../src/modules/invoices/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `IG1023${Date.now().toString(36)}`;
const ANO = new Date().getFullYear();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [], leads: [], conversions: [] };
let P; let ADMIN; let numeroContador = 0;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

async function venta({ ivaExento = false, ivaPct = 21, ivaIncluido = false } = {}) {
  const lead = await one(
    `INSERT INTO leads (nombre, email, project_id) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} alumna`, `${MARCA.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@test.com`, P]);
  ids.leads.push(lead.id);
  const conv = await one(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado,
                              iva_exento, iva_pct, iva_incluido, fecha_conversion)
     VALUES ($1, $2, 'Máster', 1000, 0, $3, $4, $5, CURRENT_DATE) RETURNING id`,
    [lead.id, P, ivaExento, ivaPct, ivaIncluido]);
  ids.conversions.push(conv.id);
  return conv.id;
}

async function factura(conversionId, { ivaPct = 0, ivaIncluido = false, baseImponible = 100, total = 100, estado = 'emitida', sentAt = null, anuladaAt = null, paymentId = null } = {}) {
  numeroContador += 1;
  const r = await one(
    `INSERT INTO invoices (project_id, conversion_id, ano, numero, codigo, tipo, estado,
                           cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                           items, base_imponible, iva_pct, iva_incluido, iva_importe, total, sent_at, anulada_at, motivo_anulacion, payment_id)
     VALUES ($1, $2, $3, $4, $5, 'normal', $6, $7, 'X1234567L', '—', '—', '—', '—', '[]'::jsonb, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     RETURNING id`,
    [P, conversionId, ANO, numeroContador, `${MARCA}-${Math.random().toString(36).slice(2, 8)}`, estado,
     `${MARCA} Cliente`, baseImponible, ivaPct, ivaIncluido, total - baseImponible, total, sentAt, anuladaAt,
     anuladaAt ? 'Motivo de prueba' : null, paymentId]);
  return r.id;
}

beforeAll(async () => {
  const emisor = await one(
    `INSERT INTO invoice_issuers (razon_social, nif, serie, activo) VALUES ($1, 'B12345674', 'IG', true) RETURNING id`,
    [`${MARCA} S.L.`]);
  ids.emisor = emisor.id;
  P = (await one(
    `INSERT INTO projects (nombre, slug, webhook_api_key, factura_serie_default, sociedad_emisora_id) VALUES ($1, $2, $3, 'IG', $4) RETURNING id`,
    [`${MARCA} campus`, `${MARCA.toLowerCase()}-a`, `${MARCA}-k`, emisor.id])).id;
  ids.projects.push(P);
  ADMIN = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'admin') RETURNING id, role`,
    [`${MARCA} admin`, `admin@${MARCA.toLowerCase()}.test`]);
  ids.users.push(ADMIN.id);
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [ADMIN.id, P]);
}, 60000);

afterAll(async () => {
  for (const [sql, v] of [
    [`DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])`, ids.users],
    [`DELETE FROM conversion_payments WHERE conversion_id = ANY($1::int[])`, ids.conversions],
    [`DELETE FROM invoices WHERE conversion_id = ANY($1::int[])`, ids.conversions],
    [`DELETE FROM conversions WHERE id = ANY($1::int[])`, ids.conversions],
    [`DELETE FROM leads WHERE id = ANY($1::int[])`, ids.leads],
    [`DELETE FROM user_projects WHERE user_id = ANY($1::int[])`, ids.users],
    [`DELETE FROM users WHERE id = ANY($1::int[])`, ids.users],
    [`DELETE FROM invoice_sequences WHERE project_id = ANY($1::int[])`, ids.projects],
    [`DELETE FROM projects WHERE id = ANY($1::int[])`, ids.projects],
  ]) {
    await q(sql, [v]);
  }
  if (ids.emisor) await q('DELETE FROM invoice_issuers WHERE id = $1', [ids.emisor]);
});


describe('CRM-ISEIE#1023 · detección (by-conversion trae los campos de IVA)', () => {
  it('devuelve iva_pct, iva_incluido, base_imponible y sent_at de cada factura', async () => {
    const convId = await venta();
    await factura(convId, { ivaPct: 0, baseImponible: 100, total: 100 });
    await factura(convId, { ivaPct: 21, ivaIncluido: true, baseImponible: 82.64, total: 100 });
    const r = await request.get(`/api/invoices/by-conversion/${convId}?todas=1`).set(como(ADMIN));
    expect(r.status).toBe(200);
    expect(r.body.data).toHaveLength(2);
    for (const f of r.body.data) {
      expect(f).toHaveProperty('iva_pct');
      expect(f).toHaveProperty('iva_incluido');
      expect(f).toHaveProperty('base_imponible');
      expect(f).toHaveProperty('sent_at');
    }
  });
});

describe('CRM-ISEIE#1023 · POST /by-conversion/:id/igualar-iva', () => {
  it('iguala las facturas sin enviar; deja intacta la ya enviada; ignora la anulada', async () => {
    const convId = await venta({ ivaExento: false, ivaPct: 21, ivaIncluido: false });
    const exenta = await factura(convId, { ivaPct: 0, baseImponible: 100, total: 100 });
    const enviada = await factura(convId, { ivaPct: 0, baseImponible: 50, total: 50, sentAt: new Date().toISOString() });
    const anulada = await factura(convId, { ivaPct: 0, baseImponible: 30, total: 30, anuladaAt: new Date().toISOString() });

    const r = await request.post(`/api/invoices/by-conversion/${convId}/igualar-iva`).set(como(ADMIN))
      .send({ ivaPct: 21, ivaIncluido: false });
    expect(r.status).toBe(200);
    expect(r.body.data.actualizadas.map((f) => f.id)).toEqual([exenta]);
    expect(r.body.data.noActualizables.map((f) => f.id)).toEqual([enviada]);

    const filaExenta = await one('SELECT * FROM invoices WHERE id = $1', [exenta]);
    expect(Number(filaExenta.iva_pct)).toBe(21);
    expect(Number(filaExenta.base_imponible)).toBeCloseTo(100, 2);
    expect(Number(filaExenta.iva_importe)).toBeCloseTo(21, 2);
    expect(Number(filaExenta.total)).toBeCloseTo(121, 2);

    const filaEnviada = await one('SELECT * FROM invoices WHERE id = $1', [enviada]);
    expect(Number(filaEnviada.iva_pct)).toBe(0);

    const filaAnulada = await one('SELECT * FROM invoices WHERE id = $1', [anulada]);
    expect(Number(filaAnulada.iva_pct)).toBe(0);

    const log = await one(
      `SELECT * FROM user_activity_log WHERE user_id = $1 AND action = 'factura.igualar_iva' ORDER BY id DESC LIMIT 1`,
      [ADMIN.id]);
    expect(log).toBeTruthy();
    expect(log.details.conversion_id).toBe(convId);
    expect(log.details.facturas_actualizadas).toHaveLength(1);
    expect(log.details.facturas_no_actualizables).toHaveLength(1);
  });

  it('body inválido (sin ivaPct) → 400', async () => {
    const convId = await venta();
    const r = await request.post(`/api/invoices/by-conversion/${convId}/igualar-iva`).set(como(ADMIN))
      .send({ ivaIncluido: false });
    expect(r.status).toBe(400);
  });

  it('con un cobro enlazado: el total no se mueve, se recalcula la base con IVA incluido', async () => {
    const convId = await venta({ ivaExento: false, ivaPct: 21, ivaIncluido: false });
    const pago = await one(
      `INSERT INTO conversion_payments (conversion_id, importe, fecha) VALUES ($1, 100, CURRENT_DATE) RETURNING id`,
      [convId]);
    const conCobro = await factura(convId, { ivaPct: 0, baseImponible: 100, total: 100, paymentId: pago.id });

    const r = await request.post(`/api/invoices/by-conversion/${convId}/igualar-iva`).set(como(ADMIN))
      .send({ ivaPct: 21, ivaIncluido: false });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.actualizadas.map((f) => f.id)).toContain(conCobro);

    const fila = await one('SELECT * FROM invoices WHERE id = $1', [conCobro]);
    expect(Number(fila.total)).toBeCloseTo(100, 2);
    expect(fila.iva_incluido).toBe(true);
    expect(Number(fila.base_imponible)).toBeCloseTo(100 / 1.21, 2);
    expect(Number(fila.iva_importe)).toBeCloseTo(100 - 100 / 1.21, 2);
  });

  it('sin cobro: sigue dejando la base fija y recalculando el total (sin regresión)', async () => {
    const convId = await venta({ ivaExento: false, ivaPct: 21, ivaIncluido: false });
    const sinCobro = await factura(convId, { ivaPct: 0, baseImponible: 100, total: 100 });

    const r = await request.post(`/api/invoices/by-conversion/${convId}/igualar-iva`).set(como(ADMIN))
      .send({ ivaPct: 21, ivaIncluido: false });
    expect(r.status, JSON.stringify(r.body)).toBe(200);

    const fila = await one('SELECT * FROM invoices WHERE id = $1', [sinCobro]);
    expect(Number(fila.base_imponible)).toBeCloseTo(100, 2);
    expect(fila.iva_incluido).toBe(false);
    expect(Number(fila.total)).toBeCloseTo(121, 2);
  });
});