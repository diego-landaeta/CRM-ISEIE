import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * Adicionales de la venta: la Apostilla de La Haya (CRM#1298 / CRM-ISEIE#913),
 * contra la base de verdad. Decisiones de Diego (30/11):
 *
 *   · es otro ítem que cuenta en la venta: suma al total y a lo cobrado;
 *   · no lleva el descuento de la formación y no le quita el curso a la venta;
 *   · en la factura, dos líneas (formación + apostilla) con un solo IVA;
 *   · añadida a una venta ya facturada, va en otra factura, solo ella;
 *   · al añadirla se crea su ficha en «Apostillas»; al quitarla, se cancela.
 *
 *   npx vitest run tests/adicionales1298.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const conversions = (await import('../src/modules/conversions/index.js')).default;
const conversionModel = await import('../src/modules/conversions/conversion.model.js');
const adicionales = await import('../src/modules/conversions/adicionales.js');
const alta = await import('../src/modules/apostillas/apostillas.alta.js');

const app = express();
app.use(express.json());
app.use(conversions.prefix, conversions.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `ADI${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = { users: [], projects: [], issuers: [] };
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

let CAMPUS; let EMPRESA; let ADMIN; let OTRA; let APOSTILLA; let MASTER; let LEAD;

async function factura(conversionId, items, total, numero) {
  const [f] = await q(
    `INSERT INTO invoices (project_id, issuer_id, ano, numero, codigo, cliente_nombre, cliente_nif, cliente_direccion,
                           cliente_ciudad, cliente_cp, cliente_pais, items, base_imponible, total, lead_id, conversion_id)
     VALUES ($1, $2, 2026, $3, $4, 'Cliente', 'X1234567L', 'Calle 1', 'Madrid', '28001', 'España', $5::jsonb, $6, $6, $7, $8)
     RETURNING id`,
    [CAMPUS, EMPRESA, numero, `${MARCA}-${numero}`, JSON.stringify(items), total, LEAD, conversionId]);
  return f.id;
}

async function venta({ items, descuento = null }) {
  const conv = await conversionModel.create({
    lead_id: LEAD, project_id: CAMPUS, producto_contratado: 'Máster', importe_total: 0, importe_pagado: 0,
    metodo_pago: 'transferencia', fecha_conversion: null, notas_pago: null,
    items: await adicionales.marcarAdicionales(items),
    iva_exento: true, iva_pct: 0, iva_incluido: true,
    descuento_tipo: descuento ? 'pct' : 'none', descuento_valor: descuento || 0,
  });
  return conv.id ?? conv.conversion?.id;
}

beforeAll(async () => {
  const [p] = await q('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
    [`${MARCA} campus`, `${MARCA.toLowerCase()}-campus`, `${MARCA}-key`]);
  CAMPUS = p.id; ids.projects.push(CAMPUS);
  const [e] = await q('INSERT INTO invoice_issuers (razon_social, nif) VALUES ($1, $2) RETURNING id', [`${MARCA} SL`, 'B12345678']);
  EMPRESA = e.id; ids.issuers.push(EMPRESA);
  const persona = async (n, role) => {
    const [u] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
      [`${MARCA} ${n}`, `${n.toLowerCase()}@${MARCA.toLowerCase()}.test`, role]);
    ids.users.push(u.id);
    return u;
  };
  ADMIN = await persona('Admin', 'admin');
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [ADMIN.id, CAMPUS]);
  OTRA = await persona('Fuera', 'gestor'); // de ningún campus: no entra
  [{ id: APOSTILLA }] = await q(
    `INSERT INTO products (project_id, nombre, precio, servicio) VALUES ($1, 'Apostilla de La Haya', 300, 'apostilla') RETURNING id`, [CAMPUS]);
  [{ id: MASTER }] = await q('INSERT INTO products (project_id, nombre, precio) VALUES ($1, $2, 2000) RETURNING id', [CAMPUS, `${MARCA} Máster`]);
  [{ id: LEAD }] = await q('INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [CAMPUS, `${MARCA} alumna`, `alumna@${MARCA.toLowerCase()}.test`, ADMIN.id]);
});

afterAll(async () => {
  await q('DELETE FROM apostillas WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM invoices WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM conversions WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM leads WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM products WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', [ids.issuers]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await pool.end();
});

const CONCEPTO = 'Producto/servicio: servicio académico, Máster';

describe('vendida con la venta', () => {
  let V;
  it('suma al total, sin el descuento de la formación, y la venta conserva su curso', async () => {
    V = await venta({
      descuento: 10,
      items: [
        { product_id: MASTER, descripcion: `${MARCA} Máster`, cantidad: 1, precio_unitario: 2000 },
        { product_id: APOSTILLA, descripcion: 'Apostilla de La Haya', cantidad: 1, precio_unitario: 250 },
      ],
    });
    const [c] = await q('SELECT importe_total, producto_contratado_id, descuento_importe FROM conversions WHERE id = $1', [V]);
    // 2000 - 10 % = 1800, más la apostilla entera (250, editable) = 2050.
    expect(Number(c.descuento_importe)).toBe(200);
    expect(Number(c.importe_total)).toBe(2050);
    expect(c.producto_contratado_id).toBe(MASTER);
  });

  it('la factura del primer cobro desglosa formación y apostilla', async () => {
    const lineas = await adicionales.lineasDeLaFactura({ conversionId: V, monto: 1000, conceptoFormacion: CONCEPTO });
    expect(lineas).toEqual([
      { descripcion: CONCEPTO, cantidad: 1, precio_unitario: 750 },
      expect.objectContaining({ descripcion: 'Apostilla de La Haya', precio_unitario: 250 }),
    ]);
    await factura(V, lineas, 1000, 9001);
  });

  it('el cobro siguiente ya es solo formación', async () => {
    const lineas = await adicionales.lineasDeLaFactura({ conversionId: V, monto: 1050, conceptoFormacion: CONCEPTO });
    expect(lineas).toEqual([{ descripcion: CONCEPTO, cantidad: 1, precio_unitario: 1050 }]);
  });

  it('un primer cobro menor que la apostilla deja el resto para el siguiente', async () => {
    const W = await venta({ items: [
      { product_id: MASTER, descripcion: `${MARCA} Máster`, cantidad: 1, precio_unitario: 1000 },
      { product_id: APOSTILLA, descripcion: 'Apostilla de La Haya', cantidad: 1, precio_unitario: 300 },
    ] });
    const l1 = await adicionales.lineasDeLaFactura({ conversionId: W, monto: 100, conceptoFormacion: CONCEPTO });
    expect(l1).toEqual([expect.objectContaining({ descripcion: 'Apostilla de La Haya', precio_unitario: 100 })]);
    await factura(W, l1, 100, 9002);
    const l2 = await adicionales.lineasDeLaFactura({ conversionId: W, monto: 500, conceptoFormacion: CONCEPTO });
    expect(l2).toEqual([
      { descripcion: CONCEPTO, cantidad: 1, precio_unitario: 300 },
      expect.objectContaining({ descripcion: 'Apostilla de La Haya', precio_unitario: 200 }),
    ]);
  });

  it('una factura anulada no cuenta como facturada', async () => {
    const W = await venta({ items: [
      { product_id: MASTER, descripcion: `${MARCA} Máster`, cantidad: 1, precio_unitario: 1000 },
      { product_id: APOSTILLA, descripcion: 'Apostilla de La Haya', cantidad: 1, precio_unitario: 300 },
    ] });
    const l1 = await adicionales.lineasDeLaFactura({ conversionId: W, monto: 1300, conceptoFormacion: CONCEPTO });
    const f = await factura(W, l1, 1300, 9003);
    await q(`UPDATE invoices SET anulada_at = NOW(), motivo_anulacion = 'Prueba: anulada con su abono' WHERE id = $1`, [f]);
    const l2 = await adicionales.lineasDeLaFactura({ conversionId: W, monto: 1300, conceptoFormacion: CONCEPTO });
    expect(l2).toHaveLength(2);
  });

  it('sin adicionales, una línea, como siempre', async () => {
    const W = await venta({ items: [{ product_id: MASTER, descripcion: `${MARCA} Máster`, cantidad: 1, precio_unitario: 900 }] });
    expect(await adicionales.lineasDeLaFactura({ conversionId: W, monto: 900, conceptoFormacion: CONCEPTO }))
      .toEqual([{ descripcion: CONCEPTO, cantidad: 1, precio_unitario: 900 }]);
  });
});

describe('añadida a una venta ya facturada', () => {
  let V; let ITEM;
  beforeAll(async () => {
    V = await venta({ items: [{ product_id: MASTER, descripcion: `${MARCA} Máster`, cantidad: 1, precio_unitario: 1000 }] });
    await q('INSERT INTO conversion_payments (conversion_id, importe, fecha) VALUES ($1, 1000, CURRENT_DATE)', [V]);
    await q('UPDATE conversions SET importe_pagado = 1000 WHERE id = $1', [V]);
    await factura(V, [{ descripcion: CONCEPTO, cantidad: 1, precio_unitario: 1000 }], 1000, 9004);
  });

  it('otro campus no la ve', async () => {
    const r = await request.get(`/api/conversions/${V}/adicionales`).set(como(OTRA));
    expect([403, 404]).toContain(r.status);
  });

  it('se añade con su precio, sube el total y queda de cobro aparte', async () => {
    const r = await request.post(`/api/conversions/${V}/adicionales`).set(como(ADMIN)).send({ servicio: 'apostilla', importe: 280 });
    expect(r.status).toBe(201);
    expect(r.body.data.cobro_aparte).toBe(true);
    ITEM = r.body.data.item_id;
    const [c] = await q('SELECT importe_total FROM conversions WHERE id = $1', [V]);
    expect(Number(c.importe_total)).toBe(1280);
    const g = await request.get(`/api/conversions/${V}/adicionales`).set(como(ADMIN));
    expect(g.body.data.adicionales[0]).toMatchObject({ id: ITEM, importe: 280, cobro_aparte: true, pendiente_de_cobro: 280 });
    expect(g.body.data.disponibles[0]).toMatchObject({ servicio: 'apostilla', precio: 300 });
  });

  it('no se añade dos veces', async () => {
    const r = await request.post(`/api/conversions/${V}/adicionales`).set(como(ADMIN)).send({ importe: 300 });
    expect(r.status).toBe(409);
  });

  it('se crea su ficha en «Apostillas»', async () => {
    await alta.desdeVenta(V);
    const fichas = await q('SELECT id FROM apostillas WHERE conversion_item_id = $1', [ITEM]);
    expect(fichas).toHaveLength(1);
  });

  it('un cobro normal de la venta no se lleva la apostilla de cobro aparte', async () => {
    const l = await adicionales.lineasDeLaFactura({ conversionId: V, monto: 50, conceptoFormacion: CONCEPTO });
    expect(l).toEqual([{ descripcion: CONCEPTO, cantidad: 1, precio_unitario: 50 }]);
  });

  it('su propio cobro: por lo pendiente, y su factura es solo la apostilla', async () => {
    const r = await request.post(`/api/conversions/${V}/adicionales/${ITEM}/cobro`).set(como(ADMIN)).send({ metodo: 'transferencia' });
    expect(r.status).toBe(201);
    const [pago] = await q(`SELECT id, importe, origen, origen_ref FROM conversion_payments WHERE conversion_id = $1 AND origen = 'adicional'`, [V]);
    expect(Number(pago.importe)).toBe(280);
    expect(pago.origen_ref).toBe(String(ITEM));
    const l = await adicionales.lineasDeLaFactura({ conversionId: V, monto: 280, conceptoFormacion: CONCEPTO, paymentId: pago.id });
    expect(l).toEqual([expect.objectContaining({ descripcion: 'Apostilla de La Haya', precio_unitario: 280, conversion_item_id: ITEM })]);
    const again = await request.post(`/api/conversions/${V}/adicionales/${ITEM}/cobro`).set(como(ADMIN)).send({});
    expect(again.status).toBe(409);
  });

  it('cobrada, ya no se puede quitar', async () => {
    const r = await request.delete(`/api/conversions/${V}/adicionales/${ITEM}`).set(como(ADMIN));
    expect(r.status).toBe(409);
  });
});

describe('quitarla antes de facturar', () => {
  it('baja el total y cancela su ficha (no la borra)', async () => {
    const V = await venta({ items: [
      { product_id: MASTER, descripcion: `${MARCA} Máster`, cantidad: 1, precio_unitario: 1000 },
      { product_id: APOSTILLA, descripcion: 'Apostilla de La Haya', cantidad: 1, precio_unitario: 300 },
    ] });
    await alta.desdeVenta(V);
    const [a] = await adicionales.lineasAdicionales(V);
    const r = await request.delete(`/api/conversions/${V}/adicionales/${a.id}`).set(como(ADMIN));
    expect(r.status).toBe(200);
    const [c] = await q('SELECT importe_total FROM conversions WHERE id = $1', [V]);
    expect(Number(c.importe_total)).toBe(1000);
    const fichas = await q(`SELECT estado FROM apostillas WHERE conversion_id = $1`, [V]);
    expect(fichas.map((f) => f.estado)).toEqual(['cancelada']);
  });
});
