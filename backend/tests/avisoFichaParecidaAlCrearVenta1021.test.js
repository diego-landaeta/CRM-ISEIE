import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import pool from '../src/shared/config/db.js';

/**
 * CRM-ISEIE#1021 (gemela CRM#1430) · Ventas: al crear una venta, avisar si el
 * prospecto tiene otra ficha parecida con venta o cobro.
 *
 * Caso real (04/12, ICTESS): una alumna tenía dos fichas; la venta se apuntó
 * en una y el cobro de Stripe quedó en la otra. Nadie lo vio.
 *
 * La regla (findFichasParecidasConVentaOCobro, lead.model.js): mismo campus y
 * mismo nombre completo normalizado (la regla de «venta repetida»,
 * CRM-ISEIE#574) + mismo curso de interés, o mismo correo, o mismo
 * teléfono — y SOLO si esa otra ficha ya tiene una venta (conversions) o un
 * cobro de Stripe (stripe_payments, status='succeeded'). Se mira ANTES de
 * crear nada, igual que «venta repetida»: da 409 FICHA_PARECIDA_CON_VENTA con
 * `data.fichas`, y con `forzar_ficha_parecida: true` se crea igualmente.
 *
 * Cada venta se crea sobre un lead YA EXISTENTE (`lead_id`, modo "cliente
 * existente"), pre-insertado a mano por SQL con el nombre/correo/teléfono
 * parecido: así no depende del propio deduplicado de `createManualLead`
 * (que fusionaría de oficio dos altas con el mismo correo o teléfono) y se
 * aísla la prueba a la nueva regla. No se repite aquí la prueba de «venta
 * repetida» (CRM-ISEIE#574): esa suite sigue intacta — los nombres completos
 * nunca coinciden entre la ficha ya convertida y la ficha de la venta nueva.
 */

const request = supertest(app);
const MARCA = `FP${Date.now().toString(36)}`;
const FECHA = '2026-03-11';
let PROYECTO;
let OTRO_PROYECTO;
let superId;
let token;
let producto;
let otroProducto;
let miGestoraId;
let otraGestoraId;

const auth = () => ({ Authorization: `Bearer ${token}` });
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);

const nuevoLead = (overrides) => q(
  `INSERT INTO leads (project_id, nombre, email, telefono, producto_interes_id, status)
   VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
  [overrides.project_id ?? PROYECTO, overrides.nombre, overrides.email,
    overrides.telefono ?? null, overrides.producto_interes_id ?? null, overrides.status ?? 'nuevo']
).then(([r]) => r.id);

const venta = (leadId, extra) => request.post('/api/ventas').set(auth()).send({
  project_id: PROYECTO,
  lead_id: leadId,
  producto_interes_id: producto,
  importe_total: 500,
  importe_pagado: 500,
  metodo_pago: 'transferencia',
  fecha_pago: FECHA,
  fecha_inicio: FECHA,
  ...extra,
});

beforeAll(async () => {
  [{ id: PROYECTO }] = await q(
    'INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $2) RETURNING id',
    [MARCA, MARCA.toLowerCase()]);
  [{ id: OTRO_PROYECTO }] = await q(
    'INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $2) RETURNING id',
    [`${MARCA}-B`, `${MARCA.toLowerCase()}-b`]);
  [{ id: superId }] = await q(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', 'superadmin', TRUE) RETURNING id`,
    [MARCA, `${MARCA.toLowerCase()}@prueba.test`]);
  token = jwt.sign({ userId: superId, role: 'superadmin' }, process.env.JWT_SECRET, { expiresIn: '10m' });
  [{ id: producto }] = await q(
    `INSERT INTO products (project_id, nombre, precio, active) VALUES ($1, $2, 500, TRUE) RETURNING id`,
    [PROYECTO, `Curso ${MARCA}`]);
  [{ id: otroProducto }] = await q(
    `INSERT INTO products (project_id, nombre, precio, active) VALUES ($1, $2, 300, TRUE) RETURNING id`,
    [PROYECTO, `Diplomado ${MARCA}`]);
});

afterAll(async () => {
  for (const pid of [PROYECTO, OTRO_PROYECTO]) {
    if (!pid) continue;
    const ventas = `SELECT id FROM conversions WHERE project_id = ${Number(pid)}`;
    await q(`DELETE FROM stripe_payments WHERE project_id = $1`, [pid]).catch(() => {});
    await q(`DELETE FROM invoices WHERE project_id = $1`, [pid]).catch(() => {});
    await q(`DELETE FROM commissions WHERE conversion_id IN (${ventas})`).catch(() => {});
    await q(`DELETE FROM conversion_installments WHERE conversion_id IN (${ventas})`).catch(() => {});
    await q(`DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`).catch(() => {});
    await q(`DELETE FROM conversion_items WHERE conversion_id IN (${ventas})`).catch(() => {});
    await q('DELETE FROM conversions WHERE project_id = $1', [pid]).catch(() => {});
    await q('DELETE FROM lead_status_history WHERE lead_id IN (SELECT id FROM leads WHERE project_id = $1)', [pid]).catch(() => {});
    await q('DELETE FROM leads WHERE project_id = $1', [pid]).catch(() => {});
    await q('DELETE FROM products WHERE project_id = $1', [pid]).catch(() => {});
  }
  for (const uid of [superId, miGestoraId, otraGestoraId]) {
    if (!uid) continue;
    await q('DELETE FROM user_activity_log WHERE user_id = $1', [uid]).catch(() => {});
    await q('DELETE FROM users WHERE id = $1', [uid]).catch(() => {});
  }
  for (const pid of [PROYECTO, OTRO_PROYECTO]) {
    if (pid) await q('DELETE FROM projects WHERE id = $1', [pid]).catch(() => {});
  }
  await pool.end();
});

describe('aviso de ficha parecida con venta o cobro (#1021/#1430)', () => {
  it('mismo nombre completo y mismo curso de interés, con una venta de OTRO curso ya registrada: aparece con motivo nombre_curso', async () => {
    // El interés de Ana García sigue siendo el mismo curso, pero su venta ya
    // registrada es de OTRO programa: así se separa de «venta repetida»
    // (CRM-ISEIE#574), que sí mira el producto de la venta, no el del interés.
    const anaGarciaId = await nuevoLead({
      nombre: 'Ana García', email: `ana-garcia-${MARCA.toLowerCase()}@prueba.test`,
      producto_interes_id: producto, status: 'convertido',
    });
    await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, producto_contratado_id, importe_total, importe_pagado, fecha_conversion)
       VALUES ($1, $2, $3, $4, 300, 300, $5)`,
      [anaGarciaId, PROYECTO, `Diplomado ${MARCA}`, otroProducto, FECHA]);

    const anaGarciaDosId = await nuevoLead({
      nombre: 'Ana García', email: `ana-garcia-2-${MARCA.toLowerCase()}@prueba.test`, producto_interes_id: producto,
    });
    const r = await venta(anaGarciaDosId);
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.code).toBe('FICHA_PARECIDA_CON_VENTA');
    const match = r.body.data.fichas.find((f) => f.id === anaGarciaId);
    expect(match, JSON.stringify(r.body.data.fichas)).toMatchObject({ motivo: 'nombre_curso', tiene_venta: true, tiene_cobro: false });

    // Con `forzar_ficha_parecida` se crea igualmente, igual que «venta repetida».
    const r2 = await venta(anaGarciaDosId, { forzar_ficha_parecida: true });
    expect(r2.status, JSON.stringify(r2.body)).toBe(201);
  });

  it('mismo nombre de pila pero distinto apellido y mismo curso: YA NO cuenta (antes bastaba el primer nombre)', async () => {
    const anaGarciaId = await nuevoLead({
      nombre: 'Ana García', email: `ana-garcia-pila-${MARCA.toLowerCase()}@prueba.test`,
      producto_interes_id: producto, status: 'convertido',
    });
    await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, producto_contratado_id, importe_total, importe_pagado, fecha_conversion)
       VALUES ($1, $2, $3, $4, 300, 300, $5)`,
      [anaGarciaId, PROYECTO, `Diplomado ${MARCA}`, otroProducto, FECHA]);

    const anaLopezId = await nuevoLead({
      nombre: 'Ana López', email: `ana-lopez-pila-${MARCA.toLowerCase()}@prueba.test`, producto_interes_id: producto,
    });
    const r = await venta(anaLopezId);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const parecidas = r.body.data.fichas_parecidas;
    expect(parecidas.find((f) => f.id === anaGarciaId)).toBeUndefined();
  });

  it('mismo correo (otro curso), con un cobro de Stripe sin venta: aparece con motivo correo', async () => {
    const correo = `pedro-${MARCA.toLowerCase()}@prueba.test`;
    const pedroRamirezId = await nuevoLead({ nombre: 'Pedro Ramírez', email: correo, producto_interes_id: otroProducto, status: 'en_seguimiento' });
    await q(
      `INSERT INTO stripe_payments (project_id, stripe_id, type, status, amount, lead_id, stripe_created_at)
       VALUES ($1, $2, 'payment_intent', 'succeeded', 150, $3, NOW())`,
      [PROYECTO, `pi_${MARCA}_pedro`, pedroRamirezId]);

    const pedroGonzalezId = await nuevoLead({ nombre: 'Pedro González', email: correo, producto_interes_id: producto });
    const r = await venta(pedroGonzalezId);
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.code).toBe('FICHA_PARECIDA_CON_VENTA');
    const match = r.body.data.fichas.find((f) => f.id === pedroRamirezId);
    expect(match, JSON.stringify(r.body.data.fichas)).toMatchObject({ motivo: 'correo', tiene_venta: false, tiene_cobro: true });
  });

  it('mismo teléfono (con y sin formato), con una venta ya registrada: aparece con motivo telefono', async () => {
    const martaRuizId = await nuevoLead({
      nombre: 'Marta Ruiz', email: `marta-ruiz-${MARCA.toLowerCase()}@prueba.test`,
      telefono: '611 22 23 33', producto_interes_id: otroProducto, status: 'convertido',
    });
    await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, producto_contratado_id, importe_total, importe_pagado, fecha_conversion)
       VALUES ($1, $2, $3, $4, 300, 300, $5)`,
      [martaRuizId, PROYECTO, `Diplomado ${MARCA}`, otroProducto, FECHA]);

    const martaGomezId = await nuevoLead({
      nombre: 'Marta Gómez', email: `marta-gomez-${MARCA.toLowerCase()}@prueba.test`,
      telefono: '611222333', producto_interes_id: producto,
    });
    const r = await venta(martaGomezId);
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.code).toBe('FICHA_PARECIDA_CON_VENTA');
    const match = r.body.data.fichas.find((f) => f.id === martaRuizId);
    expect(match, JSON.stringify(r.body.data.fichas)).toMatchObject({ motivo: 'telefono', tiene_venta: true });
  });

  it('ficha parecida por nombre y curso pero SIN venta ni cobro: no aparece', async () => {
    await nuevoLead({ nombre: 'Carlos Sánchez', email: `carlos-sanchez-${MARCA.toLowerCase()}@prueba.test`, producto_interes_id: producto });
    const carlosRamirezId = await nuevoLead({ nombre: 'Carlos Ramírez', email: `carlos-ramirez-${MARCA.toLowerCase()}@prueba.test`, producto_interes_id: producto });

    const r = await venta(carlosRamirezId);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data.fichas_parecidas).toEqual([]);
  });

  it('ficha parecida (mismo correo) pero de OTRO campus: no aparece', async () => {
    const correo = `laura-${MARCA.toLowerCase()}@prueba.test`;
    const lauraOtroProyectoId = await nuevoLead({ project_id: OTRO_PROYECTO, nombre: 'Laura Jiménez', email: correo, status: 'convertido' });
    await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion)
       VALUES ($1, $2, 'Otro curso', 400, 400, $3)`,
      [lauraOtroProyectoId, OTRO_PROYECTO, FECHA]);

    const lauraMismoCampusId = await nuevoLead({ nombre: 'Laura Jiménez', email: correo, producto_interes_id: producto });
    const r = await venta(lauraMismoCampusId);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data.fichas_parecidas).toEqual([]);
  });

  it('sin ninguna ficha parecida: fichas_parecidas vacío y la venta se crea igual', async () => {
    const zoeId = await nuevoLead({ nombre: 'Zoe Ipsum Única', email: `zoe-${MARCA.toLowerCase()}@prueba.test`, producto_interes_id: producto });
    const r = await venta(zoeId);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data.fichas_parecidas).toEqual([]);
  });

  it('ficha parecida de OTRA gestora fuera del alcance de quien vende: se oculta correo y teléfono', async () => {
    [{ id: miGestoraId }] = await q(
      `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', 'gestor', TRUE) RETURNING id`,
      [`Gestora ${MARCA}`, `gestora-${MARCA.toLowerCase()}@prueba.test`]);
    [{ id: otraGestoraId }] = await q(
      `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', 'gestor', TRUE) RETURNING id`,
      [`Otra ${MARCA}`, `otra-gestora-${MARCA.toLowerCase()}@prueba.test`]);
    const tokenGestora = jwt.sign({ userId: miGestoraId, role: 'gestor' }, process.env.JWT_SECRET, { expiresIn: '10m' });

    // Nombre no usado en los demás tests del archivo: con el mismo nombre
    // («Ana García») chocaría con la «venta repetida» (CRM-ISEIE#574) de un
    // test anterior, que comparte proyecto y producto.
    const luciaHerreraId = await nuevoLead({
      nombre: 'Lucía Herrera', email: `lucia-herrera-oculta-${MARCA.toLowerCase()}@prueba.test`, telefono: '699111222',
      producto_interes_id: producto, status: 'convertido',
    });
    await q('UPDATE leads SET responsable_id = $1 WHERE id = $2', [otraGestoraId, luciaHerreraId]);
    await q(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, producto_contratado_id, importe_total, importe_pagado, fecha_conversion)
       VALUES ($1, $2, $3, $4, 300, 300, $5)`,
      [luciaHerreraId, PROYECTO, `Diplomado ${MARCA}`, otroProducto, FECHA]);

    const luciaHerreraDosId = await nuevoLead({
      nombre: 'Lucía Herrera', email: `lucia-herrera-oculta-2-${MARCA.toLowerCase()}@prueba.test`, producto_interes_id: producto,
    });
    const r = await request.post('/api/ventas').set({ Authorization: `Bearer ${tokenGestora}` }).send({
      project_id: PROYECTO, lead_id: luciaHerreraDosId, producto_interes_id: producto,
      importe_total: 500, importe_pagado: 500, metodo_pago: 'transferencia', fecha_pago: FECHA, fecha_inicio: FECHA,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.code).toBe('FICHA_PARECIDA_CON_VENTA');
    const match = r.body.data.fichas.find((f) => f.id === luciaHerreraId);
    expect(match, JSON.stringify(r.body.data.fichas)).toMatchObject({
      nombre: 'Lucía Herrera', email: null, telefono: null, de_otra_gestora: true, tiene_venta: true,
    });
  });
});