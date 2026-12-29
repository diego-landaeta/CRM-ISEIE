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

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoId}`)
      .set(auth()).send({ comentario: 'QA: mover el sobrante a otra venta con sitio' });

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

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoId}`)
      .set(auth()).send({ comentario: 'QA: intento sin sitio en destino' });

    expect(res.status).toBe(400);
    expect(res.body.error?.code || res.body.code).toBe('OVERPAY');
  });

  it('responde 404 si el cobro no existe', async () => {
    const destinoId = await crearVenta({ total: 300, pagado: 0 });
    const res = await request.patch(`/api/conversions/payments/999999999/mover/${destinoId}`).set(auth());
    expect(res.status).toBe(404);
  });
});

// Revisión de molinangel (14/12 y 28/12) y de Diego (14/12): mismo campus,
// mover también el cargo de Stripe, comisión de tutor, comentario obligatorio
// y rastro del movimiento.
describe('PATCH .../mover — reglas de dinero (revisión de Diego 14/12 y molinangel 28/12)', () => {
  it('exige el comentario', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const destinoId = await crearVenta({ total: 300, pagado: 0 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoId}`).set(auth()).send({});

    expect(res.status).toBe(400);
    expect(res.body.error?.code || res.body.code).toBe('VALIDATION_ERROR');
  });

  it('no mueve un cobro con una proforma numerada (serie fiscal, revisión de Diego 28/11)', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const destinoId = await crearVenta({ total: 300, pagado: 0 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);
    await q(
      `INSERT INTO invoices (project_id, conversion_id, payment_id, ano, serie, numero, codigo, tipo, estado, fecha_emision,
                             cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                             items, base_imponible, iva_pct, iva_importe, total)
       VALUES ($1, $2, $3, 2026, $4, 1, $5, 'proforma', 'emitida', CURRENT_DATE, 'x', 'X1234567L',
               'Calle 1', 'Madrid', '28001', 'España', '[]'::jsonb, 150, 0, 0, 150)`,
      [PROYECTO, origenId, pago.id, `P${MARCA.slice(0, 8)}`, `P${MARCA.slice(0, 8)}-2026/0001`]
    );

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoId}`)
      .set(auth()).send({ comentario: 'QA: intento con proforma numerada' });

    expect(res.status).toBe(409);
    expect(res.body.error?.code || res.body.code).toBe('PAYMENT_HAS_INVOICE');
  });

  it('no mueve un cobro con una comisión de tutor ya pagada', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const destinoId = await crearVenta({ total: 300, pagado: 0 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);
    await q(
      `INSERT INTO tutor_commissions (payment_id, tutor_id, base_calculo, pct, importe, estado, periodo)
       VALUES ($1, $2, 150, 10, 15, 'pagada', '2026-12')`,
      [pago.id, userId]
    );

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoId}`)
      .set(auth()).send({ comentario: 'QA: intento con comisión de tutor pagada' });

    expect(res.status).toBe(409);
    expect(res.body.error?.code || res.body.code).toBe('PAYMENT_HAS_PAID_COMMISSION');
  });

  it('no mueve un cobro a la venta de otro campus', async () => {
    const [{ id: OTRO_PROYECTO }] = await q(
      'INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $2) RETURNING id',
      [`${MARCA}_otro`, `${MARCA.toLowerCase()}_otro`]);
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const [{ id: destinoOtroId }] = await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, metodo_pago, fecha_conversion)
       VALUES ($1, $2, $3, 300, 'fraccionado', CURRENT_DATE) RETURNING id`,
      [leadId, OTRO_PROYECTO, `Curso QA otro campus ${MARCA}`]
    );
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoOtroId}`)
      .set(auth()).send({ comentario: 'QA: intento a otro campus' });

    expect(res.status).toBe(400);
    expect(res.body.error?.code || res.body.code).toBe('DISTINTO_CAMPUS');
    await q('DELETE FROM conversions WHERE id = $1', [destinoOtroId]);
    await q('DELETE FROM projects WHERE id = $1', [OTRO_PROYECTO]);
  });

  it('mueve el conversion_id del cargo de Stripe junto con el cobro', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const destinoId = await crearVenta({ total: 700, pagado: 0 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);
    const [{ id: stripeId }] = await q(
      `INSERT INTO stripe_payments (project_id, stripe_id, type, status, amount, stripe_created_at, conversion_id, conversion_payment_id)
       VALUES ($1, $2, 'payment_intent', 'succeeded', 150, NOW(), $3, $4) RETURNING id`,
      [PROYECTO, `pi_qa_${MARCA}`, origenId, pago.id]
    );

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoId}`)
      .set(auth()).send({ comentario: 'QA: mover con cargo de Stripe' });

    expect(res.status).toBe(200);
    const [sp] = await q('SELECT conversion_id FROM stripe_payments WHERE id = $1', [stripeId]);
    expect(sp.conversion_id).toBe(destinoId);
    await q('DELETE FROM stripe_payments WHERE id = $1', [stripeId]);
  });

  it('pasa a revertida la comisión de tutor PENDIENTE del cobro movido', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const destinoId = await crearVenta({ total: 700, pagado: 0 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);
    const [{ id: comisionId }] = await q(
      `INSERT INTO tutor_commissions (payment_id, tutor_id, base_calculo, pct, importe, estado, periodo)
       VALUES ($1, $2, 150, 10, 15, 'pendiente', '2026-12') RETURNING id`,
      [pago.id, userId]
    );

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoId}`)
      .set(auth()).send({ comentario: 'QA: mover con comisión de tutor pendiente' });

    expect(res.status).toBe(200);
    const [c] = await q('SELECT id FROM tutor_commissions WHERE id = $1', [comisionId]);
    expect(c).toBeUndefined();
  });

  it('deja rastro del movimiento en el registro y en las dos fichas', async () => {
    const [{ id: otroLeadId }] = await q(
      `INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id`,
      [PROYECTO, `Lead B ${MARCA}`, `lead-b-${MARCA.toLowerCase()}@prueba.test`, userId]);
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const [{ id: destinoOtroAlumnoId }] = await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, metodo_pago, fecha_conversion)
       VALUES ($1, $2, $3, 700, 'fraccionado', CURRENT_DATE) RETURNING id`,
      [otroLeadId, PROYECTO, `Curso QA otro alumno ${MARCA}`]
    );
    createdConversionIds.push(destinoOtroAlumnoId);
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoOtroAlumnoId}`)
      .set(auth()).send({ comentario: 'QA: rastro del movimiento' });

    expect(res.status).toBe(200);
    const [log] = await q(
      `SELECT details FROM user_activity_log WHERE user_id = $1 AND action = 'cobro_movido' ORDER BY id DESC LIMIT 1`, [userId]);
    expect(log).toBeTruthy();
    expect(log.details.comentario).toBe('QA: rastro del movimiento');
    const notas = await q(
      `SELECT lead_id, nota FROM lead_interactions WHERE lead_id = ANY($1) AND nota LIKE '%rastro del movimiento%'`,
      [[leadId, otroLeadId]]
    );
    expect(notas.length).toBe(2);
    await q('DELETE FROM lead_interactions WHERE lead_id = ANY($1)', [[leadId, otroLeadId]]);
    await q('DELETE FROM leads WHERE id = $1', [otroLeadId]);
  });

  it('no mueve el cobro propio de un adicional (CRM#1298)', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 0 });
    const destinoId = await crearVenta({ total: 700, pagado: 0 });
    const [{ id: pagoId }] = await q(
      `INSERT INTO conversion_payments (conversion_id, importe, fecha, metodo, origen) VALUES ($1, 150, CURRENT_DATE, 'transferencia', 'adicional') RETURNING id`,
      [origenId]
    );

    const res = await request.patch(`/api/conversions/payments/${pagoId}/mover/${destinoId}`)
      .set(auth()).send({ comentario: 'QA: intento mover el cobro de un adicional' });

    expect(res.status).toBe(400);
    expect(res.body.error?.code || res.body.code).toBe('PAYMENT_IS_ADICIONAL');
  });

  it('no mueve un cobro que ya tiene una devolución apuntada', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 150 });
    const destinoId = await crearVenta({ total: 700, pagado: 0 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);
    await q(
      `INSERT INTO conversion_refunds (conversion_id, payment_id, importe, motivo) VALUES ($1, $2, 50, 'QA: devolucion previa')`,
      [origenId, pago.id]
    );

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoId}`)
      .set(auth()).send({ comentario: 'QA: intento mover un cobro con devolucion' });

    expect(res.status).toBe(400);
    expect(res.body.error?.code || res.body.code).toBe('PAYMENT_HAS_REFUND');
    await q('DELETE FROM conversion_refunds WHERE conversion_id = $1', [origenId]);
  });

  it('no da un OVERPAY falso por decimales (1,74 + 150,15 en una venta de 151,89€)', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 150.15 });
    const destinoId = await crearVenta({ total: 151.89, pagado: 1.74 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoId}`)
      .set(auth()).send({ comentario: 'QA: margen decimal del tope del destino' });

    expect(res.status).toBe(200);
  });

  it('concilia con la cuota pendiente de la venta destino, no solo con la del origen', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 150 });
    const destinoId = await crearVenta({ total: 150, pagado: 0 });
    await q(
      `INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento) VALUES ($1, 1, 150, CURRENT_DATE)`,
      [destinoId]
    );
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);

    const res = await request.patch(`/api/conversions/payments/${pago.id}/mover/${destinoId}`)
      .set(auth()).send({ comentario: 'QA: saldar cuotas en destino' });

    expect(res.status).toBe(200);
    const [cuota] = await q(`SELECT fecha_cobro, payment_id FROM conversion_installments WHERE conversion_id = $1 AND numero = 1`, [destinoId]);
    expect(cuota.fecha_cobro).not.toBeNull();
    expect(cuota.payment_id).toBe(pago.id);
  });
});

describe('GET /api/conversions/payments/:paymentId/buscar-destino (CRM-ISEIE#1143)', () => {
  it('encuentra la venta de otro alumno del mismo campus, por nombre', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);
    const [{ id: otroLeadId }] = await q(
      `INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id`,
      [PROYECTO, `Lead Buscable ${MARCA}`, `lead-buscable-${MARCA.toLowerCase()}@prueba.test`, userId]);
    const [{ id: destinoId }] = await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, metodo_pago, fecha_conversion)
       VALUES ($1, $2, $3, 300, 'fraccionado', CURRENT_DATE) RETURNING id`,
      [otroLeadId, PROYECTO, `Curso buscable ${MARCA}`]);
    createdConversionIds.push(destinoId);

    const res = await request.get(`/api/conversions/payments/${pago.id}/buscar-destino`)
      .query({ q: 'Buscable' }).set(auth());

    expect(res.status).toBe(200);
    expect(res.body.data.map((v) => v.id)).toContain(destinoId);
    await q('DELETE FROM leads WHERE id = $1', [otroLeadId]);
  });

  it('no encuentra ventas de otro campus', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);
    const [{ id: OTRO_PROYECTO }] = await q(
      'INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $2) RETURNING id',
      [`${MARCA}_campus2`, `${MARCA.toLowerCase()}_campus2`]);
    const [{ id: leadOtroCampus }] = await q(
      `INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id`,
      [OTRO_PROYECTO, `Lead Fuera ${MARCA}`, `lead-fuera-${MARCA.toLowerCase()}@prueba.test`, userId]);
    const [{ id: destinoOtroCampusId }] = await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, metodo_pago, fecha_conversion)
       VALUES ($1, $2, $3, 300, 'fraccionado', CURRENT_DATE) RETURNING id`,
      [leadOtroCampus, OTRO_PROYECTO, `Curso fuera ${MARCA}`]);

    const res = await request.get(`/api/conversions/payments/${pago.id}/buscar-destino`)
      .query({ q: 'Fuera' }).set(auth());

    expect(res.status).toBe(200);
    expect(res.body.data.map((v) => v.id)).not.toContain(destinoOtroCampusId);
    await q('DELETE FROM conversions WHERE id = $1', [destinoOtroCampusId]);
    await q('DELETE FROM leads WHERE id = $1', [leadOtroCampus]);
    await q('DELETE FROM projects WHERE id = $1', [OTRO_PROYECTO]);
  });

  it('responde 404 si el cobro de origen no existe', async () => {
    const res = await request.get(`/api/conversions/payments/999999999/buscar-destino`)
      .query({ q: 'cualquiera' }).set(auth());
    expect(res.status).toBe(404);
  });

  it('exige al menos 2 letras para buscar', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);
    const res = await request.get(`/api/conversions/payments/${pago.id}/buscar-destino`)
      .query({ q: 'a' }).set(auth());
    expect(res.status).toBe(400);
  });
});

describe('GET .../buscar-destino — alcance de una gestora (RBAC, no solo permiso)', () => {
  const jwtComo = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
  let GESTORA_A, GESTORA_B, leadDeA1, leadDeA2, leadDeB, origenDeA, destinoDeA, destinoDeB;

  beforeAll(async () => {
    [GESTORA_A] = await q(
      `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', 'gestor', TRUE) RETURNING id, role`,
      [`Gestora A ${MARCA}`, `gestora-a-${MARCA.toLowerCase()}@prueba.test`]);
    [GESTORA_B] = await q(
      `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', 'gestor', TRUE) RETURNING id, role`,
      [`Gestora B ${MARCA}`, `gestora-b-${MARCA.toLowerCase()}@prueba.test`]);
    await q(`INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2), ($3, $2)`, [GESTORA_A.id, PROYECTO, GESTORA_B.id]);
    [{ id: leadDeA1 }] = await q(
      `INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id`,
      [PROYECTO, `Lead A1 ${MARCA}`, `lead-a1-${MARCA.toLowerCase()}@prueba.test`, GESTORA_A.id]);
    [{ id: leadDeA2 }] = await q(
      `INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id`,
      [PROYECTO, `Lead A2 ${MARCA}`, `lead-a2-${MARCA.toLowerCase()}@prueba.test`, GESTORA_A.id]);
    [{ id: leadDeB }] = await q(
      `INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id`,
      [PROYECTO, `Lead B ${MARCA}`, `lead-b-${MARCA.toLowerCase()}@prueba.test`, GESTORA_B.id]);
    [{ id: origenDeA }] = await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, metodo_pago, fecha_conversion)
       VALUES ($1, $2, $3, 500, 650, 'fraccionado', CURRENT_DATE) RETURNING id`,
      [leadDeA1, PROYECTO, `Curso origen A ${MARCA}`]);
    await q(`INSERT INTO conversion_payments (conversion_id, importe, fecha, metodo) VALUES ($1, 650, CURRENT_DATE, 'transferencia')`, [origenDeA]);
    [{ id: destinoDeA }] = await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, metodo_pago, fecha_conversion)
       VALUES ($1, $2, $3, 300, 'fraccionado', CURRENT_DATE) RETURNING id`,
      [leadDeA2, PROYECTO, `Curso destino A ${MARCA}`]);
    [{ id: destinoDeB }] = await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, metodo_pago, fecha_conversion)
       VALUES ($1, $2, $3, 300, 'fraccionado', CURRENT_DATE) RETURNING id`,
      [leadDeB, PROYECTO, `Curso destino B ${MARCA}`]);
  });

  afterAll(async () => {
    await q('DELETE FROM conversion_payments WHERE conversion_id = $1', [origenDeA]);
    await q('DELETE FROM conversions WHERE id = ANY($1)', [[origenDeA, destinoDeA, destinoDeB]]);
    await q('DELETE FROM leads WHERE id = ANY($1)', [[leadDeA1, leadDeA2, leadDeB]]);
    await q('DELETE FROM user_projects WHERE user_id = ANY($1)', [[GESTORA_A.id, GESTORA_B.id]]);
    await q('DELETE FROM users WHERE id = ANY($1)', [[GESTORA_A.id, GESTORA_B.id]]);
  });

  it('ve la venta de su propio alumno', async () => {
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1`, [origenDeA]);
    const res = await request.get(`/api/conversions/payments/${pago.id}/buscar-destino`)
      .query({ q: MARCA }).set(jwtComo(GESTORA_A));
    expect(res.status).toBe(200);
    expect(res.body.data.map((v) => v.id)).toContain(destinoDeA);
  });

  it('NO ve la venta de un alumno de otra gestora, aunque sea del mismo campus', async () => {
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1`, [origenDeA]);
    const res = await request.get(`/api/conversions/payments/${pago.id}/buscar-destino`)
      .query({ q: MARCA }).set(jwtComo(GESTORA_A));
    expect(res.status).toBe(200);
    expect(res.body.data.map((v) => v.id)).not.toContain(destinoDeB);
  });

  it('una gestora de otro campus no puede ni buscar: 404 en el cobro de origen', async () => {
    const [{ id: OTRO_PROYECTO }] = await q(
      'INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $2) RETURNING id',
      [`${MARCA}_campus3`, `${MARCA.toLowerCase()}_campus3`]);
    const [GESTORA_OTRO_CAMPUS] = await q(
      `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', 'gestor', TRUE) RETURNING id, role`,
      [`Gestora Otro Campus ${MARCA}`, `gestora-otrocampus-${MARCA.toLowerCase()}@prueba.test`]);
    await q(`INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)`, [GESTORA_OTRO_CAMPUS.id, OTRO_PROYECTO]);
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1`, [origenDeA]);

    const res = await request.get(`/api/conversions/payments/${pago.id}/buscar-destino`)
      .query({ q: MARCA }).set(jwtComo(GESTORA_OTRO_CAMPUS));

    expect(res.status).toBe(404);
    await q('DELETE FROM user_projects WHERE user_id = $1', [GESTORA_OTRO_CAMPUS.id]);
    await q('DELETE FROM users WHERE id = $1', [GESTORA_OTRO_CAMPUS.id]);
    await q('DELETE FROM projects WHERE id = $1', [OTRO_PROYECTO]);
  });
});

describe('PATCH /api/conversions/payments/:paymentId/devolver-exceso', () => {
  it('reduce el cobro al importe que corresponde cuando solo una parte es de más', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);

    const res = await request.patch(`/api/conversions/payments/${pago.id}/devolver-exceso`).set(auth()).send({ comentario: 'QA' });

    expect(res.status).toBe(200);
    expect(res.body.data.borrado).toBe(false);
    expect(Number(res.body.data.importeFinal)).toBe(500);
    const [tras] = await q('SELECT importe FROM conversion_payments WHERE id = $1', [pago.id]);
    expect(Number(tras.importe)).toBe(500);
    const [venta] = await q(`SELECT importe_pagado FROM conversions WHERE id = $1`, [origenId]);
    expect(Number(venta.importe_pagado)).toBe(500);
  });

  it('borra el cobro entero cuando es ÍNTEGRAMENTE lo que sobra', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 500 });
    await q(
      `INSERT INTO conversion_payments (conversion_id, importe, fecha, metodo) VALUES ($1, 150, CURRENT_DATE, 'transferencia')`,
      [origenId]
    );
    await q(
      `UPDATE conversions SET importe_pagado = (SELECT COALESCE(SUM(importe), 0) FROM conversion_payments WHERE conversion_id = $1) WHERE id = $1`,
      [origenId]
    );
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 AND importe = 150`, [origenId]);

    const res = await request.patch(`/api/conversions/payments/${pago.id}/devolver-exceso`).set(auth()).send({});

    expect(res.status).toBe(200);
    expect(res.body.data.borrado).toBe(true);
    const existe = await q('SELECT 1 FROM conversion_payments WHERE id = $1', [pago.id]);
    expect(existe.length).toBe(0);
  });

  it('responde NOT_OVERPAID si la venta no tiene cobrado de más', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 500 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);

    const res = await request.patch(`/api/conversions/payments/${pago.id}/devolver-exceso`).set(auth()).send({});

    expect(res.status).toBe(400);
    expect(res.body.error?.code || res.body.code).toBe('NOT_OVERPAID');
  });

  it('no reduce un cobro con una proforma numerada (misma regla que mover)', async () => {
    const origenId = await crearVenta({ total: 500, pagado: 650 });
    const [pago] = await q(`SELECT id FROM conversion_payments WHERE conversion_id = $1 ORDER BY id DESC LIMIT 1`, [origenId]);
    await q(
      `INSERT INTO invoices (project_id, conversion_id, payment_id, ano, serie, numero, codigo, tipo, estado, fecha_emision,
                             cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                             items, base_imponible, iva_pct, iva_importe, total)
       VALUES ($1, $2, $3, 2026, $4, 1, $5, 'proforma', 'emitida', CURRENT_DATE, 'x', 'X1234567L',
               'Calle 1', 'Madrid', '28001', 'España', '[]'::jsonb, 150, 0, 0, 150)`,
      [PROYECTO, origenId, pago.id, `Q${MARCA.slice(0, 8)}`, `Q${MARCA.slice(0, 8)}-2026/0001`]
    );

    const res = await request.patch(`/api/conversions/payments/${pago.id}/devolver-exceso`).set(auth()).send({});

    expect(res.status).toBe(409);
    expect(res.body.error?.code || res.body.code).toBe('PAYMENT_HAS_INVOICE');
  });

  it('responde 404 si el pago no existe', async () => {
    const res = await request.patch(`/api/conversions/payments/999999999/devolver-exceso`).set(auth()).send({});
    expect(res.status).toBe(404);
  });
});
