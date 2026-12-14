import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#1063 (gemela de CRM#1452) · Cargos de Stripe que no se asociaban (Diego, 07/12/2026).
 *
 * El 08/12 había 29 cargos cobrados desde el 01/11 sin asociar en el 360 (ISEIE, igual). Diez
 * tenían su cobro apuntado a mano por la gestora EL MISMO DÍA y por EL MISMO
 * IMPORTE, pero la tarjeta estaba a nombre de otra persona o sin correo, y
 * Conciliación no los proponía. Hubo que enlazarlos uno a uno.
 *
 *   1. Conciliación propone ese cobro «por el importe y el día», nunca como
 *      seguro (no entra en «Enlazar todos los seguros») y sin quitar el seguro a
 *      la pareja buena de otro cargo.
 *   2. Fusionar fichas mueve también sus cargos de Stripe y PayPal, sus links de
 *      pago y sus facturas a la ficha que queda.
 *
 *   DATABASE_URL=... npx vitest run tests/cargosSinAsociar1063.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: modulo } = await import('../src/modules/stripe-payments/index.js');
const leadModel = await import('../src/modules/leads/lead.model.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `C1063${Date.now().toString(36)}`;
const marca = MARCA.toLowerCase();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [], leads: [] };
let MIO; let ADMIN;
const c = {};
const cp = {};
const v = {};

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const lista = () => request.get(`/api/stripe-payments/conciliacion?projectId=${MIO}&mes=2026-11`).set(como(ADMIN));
const fila = (body, id) => body.data.cargos.find((x) => x.id === id);

async function alumno(nombre, email) {
  const l = await one(`INSERT INTO leads (project_id, nombre, email, status) VALUES ($1, $2, $3, 'convertido') RETURNING id`, [MIO, nombre, email]);
  ids.leads.push(l.id);
  return l.id;
}
const venta = (leadId, total) => one(
  `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion)
   VALUES ($1, $2, $3, $4, 0, '2026-11-01') RETURNING id`, [leadId, MIO, `${MARCA} Curso`, total]);
const cobro = (conversionId, importe, fecha) => one(
  `INSERT INTO conversion_payments (conversion_id, importe, fecha, metodo) VALUES ($1, $2, $3, 'tarjeta') RETURNING id`,
  [conversionId, importe, fecha]);
const nuevoCargo = (nombre, importe, fecha, { email = null, cliente = null, leadId = null } = {}) => one(
  `INSERT INTO stripe_payments (project_id, stripe_id, type, status, amount, currency, customer_email, customer_name, stripe_created_at, lead_id)
   VALUES ($1, $2, 'charge', 'succeeded', $3, 'EUR', $4, $5, ($6::date + interval '12 hours'), $7) RETURNING id`,
  [MIO, `ch_${MARCA}_${nombre}`, importe, email, cliente, fecha, leadId]).then((r) => r.id);

beforeAll(async () => {
  MIO = (await one(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} campus`, `${marca}-campus`, `${MARCA}-k`])).id;
  ids.projects.push(MIO);
  ADMIN = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'admin') RETURNING id, role`,
    [`${MARCA} admin`, `admin@${marca}.test`]);
  ids.users.push(ADMIN.id);
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [ADMIN.id, MIO]);

  // A: la tarjeta es de la madre y no trae correo; la gestora apuntó el cobro ese día.
  v.hija = await venta(await alumno('Lucía Prado', `lucia@${marca}.test`), 760);
  cp.hija = await cobro(v.hija.id, 380, '2026-11-23');
  c.madre = await nuevoCargo('madre', 380, '2026-11-23', { cliente: 'Carmen Soto' });

  // B: mismo importe pero al día siguiente, otro nombre: NO se propone.
  v.dia = await venta(await alumno('Pablo Ríos', `pablo@${marca}.test`), 300);
  cp.dia = await cobro(v.dia.id, 136.87, '2026-11-10');
  c.otroDia = await nuevoCargo('otrodia', 136.87, '2026-11-11', { cliente: 'Empresa Equis SL' });

  // C: el mismo día, 40 céntimos de diferencia, otro nombre: NO se propone.
  v.centimos = await venta(await alumno('Irene Vidal', `irene@${marca}.test`), 400);
  cp.centimos = await cobro(v.centimos.id, 200, '2026-11-12');
  c.centimos = await nuevoCargo('centimos', 200.4, '2026-11-12', { cliente: 'Jorge Blanco' });

  // D: la pareja buena por correo, y un desconocido que pagó lo mismo ese día.
  // La buena sigue siendo SEGURA; el desconocido ve el cobro, pero no seguro.
  v.marta = await venta(await alumno('Marta Gil', `marta@${marca}.test`), 500);
  cp.marta = await cobro(v.marta.id, 250, '2026-11-15');
  c.marta = await nuevoCargo('marta', 250, '2026-11-15', { email: `marta@${marca}.test`, cliente: 'Marta Gil' });
  c.extrano = await nuevoCargo('extrano', 250, '2026-11-15', { cliente: 'Nombre Distinto' });
}, 60000);

afterAll(async () => {
  const ventas = 'SELECT id FROM conversions WHERE project_id = ANY($1::int[])';
  const fichas = 'SELECT id FROM leads WHERE project_id = ANY($1::int[])';
  for (const sql of [
    'DELETE FROM stripe_payments WHERE project_id = ANY($1::int[])',
    'DELETE FROM paypal_payments WHERE project_id = ANY($1::int[])',
    'DELETE FROM payment_links WHERE project_id = ANY($1::int[])',
    `DELETE FROM conversion_installments WHERE conversion_id IN (${ventas})`,
    `DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`,
    'DELETE FROM conversions WHERE project_id = ANY($1::int[])',
    `DELETE FROM lead_audit_log WHERE lead_id IN (${fichas})`,
    `DELETE FROM lead_interactions WHERE lead_id IN (${fichas})`,
    `DELETE FROM lead_status_history WHERE lead_id IN (${fichas})`,
    'DELETE FROM leads WHERE project_id = ANY($1::int[])',
  ]) {
    try { await q(sql, [ids.projects]); } catch { /* sigue limpiando */ }
  }
  try { await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]); } catch { /* */ }
  try { await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]); } catch { /* */ }
  try { await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]); } catch { /* */ }
  await pool.end();
}, 60000);

describe('#1452 · Conciliación propone el cobro del mismo importe y el mismo día', () => {
  it('otro nombre en la tarjeta y sin correo: sale el cobro de la gestora, «por el importe», no seguro', async () => {
    const r = await lista();
    expect(r.status).toBe(200);
    const m = fila(r.body, c.madre);
    expect(m.cobros.map((x) => x.id)).toEqual([cp.hija.id]);
    expect(m.cobros[0]).toMatchObject({ conversion_id: v.hija.id, por: 'importe', importe: 380, fecha: '2026-11-23' });
    expect(m).toMatchObject({ seguro: false, sugerencia: 'enlazar' });
  });

  it('otro día u otros céntimos, con otro nombre: no se propone nada', async () => {
    const body = (await lista()).body;
    expect(fila(body, c.otroDia).cobros).toEqual([]);
    expect(fila(body, c.centimos).cobros).toEqual([]);
  });

  it('el desconocido del mismo importe no le quita el «seguro» a la pareja por correo', async () => {
    const body = (await lista()).body;
    const buena = fila(body, c.marta);
    expect(buena.cobros.map((x) => [x.id, x.por])).toEqual([[cp.marta.id, 'correo']]);
    expect(buena.seguro).toBe(true);
    const otro = fila(body, c.extrano);
    expect(otro.cobros.map((x) => [x.id, x.por])).toEqual([[cp.marta.id, 'importe']]);
    expect(otro.seguro).toBe(false);
  });

  it('«Enlazar todos los seguros» enlaza la pareja por correo y deja los «por el importe» para una persona', async () => {
    const r = await request.post('/api/stripe-payments/conciliacion/enlazar-seguros')
      .set(como(ADMIN)).send({ projectId: MIO, mes: '2026-11' });
    expect(r.status).toBe(200);
    const enlazado = async (id) => (await one('SELECT conversion_payment_id FROM stripe_payments WHERE id = $1', [id])).conversion_payment_id;
    expect(await enlazado(c.marta)).toBe(cp.marta.id);
    expect(await enlazado(c.madre)).toBeNull();
    expect(await enlazado(c.extrano)).toBeNull();
  });

  it('una persona lo enlaza desde la lista: el cargo queda en ese cobro, sin crear otro', async () => {
    const antes = Number((await one('SELECT count(*) n FROM conversion_payments WHERE conversion_id = $1', [v.hija.id])).n);
    const r = await request.post(`/api/stripe-payments/${c.madre}/link`).set(como(ADMIN))
      .send({ conversionPaymentId: cp.hija.id });
    expect([200, 201]).toContain(r.status);
    expect((await one('SELECT conversion_payment_id FROM stripe_payments WHERE id = $1', [c.madre])).conversion_payment_id).toBe(cp.hija.id);
    expect(Number((await one('SELECT count(*) n FROM conversion_payments WHERE conversion_id = $1', [v.hija.id])).n)).toBe(antes);
  });
});

describe('#1452 · Fusionar fichas lleva el dinero a la que queda', () => {
  it('los cargos de Stripe y PayPal y los links de pago de la ficha borrada pasan a la que queda', async () => {
    const queda = await alumno('Elena Santos', `elena@${marca}.test`);
    const sale = await alumno('Elena Santos Ruiz', `elena.otra@${marca}.test`);
    const cargo = await nuevoCargo('fusion', 187.5, '2026-11-30', { leadId: sale, cliente: 'Elena Santos Ruiz' });
    const paypal = (await one(
      `INSERT INTO paypal_payments (project_id, paypal_id, status, amount, paypal_created_at, lead_id)
       VALUES ($1, $2, 'COMPLETED', 90, NOW(), $3) RETURNING id`, [MIO, `PP-${MARCA}`, sale])).id;
    const link = (await one(
      'INSERT INTO payment_links (project_id, importe, lead_id) VALUES ($1, 187.5, $2) RETURNING id', [MIO, sale])).id;

    const r = await leadModel.mergeLeads({ winnerId: queda, loserIds: [sale], comment: 'prueba #1452', userId: ADMIN.id });
    expect(r.moved).toMatchObject({ stripe_payments: 1, paypal_payments: 1, payment_links: 1 });

    expect((await one('SELECT lead_id FROM stripe_payments WHERE id = $1', [cargo])).lead_id).toBe(queda);
    expect((await one('SELECT lead_id FROM paypal_payments WHERE id = $1', [paypal])).lead_id).toBe(queda);
    expect((await one('SELECT lead_id FROM payment_links WHERE id = $1', [link])).lead_id).toBe(queda);
    expect((await one('SELECT deleted_at FROM leads WHERE id = $1', [sale])).deleted_at).not.toBeNull();
  });
});
