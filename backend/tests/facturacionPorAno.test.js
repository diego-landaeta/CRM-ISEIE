import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import crypto from 'node:crypto';

/*
  01/01/2027 · «Facturación 2026» y «Facturación 2027».

  Un cobro del 30 o 31 de diciembre (Stripe o manual) que se factura ya en enero
  va con el número y la fecha de su año, y quien factura puede pasarlo al nuevo.
  Solo esos dos días. Y cada año lleva su orden: lo de diciembre no para a enero,
  ni la primera factura del año nuevo saca de la cola a los de diciembre.

    DATABASE_URL=... node scripts/db-preparar.mjs
    npx vitest run tests/facturacionPorAno.test.js
*/

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });
vi.mock('../src/shared/services/brevo.service.js', () => ({ sendEmail: vi.fn(async () => ({ sent: true })) }));

const { default: pool } = await import('../src/shared/config/db.js');
const { anosDelCobro, anoDeLaFactura, primerosDeCadaAno } = await import('../src/modules/invoices/ano-factura.js');
const inv = await import('../src/modules/invoices/invoices.model.js');
const service = await import('../src/modules/invoices/invoices.service.js');
const conv = await import('../src/modules/conversions/conversion.model.js');
const { anoEnMadrid, hoyEnMadrid } = await import('../src/shared/utils/diaDeMadrid.js');

const ESTE = anoEnMadrid();
const PASADO = ESTE - 1;
const HOY = hoyEnMadrid();
const MARCA = `ANO_${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
let SUPER; let n = 0;
const campus = []; const emisores = [];

describe('en qué año se factura un cobro', () => {
  it('el 30 y 31 de diciembre eligen; los demás, el año de hoy', () => {
    expect(anosDelCobro('2026-12-30', 2027)).toEqual([2026, 2027]);
    expect(anosDelCobro('2026-12-31', 2027)).toEqual([2026, 2027]);
    expect(anosDelCobro('2026-12-29', 2027)).toEqual([2027]);
    expect(anosDelCobro('2027-01-01', 2027)).toEqual([2027]);
    expect(anosDelCobro('2025-12-31', 2027)).toEqual([2027]);
    expect(anosDelCobro(null, 2027)).toEqual([2027]);
  });
  it('sin decir nada, el suyo; un año que no toca se rechaza', () => {
    expect(anoDeLaFactura('2026-12-31', null, 2027)).toBe(2026);
    expect(anoDeLaFactura('2026-12-31', 2027, 2027)).toBe(2027);
    expect(() => anoDeLaFactura('2026-12-02', 2026, 2027)).toThrow(/30 y el 31 de diciembre/);
    expect(() => anoDeLaFactura('2026-12-31', 2025, 2027)).toThrow();
  });
  it('cada año tiene su primero en la cola', () => {
    const cola = [{ payment_id: 1, fecha: `${PASADO}-12-30` }, { payment_id: 2, fecha: `${PASADO}-12-31` }, { payment_id: 3, fecha: `${ESTE}-01-01` }];
    expect([...primerosDeCadaAno(cola)]).toEqual([1, 3]);
  });
});

async function empresa() {
  n += 1;
  const serie = `Y${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const e = await one(`INSERT INTO invoice_issuers (razon_social, nif, direccion, ciudad, cp, serie, activo)
    VALUES ($1, 'B12345674', 'Calle 1', 'Madrid', '28001', $2, true) RETURNING id`, [`${MARCA} ${n} S.L.`, serie]);
  emisores.push(e.id);
  const p = await one('INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [`${MARCA} ${n}`, `${MARCA.toLowerCase()}-${n}`, `${MARCA}-${n}`, e.id]);
  campus.push(p.id);
  // La última del año pasado: la 10, del 30 de diciembre.
  await q(`INSERT INTO invoices (project_id, issuer_id, ano, serie, numero, codigo, tipo, estado, fecha_emision, cliente_nombre, cliente_nif,
      cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais, items, base_imponible, iva_pct, iva_importe, total)
    VALUES ($1, $2, $3, $4, 10, $5, 'normal', 'pagada', $6::date, 'Anterior', 'X1234567L', 'Calle 1', 'Madrid', '28001', 'España', '[]'::jsonb, 10, 0, 0, 10)`,
  [p.id, e.id, PASADO, serie, `${PASADO}/0010`, `${PASADO}-12-30`]);
  await q('INSERT INTO invoice_sequences (project_id, ano, serie, ultimo_numero) VALUES ($1, $2, $3, 10)', [p.id, PASADO, serie]);
  return p.id;
}

async function cobro(projectId, fecha, importe) {
  n += 1;
  const lead = await one(`INSERT INTO leads (nombre, email, project_id, identificacion_fiscal, direccion_fiscal, ciudad_fiscal, codigo_postal_fiscal, pais_fiscal)
    VALUES ($1, $2, $3, '12345678Z', 'Calle 1', 'Madrid', '28013', 'España') RETURNING id`,
  [`Persona ${n} ${MARCA}`, `p${n}.${MARCA.toLowerCase()}@example.com`, projectId]);
  const v = await conv.create({ lead_id: lead.id, project_id: projectId, producto_contratado: 'Curso', importe_total: importe,
    importe_pagado: 0, metodo_pago: 'tarjeta', fecha_conversion: HOY });
  const r = await conv.addPayment(v.id, { importe, fecha, metodo: 'tarjeta' }, { allowDuplicate: true });
  return r.payment.id;
}
const generar = (p, pago, o = {}) => service.generarFacturaDePago(p, pago, SUPER, { confirmarDuplicada: true, ...o });
const dia = (f) => String(f).slice(0, 10);

beforeAll(async () => {
  SUPER = (await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'superadmin') RETURNING id`,
    [MARCA, `${MARCA.toLowerCase()}@example.com`])).id;
});
afterAll(async () => {
  const ventas = 'SELECT id FROM conversions WHERE project_id = ANY($1::int[])';
  for (const [sql, v] of [
    ['DELETE FROM invoices WHERE project_id = ANY($1::int[])', campus],
    [`DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`, campus],
    [`DELETE FROM conversion_items WHERE conversion_id IN (${ventas})`, campus],
    [`DELETE FROM commissions WHERE conversion_id IN (${ventas})`, campus],
    ['DELETE FROM conversions WHERE project_id = ANY($1::int[])', campus],
    ['DELETE FROM lead_interactions WHERE lead_id IN (SELECT id FROM leads WHERE project_id = ANY($1::int[]))', campus],
    ['DELETE FROM leads WHERE project_id = ANY($1::int[])', campus],
    ['DELETE FROM invoice_sequences WHERE project_id = ANY($1::int[])', campus],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [SUPER]],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', campus],
    ['DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', emisores],
  ]) { try { await q(sql, [v]); } catch { /* sigue limpiando */ } }
  await pool.end();
});

describe('la cola y la factura de los cobros de fin de año', () => {
  it('el del 31 sale en su año, con su número y su fecha; el de hoy, en el nuevo', async () => {
    const p = await empresa();
    const viejo = await cobro(p, `${PASADO}-12-31`, 100);
    const nuevo = await cobro(p, HOY, 200);

    // Lo de diciembre sin facturar no para a lo de enero, y los dos son «el siguiente».
    const estado = await service.cobrosDeVentaEnCola((await one('SELECT conversion_id c FROM conversion_payments WHERE id = $1', [viejo])).c);
    expect(estado.cobros[0]).toMatchObject({ es_el_siguiente: true, anos_factura: [PASADO, ESTE] });
    const f2 = await generar(p, nuevo);
    expect(f2).toMatchObject({ ano: ESTE, numero: 1, codigo: `${ESTE}/0001` });

    // Con la serie nueva ya empezada, el de diciembre sigue en la cola.
    expect((await inv.listPagosSinFactura(p)).map((x) => x.payment_id)).toEqual([viejo]);
    const f1 = await generar(p, viejo);
    expect(f1).toMatchObject({ ano: PASADO, numero: 11, codigo: `${PASADO}/0011` });
    expect(dia(f1.fecha_emision)).toBe(`${PASADO}-12-31`);
  });

  it('se puede pasar al año nuevo: número nuevo y fecha de hoy', async () => {
    const p = await empresa();
    const pago = await cobro(p, `${PASADO}-12-30`, 110);
    const f = await generar(p, pago, { ano: ESTE });
    expect(f).toMatchObject({ ano: ESTE, numero: 1 });
    expect(dia(f.fecha_emision)).toBe(HOY);
  });

  it('dentro de diciembre se respeta el orden, y un cobro de este año no va al anterior', async () => {
    const p = await empresa();
    await cobro(p, `${PASADO}-12-30`, 120);
    const el31 = await cobro(p, `${PASADO}-12-31`, 130);
    const hoy = await cobro(p, HOY, 140);
    await expect(generar(p, el31)).rejects.toMatchObject({ code: 'HAY_ANTERIORES' });
    await expect(generar(p, hoy, { ano: PASADO })).rejects.toMatchObject({ code: 'ANO_NO_VALIDO' });
  });

  it('uno del 29 de diciembre no entra en la cola del año nuevo', async () => {
    const p = await empresa();
    await cobro(p, `${PASADO}-12-29`, 150);
    await q('INSERT INTO invoice_sequences (project_id, ano, serie, ultimo_numero) SELECT project_id, $2, serie, 0 FROM invoice_sequences WHERE project_id = $1 LIMIT 1', [p, ESTE]);
    expect(await inv.listPagosSinFactura(p)).toEqual([]);
  });

  it('con número a mano, también en la serie del año pasado', async () => {
    const p = await empresa();
    const pago = await cobro(p, `${PASADO}-12-31`, 160);
    const f = await inv.emitirFacturaDePago((await one('SELECT conversion_id c FROM conversion_payments WHERE id = $1', [pago])).c,
      { paymentId: pago, importe: 160, numero: 12, ano: PASADO }, SUPER);
    expect(f).toMatchObject({ ano: PASADO, numero: 12 });
  });
});
