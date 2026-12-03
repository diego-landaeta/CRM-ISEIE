import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import crypto from 'node:crypto';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * 09/12/2026 · La fecha de la factura de un cobro, y poder corregirla.
 *
 *   0. FECHA DE EMISIÓN = FECHA DEL PAGO, salvo la proforma. También el cobro
 *      manual que se registra días después y se emite desde la cola (los del
 *      fin de semana, registrados el lunes). Si la serie ya tiene una factura
 *      posterior, la fecha de esa última, con aviso y sin bloquear.
 *
 *   1. LA FACTURA AUTOMÁTICA, CON LA FECHA DEL COBRO. Salía con la del día en
 *      que se generaba: un cobro del 8 facturado el 9 salía «del 9». Ahora lleva
 *      la del cobro si cabe en el orden de la serie; si no, la de hoy.
 *   2. «CAMBIAR FECHA» ARRASTRANDO LAS ANTERIORES. Si la fecha nueva choca con
 *      facturas anteriores de la serie, el 409 dice cuáles y, con
 *      `arrastrarAnteriores`, se mueven con ella en una transacción.
 *   3. SOLO SI PUEDE CON TODAS: sin el permiso, 403; si una anterior es de otro
 *      campus, 403 diciendo cuál, y no cambia nada. El orden nunca se salta.
 *
 *   DATABASE_URL=... node scripts/db-preparar.mjs
 *   npx vitest run tests/facturaFechaDelCobro.test.js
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
const invModel = await import('../src/modules/invoices/invoices.model.js');
const { default: modulo } = await import('../src/modules/invoices/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { olvidarPermisos } = await import('../src/modules/permissions/permissions.service.js');
const { facturarCobroDeStripe } = await import('../src/modules/invoices/factura-stripe.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `FDC_${Date.now().toString(36)}`;
const serieNueva = (l) => `${l}${crypto.randomBytes(3).toString('hex').toUpperCase()}`.slice(0, 7);
const SERIE_A = serieNueva('C');
const SERIE_F = serieNueva('D');
const SERIE_N = serieNueva('E');
const SERIE_S = serieNueva('S');
const SERIE_M = serieNueva('M');
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const one = async (sql, params) => (await q(sql, params))[0];
const ids = { users: [], projects: [], issuers: [] };
let HOY; let AYER; let HACE3; let HACE5; let MISMO_ANO; let ANO;
let PA; let P1; let P2; let PN; let PS; let PM; let SUPER; let ADMIN; let GESTORA; let SIN_PERMISO;

const LETRAS = 'TRWAGMYFPDXBNJZSQVHLCKE';
let semilla = 10000000 + (Date.now() % 80000000);
const dni = () => { semilla += 1; return `${semilla}${LETRAS[semilla % 23]}`; };
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const factura = (id) => one('SELECT * FROM invoices WHERE id = $1', [id]);

async function venta(nombre, total) {
  const lead = await one(
    `INSERT INTO leads (nombre, email, project_id, identificacion_fiscal, direccion_fiscal,
                        ciudad_fiscal, codigo_postal_fiscal, pais_fiscal)
     VALUES ($1, $2, $3, $4, 'Calle Mayor 1, 2.º B', 'Madrid', '28013', 'España') RETURNING id`,
    [nombre, `${nombre.split(' ')[0].toLowerCase()}.${MARCA.toLowerCase()}@example.com`, PA, dni()]);
  const v = await conversionModel.create({
    lead_id: lead.id, project_id: PA, producto_contratado: `${MARCA} curso`,
    importe_total: total, importe_pagado: 0, metodo_pago: 'tarjeta', fecha_conversion: HOY,
  });
  await q('UPDATE conversions SET factura_envio_auto = true WHERE id = $1', [v.id]);
  return v;
}

/** Cobro con su fecha, el formulario vence y la factura sale sola con la ficha. */
async function cobroQueSeFactura(v, importe, fecha) {
  const r = await conversionModel.addPayment(v.id, { importe, fecha, metodo: 'tarjeta' }, { allowDuplicate: true });
  await fa.alCobrar({ conversionId: v.id, paymentId: r.payment.id });
  await q(`UPDATE factura_datos_fiscales SET caduca_at = NOW() - INTERVAL '1 minute' WHERE conversion_id = $1`, [v.id]);
  await fa.vuelta();
  return one(`SELECT * FROM invoices WHERE payment_id = $1 AND estado <> 'cancelada'`, [r.payment.id]);
}

const facturaManual = (extra = {}) => invModel.create({
  projectId: PA,
  clienteNombre: `${MARCA} Cliente ${crypto.randomBytes(2).toString('hex')}`,
  clienteNif: dni(), clienteDireccion: 'Calle 2', clienteCiudad: 'Madrid', clienteCp: '28002', clientePais: 'España',
  items: [{ descripcion: 'Curso', cantidad: 1, precio_unitario: 10 }],
  baseImponible: 10, ivaPct: 0, ivaImporte: 0, total: Number((10 + Math.random() * 50).toFixed(2)),
  metodoPago: 'transferencia',
  ...extra,
}, null);

/** Una factura ya emitida en la serie compartida SERIE_F, con su fecha. */
async function emitida(projectId, numero, fecha) {
  const r = await one(
    `INSERT INTO invoices (project_id, ano, serie, numero, codigo, tipo, estado, fecha_emision,
                           cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                           items, base_imponible, iva_pct, iva_importe, total)
     VALUES ($1, $2, $3, $4, $5, 'normal', 'pagada', $6::date, $7, 'X1234567L', 'Calle 1', 'Madrid', '28001', 'España',
             '[{"descripcion":"Curso","cantidad":1,"precio_unitario":100}]'::jsonb, 100, 0, 0, 100)
     RETURNING id, codigo`,
    [projectId, ANO, SERIE_F, numero, `${SERIE_F}-${ANO}/${String(numero).padStart(4, '0')}`, fecha, `${MARCA} Cliente ${numero}`]);
  return r;
}

beforeAll(async () => {
  ({ hoy: HOY, ayer: AYER, hace3: HACE3, hace5: HACE5, mismo: MISMO_ANO, ano: ANO } = await one(
    `SELECT d::text AS hoy, (d - 1)::text AS ayer, (d - 3)::text AS hace3, (d - 5)::text AS hace5,
            EXTRACT(YEAR FROM d - 5) = EXTRACT(YEAR FROM d) AS mismo, EXTRACT(YEAR FROM d)::int AS ano
       FROM (SELECT (NOW() AT TIME ZONE 'Europe/Madrid')::date AS d) x`));

  const emisorA = await one(
    `INSERT INTO invoice_issuers (razon_social, nif, direccion, ciudad, cp, serie, activo)
     VALUES ($1, 'B12345674', 'Calle 1', 'Madrid', '28001', $2, true) RETURNING id`,
    [`${MARCA} Auto S.L.`, SERIE_A]);
  const emisorF = await one(
    `INSERT INTO invoice_issuers (razon_social, nif, direccion, ciudad, cp, serie, activo)
     VALUES ($1, 'B12345674', 'Calle 1', 'Madrid', '28001', $2, true) RETURNING id`,
    [`${MARCA} Fechas S.L.`, SERIE_F]);
  const emisorN = await one(
    `INSERT INTO invoice_issuers (razon_social, nif, direccion, ciudad, cp, serie, activo)
     VALUES ($1, 'B12345674', 'Calle 1', 'Madrid', '28001', $2, true) RETURNING id`,
    [`${MARCA} Sin DNI S.L.`, SERIE_N]);
  const emisorS = await one(
    `INSERT INTO invoice_issuers (razon_social, nif, direccion, ciudad, cp, serie, activo)
     VALUES ($1, 'B12345674', 'Calle 1', 'Madrid', '28001', $2, true) RETURNING id`,
    [`${MARCA} Stripe S.L.`, SERIE_S]);
  const emisorM = await one(
    `INSERT INTO invoice_issuers (razon_social, nif, direccion, ciudad, cp, serie, activo)
     VALUES ($1, 'B12345674', 'Calle 1', 'Madrid', '28001', $2, true) RETURNING id`,
    [`${MARCA} Manual S.L.`, SERIE_M]);
  ids.issuers.push(emisorA.id, emisorF.id, emisorN.id, emisorS.id, emisorM.id);
  const campus = async (sufijo, emisor) => {
    const p = await one(
      `INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id`,
      [`${MARCA} ${sufijo}`, `${MARCA.toLowerCase()}-${sufijo}`, `${MARCA}-${sufijo}`, emisor]);
    ids.projects.push(p.id);
    return p.id;
  };
  PA = await campus('a', emisorA.id);
  // Dos campus con la MISMA sociedad: comparten la serie, como en la vida real.
  P1 = await campus('uno', emisorF.id);
  P2 = await campus('dos', emisorF.id);
  PN = await campus('nif', emisorN.id);
  PS = await campus('stripe', emisorS.id);
  PM = await campus('manual', emisorM.id);

  const persona = async (n, role, campusDe) => {
    const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
      [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, role]);
    ids.users.push(u.id);
    for (const p of campusDe) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, p]);
    return u;
  };
  ADMIN = await persona('admin', 'admin', [P1, P2, PN, PS, PM]);
  // «Emitir desde la cola» (facturas.cola) no lo trae ningún rol: el superadmin.
  SUPER = await persona('super', 'superadmin', [PM]);
  GESTORA = await persona('gestora', 'gestor', [P1, PN]);
  SIN_PERMISO = await persona('sinpermiso', 'gestor', [P1]);
  await q(`INSERT INTO user_permission_overrides (user_id, resource, action, allowed)
           VALUES ($1, 'facturas', 'editar_fechas', false)`, [SIN_PERMISO.id]);
  olvidarPermisos();
});

afterAll(async () => {
  delete process.env.FACTURA_AUTOMATICA_ACTIVA;
  delete process.env.FACTURA_AUTOMATICA_CAMPUS;
  const ventas = 'SELECT id FROM conversions WHERE project_id = ANY($1::int[])';
  for (const [sql, v] of [
    ['DELETE FROM invoices WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM factura_datos_fiscales WHERE project_id = ANY($1::int[])', ids.projects],
    [`DELETE FROM conversion_installments WHERE conversion_id IN (${ventas})`, ids.projects],
    [`DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`, ids.projects],
    [`DELETE FROM conversion_items WHERE conversion_id IN (${ventas})`, ids.projects],
    [`DELETE FROM commissions WHERE conversion_id IN (${ventas})`, ids.projects],
    ['DELETE FROM conversions WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM lead_interactions WHERE lead_id IN (SELECT id FROM leads WHERE project_id = ANY($1::int[]))', ids.projects],
    ['DELETE FROM leads WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM invoice_sequences WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM user_permission_overrides WHERE user_id = ANY($1::int[])', ids.users],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', ids.users],
    ['DELETE FROM users WHERE id = ANY($1::int[])', ids.users],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', ids.projects],
    ['DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', ids.issuers],
  ]) {
    try { await q(sql, [v]); } catch { /* sigue limpiando */ }
  }
  await pool.end();
});

describe('09/12 · la factura automática lleva la fecha del cobro', () => {
  it('si cabe en la serie, la del cobro; si no, la de la última de la serie (aquí, hoy)', async () => {
    // En los primeros días de enero la fecha de hace 5 días es de otra serie.
    if (!MISMO_ANO) return;
    process.env.FACTURA_AUTOMATICA_ACTIVA = '1';
    process.env.FACTURA_AUTOMATICA_CAMPUS = String(PA);

    // La serie arranca hace 5 días.
    const f0 = await facturaManual({ fechaEmision: HACE5 });
    expect(f0.fecha_emision).toBe(HACE5);

    // Cobro de hace 3 días, facturado hoy: sale con la fecha del cobro.
    const v1 = await venta(`Fecha Cobro ${MARCA}`, 300);
    const inv1 = await cobroQueSeFactura(v1, 211.11, HACE3);
    expect(inv1, 'la factura automática no salió').toBeTruthy();
    expect(inv1.numero).toBe(f0.numero + 1);
    expect(inv1.fecha_emision).toBe(HACE3);
    expect(inv1.fecha_pago).toBe(HACE3);

    // Hoy sale otra a mano; el cobro de ayer ya no cabe detrás de ella: hoy.
    const f2 = await facturaManual();
    expect(f2.fecha_emision).toBe(HOY);
    const v2 = await venta(`Fecha Hoy ${MARCA}`, 300);
    const inv2 = await cobroQueSeFactura(v2, 222.22, AYER);
    expect(inv2, 'la factura automática no salió').toBeTruthy();
    expect(inv2.numero).toBe(f2.numero + 1);
    expect(inv2.fecha_emision).toBe(HOY);
    // El cobro sigue siendo de ayer.
    expect(inv2.fecha_pago).toBe(AYER);
  });

  it('una factura hecha a mano sin fecha sigue saliendo con la de hoy', async () => {
    const f = await facturaManual();
    expect(f.fecha_emision).toBe(HOY);
  });
});

describe('09/12 · «Cambiar fecha» arrastrando las anteriores de la serie', () => {
  let n1; let n2; let n3; let m4; let m5;

  beforeAll(async () => {
    n1 = await emitida(P1, 1, HACE5);
    n2 = await emitida(P1, 2, HOY);
    n3 = await emitida(P1, 3, HOY);
  });

  it('sin el permiso «Cambiar fechas»: 403 y no cambia nada', async () => {
    const r = await request.patch(`/api/invoices/${n3.id}/fechas`).set(como(SIN_PERMISO))
      .send({ fechaEmision: AYER, arrastrarAnteriores: true });
    expect(r.status, JSON.stringify(r.body)).toBe(403);
    expect((await factura(n3.id)).fecha_emision).toBe(HOY);
    expect((await factura(n2.id)).fecha_emision).toBe(HOY);
  });

  it('choca con la anterior: 409 con cuáles habría que mover; no pide NIF ni nada más', async () => {
    const r = await request.patch(`/api/invoices/${n3.id}/fechas`).set(como(GESTORA)).send({ fechaEmision: AYER });
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.code).toBe('FECHA_FUERA_DE_ORDEN');
    expect(r.body.data.lado).toBe('anterior');
    expect(r.body.data.otra.codigo).toBe(n2.codigo);
    expect(r.body.data.arrastraria).toEqual([
      expect.objectContaining({ id: n2.id, codigo: n2.codigo, fecha: HOY, tuya: true }),
    ]);
    expect((await factura(n3.id)).fecha_emision).toBe(HOY);
  });

  it('con «Cambiar también la anterior»: las dos, en orden y de una vez', async () => {
    const r = await request.patch(`/api/invoices/${n3.id}/fechas`).set(como(GESTORA))
      .send({ fechaEmision: AYER, arrastrarAnteriores: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.fecha_emision).toBe(AYER);
    expect(r.body.data.arrastradas).toEqual([expect.objectContaining({ id: n2.id, codigo: n2.codigo, fechaAntes: HOY })]);
    expect((await factura(n2.id)).fecha_emision).toBe(AYER);
    expect((await factura(n3.id)).fecha_emision).toBe(AYER);
    // La que ya iba antes no se toca.
    expect((await factura(n1.id)).fecha_emision).toBe(HACE5);
  });

  it('el orden no se salta: hacia delante, por detrás de la siguiente, no (ni arrastrando)', async () => {
    const r = await request.patch(`/api/invoices/${n1.id}/fechas`).set(como(GESTORA))
      .send({ fechaEmision: HOY, arrastrarAnteriores: true });
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.code).toBe('FECHA_FUERA_DE_ORDEN');
    expect(r.body.data.lado).toBe('posterior');
    expect((await factura(n1.id)).fecha_emision).toBe(HACE5);
  });

  it('una anterior de otro campus: 403 diciendo cuál, y no cambia ninguna', async () => {
    m4 = await emitida(P2, 4, HOY);
    m5 = await emitida(P1, 5, HOY);
    const r = await request.patch(`/api/invoices/${m5.id}/fechas`).set(como(GESTORA))
      .send({ fechaEmision: AYER, arrastrarAnteriores: true });
    expect(r.status, JSON.stringify(r.body)).toBe(403);
    expect(r.body.code).toBe('ANTERIOR_AJENA');
    expect(r.body.error).toContain(m4.codigo);
    expect(r.body.data.ajenas).toEqual([expect.objectContaining({ id: m4.id, codigo: m4.codigo })]);
    expect((await factura(m4.id)).fecha_emision).toBe(HOY);
    expect((await factura(m5.id)).fecha_emision).toBe(HOY);

    // Sin arrastrar, el 409 ya lo avisa: esa no es suya.
    const sin = await request.patch(`/api/invoices/${m5.id}/fechas`).set(como(GESTORA)).send({ fechaEmision: AYER });
    expect(sin.status).toBe(409);
    expect(sin.body.data.arrastraria).toEqual([expect.objectContaining({ id: m4.id, tuya: false })]);
  });

  it('quien puede con las dos (admin de los dos campus) sí', async () => {
    const r = await request.patch(`/api/invoices/${m5.id}/fechas`).set(como(ADMIN))
      .send({ fechaEmision: AYER, arrastrarAnteriores: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await factura(m4.id)).fecha_emision).toBe(AYER);
    expect((await factura(m5.id)).fecha_emision).toBe(AYER);
  });
});

describe('09/12 · sin DNI se trabaja; sin DNI no sale', () => {
  const cuerpo = (extra = {}) => ({
    projectId: PN,
    clienteNombre: `${MARCA} Cliente Sin Dni ${crypto.randomBytes(2).toString('hex')}`,
    clienteDireccion: 'Calle 1', clienteCiudad: 'Madrid', clienteCp: '28001', clientePais: 'España',
    items: [{ descripcion: 'Curso', cantidad: 1, precio_unitario: Number((20 + Math.random() * 50).toFixed(2)) }],
    ivaPct: 0, metodoPago: 'transferencia',
    ...extra,
  });
  let sinNif;

  it('la gestora EMITE una factura sin DNI: 200, con su número y su fecha', async () => {
    const r = await request.post('/api/invoices').set(como(GESTORA)).send(cuerpo());
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.numero).toBeGreaterThan(0);
    expect(r.body.data.fecha_emision).toBe(HOY);
    sinNif = r.body.data;
  });

  it('un borrador sin DNI también se emite', async () => {
    const b = await request.post('/api/invoices').set(como(GESTORA)).send(cuerpo({ borrador: true }));
    expect(b.status, JSON.stringify(b.body)).toBe(200);
    const e = await request.post(`/api/invoices/${b.body.data.id}/emitir`).set(como(GESTORA)).send({});
    expect(e.status, JSON.stringify(e.body)).toBe(200);
    expect(e.body.data.numero).toBeGreaterThan(0);
  });

  it('la EDITA (corregir) y le CAMBIA la fecha sin DNI: 200', async () => {
    const c = await request.patch(`/api/invoices/${sinNif.id}/corregir`).set(como(GESTORA)).send({
      clienteNombre: `${MARCA} Cliente Corregido`, items: [{ descripcion: 'Curso corregido', cantidad: 1, precio_unitario: 30 }], ivaPct: 0,
    });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    const f = await request.patch(`/api/invoices/${sinNif.id}/fechas`).set(como(GESTORA)).send({ fechaPago: AYER });
    expect(f.status, JSON.stringify(f.body)).toBe(200);
  });

  it('sin DNI no se DESCARGA ni se ENVÍA (ni por WhatsApp): 409 FALTAN_DATOS_FISCALES', async () => {
    for (const r of [
      await request.get(`/api/invoices/${sinNif.id}/pdf`).set(como(GESTORA)),
      await request.get(`/api/invoices/${sinNif.id}/pdf?forzar=1`).set(como(GESTORA)),
      await request.post(`/api/invoices/${sinNif.id}/send`).set(como(GESTORA)).send({ email: 'alguien@example.com' }),
      await request.post(`/api/invoices/${sinNif.id}/enviada-whatsapp`).set(como(ADMIN)).send({}),
    ]) {
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.code).toBe('FALTAN_DATOS_FISCALES');
      expect(r.body.error).toMatch(/Faltan los datos fiscales del cliente \(DNI\/NIF\)/);
    }
    // La vista previa (con marca de agua) sí: no es la factura que sale.
    const prev = await request.get(`/api/invoices/${sinNif.id}/pdf?preliminar=1`).set(como(GESTORA));
    expect(prev.status).not.toBe(409);
  });

  it('con un DNI válido, todo como antes: se descarga', async () => {
    const r = await request.post('/api/invoices').set(como(GESTORA)).send(cuerpo({ clienteNif: dni() }));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const pdf = await request.get(`/api/invoices/${r.body.data.id}/pdf`).set(como(GESTORA));
    expect(pdf.status, JSON.stringify(pdf.body)).toBe(200);
  });
});

describe('09/12 · el cobro de Stripe se factura de una vez, con su fecha y aunque falte el DNI', () => {
  /** Venta de un alumno SIN DNI en el campus PS y un cobro de Stripe con su fecha. */
  async function cobroDeStripe(fecha, importe) {
    const lead = await one(
      `INSERT INTO leads (nombre, email, project_id) VALUES ($1, $2, $3) RETURNING id`,
      [`Alumno Stripe ${crypto.randomBytes(2).toString('hex')}`, `stripe.${crypto.randomBytes(3).toString('hex')}@example.com`, PS]);
    const v = await conversionModel.create({
      lead_id: lead.id, project_id: PS, producto_contratado: `${MARCA} curso stripe`,
      importe_total: importe, importe_pagado: 0, metodo_pago: 'tarjeta', fecha_conversion: HOY,
    });
    const r = await conversionModel.addPayment(v.id, { importe, fecha, metodo: 'tarjeta' }, { allowDuplicate: true });
    return { v, paymentId: r.payment.id };
  }
  const manualEnPS = (fechaEmision) => invModel.create({
    projectId: PS, clienteNombre: `${MARCA} Cliente PS ${crypto.randomBytes(2).toString('hex')}`,
    clienteNif: dni(), clienteDireccion: 'Calle 2', clienteCiudad: 'Madrid', clienteCp: '28002', clientePais: 'España',
    items: [{ descripcion: 'Curso', cantidad: 1, precio_unitario: 10 }],
    baseImponible: 10, ivaPct: 0, ivaImporte: 0, total: Number((10 + Math.random() * 50).toFixed(2)),
    metodoPago: 'transferencia', fechaEmision,
  }, null);

  it('sale al momento, con número, la fecha del cobro y sin DNI; no se descarga hasta completarlo', async () => {
    if (!MISMO_ANO) return;
    delete process.env.FACTURA_AUTOMATICA_ACTIVA;
    await manualEnPS(HACE5);
    const { paymentId } = await cobroDeStripe(AYER, 321.5);
    const inv = await facturarCobroDeStripe((await one('SELECT conversion_id FROM conversion_payments WHERE id = $1', [paymentId])).conversion_id, paymentId);
    expect(inv, 'la factura del cobro de Stripe no salió').toBeTruthy();
    expect(inv.numero).toBeGreaterThan(0);
    expect(inv.fecha_emision).toBe(AYER);
    expect(inv.estado).toBe('pagada');
    expect(['—', '', null]).toContain(inv.cliente_nif);
    // Fuera de la cola: el cobro ya tiene su factura.
    expect((await one('SELECT id FROM invoices WHERE payment_id = $1', [paymentId])).id).toBe(inv.id);
    // Sin DNI no sale hacia el cliente.
    const pdf = await request.get(`/api/invoices/${inv.id}/pdf`).set(como(ADMIN));
    expect(pdf.status, JSON.stringify(pdf.body)).toBe(409);
    expect(pdf.body.code).toBe('FALTAN_DATOS_FISCALES');
  });

  it('cobro anterior a la última factura de la serie: lleva la fecha de esa última (no se salta el orden)', async () => {
    if (!MISMO_ANO) return;
    await manualEnPS(AYER);
    const { v, paymentId } = await cobroDeStripe(HACE3, 333.3);
    const inv = await facturarCobroDeStripe(v.id, paymentId);
    expect(inv, 'la factura del cobro de Stripe no salió').toBeTruthy();
    expect(inv.fecha_emision).toBe(AYER);
    expect(inv.fecha_pago).toBe(HACE3);
  });

  it('venta «No requiere factura»: no sale, el cobro se queda donde estaba', async () => {
    const { v, paymentId } = await cobroDeStripe(HOY, 50);
    await q('UPDATE conversions SET factura_no_requerida = true WHERE id = $1', [v.id]);
    expect(await facturarCobroDeStripe(v.id, paymentId)).toBeNull();
    expect(await one('SELECT id FROM invoices WHERE payment_id = $1', [paymentId])).toBeUndefined();
  });
});

describe('09/12 · fecha de emisión = fecha del pago (cobro manual desde la cola), salvo la proforma', () => {
  /** Venta con DNI en el campus PM y un cobro MANUAL con su fecha, apuntado hoy. */
  async function cobroManual(fecha, importe) {
    const lead = await one(
      `INSERT INTO leads (nombre, email, project_id, identificacion_fiscal, direccion_fiscal,
                          ciudad_fiscal, codigo_postal_fiscal, pais_fiscal)
       VALUES ($1, $2, $3, $4, 'Calle Mayor 1', 'Madrid', '28013', 'España') RETURNING id`,
      [`Alumna Manual ${crypto.randomBytes(2).toString('hex')}`, `manual.${crypto.randomBytes(3).toString('hex')}@example.com`, PM, dni()]);
    const v = await conversionModel.create({
      lead_id: lead.id, project_id: PM, producto_contratado: `${MARCA} curso manual`,
      importe_total: importe, importe_pagado: 0, metodo_pago: 'transferencia', fecha_conversion: HOY,
    });
    if (!fecha) return { v, paymentId: null };
    const r = await conversionModel.addPayment(v.id, { importe, fecha, metodo: 'transferencia' }, { allowDuplicate: true });
    return { v, paymentId: r.payment.id };
  }
  // CRM-ISEIE#950/CRM#1336 (09/12→12/12): desde la cola ya no es automático,
  // se pide con la casilla «Emitir con esta fecha» (antes sí lo era; este test
  // es de cuando aún no existía esa casilla).
  const desdeLaCola = (paymentId) => request.post('/api/invoices/cola/generar').set(como(SUPER))
    .send({ projectId: PM, paymentId, forzar: true, emitir_con_fecha_del_cobro: true });


  it('un cobro manual de hace 3 días, registrado hoy: la factura sale con la fecha del pago, no con la de hoy', async () => {
    if (!MISMO_ANO) return;
    const { paymentId } = await cobroManual(HACE3, 210.5);
    const r = await desdeLaCola(paymentId);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.payment_id).toBe(paymentId);
    expect(r.body.data.fecha_emision).toBe(HACE3);
    expect(r.body.data.fecha_pago).toBe(HACE3);
    // Cupo en la serie: no hay nada que avisar.
    expect(r.body.data.aviso_fecha).toBeUndefined();
  });

  it('pago anterior a la última factura de la serie: con la casilla, cae a hoy (no bloquea ni rompe el orden)', async () => {
    if (!MISMO_ANO) return;
    // El cobro de Stripe del domingo ya salió (AYER); la transferencia del sábado (HACE3) se registra hoy.
    const stripe = await cobroManual(AYER, 99.9);
    expect((await desdeLaCola(stripe.paymentId)).body.data.fecha_emision).toBe(AYER);
    const { paymentId } = await cobroManual(HACE3, 120.25);
    const r = await desdeLaCola(paymentId);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    // Con la casilla (CRM-ISEIE#950), si no cabe cae a HOY, no a la última de la
    // serie: esa es la regla de la factura AUTOMÁTICA (fechaQueCabe), distinta
    // de la de «Emitir con esta fecha» (margenDeFecha/fechaParaNumeroNuevo).
    expect(r.body.data.fecha_emision).toBe(HOY);
    expect(r.body.data.fecha_pago).toBe(HACE3);
    expect(r.body.data.aviso_fecha).toBeUndefined();
    // El orden de la serie se respeta: número mayor, fecha igual o posterior.
    const serie = await q(`SELECT numero, fecha_emision::text AS f FROM invoices
                            WHERE project_id = $1 AND numero IS NOT NULL ORDER BY numero`, [PM]);
    for (let i = 1; i < serie.length; i++) expect(serie[i].f >= serie[i - 1].f).toBe(true);
  });

  it('la proforma sigue con la fecha del día en que se hace', async () => {
    // Sin cobro: una venta con cobros ya no admite proforma (PROFORMA_WITH_PAYMENT).
    const { v } = await cobroManual(null, 75);
    const r = await request.post('/api/invoices').set(como(SUPER)).send({
      projectId: PM, conversionId: v.id, tipo: 'proforma',
      clienteNombre: `${MARCA} Cliente proforma`, clienteNif: dni(), clienteDireccion: 'Calle 2', clienteCiudad: 'Madrid',
      clienteCp: '28002', clientePais: 'España',
      items: [{ descripcion: 'Curso', cantidad: 1, precio_unitario: 75 }], ivaPct: 0, metodoPago: 'transferencia',
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.tipo).toBe('proforma');
    expect(r.body.data.fecha_emision).toBe(HOY);
  });
});
