import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#950 (gemela CRM#1336) · Ticket de Soporte #15 (01/12): el 01/12 se
 * emitieron desde la cola las facturas 1059 a 1063 de cobros del 30/11. La
 * cola pone la fecha del día, así que el cobro contaba en noviembre y la
 * factura en diciembre. Aquí la prueba de «Emitir con la fecha del cobro»:
 * sale con la fecha del cobro si no deja la factura por detrás de la última
 * de la serie (mismo margen que «Cambiar fechas», margenDeFecha, CRM#1318);
 * si no cabe, cae a hoy, como siempre.
 *
 * Contra la base local:
 *   npm run db:preparar -- --datos
 *   npx vitest run tests/fechaDelCobroEnCola950.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { default: modulo } = await import('../src/modules/invoices/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `FC${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [], issuers: [], leads: [], conversions: [] };
let SUPER;
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const dia = async (n) => (await one(`SELECT (CURRENT_DATE + $1::int)::text AS d`, [n])).d;

let campus = 0;
async function nuevoCampus() {
  campus += 1;
  const serie = `C${Date.now().toString(36).slice(-6)}${campus}`;
  const e = await one(`INSERT INTO invoice_issuers (razon_social, nif, serie) VALUES ($1, 'B00000000', $2) RETURNING id`,
    [`${MARCA} Emisora ${campus}`, serie]);
  ids.issuers.push(e.id);
  const p = (await one(`INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [`${MARCA} campus ${campus}`, `${MARCA.toLowerCase()}-${campus}`, `${MARCA}-k${campus}`, e.id])).id;
  ids.projects.push(p);
  return p;
}

async function venta(P, nombre, { total = 900, cobros = [] } = {}) {
  const l = await one(`INSERT INTO leads (project_id, nombre) VALUES ($1, $2) RETURNING id`, [P, `${MARCA} ${nombre}`]);
  ids.leads.push(l.id);
  const cobrado = cobros.reduce((a, c) => a + c.importe, 0);
  const v = (await one(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion)
                         VALUES ($1, $2, 'Curso', $3, $4, CURRENT_DATE) RETURNING id`, [l.id, P, total, cobrado])).id;
  ids.conversions.push(v);
  const cps = [];
  for (const c of cobros) {
    cps.push((await one(`INSERT INTO conversion_payments (conversion_id, importe, fecha, metodo)
                          VALUES ($1, $2, $3, 'tarjeta') RETURNING id`, [v, c.importe, c.fecha])).id);
  }
  return { lead: l.id, venta: v, cobros: cps };
}

const generar = (P, paymentId, extra = {}) => request.post('/api/invoices/cola/generar').set(como(SUPER))
  .send({ projectId: P, paymentId, ...extra });

beforeAll(async () => {
  SUPER = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'superadmin') RETURNING id, role`,
    [`${MARCA} super`, `super@${MARCA.toLowerCase()}.test`]);
  ids.users.push(SUPER.id);
}, 60000);

afterAll(async () => {
  const quita = (sql, p) => q(sql, p).catch(() => {});
  await quita('DELETE FROM factura_datos_fiscales WHERE conversion_id = ANY($1::int[])', [ids.conversions]);
  await quita('DELETE FROM invoices WHERE project_id = ANY($1::int[])', [ids.projects]);
  await quita('DELETE FROM invoice_sequences WHERE project_id = ANY($1::int[])', [ids.projects]);
  await quita('DELETE FROM conversion_payments WHERE conversion_id = ANY($1::int[])', [ids.conversions]);
  await quita('DELETE FROM conversions WHERE id = ANY($1::int[])', [ids.conversions]);
  await quita('DELETE FROM lead_interactions WHERE lead_id = ANY($1::int[])', [ids.leads]);
  await quita('DELETE FROM leads WHERE id = ANY($1::int[])', [ids.leads]);
  await quita('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await quita('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await quita('DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', [ids.issuers]);
  await pool.end();
}, 60000);

describe('1 · sin pedirlo, sale con la fecha de hoy (como siempre)', () => {
  it('cobro de ayer, sin emitir_con_fecha_del_cobro: la factura sale con fecha de hoy', async () => {
    const P = await nuevoCampus();
    const V = await venta(P, 'Sin flag', { total: 200, cobros: [{ importe: 200, fecha: await dia(-1) }] });
    const r = await generar(P, V.cobros[0]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.fecha_emision).toBe(await dia(0));
  });
});

describe('2 · pidiéndolo, sale con la fecha del cobro si la serie lo permite', () => {
  it('cobro de ayer, sin facturas previas en la serie: sale con la fecha del cobro', async () => {
    const P = await nuevoCampus();
    const V = await venta(P, 'Con flag', { total: 200, cobros: [{ importe: 200, fecha: await dia(-1) }] });
    const r = await generar(P, V.cobros[0], { emitir_con_fecha_del_cobro: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.fecha_emision).toBe(await dia(-1));
  });
});

describe('3 · si no cabe en el orden de la serie, cae a hoy sin romperlo', () => {
  it('ya hay una factura de hoy en la serie: el cobro de ayer no puede "adelantarla", sale con hoy', async () => {
    const P = await nuevoCampus();
    // Fija el arranque de la sociedad bien atrás (regla ajena a esta tarea,
    // CRM-ISEIE#950 no la toca: evita que choque con el "ayer" de más abajo).
    const Z = await venta(P, 'Arranque', { total: 50, cobros: [{ importe: 50, fecha: await dia(-3) }] });
    const rz = await generar(P, Z.cobros[0], { emitir_con_fecha_del_cobro: true });
    expect(rz.status, JSON.stringify(rz.body)).toBe(200);
    expect(rz.body.data.fecha_emision).toBe(await dia(-3));

    // Luego, un cobro de hoy que se emite normal: deja la serie con fecha de hoy.
    const A = await venta(P, 'Primero', { total: 100, cobros: [{ importe: 100, fecha: await dia(0) }] });
    const ra = await generar(P, A.cobros[0]);
    expect(ra.status, JSON.stringify(ra.body)).toBe(200);
    expect(ra.body.data.fecha_emision).toBe(await dia(0));

    // Ahora, un cobro de AYER que pide su propia fecha: no puede ir por detrás
    // de la factura que ya existe con fecha de hoy. Cae a hoy, no rompe el 409.
    const B = await venta(P, 'Segundo', { total: 150, cobros: [{ importe: 150, fecha: await dia(-1) }] });
    const rb = await generar(P, B.cobros[0], { emitir_con_fecha_del_cobro: true });
    expect(rb.status, JSON.stringify(rb.body)).toBe(200);
    expect(rb.body.data.fecha_emision).toBe(await dia(0));
  });
});

describe('4 · la cola dice si se puede, y por qué no', () => {
  it('sin facturas previas: puede. Con una factura ya emitida con fecha posterior: no puede, y dice cuál', async () => {
    const P = await nuevoCampus();
    const V = await venta(P, 'Primero', { total: 80, cobros: [{ importe: 80, fecha: await dia(-1) }] });

    let e = await request.get(`/api/invoices/facturacion-al-dia?projectId=${P}`).set(como(SUPER));
    let fila = e.body.data.cola.find((c) => c.payment_id === V.cobros[0]);
    expect(fila.margen_fecha_cobro).toMatchObject({ puede: true, ultima: null });

    // Se emite V tal cual (es el primero, no choca con nada): sale con la
    // fecha de hoy y deja la serie con esa fecha.
    const rv = await generar(P, V.cobros[0]);
    expect(rv.status, JSON.stringify(rv.body)).toBe(200);
    expect(rv.body.data.fecha_emision).toBe(await dia(0));

    // Un cobro nuevo, de ayer: su propia fecha ya no cabe por detrás de esa
    // factura (no se emite, solo se mira la cola).
    const W = await venta(P, 'Segundo', { total: 60, cobros: [{ importe: 60, fecha: await dia(-1) }] });
    e = await request.get(`/api/invoices/facturacion-al-dia?projectId=${P}`).set(como(SUPER));
    fila = e.body.data.cola.find((c) => c.payment_id === W.cobros[0]);
    expect(fila.margen_fecha_cobro.puede).toBe(false);
    expect(fila.margen_fecha_cobro.ultima.codigo).toBe(rv.body.data.codigo);
  });
});