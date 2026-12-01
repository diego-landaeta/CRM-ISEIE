import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import crypto from 'node:crypto';

/**
 * CRM-ISEIE#914 (gemela de CRM#1301) · «Devolver a la cola» PAUSA la factura automática de esa venta.
 *
 * Diego, 30/11/2026: tras devolver a la cola la 2026/0325 del 360, la factura
 * automática la volvió a emitir sola a los dos minutos con los mismos datos
 * vacíos («000000»): los datos fiscales de la venta seguían mal. Ahora, al
 * devolverla, la automática de esa venta queda en pausa («revisión», con el
 * código DEVUELTA_A_COLA) hasta que alguien corrija los datos en la venta o
 * quite la pausa desde la cola. La cola lo dice: «En pausa: corrige los datos y
 * emítela».
 *
 *   npx vitest run tests/devolverAColaPausa914.test.js
 */

vi.setConfig({ testTimeout: 90000, hookTimeout: 60000 });

vi.mock('../src/shared/services/brevo.service.js', () => ({
  sendEmail: vi.fn(async () => ({ sent: true })),
}));
vi.mock('../src/modules/invoices/invoices.service.js', async (original) => ({
  ...(await original()),
  generatePDF: vi.fn(async () => ({ bytes: Buffer.from('%PDF-1.4 prueba') })),
}));

const { default: pool } = await import('../src/shared/config/db.js');
const conversionModel = await import('../src/modules/conversions/conversion.model.js');
const fa = await import('../src/modules/factura-automatica/factura-automatica.service.js');
const faModel = await import('../src/modules/factura-automatica/factura-automatica.model.js');
const invModel = await import('../src/modules/invoices/invoices.model.js');

const MARCA = `P1301_${Date.now().toString(36)}`;
const SERIE = `W${crypto.randomBytes(3).toString('hex').toUpperCase()}`.slice(0, 7);
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const one = async (sql, params) => (await q(sql, params))[0];
let HOY; let proyecto; let emisor; let quien;

const LETRAS = 'TRWAGMYFPDXBNJZSQVHLCKE';
let semilla = 20000000 + (Date.now() % 70000000);
const dni = () => { semilla += 1; return `${semilla}${LETRAS[semilla % 23]}`; };

async function venta(nombre, total = 400) {
  const lead = await one(
    `INSERT INTO leads (nombre, email, project_id, identificacion_fiscal, direccion_fiscal,
                        ciudad_fiscal, codigo_postal_fiscal, pais_fiscal)
     VALUES ($1, $2, $3, $4, 'Calle Mayor 1, 2.º B', 'Madrid', '28013', 'España') RETURNING id`,
    [nombre, `${nombre.split(' ')[0].toLowerCase()}.${MARCA.toLowerCase()}@example.com`, proyecto.id, dni()]);
  const v = await conversionModel.create({
    lead_id: lead.id, project_id: proyecto.id, producto_contratado: `${MARCA} curso`,
    importe_total: total, importe_pagado: 0, metodo_pago: 'tarjeta', fecha_conversion: HOY,
  });
  return { ...v, lead_id: lead.id };
}

/** Cobra y deja que la automática la facture con la ficha (como la cargaría la gestora). */
async function cobradaYFacturada(nombre, importe) {
  const v = await venta(nombre);
  const r = await conversionModel.addPayment(v.id, { importe, fecha: HOY, metodo: 'tarjeta' }, { allowDuplicate: true });
  await fa.alCobrar({ conversionId: v.id, paymentId: r.payment.id });
  await fa.datosDeLaGestora(v.id, {});
  const [inv] = await facturasDe(v);
  expect(inv, 'la automática tenía que haberla emitido').toBeTruthy();
  expect(inv.sent_at).toBeNull();
  return { v, pago: r.payment.id, inv };
}

const facturasDe = (v) => q(`SELECT * FROM invoices WHERE conversion_id = $1 AND estado <> 'cancelada' ORDER BY id`, [v.id]);
const filaDe = (v) => one('SELECT * FROM factura_datos_fiscales WHERE conversion_id = $1', [v.id]);
const devolver = (inv) => invModel.eliminarEmitidaPorError(inv.id, {
  motivo: 'NIF del cliente a 000000', userId: quien.id, devolverACola: true,
});

beforeAll(async () => {
  ({ hoy: HOY } = await one('SELECT CURRENT_DATE::text AS hoy'));
  emisor = await one(
    `INSERT INTO invoice_issuers (razon_social, nif, serie, activo) VALUES ($1, 'B12345674', $2, true) RETURNING id`,
    [`${MARCA} S.L.`, SERIE]);
  proyecto = await one(
    `INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id, slug`,
    [MARCA, MARCA.toLowerCase(), MARCA, emisor.id]);
  quien = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id`,
    [`${MARCA} gestora`, `gestora@${MARCA.toLowerCase()}.test`]);
});

beforeEach(() => {
  process.env.FACTURA_AUTOMATICA_ACTIVA = '1';
  process.env.FACTURA_AUTOMATICA_CAMPUS = String(proyecto.id);
  // Que no se envíe: una factura enviada ya no vuelve a la cola.
  process.env.FACTURA_AUTOMATICA_ENVIAR_PDF = '0';
});

afterAll(async () => {
  delete process.env.FACTURA_AUTOMATICA_ACTIVA;
  delete process.env.FACTURA_AUTOMATICA_CAMPUS;
  delete process.env.FACTURA_AUTOMATICA_ENVIAR_PDF;
  const ids = [proyecto?.id].filter(Boolean);
  const ventas = `SELECT id FROM conversions WHERE project_id = ANY($1::int[])`;
  const quita = (sql) => q(sql, [ids]).catch(() => {});
  await quita('DELETE FROM invoices WHERE project_id = ANY($1::int[])');
  await quita('DELETE FROM factura_datos_fiscales WHERE project_id = ANY($1::int[])');
  await quita(`DELETE FROM conversion_installments WHERE conversion_id IN (${ventas})`);
  await quita(`DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`);
  await quita(`DELETE FROM conversion_items WHERE conversion_id IN (${ventas})`);
  await quita(`DELETE FROM commissions WHERE conversion_id IN (${ventas})`);
  await quita('DELETE FROM conversions WHERE project_id = ANY($1::int[])');
  await quita('DELETE FROM lead_interactions WHERE lead_id IN (SELECT id FROM leads WHERE project_id = ANY($1::int[]))');
  await quita('DELETE FROM leads WHERE project_id = ANY($1::int[])');
  await quita('DELETE FROM invoicing_status WHERE project_id = ANY($1::int[])');
  await quita('DELETE FROM invoice_sequences WHERE project_id = ANY($1::int[])');
  await quita('DELETE FROM projects WHERE id = ANY($1::int[])');
  if (quien) {
    await q('DELETE FROM user_activity_log WHERE user_id = $1', [quien.id]).catch(() => {});
    await q('DELETE FROM users WHERE id = $1', [quien.id]).catch(() => {});
  }
  if (emisor) await q('DELETE FROM invoice_issuers WHERE id = $1', [emisor.id]).catch(() => {});
  await pool.end();
});

describe('#1301 · devolverla a la cola pausa la automática de esa venta', () => {
  it('la vuelta siguiente NO la reemite; al corregir los datos en la venta, sí, y con el mismo número', async () => {
    const { v, pago, inv } = await cobradaYFacturada(`Mar Uno ${MARCA}`, 121);

    const r = await devolver(inv);
    expect(r.factura_automatica_en_pausa).toBe(true);
    expect(await facturasDe(v)).toHaveLength(0);

    // En pausa: «revisión», con su código, y la cola lo dice.
    const fila = await filaDe(v);
    expect(fila.estado).toBe('revision');
    expect(fila.ultimo_error).toMatch(/^\[DEVUELTA_A_COLA\]/);
    expect(fila.motivo_revision).toMatch(/000000/);
    const enCola = fa.comoVaEnLaCola((await faModel.estadosDe([v.id])).get(v.id));
    expect(enCola).toMatchObject({ sale_sola: false, motivo_codigo: 'DEVUELTA_A_COLA', motivo: 'En pausa: corrige los datos y emítela' });

    // El cobro está en la cola de siempre, pero la automática no lo coge. La
    // vuelta (`fa.vuelta`) reintenta las ventas de `conCobrosSinFactura` con
    // `emitirPendientes`: esta ya no está en esa lista y, aunque se la llame a
    // mano, no emite. No se llama a la vuelta entera: tocaría las filas de las
    // demás pruebas que corren a la vez en la misma base.
    expect((await faModel.cobrosSinFactura(v.id)).map((c) => c.id)).toContain(pago);
    expect((await faModel.conCobrosSinFactura(5000)).map((f) => f.id)).not.toContain(fila.id);
    await fa.emitirPendientes(fila.id);
    await fa.alCobrar({ conversionId: v.id, paymentId: pago });
    expect(await facturasDe(v)).toHaveLength(0);

    // La gestora corrige los datos en la venta: sale sola, con el mismo número.
    await fa.datosDeLaGestora(v.id, { direccion: 'Calle Corregida 9, 1.º A' });
    const [buena] = await facturasDe(v);
    expect(buena).toBeTruthy();
    expect(buena.payment_id).toBe(pago);
    expect(buena.numero).toBe(inv.numero);
    expect(buena.codigo).toBe(inv.codigo);
    expect(buena.cliente_direccion).toMatch(/Corregida/);
    const despues = await filaDe(v);
    expect(despues.estado).toBe('ficha');
    expect(despues.ultimo_error).toBeNull();
  });

  it('«Quitar la pausa» con los datos ya buenos: sale, con el mismo número; dos veces, no', async () => {
    const { v, pago, inv } = await cobradaYFacturada(`Mar Dos ${MARCA}`, 133);
    await devolver(inv);
    expect(await facturasDe(v)).toHaveLength(0);

    const r = await fa.quitarPausa(v.id);
    expect(r.emitidas).toHaveLength(1);
    const [buena] = await facturasDe(v);
    expect(buena.payment_id).toBe(pago);
    expect(buena.numero).toBe(inv.numero);
    await expect(fa.quitarPausa(v.id)).rejects.toMatchObject({ code: 'NO_EN_PAUSA' });
  });

  it('«Quitar la pausa» con la ficha aún mal: no, dice qué falta y sigue en pausa', async () => {
    const { v, inv } = await cobradaYFacturada(`Mar Tres ${MARCA}`, 144);
    await devolver(inv);
    await q('UPDATE leads SET identificacion_fiscal = NULL WHERE id = $1', [v.lead_id]);
    await expect(fa.quitarPausa(v.id)).rejects.toMatchObject({ code: 'FALTAN_DATOS' });
    expect((await filaDe(v)).estado).toBe('revision');
    expect(await facturasDe(v)).toHaveLength(0);
  });
});
