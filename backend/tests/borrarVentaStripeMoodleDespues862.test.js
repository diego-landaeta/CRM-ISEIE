import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

/**
 * CRM-ISEIE#862 (gemela CRM-ISEIE#862) · revisión de Diego (28/11): las cuotas de
 * Stripe y la matrícula de Moodle se cancelaban ANTES de la comprobación con la
 * venta bloqueada (FOR UPDATE). Si entre la comprobación previa y el borrado
 * entraba una factura, el 409 llegaba con Stripe y Moodle ya cancelados y la
 * venta viva. Ahora van dentro del borrado, después de la comprobación
 * bloqueada; y la nota «Compra eliminada», cuando ya se ha borrado.
 *
 *   npx vitest run tests/borrarVentaStripeMoodleDespues862.test.js
 */

const h = vi.hoisted(() => ({ trasLaPrevia: null, stripe: null }));

// Stripe no se llama de verdad: se apunta cuándo se cancelarían las cuotas.
vi.mock('../src/modules/links-pago/links-pago.cobro-auto.js', async (importOriginal) => ({
  ...(await importOriginal()),
  antesDeBorrarLaVenta: (...a) => h.stripe(...a),
}));
// La carrera: algo entra justo después de la comprobación previa (la que no bloquea).
vi.mock('../src/modules/conversions/cobro-facturado.js', async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    negarSiLaVentaNoSeBorra: async (client, id, opts = {}) => {
      await orig.negarSiLaVentaNoSeBorra(client, id, opts);
      if (!opts.bloquear && h.trasLaPrevia) await h.trasLaPrevia(id);
    },
  };
});

const { default: pool } = await import('../src/shared/config/db.js');
const conversionModel = await import('../src/modules/conversions/conversion.model.js');
const conversionService = await import('../src/modules/conversions/conversion.service.js');

const MARCA = `S862${Date.now().toString(36)}`;
const SERIE = `S${Date.now().toString(36).slice(-6)}`;
const ANO = new Date().getFullYear();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const existeVenta = async (id) => !!(await one('SELECT 1 FROM conversions WHERE id = $1', [id]));
const estadoMatricula = async (id) => (await one('SELECT estado FROM matriculas_moodle WHERE id = $1', [id]))?.estado;
const VIGENTE = ['programada', 'lista', 'fallo'];
const notas = async () => Number((await one(
  `SELECT COUNT(*)::int AS n FROM lead_interactions WHERE lead_id = $1 AND nota LIKE 'Compra eliminada%'`, [lead.id])).n);

let P; let GESTORA; let lead; let numero = 0;
const activaAntes = process.env.MATRICULA_MOODLE_ACTIVA;

async function ventaConMatricula() {
  const v = await conversionModel.create({
    lead_id: lead.id, project_id: P, producto_contratado: `${MARCA} curso`,
    importe_total: 300, importe_pagado: 0, metodo_pago: 'transferencia', fecha_conversion: '2026-11-02', iva_incluido: true,
  });
  await conversionModel.addPayment(v.id, { importe: 100, fecha: '2026-11-03', metodo: 'transferencia' }, { allowDuplicate: true });
  // Con el interruptor encendido, el cobro ya puede haberla programado.
  const m = (await one(
    `SELECT id FROM matriculas_moodle WHERE conversion_id = $1 AND estado IN ('programada', 'lista', 'fallo')`, [v.id]))
    || await one(
      `INSERT INTO matriculas_moodle (conversion_id, lead_id, project_id, estado, programada_para)
       VALUES ($1, $2, $3, 'programada', NOW() + INTERVAL '1 day') RETURNING id`, [v.id, lead.id, P]);
  return { v, matricula: m.id };
}
const facturaDe = (ventaId) => {
  numero += 1;
  return one(
    `INSERT INTO invoices (project_id, conversion_id, lead_id, ano, serie, numero, codigo, tipo, estado, fecha_emision,
                           cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                           items, base_imponible, iva_pct, iva_importe, total)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'normal', 'emitida', CURRENT_DATE, 'x', 'X1234567L',
             'Calle 1', 'Madrid', '28001', 'España', '[]'::jsonb, 300, 0, 0, 300) RETURNING codigo`,
    [P, ventaId, lead.id, ANO, SERIE, numero, `${SERIE}-${ANO}/${numero}`]);
};
const borrar = (v) => conversionService.remove(v.id, { reason: 'duplicada', userId: GESTORA.id });

beforeAll(async () => {
  process.env.MATRICULA_MOODLE_ACTIVA = '1';
  P = (await one(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} campus`, MARCA.toLowerCase(), `${MARCA}-k`])).id;
  GESTORA = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id`,
    [`${MARCA} gestora`, `gestora@${MARCA.toLowerCase()}.test`]);
  lead = await one(`INSERT INTO leads (nombre, project_id, responsable_id) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} alumno`, P, GESTORA.id]);
}, 60000);

afterAll(async () => {
  if (activaAntes === undefined) delete process.env.MATRICULA_MOODLE_ACTIVA; else process.env.MATRICULA_MOODLE_ACTIVA = activaAntes;
  const ventas = `SELECT id FROM conversions WHERE project_id = ${Number(P)}`;
  for (const sql of [
    `DELETE FROM matriculas_moodle WHERE project_id = ${Number(P)}`,
    `DELETE FROM invoices WHERE project_id = ${Number(P)}`,
    `DELETE FROM invoice_sequences WHERE project_id = ${Number(P)}`,
    `DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`,
    `DELETE FROM conversion_items WHERE conversion_id IN (${ventas})`,
    `DELETE FROM conversions WHERE project_id = ${Number(P)}`,
    `DELETE FROM lead_interactions WHERE lead_id = ${Number(lead?.id || 0)}`,
    `DELETE FROM lead_status_history WHERE lead_id = ${Number(lead?.id || 0)}`,
    `DELETE FROM leads WHERE project_id = ${Number(P)}`,
    `DELETE FROM users WHERE id = ${Number(GESTORA?.id || 0)}`,
    `DELETE FROM projects WHERE id = ${Number(P)}`,
  ]) {
    try { await q(sql); } catch { /* sigue limpiando */ }
  }
  await pool.end();
}, 60000);

describe('#862 · Stripe y Moodle, después de la comprobación con la venta bloqueada', () => {
  beforeEach(() => { h.trasLaPrevia = null; h.stripe = vi.fn(async () => {}); });

  it('si entra una factura tras la comprobación previa: 409, y ni Stripe ni Moodle ni la nota', async () => {
    const { v, matricula } = await ventaConMatricula();
    const antes = await notas();
    h.trasLaPrevia = async (id) => { if (id === v.id) await facturaDe(id); };
    await expect(borrar(v)).rejects.toMatchObject({ statusCode: 409, code: 'SALE_HAS_INVOICE' });
    expect(h.stripe).not.toHaveBeenCalled();
    expect(VIGENTE).toContain(await estadoMatricula(matricula));
    expect(await notas()).toBe(antes);
    expect(await existeVenta(v.id)).toBe(true);
  });

  it('sin nada que lo impida: se cancelan las cuotas de Stripe y la matrícula, se borra y queda la nota', async () => {
    const { v, matricula } = await ventaConMatricula();
    const antes = await notas();
    await borrar(v);
    expect(h.stripe).toHaveBeenCalledTimes(1);
    expect(h.stripe.mock.calls[0][0]).toBe(v.id);
    expect(await estadoMatricula(matricula)).toBe('cancelada');
    expect(await existeVenta(v.id)).toBe(false);
    expect(await notas()).toBe(antes + 1);
  });

  it('si Stripe no deja cancelar: la venta sigue, la matrícula también y no hay nota', async () => {
    const { v, matricula } = await ventaConMatricula();
    const antes = await notas();
    h.stripe = vi.fn(async () => {
      const e = new Error('Esta venta tiene cuotas programadas en Stripe y no se han podido cancelar.');
      e.statusCode = 409; e.code = 'COBRO_AUTO_SIN_CANCELAR';
      throw e;
    });
    await expect(borrar(v)).rejects.toMatchObject({ code: 'COBRO_AUTO_SIN_CANCELAR' });
    expect(await existeVenta(v.id)).toBe(true);
    expect(VIGENTE).toContain(await estadoMatricula(matricula));
    expect(await notas()).toBe(antes);
  });
});
