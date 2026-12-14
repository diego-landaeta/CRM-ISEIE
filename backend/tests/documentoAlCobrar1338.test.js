import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';

/**
 * CRM#1338 · Qué documento sale al cobrar una cuota (dicho ANTES de guardar) y
 * qué documento tiene cada cuota, contra la base. Nada escribe: se comprueba
 * también que preguntar no crea filas ni facturas.
 *
 *   · factura automática apagada → «no sale factura todavía»: a la cola; con
 *     «Emitir desde la cola», el siguiente número libre;
 *   · la venta tiene proforma con número → va con la proforma (por el total);
 *   · la venta ya tiene factura por el total → no sale otra;
 *   · encendida: «Enviar al alumno: Sí» → se le piden los datos; «No» con la
 *     ficha a medias → faltan datos (y cuáles); «No» con la ficha completa →
 *     sale ya la factura N por X €;
 *   · cada cuota: su factura, «sin factura» con la acción, o pendiente.
 *
 *   npm run db:preparar -- --datos && npx vitest run tests/documentoAlCobrar1338.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { documentoAlCobrar, documentosDeLasCuotas } = await import('../src/modules/conversions/documento-del-cobro.js');

const MARCA = `DOC${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const env = { activa: process.env.FACTURA_AUTOMATICA_ACTIVA, campus: process.env.FACTURA_AUTOMATICA_CAMPUS };
let P; let EMISOR; let LEAD; let V; const cuotas = []; const facturas = [];
const NUM = 9000 + Math.floor(Math.random() * 900);

async function factura({ tipo = 'normal', total, paymentId = null, numero }) {
  const [f] = await q(
    `INSERT INTO invoices (project_id, conversion_id, payment_id, tipo, estado, serie, ano, numero, codigo,
                           cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                           items, base_imponible, total)
     VALUES ($1, $2, $3, $4, 'emitida', 'T1338', 2098, $5, $6, 'Ana', '48392017V', 'Calle Mayor 1', 'Madrid', '28001', 'España',
             '[]'::jsonb, $7, $7) RETURNING id, codigo`,
    [P, V, paymentId, tipo, numero, `2098/${numero}`, total]);
  facturas.push(f.id);
  return f;
}
const borrarFacturas = () => q(`DELETE FROM invoices WHERE id = ANY($1)`, [facturas.splice(0)]);

beforeAll(async () => {
  [{ id: EMISOR }] = await q(`INSERT INTO invoice_issuers (razon_social, nif) VALUES ($1, 'B12345674') RETURNING id`, [`${MARCA} SL`]);
  [{ id: P }] = await q(`INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [`${MARCA} Campus`, MARCA.toLowerCase(), `${MARCA}-key`, EMISOR]);
  [{ id: LEAD }] = await q(`INSERT INTO leads (project_id, nombre, email) VALUES ($1, 'Ana Pruebas', $2) RETURNING id`,
    [P, `${MARCA.toLowerCase()}@alumno.test`]);
  [{ id: V }] = await q(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado)
                         VALUES ($1, $2, 'Máster', 900, 300) RETURNING id`, [LEAD, P]);
  const [pago] = await q(`INSERT INTO conversion_payments (conversion_id, importe, fecha) VALUES ($1, 300, '2026-11-01') RETURNING id`, [V]);
  for (const [n, pid, cobro] of [[1, pago.id, '2026-11-01'], [2, null, null], [3, null, null]]) {
    const [c] = await q(`INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento, payment_id, fecha_cobro, importe_cobrado)
                         VALUES ($1, $2, 300, '2026-12-01', $3, $4, $5) RETURNING id, payment_id`,
      [V, n, pid, cobro, cobro ? 300 : null]);
    cuotas.push(c);
  }
}, 60000);

afterEach(async () => {
  await borrarFacturas();
  await q(`DELETE FROM factura_datos_fiscales WHERE conversion_id = $1`, [V]);
  await q(`UPDATE conversions SET factura_envio_auto = false WHERE id = $1`, [V]);
  for (const [k, v] of [['FACTURA_AUTOMATICA_ACTIVA', env.activa], ['FACTURA_AUTOMATICA_CAMPUS', env.campus]]) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

afterAll(async () => {
  await q(`DELETE FROM conversion_installments WHERE conversion_id = $1`, [V]);
  await q(`DELETE FROM conversion_payments WHERE conversion_id = $1`, [V]);
  await q(`DELETE FROM conversions WHERE id = $1`, [V]);
  await q(`DELETE FROM leads WHERE id = $1`, [LEAD]);
  await q(`DELETE FROM projects WHERE id = $1`, [P]);
  await q(`DELETE FROM invoice_issuers WHERE id = $1`, [EMISOR]);
});

const ficha = (d) => q(
  `UPDATE leads SET identificacion_fiscal = $2, direccion_fiscal = $3, ciudad_fiscal = $4, codigo_postal_fiscal = $5, pais_fiscal = $6 WHERE id = $1`,
  [LEAD, d.nif, d.direccion, d.ciudad, d.cp, d.pais]);

describe('qué documento sale al cobrar una cuota (#1338)', () => {
  it('con la factura automática apagada, no sale todavía: a la cola, y con «Emitir desde la cola» el siguiente número', async () => {
    delete process.env.FACTURA_AUTOMATICA_ACTIVA;
    const sin = await documentoAlCobrar(V, { importe: 300 });
    expect(sin).toMatchObject({ documento: 'ninguno', cuando: 'a_mano', numero_previsto: null });
    expect(sin.que_hacer).toMatch(/cola de facturación/);
    const con = await documentoAlCobrar(V, { importe: 300, puedeEmitir: true });
    expect(con.numero_previsto).toMatch(/^\d{4}\/\d{4}$/);
    expect(con.que_hacer).toContain(`la siguiente libre ahora es la ${con.numero_previsto}`);
    expect(con.que_hacer).toContain('300,00 €');
  });

  it('con proforma numerada, el cobro va con ella (no sale otra factura)', async () => {
    const pf = await factura({ tipo: 'proforma', total: 900, numero: NUM });
    const r = await documentoAlCobrar(V, { importe: 300 });
    expect(r).toMatchObject({ documento: 'proforma', proforma: { id: pf.id, codigo: pf.codigo } });
    expect(r.titulo).toBe(`Este cobro va con la proforma ${pf.codigo}`);
    expect(r.porque).toMatch(/mismo número/);
  });

  it('con una factura por el total, no sale otra', async () => {
    const f = await factura({ total: 900, numero: NUM + 1 });
    const r = await documentoAlCobrar(V, { importe: 300 });
    expect(r).toMatchObject({ documento: 'ninguno', cuando: 'ya_facturada', factura: { codigo: f.codigo } });
  });

  it('encendida y «enviar al alumno: Sí»: se le piden los datos; con «No» y la ficha a medias, faltan datos', async () => {
    process.env.FACTURA_AUTOMATICA_ACTIVA = '1';
    delete process.env.FACTURA_AUTOMATICA_CAMPUS;
    await q(`UPDATE conversions SET factura_envio_auto = true WHERE id = $1`, [V]);
    const si = await documentoAlCobrar(V, { importe: 300 });
    expect(si).toMatchObject({ documento: 'ninguno', cuando: 'mas_tarde', titulo: 'La factura sale sola cuando el alumno dé sus datos fiscales' });

    await q(`UPDATE conversions SET factura_envio_auto = false WHERE id = $1`, [V]);
    await ficha({ nif: null, direccion: null, ciudad: 'Madrid', cp: '28001', pais: 'España' });
    const no = await documentoAlCobrar(V, { importe: 300 });
    expect(no.titulo).toBe('No sale factura: faltan datos fiscales del alumno');
    expect(no.porque).toMatch(/falta el NIF/);
    expect(no.porque).toMatch(/falta la dirección/);
  });

  it('encendida, «No» y la ficha completa: sale ya la factura con su número y su importe', async () => {
    process.env.FACTURA_AUTOMATICA_ACTIVA = '1';
    await q(`UPDATE conversions SET factura_envio_auto = false WHERE id = $1`, [V]);
    await ficha({ nif: '48392017V', direccion: 'Calle Mayor 1', ciudad: 'Madrid', cp: '28001', pais: 'España' });
    const r = await documentoAlCobrar(V, { importe: 307.5, fecha: '2099-01-01' });
    expect(r.documento).toBe('factura');
    expect(r.cuando).toBe('ya');
    expect(r.titulo).toMatch(/^Al guardar sale la factura \d{4}\/\d{4} por 307,50 €$/);
    // Preguntar no escribe: ni petición de datos ni factura nueva.
    expect(await q(`SELECT 1 FROM factura_datos_fiscales WHERE conversion_id = $1`, [V])).toHaveLength(0);
    expect(await q(`SELECT 1 FROM invoices WHERE conversion_id = $1`, [V])).toHaveLength(0);
  });
});

describe('el documento de cada cuota en la ficha (#1338)', () => {
  it('cobrada sin factura: «Emitir» con el permiso, «en la cola» sin él; pendiente: sin factura hasta cobrarla', async () => {
    const [c1, c2] = await documentosDeLasCuotas(V, { puedeEmitir: true });
    expect(c1).toMatchObject({ tipo: 'sin_factura', accion: 'emitir', payment_id: Number(cuotas[0].payment_id) });
    expect(c2).toMatchObject({ tipo: 'pendiente', texto: 'Sin factura hasta que se cobre' });
    const [s1] = await documentosDeLasCuotas(V, { puedeEmitir: false });
    expect(s1.accion).toBe('en_cola');
  });

  it('con su factura, la de la cuota; con proforma, la proforma (y la cobrada se emite desde la cola, que la convierte)', async () => {
    const f = await factura({ total: 300, paymentId: cuotas[0].payment_id, numero: NUM + 2 });
    const pf = await factura({ tipo: 'proforma', total: 900, numero: NUM + 3 });
    const [c1, c2] = await documentosDeLasCuotas(V);
    expect(c1).toMatchObject({ tipo: 'factura', factura: { id: f.id }, texto: `Factura ${f.codigo}` });
    expect(c2).toMatchObject({ tipo: 'proforma', factura: { id: pf.id }, accion: null });
  });

  it('cobrada con la proforma de la venta: «Emitir» (la convierte), nunca otra vez «Cobrada»', async () => {
    const pf = await factura({ tipo: 'proforma', total: 900, numero: NUM + 4 });
    const [c1] = await documentosDeLasCuotas(V, { puedeEmitir: true });
    expect(c1).toMatchObject({ tipo: 'proforma', factura: { id: pf.id }, accion: 'emitir', payment_id: Number(cuotas[0].payment_id) });
  });
});
