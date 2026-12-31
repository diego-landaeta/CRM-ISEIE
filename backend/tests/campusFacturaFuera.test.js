import { describe, it, expect, beforeAll, afterAll } from 'vitest';

/**
 * El campus que factura fuera del CRM: sus ventas y cobros entran igual, pero no
 * se emite ninguna factura ni sus cobros esperan en la cola. Contra la base local.
 */
const { query } = await import('../src/shared/config/db.js');
const model = await import('../src/modules/invoices/invoices.model.js');
const { facturarCobroDeStripe } = await import('../src/modules/invoices/factura-stripe.js');
const { updateConfigSchema } = await import('../src/modules/invoices/invoices.validation.js');

const MARCA = `FUERA${Date.now().toString(36)}`;
const uno = async (sql, p) => (await query(sql, p)).rows[0];
const ids = {};

async function campus(clave) {
  ids[clave] = (await uno(
    `INSERT INTO projects (nombre, slug, webhook_api_key, created_at) VALUES ($1, $2, $3, NOW() - interval '1 year') RETURNING id`,
    [`${MARCA} ${clave}`, `${MARCA}-${clave}`.toLowerCase(), `${MARCA}-${clave}`])).id;
  const l = await uno(`INSERT INTO leads (project_id, nombre, email, status) VALUES ($1, $2, $3, 'convertido') RETURNING id`,
    [ids[clave], `${MARCA} Alumna`, `${MARCA}.${clave}@example.com`.toLowerCase()]);
  const v = await uno(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion)
     VALUES ($1, $2, 'Curso de prueba', 100, 100, CURRENT_DATE) RETURNING id`, [l.id, ids[clave]]);
  const c = await uno(`INSERT INTO conversion_payments (conversion_id, importe, fecha, metodo) VALUES ($1, 100, CURRENT_DATE, 'tarjeta') RETURNING id`, [v.id]);
  ids[`${clave}_venta`] = v.id; ids[`${clave}_cobro`] = c.id;
}
const enCola = async (clave) => (await model.listPagosSinFactura(ids[clave])).map((p) => Number(p.payment_id));
const facturas = async (clave) => (await uno('SELECT COUNT(*)::int AS n FROM invoices WHERE project_id = $1', [ids[clave]])).n;

beforeAll(async () => {
  await campus('fuera'); await campus('dentro');
  await model.updateProjectFacturacionConfig(ids.fuera, { facturaFueraCrm: true });
}, 60000);
afterAll(async () => {
  for (const c of ['fuera', 'dentro']) {
    try { await query('DELETE FROM invoices WHERE project_id = $1', [ids[c]]); } catch { /* sigue */ }
    try { await query('DELETE FROM projects WHERE id = $1', [ids[c]]); } catch { /* sigue */ }
  }
});

describe('campus que factura fuera del CRM', () => {
  it('de serie, ningún campus: solo el que se marca', async () => {
    expect((await uno('SELECT factura_fuera_crm AS f FROM projects WHERE id = $1', [ids.dentro])).f).toBe(false);
    expect((await model.getProjectInvoicerData(ids.fuera)).factura_fuera_crm).toBe(true);
    expect(updateConfigSchema.safeParse({ projectId: 1, facturaFueraCrm: true }).data.facturaFueraCrm).toBe(true);
  });

  it('sus cobros no están en la cola; los de los demás, sí', async () => {
    expect(await enCola('fuera')).toEqual([]);
    expect(await enCola('dentro')).toContain(Number(ids.dentro_cobro));
  });

  it('un cobro de Stripe no saca factura', async () => {
    expect(await facturarCobroDeStripe(ids.fuera_venta, ids.fuera_cobro)).toBeNull();
    expect(await facturas('fuera')).toBe(0);
  });

  it('tampoco a mano: 409 y sin gastar número', async () => {
    await expect(model.emitirFacturaDePago(ids.fuera_venta, { paymentId: ids.fuera_cobro, importe: 100 }))
      .rejects.toMatchObject({ code: 'CAMPUS_FACTURA_FUERA', statusCode: 409 });
    expect(await facturas('fuera')).toBe(0);
  });

  it('guardar otro ajuste no lo desmarca, y desmarcarlo devuelve el cobro a la cola', async () => {
    await model.updateProjectFacturacionConfig(ids.fuera, { serieDefault: 'A' });
    expect(await enCola('fuera')).toEqual([]);
    await model.updateProjectFacturacionConfig(ids.fuera, { facturaFueraCrm: false });
    expect(await enCola('fuera')).toContain(Number(ids.fuera_cobro));
  });
});
