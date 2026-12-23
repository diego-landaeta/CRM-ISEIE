import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#951 (gemela de CRM#1337) — Registrar venta sobre una alumna de
 * otra gestora (o de una que ya no está): avisar y «Asignármela».
 *
 * El bug real (ticket de Soporte ISEIE #16): una venta se registró sobre una
 * alumna que seguía asignada a una gestora que ya no está activa. La venta no
 * tenía vendedora propia, así que salía a nombre de la gestora inactiva. Esto
 * fija el comportamiento del lado del servidor:
 *
 *   · Sin `tomar_prospecto`: la venta se crea igual que siempre (nada nuevo
 *     se rompe), con la vendedora cayendo al `responsable_id` del prospecto
 *     en la ficha (`reparto.controller.js`), aunque esté inactivo.
 *   · Con `tomar_prospecto` + `vendedora_id` = quien registra: el prospecto
 *     se reasigna a quien registra (`leadService.reassign`, reutilizado tal
 *     cual) y la venta queda fijada a su nombre, no al COALESCE.
 *
 * Contra la base LOCAL (tests/setup.js), con las rutas de verdad.
 *
 *   npx vitest run tests/registrarVentaOtraGestora951.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const modulos = await Promise.all(['leads', 'conversions', 'sales']
  .map((m) => import(`../src/modules/${m}/index.js`).then((x) => x.default)));

const app = express();
app.use(express.json());
for (const m of modulos) app.use(m.prefix, m.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `VOG${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], leads: [], ventas: [] };

let PROYECTO; let PRODUCTO;
let GESTORA_A; let GESTORA_B; let GESTORA_INACTIVA; let ADMIN;
let LEAD_ACTIVA; let LEAD_PARA_TOMAR; let LEAD_INACTIVA; let LEAD_INACTIVA_TOMAR; let LEAD_REPETIDA;
const FECHA = '2026-12-04';

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

beforeAll(async () => {
  PROYECTO = (await one(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} campus`, `${MARCA.toLowerCase()}`, `${MARCA}-k`])).id;
  PRODUCTO = (await one(`INSERT INTO products (project_id, nombre, precio, active) VALUES ($1, $2, 200, TRUE) RETURNING id`,
    [PROYECTO, `${MARCA} curso`])).id;

  const persona = async (n, role, active = true) => {
    const u = await one(`INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', $3, $4) RETURNING id, role`,
      [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, role, active]);
    ids.users.push(u.id);
    await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, PROYECTO]);
    return u;
  };
  GESTORA_A = await persona('gestora-a', 'gestor');
  GESTORA_B = await persona('gestora-b', 'gestor');
  GESTORA_INACTIVA = await persona('inactiva', 'gestor', false);
  ADMIN = await persona('admin', 'admin');

  const lead = async (n, responsableId) => {
    const l = await one(
      `INSERT INTO leads (project_id, nombre, email, responsable_id, status, fecha_solicitud)
       VALUES ($1, $2, $3, $4, 'convertido', $5) RETURNING id`,
      [PROYECTO, `${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, responsableId, FECHA]);
    ids.leads.push(l.id);
    return l.id;
  };
  LEAD_ACTIVA = await lead('activa', GESTORA_A.id);
  LEAD_PARA_TOMAR = await lead('para-tomar', GESTORA_A.id);
  LEAD_INACTIVA = await lead('inactiva-lead', GESTORA_INACTIVA.id);
  LEAD_INACTIVA_TOMAR = await lead('inactiva-tomar', GESTORA_INACTIVA.id);

  // Con venta repetida, el 409 va ANTES de reasignar (si no, el prospecto
  // quedaría reasignado aunque la venta nunca se cree).
  LEAD_REPETIDA = await lead('repetida', GESTORA_A.id);
  const ventaPrevia = await one(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, producto_contratado_id, importe_total, importe_pagado, fecha_conversion)
     VALUES ($1, $2, $3, $4, 100, 100, $5) RETURNING id`,
    [LEAD_REPETIDA, PROYECTO, `${MARCA} curso`, PRODUCTO, FECHA]);
  ids.ventas.push(ventaPrevia.id);
}, 60000);

afterAll(async () => {
  await q('DELETE FROM admin_notifications WHERE triggered_by_user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM lead_interactions WHERE lead_id = ANY($1::int[])', [ids.leads]);
  await q('DELETE FROM lead_status_history WHERE lead_id = ANY($1::int[])', [ids.leads]);
  await q('DELETE FROM conversion_payments WHERE conversion_id = ANY($1::int[])', [ids.ventas]);
  await q('DELETE FROM conversions WHERE id = ANY($1::int[])', [ids.ventas]);
  await q('DELETE FROM leads WHERE id = ANY($1::int[])', [ids.leads]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM products WHERE id = $1', [PRODUCTO]);
  await q('DELETE FROM projects WHERE id = $1', [PROYECTO]);
  await pool.end();
});

async function registrar(actor, body) {
  const res = await request.post('/api/ventas').set(como(actor)).send({
    project_id: PROYECTO,
    producto_interes_id: PRODUCTO,
    importe_total: 100,
    importe_pagado: 100,
    metodo_pago: 'transferencia',
    fecha_pago: FECHA,
    ...body,
  });
  if (res.status === 201) ids.ventas.push(res.body.data.conversion_id);
  return res;
}

const reparto = async (actor, conversionId) =>
  request.get(`/api/conversions/${conversionId}/reparto`).set(como(actor));

describe('sin «Asignármela»: la venta se registra igual que siempre', () => {
  it('no reasigna el prospecto ni fija vendedora propia; la ficha hereda del responsable', async () => {
    const res = await registrar(GESTORA_B, { lead_id: LEAD_ACTIVA });
    expect(res.status, JSON.stringify(res.body)).toBe(201);

    const lead = await one('SELECT responsable_id FROM leads WHERE id = $1', [LEAD_ACTIVA]);
    expect(lead.responsable_id).toBe(GESTORA_A.id);

    const conv = await one('SELECT vendedora_id FROM conversions WHERE id = $1', [res.body.data.conversion_id]);
    expect(conv.vendedora_id).toBeNull();

    // Con el token de ADMIN (sin límite por persona): GESTORA_B no está en el
    // alcance de esta venta (ni es su responsable ni su vendedora), así que
    // vería 403 — eso es otra guarda (conversion.acceso.js), no lo que prueba
    // este test.
    const r = await reparto(ADMIN, res.body.data.conversion_id);
    expect(r.body.data.titular).toMatchObject({ user_id: GESTORA_A.id, de_la_venta: false, activo: true });
  });

  it('si el responsable actual está inactivo, la ficha lo muestra en rojo (activo: false)', async () => {
    const res = await registrar(GESTORA_B, { lead_id: LEAD_INACTIVA });
    expect(res.status, JSON.stringify(res.body)).toBe(201);

    const r = await reparto(ADMIN, res.body.data.conversion_id);
    expect(r.body.data.titular).toMatchObject({ user_id: GESTORA_INACTIVA.id, de_la_venta: false, activo: false });
  });
});

describe('«Asignármela y registrar la venta» (tomar_prospecto)', () => {
  it('reasigna el prospecto a quien registra, lo deja en el historial, y fija la vendedora en la venta', async () => {
    const res = await registrar(GESTORA_B, {
      lead_id: LEAD_PARA_TOMAR, tomar_prospecto: true, vendedora_id: GESTORA_B.id,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);

    const lead = await one('SELECT responsable_id FROM leads WHERE id = $1', [LEAD_PARA_TOMAR]);
    expect(lead.responsable_id).toBe(GESTORA_B.id);

    const nota = await one(
      `SELECT nota FROM lead_interactions WHERE lead_id = $1 AND tipo = 'nota' ORDER BY id DESC LIMIT 1`,
      [LEAD_PARA_TOMAR]);
    expect(nota.nota).toMatch(/Reasignado de .* a .* por/);

    const conv = await one('SELECT vendedora_id FROM conversions WHERE id = $1', [res.body.data.conversion_id]);
    expect(conv.vendedora_id).toBe(GESTORA_B.id);

    const r = await reparto(ADMIN, res.body.data.conversion_id);
    expect(r.body.data.titular).toMatchObject({ user_id: GESTORA_B.id, de_la_venta: true, activo: true });
  });

  it('funciona igual cuando quien lo llevaba está desactivada', async () => {
    const res = await registrar(GESTORA_B, {
      lead_id: LEAD_INACTIVA_TOMAR, tomar_prospecto: true, vendedora_id: GESTORA_B.id,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);

    const lead = await one('SELECT responsable_id FROM leads WHERE id = $1', [LEAD_INACTIVA_TOMAR]);
    expect(lead.responsable_id).toBe(GESTORA_B.id);

    const conv = await one('SELECT vendedora_id FROM conversions WHERE id = $1', [res.body.data.conversion_id]);
    expect(conv.vendedora_id).toBe(GESTORA_B.id);
  });
});

describe('venta repetida con tomar_prospecto: el 409 va antes de reasignar', () => {
  it('no reasigna el prospecto si la venta ya existe', async () => {
    const res = await registrar(GESTORA_B, {
      lead_id: LEAD_REPETIDA, tomar_prospecto: true, vendedora_id: GESTORA_B.id,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(409);

    const lead = await one('SELECT responsable_id FROM leads WHERE id = $1', [LEAD_REPETIDA]);
    expect(lead.responsable_id).toBe(GESTORA_A.id);
  });
});

describe('GET /api/leads · responsable_activo', () => {
  it('dice si quien lleva el prospecto sigue activa', async () => {
    const res = await request.get('/api/leads')
      .set(como(ADMIN))
      .query({ projectId: PROYECTO, status: 'convertido', search: `${MARCA} inactiva-lead` });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const fila = res.body.data.find((l) => l.id === LEAD_INACTIVA);
    expect(fila).toMatchObject({ responsable_id: GESTORA_INACTIVA.id, responsable_activo: false });
  });
});