import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import crypto from 'node:crypto';

/**
 * CRM-ISEIE#1062 (gemela CRM#1451, Diego 07/12/2026): el número de factura lo da
 * el CRM al llegar el cobro, y el Excel lo copia.
 *
 * Lo que pasaba: con la factura automática encendida, una venta que ya tenía
 * facturas (hechas a mano o de antes de la automática) se quedaba fuera. Sus
 * cobros nuevos iban a la cola y alguien les ponía el número a mano, mientras
 * en el Excel ya se había apuntado otro. En producción, del 26/11 al 07/12, de
 * 37 facturas solo 12 salieron solas.
 *
 * Lo que se defiende:
 *   · el cobro nuevo de una venta ya facturada sale solo, con la ficha, sin
 *     escribir al alumno;
 *   · lo que le falte a la ficha se toma de la última factura de la venta;
 *   · sin datos válidos en ningún sitio, a revisión (no sale con datos malos);
 *   · «no requiere factura» no se toca;
 *   · la automática solo factura lo que está en la COLA: un cobro anterior a
 *     «al día hasta» no lleva factura, tampoco sola.
 */

vi.setConfig({ testTimeout: 90000, hookTimeout: 60000 });

const correos = [];
vi.mock('../src/shared/services/brevo.service.js', () => ({
  sendEmail: vi.fn(async (c) => { correos.push(c); return { sent: true }; }),
}));
vi.mock('../src/modules/invoices/invoices.service.js', async (original) => ({
  ...(await original()),
  puedeFacturarAhora: vi.fn(async () => true),
  generatePDF: vi.fn(async () => ({ bytes: Buffer.from('%PDF-1.4 prueba') })),
}));

const { default: pool } = await import('../src/shared/config/db.js');
const conversionModel = await import('../src/modules/conversions/conversion.model.js');
const fa = await import('../src/modules/factura-automatica/factura-automatica.service.js');
const faModel = await import('../src/modules/factura-automatica/factura-automatica.model.js');
const { documentoAlCobrar } = await import('../src/modules/conversions/documento-del-cobro.js');

const MARCA = `F1451_${Date.now().toString(36)}`;
const SERIE = `U${crypto.randomBytes(3).toString('hex').toUpperCase()}`.slice(0, 7);
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const hoy = new Date().toISOString().slice(0, 10);
let proyecto; let emisor; let numero = 9100;

const FICHA = {
  nombre: 'Carla Gómez Ruiz', email: 'carla.1451@example.com', identificacion_fiscal: '12345678Z',
  direccion_fiscal: 'Calle Mayor 1, 2.º B', ciudad_fiscal: 'Madrid', codigo_postal_fiscal: '28013', pais_fiscal: 'España',
};

async function venta(ficha) {
  const [lead] = await q(
    `INSERT INTO leads (nombre, email, project_id, identificacion_fiscal, direccion_fiscal, ciudad_fiscal, codigo_postal_fiscal, pais_fiscal)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ficha.nombre, ficha.email, proyecto.id, ficha.identificacion_fiscal || null, ficha.direccion_fiscal || null,
      ficha.ciudad_fiscal || null, ficha.codigo_postal_fiscal || null, ficha.pais_fiscal || null]);
  const v = await conversionModel.create({
    lead_id: lead.id, project_id: proyecto.id, producto_contratado: `${MARCA} curso`,
    importe_total: 900, importe_pagado: 0, metodo_pago: 'tarjeta', fecha_conversion: hoy, iva_incluido: true,
  });
  return { ...v, lead_id: lead.id };
}

/** La factura «hecha a mano» de antes, con los datos con los que salió. */
async function facturaAnterior(v, cliente) {
  numero += 10; // hueco para las que emite la automática detrás
  await q(`INSERT INTO invoices (project_id, conversion_id, issuer_id, serie, ano, numero, codigo, fecha_emision, cliente_tipo,
                                 cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                                 cliente_email, items, base_imponible, total, estado, tipo)
           VALUES ($1, $2, $3, $4, 2026, $5, $6, $7, 'particular', $8, $9, $10, $11, $12, $13, $14, '[]', 50, 50, 'emitida', 'normal')`,
  [proyecto.id, v.id, emisor.id, SERIE, numero, `${SERIE}-${numero}`, hoy, cliente.nombre, cliente.nif, cliente.direccion,
    cliente.ciudad, cliente.cp, cliente.pais, cliente.email]);
}

async function pagar(v, importe, fecha = hoy) {
  const r = await conversionModel.addPayment(v.id, { importe, fecha, metodo: 'tarjeta' }, { allowDuplicate: true });
  return r.payment.id;
}
const facturaDe = (pagoId) => q(`SELECT * FROM invoices WHERE payment_id = $1 AND estado <> 'cancelada'`, [pagoId]).then((r) => r[0]);
const filaDe = (v) => q('SELECT * FROM factura_datos_fiscales WHERE conversion_id = $1', [v.id]).then((r) => r[0]);

beforeAll(async () => {
  [emisor] = await q(`INSERT INTO invoice_issuers (razon_social, nif, serie, activo) VALUES ($1, 'B12345674', $2, true) RETURNING id`,
    [`${MARCA} S.L.`, SERIE]);
  [proyecto] = await q(`INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id, slug`,
    [MARCA, MARCA.toLowerCase(), MARCA, emisor.id]);
});

beforeEach(() => {
  correos.length = 0;
  process.env.FACTURA_AUTOMATICA_ACTIVA = '1';
  process.env.FACTURA_AUTOMATICA_CAMPUS = String(proyecto.id);
  process.env.FACTURA_AUTOMATICA_ENVIAR_PDF = '1';
});

afterAll(async () => {
  delete process.env.FACTURA_AUTOMATICA_ACTIVA;
  delete process.env.FACTURA_AUTOMATICA_CAMPUS;
  if (proyecto) {
    const ventas = `SELECT id FROM conversions WHERE project_id = ${Number(proyecto.id)}`;
    await q('DELETE FROM invoicing_status WHERE project_id = $1', [proyecto.id]).catch(() => {});
    await q('DELETE FROM invoices WHERE project_id = $1', [proyecto.id]);
    await q('DELETE FROM factura_datos_fiscales WHERE project_id = $1', [proyecto.id]);
    await q(`DELETE FROM conversion_installments WHERE conversion_id IN (${ventas})`);
    await q(`DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`);
    await q(`DELETE FROM conversion_items WHERE conversion_id IN (${ventas})`);
    await q(`DELETE FROM commissions WHERE conversion_id IN (${ventas})`).catch(() => {});
    await q('DELETE FROM conversions WHERE project_id = $1', [proyecto.id]);
    await q('DELETE FROM lead_interactions WHERE lead_id IN (SELECT id FROM leads WHERE project_id = $1)', [proyecto.id]);
    await q('DELETE FROM leads WHERE project_id = $1', [proyecto.id]);
    await q('DELETE FROM invoice_sequences WHERE serie = $1', [SERIE]);
    await q('DELETE FROM projects WHERE id = $1', [proyecto.id]);
  }
  if (emisor) await q('DELETE FROM invoice_issuers WHERE id = $1', [emisor.id]);
  await pool.end();
});

describe('#1451 · una venta que ya tenía facturas', () => {
  it('el cobro nuevo sale solo, con la ficha, sin pedir nada al alumno', async () => {
    const v = await venta(FICHA);
    await facturaAnterior(v, { nombre: FICHA.nombre, nif: '12345678Z', direccion: 'Calle Mayor 1, 2.º B', ciudad: 'Madrid', cp: '28013', pais: 'España', email: FICHA.email });
    // Lo que dice la venta ANTES de cobrar: que sale sola, no «a mano».
    const antes = await documentoAlCobrar(v.id, { importe: 101, fecha: hoy });
    expect(antes.titulo).not.toContain('a mano');
    const pago = await pagar(v, 101);
    expect(await fa.alCobrar({ conversionId: v.id, paymentId: pago })).toBe(true);
    const f = await facturaDe(pago);
    expect(f, 'tiene que salir su factura').toBeTruthy();
    expect(f).toMatchObject({ cliente_nombre: FICHA.nombre, cliente_nif: '12345678Z', cliente_ciudad: 'Madrid' });
    expect(f.numero).toBeGreaterThan(0);
    expect((await filaDe(v)).estado).toBe('ficha');
    // Ningún formulario de datos fiscales al alumno.
    expect(correos.some((c) => /datos-fiscales\//.test(c.htmlContent || ''))).toBe(false);
  });

  it('lo que le falta a la ficha se toma de la última factura de la venta', async () => {
    const v = await venta({ nombre: 'Mario Ferrer Sanz', email: 'mario.1451@example.com' });
    await facturaAnterior(v, { nombre: 'Mario Ferrer Sanz', nif: '00000000T', direccion: 'Avenida del Puerto 22', ciudad: 'Valencia', cp: '46021', pais: 'España', email: 'mario.1451@example.com' });
    const pago = await pagar(v, 102);
    await fa.alCobrar({ conversionId: v.id, paymentId: pago });
    expect(await facturaDe(pago)).toMatchObject({ cliente_nif: '00000000T', cliente_ciudad: 'Valencia', cliente_cp: '46021' });
  });

  it('sin datos válidos en ningún sitio: a revisión, y el cobro sigue sin factura', async () => {
    const v = await venta({ nombre: 'Elena Prieto Gil', email: 'elena.1451@example.com' });
    await facturaAnterior(v, { nombre: 'Elena Prieto Gil', nif: '—', direccion: '—', ciudad: '—', cp: '—', pais: 'España', email: null });
    const pago = await pagar(v, 103);
    expect(await fa.alCobrar({ conversionId: v.id, paymentId: pago })).toBe(true);
    expect(await facturaDe(pago)).toBeUndefined();
    const fila = await filaDe(v);
    expect(fila.estado).toBe('revision');
    expect(fila.motivo_revision).toContain('Faltan datos fiscales');
  });

  it('«no requiere factura» no se toca', async () => {
    const v = await venta(FICHA);
    await facturaAnterior(v, { nombre: FICHA.nombre, nif: '12345678Z', direccion: 'Calle Mayor 1', ciudad: 'Madrid', cp: '28013', pais: 'España', email: FICHA.email });
    await q('UPDATE conversions SET factura_no_requerida = true WHERE id = $1', [v.id]);
    const pago = await pagar(v, 104);
    expect(await fa.alCobrar({ conversionId: v.id, paymentId: pago })).toBe(false);
    expect(await filaDe(v)).toBeUndefined();
    expect(await facturaDe(pago)).toBeUndefined();
  });
});

describe('#1451 · la automática solo factura lo que está en la cola', () => {
  it('un cobro anterior a «al día hasta» no lleva factura, tampoco sola; el nuevo, sí', async () => {
    const v = await venta({ ...FICHA, nombre: 'Fernando Ruiz Mora', email: 'fernando.1451@example.com' });
    const viejo = await pagar(v, 105, '2026-01-15');
    await q(`INSERT INTO invoicing_status (project_id, al_dia_hasta) VALUES ($1, '2026-06-30')
             ON CONFLICT (project_id) DO UPDATE SET al_dia_hasta = EXCLUDED.al_dia_hasta`, [proyecto.id]);
    try {
      const ids = (await faModel.cobrosSinFactura(v.id)).map((c) => c.id);
      expect(ids).not.toContain(viejo);
      const nuevo = await pagar(v, 106);
      await fa.alCobrar({ conversionId: v.id, paymentId: nuevo });
      expect(await facturaDe(viejo)).toBeUndefined();
      expect(await facturaDe(nuevo)).toBeTruthy();
    } finally {
      await q('DELETE FROM invoicing_status WHERE project_id = $1', [proyecto.id]);
    }
  });
});
