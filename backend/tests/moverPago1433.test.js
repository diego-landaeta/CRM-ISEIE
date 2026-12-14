import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import pool from '../src/shared/config/db.js';
import * as conversionModel from '../src/modules/conversions/conversion.model.js';
import * as conversionService from '../src/modules/conversions/conversion.service.js';
import * as installmentsModel from '../src/modules/conversions/installments.model.js';

/**
 * CRM#1433 (gemela CRM-ISEIE#1024) · «Unir el cobro a otra venta»: cuando una
 * venta quedó cobrada de más por un cobro que en realidad era de otra, se
 * puede mover el `conversion_payment` de una venta a otra.
 *
 *   · mueve el cobro: baja lo cobrado de origen, sube lo de destino;
 *   · si estaba enlazado a una cuota de origen, esa cuota vuelve a pendiente;
 *   · un cobro con factura no se mueve (misma regla que «Eliminar pago», #858);
 *   · RBAC: una gestora no mueve pagos ajenos ni los manda a una venta ajena.
 */

const MARCA = `MP1433_${Date.now().toString(36)}`;
const ANO = new Date().getFullYear();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
let P; let lead; let numeroFactura = 0;

async function venta(importe_total = 500) {
  return conversionModel.create({
    lead_id: lead.id, project_id: P, producto_contratado: `${MARCA} curso`,
    importe_total, importe_pagado: 0, metodo_pago: 'transferencia', fecha_conversion: '2026-12-01',
    iva_incluido: true,
  });
}
async function cobroSuelto(v, importe) {
  const r = await conversionModel.addPayment(v.id, { importe, fecha: '2026-12-01', metodo: 'transferencia' }, { allowDuplicate: true });
  return r.payment;
}
async function facturaDe(v, paymentId, importe) {
  numeroFactura += 1;
  const serie = `MP${Date.now().toString(36).slice(-6)}`;
  return one(
    `INSERT INTO invoices (project_id, conversion_id, lead_id, payment_id, ano, serie, numero, codigo, tipo, estado,
                           fecha_emision, cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                           items, base_imponible, iva_pct, iva_importe, total)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'normal', 'pagada', CURRENT_DATE, $9, 'X1234567L',
             'Calle 1', 'Madrid', '28001', 'España', $10::jsonb, $11, 0, 0, $11) RETURNING id, codigo`,
    [P, v.id, lead.id, paymentId, ANO, serie, numeroFactura, `${serie}-${ANO}/${String(numeroFactura).padStart(4, '0')}`,
     `${MARCA} Cliente`, JSON.stringify([{ descripcion: 'Curso', cantidad: 1, precio_unitario: importe }]), importe]);
}
const cobradoDe = async (id) => Number((await one(
  'SELECT COALESCE(SUM(importe), 0)::float8 AS c FROM conversion_payments WHERE conversion_id = $1', [id])).c);

beforeAll(async () => {
  P = (await one(
    `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} campus`, MARCA.toLowerCase(), `${MARCA}-k`])).id;
  lead = await one(`INSERT INTO leads (nombre, project_id) VALUES ($1, $2) RETURNING id`, [`${MARCA} alumno`, P]);
}, 30000);

afterAll(async () => {
  if (P) {
    const ventas = `SELECT id FROM conversions WHERE project_id = ${Number(P)}`;
    await q(`DELETE FROM invoices WHERE project_id = $1`, [P]).catch(() => {});
    await q(`DELETE FROM conversion_installments WHERE conversion_id IN (${ventas})`).catch(() => {});
    await q(`DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`).catch(() => {});
    await q(`DELETE FROM conversion_items WHERE conversion_id IN (${ventas})`).catch(() => {});
    await q('DELETE FROM conversions WHERE project_id = $1', [P]).catch(() => {});
    await q('DELETE FROM leads WHERE project_id = $1', [P]).catch(() => {});
    await q('DELETE FROM projects WHERE id = $1', [P]).catch(() => {});
  }
  await pool.end();
});

describe('#1433 · mover un cobro de una venta a otra (servicio)', () => {
  it('mueve el cobro: baja lo cobrado de origen, sube lo de destino', async () => {
    const a = await venta(500);
    const b = await venta(500);
    const pago = await cobroSuelto(a, 300);

    const r = await conversionService.movePayment(pago.id, b.id);
    expect(r).toMatchObject({ payment_id: pago.id, importe: 300, origen_id: a.id, destino_id: b.id });
    expect(await cobradoDe(a.id)).toBe(0);
    expect(await cobradoDe(b.id)).toBe(300);
  });

  it('si estaba enlazado a una cuota de origen, esa cuota vuelve a pendiente', async () => {
    const a = await venta(500);
    const b = await venta(500);
    const [cuota] = await q(
      `INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento)
       VALUES ($1, 1, 200, '2026-12-01') RETURNING id`, [a.id]);
    await installmentsModel.markPaid(cuota.id, { fecha_cobro: '2026-12-01', importe_cobrado: 200, metodo: 'transferencia' });
    const { payment_id: paymentId } = await one('SELECT payment_id FROM conversion_installments WHERE id = $1', [cuota.id]);
    expect(paymentId).toBeTruthy();

    await conversionService.movePayment(paymentId, b.id);

    const cuotaDespues = await one(
      'SELECT fecha_cobro, importe_cobrado, payment_id FROM conversion_installments WHERE id = $1', [cuota.id]);
    expect(cuotaDespues).toMatchObject({ fecha_cobro: null, importe_cobrado: null, payment_id: null });
    expect(await cobradoDe(b.id)).toBe(200);
  });

  it('un cobro con factura vigente no se puede mover', async () => {
    const a = await venta(500);
    const b = await venta(500);
    const pago = await cobroSuelto(a, 300);
    await facturaDe(a, pago.id, 300);

    await expect(conversionService.movePayment(pago.id, b.id)).rejects.toMatchObject({ statusCode: 409, code: 'PAYMENT_HAS_INVOICE' });
    expect(await cobradoDe(a.id)).toBe(300);
    expect(await cobradoDe(b.id)).toBe(0);
  });

  it('la venta destino no existe: 404', async () => {
    const a = await venta(500);
    const pago = await cobroSuelto(a, 300);
    await expect(conversionService.movePayment(pago.id, 999999999)).rejects.toMatchObject({ statusCode: 404, code: 'CONVERSION_NOT_FOUND' });
  });
});

const request = supertest(app);
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

describe('#1433 · RBAC al mover un cobro (HTTP)', () => {

  it('un cobro ajeno da 404 (igual que una venta ajena, no 403: CRM-ISEIE#966)', async () => {
    const [gestoraA] = await q(
      `INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id, role`,
      [`${MARCA} gestoraA`, `gestoraA@${MARCA.toLowerCase()}.test`]);
    const [gestoraB] = await q(
      `INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id, role`,
      [`${MARCA} gestoraB`, `gestoraB@${MARCA.toLowerCase()}.test`]);
    await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2), ($3, $2)', [gestoraA.id, P, gestoraB.id]);
    const [leadA] = await q(
      `INSERT INTO leads (nombre, project_id, responsable_id) VALUES ($1, $2, $3) RETURNING id`,
      [`${MARCA} alumno A`, P, gestoraA.id]);
    const [leadB] = await q(
      `INSERT INTO leads (nombre, project_id, responsable_id) VALUES ($1, $2, $3) RETURNING id`,
      [`${MARCA} alumno B`, P, gestoraB.id]);

    // `create()` no guarda `vendedora_id` (va por «reparto»): aquí la dueña
    // es, como en el RBAC real, la responsable del prospecto.
    const deA = await conversionModel.create({
      lead_id: leadA.id, project_id: P, producto_contratado: `${MARCA} de A`, importe_total: 500,
      importe_pagado: 0, metodo_pago: 'transferencia', fecha_conversion: '2026-12-01', iva_incluido: true,
    });
    const deB = await conversionModel.create({
      lead_id: leadB.id, project_id: P, producto_contratado: `${MARCA} de B`, importe_total: 500,
      importe_pagado: 0, metodo_pago: 'transferencia', fecha_conversion: '2026-12-01', iva_incluido: true,
    });
    const pagoDeA = await cobroSuelto(deA, 100);
    const pagoDeB = await cobroSuelto(deB, 100);

    // Un cobro de B: `pagoPorId` ya lo bloquea antes de llegar al controller.
    const ajeno = await request.patch(`/api/conversions/payments/${pagoDeB.id}/mover`).set(como(gestoraA)).send({ conversion_id: deA.id });
    expect(ajeno.status, JSON.stringify(ajeno.body)).toBe(404);

    // Un cobro SUYO, pero mandado a una venta que no es suya: 403 por el destino.
    const destinoAjeno = await request.patch(`/api/conversions/payments/${pagoDeA.id}/mover`).set(como(gestoraA)).send({ conversion_id: deB.id });
    expect(destinoAjeno.status, JSON.stringify(destinoAjeno.body)).toBe(403);
    expect(destinoAjeno.body.code).toBe('FORBIDDEN_CONVERSION');
  });
});
