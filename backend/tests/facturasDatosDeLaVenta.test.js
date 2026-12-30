import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import crypto from 'node:crypto';

/**
 * Las facturas de una misma venta salen con los mismos datos (#1249).
 *
 * La factura de cada cuota copiaba la ficha del prospecto. Con la ficha sin
 * rellenar salía con NIF «—», aunque la anterior de la venta ya lo llevara.
 * ANTES del arreglo fallan la primera y la segunda. Con base real.
 */
vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });
vi.mock('../src/shared/services/brevo.service.js', () => ({ sendEmail: vi.fn(async () => ({ sent: true })) }));

const { default: pool } = await import('../src/shared/config/db.js');
const conversionModel = await import('../src/modules/conversions/conversion.model.js');
const INV = await import('../src/modules/invoices/invoices.model.js');

const MARCA = `DV${Date.now().toString(36)}`;
const SERIE = `V${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const hoy = new Date().toISOString().slice(0, 10);
const NIF = '48291637D';
let campus;
let emisor;
let usuario;

async function venta(ficha = {}) {
  const [lead] = await q(
    `INSERT INTO leads (nombre, email, project_id, pais_fiscal, identificacion_fiscal, direccion_fiscal)
     VALUES ($1, $2, $3, 'España', $4, $5) RETURNING id`,
    [`${MARCA} alumna`, `${crypto.randomBytes(4).toString('hex')}@ejemplo.test`, campus.id, ficha.nif || null, ficha.direccion || null]);
  const v = await conversionModel.create({
    lead_id: lead.id, project_id: campus.id, producto_contratado: `${MARCA} curso`,
    importe_total: 600, importe_pagado: 0, metodo_pago: 'transferencia', fecha_conversion: hoy, iva_incluido: true,
  });
  return v.id;
}
async function cobraYFactura(ventaId, importe) {
  const { payment } = await conversionModel.addPayment(ventaId, { importe, fecha: hoy, metodo: 'transferencia' }, { allowDuplicate: true });
  const { id } = await INV.emitirFacturaDePago(ventaId, { paymentId: payment.id, importe, confirmarDuplicada: true }, usuario.id);
  return (await q('SELECT * FROM invoices WHERE id = $1', [id]))[0];
}
// Lo que hoy pasa en producción: la factura lleva los datos y la ficha no.
const poner = (id, d) => q(
  `UPDATE invoices SET cliente_nombre = COALESCE($2, cliente_nombre), cliente_nif = COALESCE($3, cliente_nif),
          cliente_direccion = COALESCE($4, cliente_direccion), cliente_ciudad = COALESCE($5, cliente_ciudad),
          cliente_cp = COALESCE($6, cliente_cp), cliente_pais = 'España' WHERE id = $1`,
  [id, d.nombre || null, d.nif || null, d.direccion || null, d.ciudad || null, d.cp || null]);
const sinDato = (v) => ['', '—'].includes(String(v ?? '').trim());

beforeAll(async () => {
  [emisor] = await q(
    `INSERT INTO invoice_issuers (razon_social, nif, serie, activo) VALUES ($1, 'B12345674', $2, true) RETURNING id`, [`${MARCA} S.L.`, SERIE]);
  [campus] = await q(
    'INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [MARCA, MARCA.toLowerCase(), MARCA, emisor.id]);
  [usuario] = await q(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'admin') RETURNING id`,
    [`${MARCA} admin`, `admin@${MARCA.toLowerCase()}.test`]);
});

afterAll(async () => {
  if (campus) {
    const ventas = `SELECT id FROM conversions WHERE project_id = ${Number(campus.id)}`;
    for (const sql of [
      `DELETE FROM invoices WHERE project_id = ${Number(campus.id)}`,
      `DELETE FROM conversion_installments WHERE conversion_id IN (${ventas})`,
      `DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`,
      `DELETE FROM conversion_items WHERE conversion_id IN (${ventas})`,
      `DELETE FROM commissions WHERE conversion_id IN (${ventas})`,
      `DELETE FROM conversions WHERE project_id = ${Number(campus.id)}`,
      `DELETE FROM lead_interactions WHERE lead_id IN (SELECT id FROM leads WHERE project_id = ${Number(campus.id)})`,
      `DELETE FROM leads WHERE project_id = ${Number(campus.id)}`,
      `DELETE FROM invoice_sequences WHERE serie = '${SERIE}'`,
      `DELETE FROM user_activity_log WHERE user_id = ${Number(usuario?.id || 0)}`,
      `DELETE FROM users WHERE id = ${Number(usuario?.id || 0)}`,
      `DELETE FROM projects WHERE id = ${Number(campus.id)}`,
      `DELETE FROM invoice_issuers WHERE id = ${Number(emisor.id)}`,
    ]) await q(sql).catch(() => {});
  }
  await pool.end();
});

describe('la factura de una cuota usa los datos de la anterior de la misma venta', () => {
  it('con la ficha vacía, sale con nombre, NIF y dirección de la anterior', async () => {
    const v = await venta();
    const primera = await cobraYFactura(v, 100);
    expect(sinDato(primera.cliente_nif)).toBe(true);
    await poner(primera.id, { nombre: 'Empresa Pagadora SL', nif: NIF, direccion: 'Calle del Olmo 3', ciudad: 'Madrid', cp: '28005' });
    const segunda = await cobraYFactura(v, 150);
    expect(segunda.id).not.toBe(primera.id);
    expect(segunda).toMatchObject({
      cliente_nombre: 'Empresa Pagadora SL', cliente_nif: NIF, cliente_direccion: 'Calle del Olmo 3',
      cliente_ciudad: 'Madrid', cliente_cp: '28005',
    });
  });

  it('una factura intermedia sin datos no corta la cadena', async () => {
    const v = await venta();
    const a = await cobraYFactura(v, 100);
    const b = await cobraYFactura(v, 120);
    await poner(a.id, { nif: NIF, direccion: 'Calle del Olmo 3' });
    expect(sinDato(b.cliente_nif)).toBe(true);
    const c = await cobraYFactura(v, 150);
    expect(c).toMatchObject({ cliente_nif: NIF, cliente_direccion: 'Calle del Olmo 3' });
  });

  it('la ficha manda: con otro NIF en la factura anterior no se mezclan datos', async () => {
    const v = await venta({ nif: 'X1234567L' });
    const a = await cobraYFactura(v, 100);
    await poner(a.id, { nombre: 'Otra Persona', nif: NIF, direccion: 'Calle Ajena 9' });
    const b = await cobraYFactura(v, 150);
    expect(b.cliente_nif).toBe('X1234567L');
    expect(b.cliente_nombre).toBe(`${MARCA} alumna`);
    expect(sinDato(b.cliente_direccion)).toBe(true);
  });

  it('ficha con dirección y sin NIF: si paga una empresa, la dirección es la de la empresa', async () => {
    const v = await venta({ direccion: 'Av. Siempre Viva 7' });
    const a = await cobraYFactura(v, 100);
    await poner(a.id, { nombre: 'Empresa Pagadora SL', nif: NIF, direccion: 'Calle del Olmo 3', ciudad: 'Madrid', cp: '28005' });
    expect(await cobraYFactura(v, 150)).toMatchObject({
      cliente_nombre: 'Empresa Pagadora SL', cliente_nif: NIF, cliente_direccion: 'Calle del Olmo 3', cliente_ciudad: 'Madrid',
    });
  });

  it('si la factura no tiene dirección, la de la ficha solo vale para la misma persona', async () => {
    const otra = await venta({ direccion: 'Av. Siempre Viva 7' });
    const a = await cobraYFactura(otra, 100);
    await q("UPDATE invoices SET cliente_direccion = '—' WHERE id = $1", [a.id]);
    await poner(a.id, { nombre: 'Empresa Pagadora SL', nif: NIF });
    const deEmpresa = await cobraYFactura(otra, 150);
    expect(deEmpresa.cliente_nif).toBe(NIF);
    expect(sinDato(deEmpresa.cliente_direccion)).toBe(true);

    const misma = await venta({ direccion: 'Av. Siempre Viva 7' });
    const b = await cobraYFactura(misma, 100);
    await q("UPDATE invoices SET cliente_direccion = '—' WHERE id = $1", [b.id]);
    await poner(b.id, { nif: NIF });
    expect(await cobraYFactura(misma, 150)).toMatchObject({ cliente_nif: NIF, cliente_direccion: 'Av. Siempre Viva 7' });
  });

  it('una factura anulada no presta sus datos, ni la de otra venta', async () => {
    const otra = await venta();
    await poner((await cobraYFactura(otra, 100)).id, { nif: NIF, direccion: 'Calle Ajena 9' });
    const v = await venta();
    const a = await cobraYFactura(v, 100);
    await poner(a.id, { nif: NIF, direccion: 'Calle del Olmo 3' });
    await q('UPDATE invoices SET anulada_at = NOW(), motivo_anulacion = $2 WHERE id = $1', [a.id, 'Prueba']);
    const b = await cobraYFactura(v, 150);
    expect(sinDato(b.cliente_nif)).toBe(true);
    expect(sinDato(b.cliente_direccion)).toBe(true);
  });
});
