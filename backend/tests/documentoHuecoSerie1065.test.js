import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import crypto from 'node:crypto';

/**
 * CRM-ISEIE#1065 (gemela CRM#1454, Diego 07/12/2026): al registrar un pago, si
 * su factura iría después de un número que falta en la serie, se dice antes de
 * guardar (`hueco_antes` en GET /conversions/:id/documento-al-cobrar).
 */

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const { default: pool } = await import('../src/shared/config/db.js');
const { documentoAlCobrar, avisoDeHueco } = await import('../src/modules/conversions/documento-del-cobro.js');
const { anoEnMadrid } = await import('../src/shared/utils/diaDeMadrid.js').catch(() => ({}));

const MARCA = `H1454_${Date.now().toString(36)}`;
const SERIE = `H${crypto.randomBytes(3).toString('hex').toUpperCase()}`.slice(0, 7);
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ANO = typeof anoEnMadrid === 'function' ? anoEnMadrid() : new Date().getFullYear();
let emisor; let proyecto; let venta;

async function factura(numero) {
  await q(`INSERT INTO invoices (project_id, issuer_id, serie, ano, numero, codigo, fecha_emision, cliente_nombre, cliente_nif,
                                 cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais, items, base_imponible, total, estado, tipo)
           VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, 'x', 'x', 'x', 'x', 'x', 'x', '[]', 10, 10, 'emitida', 'normal')`,
  [proyecto.id, emisor.id, SERIE, ANO, numero, `${ANO}/${String(numero).padStart(4, '0')}`]);
}

beforeAll(async () => {
  [emisor] = await q(`INSERT INTO invoice_issuers (razon_social, nif, serie, activo) VALUES ($1, 'B12345674', $2, true) RETURNING id`, [`${MARCA} S.L.`, SERIE]);
  [proyecto] = await q(`INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [MARCA, MARCA.toLowerCase(), MARCA, emisor.id]);
  const [lead] = await q('INSERT INTO leads (project_id, nombre) VALUES ($1, $2) RETURNING id', [proyecto.id, `${MARCA} alumna`]);
  [venta] = await q(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion)
                     VALUES ($1, $2, 'Curso', 900, 0, CURRENT_DATE) RETURNING id`, [lead.id, proyecto.id]);
});

afterAll(async () => {
  if (proyecto) {
    await q('DELETE FROM invoices WHERE project_id = $1', [proyecto.id]);
    await q('DELETE FROM conversions WHERE project_id = $1', [proyecto.id]);
    await q('DELETE FROM leads WHERE project_id = $1', [proyecto.id]);
    await q('DELETE FROM projects WHERE id = $1', [proyecto.id]);
  }
  if (emisor) await q('DELETE FROM invoice_issuers WHERE id = $1', [emisor.id]);
  await pool.end();
});

describe('#1454 · el hueco de la serie, antes de guardar el cobro', () => {
  it('serie sin huecos: no hay aviso', async () => {
    await factura(1); await factura(2);
    const d = await documentoAlCobrar(venta.id, { importe: 100 });
    expect(d).toBeTruthy();
    expect(d.hueco_antes).toBeUndefined();
  });

  it('falta un número: se dice cuál, y que esta factura saldría después', async () => {
    await factura(4);
    const d = await documentoAlCobrar(venta.id, { importe: 100 });
    const falta = `${ANO}/0003`;
    expect(d.hueco_antes.numeros).toEqual([falta]);
    expect(d.hueco_antes.texto).toContain(`En la serie falta la ${falta}`);
    expect(d.hueco_antes.texto).toContain('saldría después del hueco');
  });

  it('con la venta ya facturada por el total, no sale número nuevo: sin aviso', async () => {
    await q(`INSERT INTO invoices (project_id, conversion_id, issuer_id, serie, ano, numero, codigo, fecha_emision, cliente_nombre, cliente_nif,
                                   cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais, items, base_imponible, total, estado, tipo)
             VALUES ($1, $2, $3, $4, $5, 5, $6, CURRENT_DATE, 'x', 'x', 'x', 'x', 'x', 'x', '[]', 900, 900, 'emitida', 'normal')`,
    [proyecto.id, venta.id, emisor.id, SERIE, ANO, `${ANO}/0005`]);
    const d = await documentoAlCobrar(venta.id, { importe: 100 });
    expect(d.cuando).toBe('ya_facturada');
    expect(d.hueco_antes).toBeUndefined();
  });

  it('el texto con varios números', () => {
    expect(avisoDeHueco(['2026/0012', '2026/0339']).texto).toMatch(/^En la serie faltan las 2026\/0012 y 2026\/0339:/);
    expect(avisoDeHueco([])).toBeNull();
  });
});
