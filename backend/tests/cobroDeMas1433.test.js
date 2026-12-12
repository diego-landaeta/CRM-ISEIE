import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pool from '../src/shared/config/db.js';
import * as conversionModel from '../src/modules/conversions/conversion.model.js';
import * as conversionService from '../src/modules/conversions/conversion.service.js';

/**
 * CRM#1433 (gemela CRM-ISEIE#1024) · Al apuntar a mano un cobro suelto que
 * deja la venta con más cobrado que su total, antes se bloqueaba sin salida
 * (400 OVERPAY, sin poder confirmar). Ahora avisa (409 COBRO_DE_MAS, con el
 * total/cobrado para el mensaje) y, con `permitir_cobrar_de_mas: true`, se
 * puede apuntar igual — como ya pasa con el duplicado (#766/#888).
 */

const MARCA = `CDM1433_${Date.now().toString(36)}`;
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
let proyecto;
let lead;

async function venta(importe_total) {
  return conversionModel.create({
    lead_id: lead.id, project_id: proyecto.id, producto_contratado: `${MARCA} curso`,
    importe_total, importe_pagado: 0, metodo_pago: 'tarjeta', fecha_conversion: '2026-12-01',
    iva_incluido: true,
  });
}

beforeAll(async () => {
  [proyecto] = await q(
    `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [MARCA, MARCA.toLowerCase(), MARCA]
  );
  [lead] = await q(`INSERT INTO leads (nombre, project_id) VALUES ($1, $2) RETURNING id`, [MARCA, proyecto.id]);
});

afterAll(async () => {
  if (proyecto) {
    const ventas = `SELECT id FROM conversions WHERE project_id = ${Number(proyecto.id)}`;
    await q(`DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`);
    await q(`DELETE FROM conversion_items WHERE conversion_id IN (${ventas})`);
    await q(`DELETE FROM conversions WHERE project_id = $1`, [proyecto.id]);
    await q('DELETE FROM leads WHERE project_id = $1', [proyecto.id]);
    await q('DELETE FROM projects WHERE id = $1', [proyecto.id]);
  }
  await pool.end();
});

describe('#1433 · aviso antes de guardar un cobro suelto que pasa del total', () => {
  it('sin permitir_cobrar_de_mas: 409 COBRO_DE_MAS con el total y lo ya cobrado, y no crea el pago', async () => {
    const v = await venta(500);
    let err;
    try {
      await conversionService.addPayment(v.id, { importe: 600, fecha: '2026-12-01' });
    } catch (e) { err = e; }
    expect(err, 'debía lanzar un error').toBeTruthy();
    expect(err.statusCode).toBe(409);
    expect(err.code).toBe('COBRO_DE_MAS');
    expect(err.data).toMatchObject({ total: 500, cobrado: 0 });
    expect(err.message).toMatch(/100\.00 EUR de más/);

    const pagos = await q('SELECT id FROM conversion_payments WHERE conversion_id = $1', [v.id]);
    expect(pagos).toHaveLength(0);
  });

  it('con permitir_cobrar_de_mas: true, se apunta igual', async () => {
    const v = await venta(500);
    const r = await conversionService.addPayment(v.id, { importe: 600, fecha: '2026-12-01', permitir_cobrar_de_mas: true });
    expect(r).toBeTruthy();
    const [{ cobrado }] = await q(
      'SELECT COALESCE(SUM(importe), 0)::float8 AS cobrado FROM conversion_payments WHERE conversion_id = $1', [v.id]);
    expect(cobrado).toBe(600);
  });

  it('un cobro que no pasa del total sigue guardándose igual que siempre (sin aviso)', async () => {
    const v = await venta(500);
    const r = await conversionService.addPayment(v.id, { importe: 300, fecha: '2026-12-01' });
    expect(r).toBeTruthy();
    const [{ cobrado }] = await q(
      'SELECT COALESCE(SUM(importe), 0)::float8 AS cobrado FROM conversion_payments WHERE conversion_id = $1', [v.id]);
    expect(cobrado).toBe(300);
  });
});
