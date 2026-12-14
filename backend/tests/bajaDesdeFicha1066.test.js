import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#1066 / CRM-ISEIE#1066 (Diego, 07/12/2026): dar de baja al alumno desde su
 * ficha, con el panel de disputa y «No pagará más». Con la base de verdad.
 *
 * Lo que se defiende:
 *   · la baja enseña las disputas ABIERTAS de los cargos de la venta (no las cerradas
 *     ni las de otra venta);
 *   · «No pagará más» (`dejar_de_cobrar`) cancela la suscripción de Stripe y lo deja
 *     escrito en el historial y en la ficha del cliente;
 *   · si Stripe falla, la baja se guarda igual y se dice qué hacer a mano;
 *   · sin la casilla no se toca Stripe;
 *   · `cancelarPorBaja` borra la suscripción en Stripe y la marca cerrada; si ya
 *     estaba cancelada allí, no la vuelve a borrar.
 */

const cancelar = vi.fn();
vi.mock('../src/modules/stripe-payments/suscripciones.service.js', async (original) => ({
  ...(await original()),
  cancelarPorBaja: (...a) => cancelar(...a),
}));

const { default: pool } = await import('../src/shared/config/db.js');
const { default: ventas } = await import('../src/modules/conversions/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const app = express();
app.use(express.json());
app.use(ventas.prefix, ventas.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `B1455${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = { users: [], projects: [] };
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

let CAMPUS; let ADMIN;

async function venta(clave, { sub = null } = {}) {
  const [l] = await q('INSERT INTO leads (project_id, nombre, email) VALUES ($1, $2, $3) RETURNING id',
    [CAMPUS, `${MARCA} Alumno ${clave}`, `${clave.toLowerCase()}@${MARCA.toLowerCase()}.test`]);
  const [c] = await q(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion,
                              stripe_subscription_id, suscripcion_estado)
     VALUES ($1, $2, 'Curso de prueba', 300, 100, CURRENT_DATE - 10, $3, $4) RETURNING id`,
    [l.id, CAMPUS, sub, sub ? 'activa' : null]);
  return { venta: c.id, lead: l.id };
}

async function cargo(conversionId, { disputa = null, estado = null, vence = null } = {}) {
  await q(
    `INSERT INTO stripe_payments (project_id, stripe_id, type, status, amount, currency, stripe_created_at, conversion_id,
                                  disputed, dispute_status, dispute_reason, dispute_amount, dispute_evidence_due_by, dispute_id)
     VALUES ($1, $2, 'charge', 'succeeded', 100, 'eur', NOW() - INTERVAL '5 days', $3, $4, $5, $6, $7, $8, $9)`,
    [CAMPUS, `ch_${MARCA}_${Math.random().toString(36).slice(2, 8)}`, conversionId, Boolean(disputa), estado,
      disputa ? 'fraudulent' : null, disputa ? 100 : null, vence, disputa]);
}

beforeAll(async () => {
  const [p] = await q('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
    [`${MARCA} campus`, `${MARCA.toLowerCase()}-campus`, `${MARCA}-key`]);
  CAMPUS = p.id;
  ids.projects.push(CAMPUS);
  const [u] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'admin') RETURNING id, role`,
    [`${MARCA} ADMIN`, `admin@${MARCA.toLowerCase()}.test`]);
  ids.users.push(u.id);
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, CAMPUS]);
  ADMIN = u;
}, 60000);

afterAll(async () => {
  await q('DELETE FROM stripe_payments WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM lead_interactions WHERE lead_id IN (SELECT id FROM leads WHERE project_id = ANY($1::int[]))', [ids.projects]);
  await q('DELETE FROM conversions WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM leads WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await pool.end();
});

beforeEach(() => { cancelar.mockReset(); });

const darBaja = (id, extra = {}) => request.put(`/api/conversions/${id}/baja`).set(como(ADMIN))
  .send({ fecha: new Date().toISOString().slice(0, 10), motivo: 'impago', nota: null, ...extra });

describe('el panel de disputa (CRM-ISEIE#1066)', () => {
  it('enseña solo las disputas abiertas de la venta', async () => {
    const { venta: v } = await venta('DISPUTA');
    const { venta: otra } = await venta('OTRA');
    await cargo(v, { disputa: `dp_${MARCA}_1`, estado: 'needs_response', vence: '2026-12-20T23:59:00Z' });
    await cargo(v, { disputa: `dp_${MARCA}_2`, estado: 'won' });
    await cargo(v);
    await cargo(otra, { disputa: `dp_${MARCA}_3`, estado: 'needs_response' });

    const r = await request.get(`/api/conversions/${v}/baja`).set(como(ADMIN));
    expect(r.status).toBe(200);
    expect(r.body.data.disputas).toHaveLength(1);
    expect(r.body.data.disputas[0]).toMatchObject({
      disputa: `dp_${MARCA}_1`, estado: 'needs_response', motivo: 'fraudulent', importe: 100, moneda: 'EUR',
    });
    expect(r.body.data.disputas[0].responder_antes_de).toBeTruthy();

    const sin = await request.get(`/api/conversions/${otra}/baja`).set(como(ADMIN));
    expect(sin.body.data.disputas).toHaveLength(1);
  });

  it('una venta sin cargos disputados no trae disputas', async () => {
    const { venta: v } = await venta('LIMPIA');
    const r = await request.get(`/api/conversions/${v}/baja`).set(como(ADMIN));
    expect(r.body.data.disputas).toEqual([]);
  });
});

describe('«No pagará más» (CRM-ISEIE#1066)', () => {
  it('cancela la suscripción y lo deja en el historial y en la ficha', async () => {
    cancelar.mockResolvedValue({ resultado: 'cancelada' });
    const { venta: v, lead } = await venta('PARA', { sub: `sub_${MARCA}_1` });
    const r = await darBaja(v, { dejar_de_cobrar: true });
    expect(r.status).toBe(200);
    expect(cancelar).toHaveBeenCalledWith(v);
    expect(r.body.data.baja).toBeTruthy();
    expect(r.body.data.cobros_parados).toMatchObject({ suscripcion: 'cancelada', cobro_automatico: 'no_habia', errores: [] });
    expect(r.body.data.cobros_parados.texto).toContain('suscripción de Stripe cancelada');
    expect(r.body.data.historial[0].nota).toContain('No pagará más');
    const notas = await q(`SELECT nota FROM lead_interactions WHERE lead_id = $1 ORDER BY id`, [lead]);
    expect(notas.some((n) => n.nota.includes('suscripción de Stripe cancelada'))).toBe(true);
  });

  it('si Stripe falla, la baja se guarda igual y dice qué hacer a mano', async () => {
    cancelar.mockResolvedValue({ resultado: 'error', error: 'HTTP 500' });
    const { venta: v } = await venta('FALLA', { sub: `sub_${MARCA}_2` });
    const r = await darBaja(v, { dejar_de_cobrar: true });
    expect(r.status).toBe(200);
    expect(r.body.data.baja).toBeTruthy();
    expect(r.body.data.cobros_parados.suscripcion).toBe('error');
    expect(r.body.data.cobros_parados.texto).toContain('Cancélala a mano en Stripe');
  });

  it('sin la casilla no se toca Stripe', async () => {
    const { venta: v } = await venta('SINCASILLA', { sub: `sub_${MARCA}_3` });
    const r = await darBaja(v);
    expect(r.status).toBe(200);
    expect(cancelar).not.toHaveBeenCalled();
    expect(r.body.data.cobros_parados).toBeUndefined();
  });

  it('sin nada que parar, lo dice', async () => {
    cancelar.mockResolvedValue({ resultado: 'sin_suscripcion' });
    const { venta: v } = await venta('NADA');
    const r = await darBaja(v, { dejar_de_cobrar: true });
    expect(r.body.data.cobros_parados.texto).toBe('No pagará más: no había cobro automático ni suscripción que parar.');
  });

  it('rechaza un dejar_de_cobrar que no es sí o no', async () => {
    const { venta: v } = await venta('MAL');
    const r = await darBaja(v, { dejar_de_cobrar: 'quizá' });
    expect(r.status).toBe(400);
  });
});

describe('cancelarPorBaja (CRM-ISEIE#1066)', () => {
  it('borra la suscripción en Stripe y la marca cerrada', async () => {
    const { cancelarPorBaja } = await vi.importActual('../src/modules/stripe-payments/suscripciones.service.js');
    const { venta: v } = await venta('REAL', { sub: `sub_${MARCA}_4` });
    const llamadas = [];
    const llamar = async (_k, metodo, ruta) => { llamadas.push(`${metodo} ${ruta}`); return { status: 'active' }; };
    const r = await cancelarPorBaja(v, { clave: async () => 'sk_test_x', llamar });
    expect(r.resultado).toBe('cancelada');
    expect(llamadas).toEqual([`GET /v1/subscriptions/sub_${MARCA}_4`, `DELETE /v1/subscriptions/sub_${MARCA}_4`]);
    const [c] = await q('SELECT suscripcion_estado, suscripcion_cerrada_at FROM conversions WHERE id = $1', [v]);
    expect(c.suscripcion_estado).toBe('cancelada');
    expect(c.suscripcion_cerrada_at).toBeTruthy();
    // Ya cerrada en el CRM: no vuelve a llamar.
    const otra = await cancelarPorBaja(v, { clave: async () => 'sk_test_x', llamar });
    expect(otra.resultado).toBe('ya_cerrada');
    expect(llamadas).toHaveLength(2);
  });

  it('si en Stripe ya estaba cancelada, no la borra otra vez', async () => {
    const { cancelarPorBaja } = await vi.importActual('../src/modules/stripe-payments/suscripciones.service.js');
    const { venta: v } = await venta('YACANCELADA', { sub: `sub_${MARCA}_5` });
    const llamadas = [];
    const llamar = async (_k, metodo, ruta) => { llamadas.push(`${metodo} ${ruta}`); return { status: 'canceled' }; };
    const r = await cancelarPorBaja(v, { clave: async () => 'sk_test_x', llamar });
    expect(r.resultado).toBe('cancelada');
    expect(llamadas).toEqual([`GET /v1/subscriptions/sub_${MARCA}_5`]);
  });

  it('sin clave de Stripe no lanza: devuelve el error', async () => {
    const { cancelarPorBaja } = await vi.importActual('../src/modules/stripe-payments/suscripciones.service.js');
    const { venta: v } = await venta('SINCLAVE', { sub: `sub_${MARCA}_6` });
    const r = await cancelarPorBaja(v, { clave: async () => null, llamar: async () => ({}) });
    expect(r).toMatchObject({ resultado: 'error' });
  });

  it('una venta sin suscripción no llama a Stripe', async () => {
    const { cancelarPorBaja } = await vi.importActual('../src/modules/stripe-payments/suscripciones.service.js');
    const { venta: v } = await venta('SINSUB');
    const llamar = vi.fn();
    expect((await cancelarPorBaja(v, { clave: async () => 'sk', llamar })).resultado).toBe('sin_suscripcion');
    expect(llamar).not.toHaveBeenCalled();
  });
});
