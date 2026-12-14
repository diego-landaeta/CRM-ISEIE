import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM#1396 · NIF obligatorio y válido (encargo de Carlos del 07/12).
 *
 * Revisando las facturas salieron muchas con «0000», «00000000» o «—» como NIF:
 * unas pedían «Completar datos» y otras no, y dejaban «Enviar factura».
 *
 *   1. Una sola regla del NIF, igual en JS y en SQL (`nif_cliente_valido`, 359):
 *      nada de relleno; en España, DNI, NIE o CIF con su control.
 *   2. Un NIF de relleno escrito a mano no se guarda (Nueva factura, completar).
 *   3. Una factura NUEVA con un NIF que no vale no se envía ni se descarga, ni
 *      «igualmente»; las de antes del corte, como hasta ahora (Diego, 08/12).
 *   4. El filtro «Faltan datos» de Facturas.
 *
 *   npx vitest run tests/nifCliente1396.test.js
 */

const nifMod = await import('../src/shared/utils/nifCliente.js');
const { default: pool } = await import('../src/shared/config/db.js');
const { default: modulo } = await import('../src/modules/invoices/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const model = await import('../src/modules/invoices/invoices.model.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `NIF1396${Date.now().toString(36)}`;
const SERIE = `N${Date.now().toString(36).slice(-6)}`;
const ANO = new Date().getFullYear();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [] };
let P; let ADMIN;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

// [NIF, país, ¿vale?] — los mismos casos que `frontend/src/shared/lib/nifCliente.test.ts`.
const CASOS = [
  ['48392017V', 'España', true],
  ['48.392.017-v', 'España', true],
  ['ES48392017V', 'España', true],
  ['Y4829175V', 'España', true],
  ['X1234567L', 'España', false],   // el NIE de ejemplo: escalera
  ['B93806404', 'España', true],
  ['48392017A', 'España', false],   // letra mal
  ['00000000T', 'España', false],   // la letra cuadra, pero es de relleno
  ['12345678Z', 'España', false],   // escalera
  ['11111111H', 'España', false],
  ['0000', 'España', false],
  ['0001', 'México', false],
  ['00000', 'Colombia', false],
  ['12345', 'Perú', false],
  ['98765', 'Perú', false],
  ['PENDIENTE', 'México', false],
  ['—', 'España', false],
  ['', 'España', false],
  [null, 'España', false],
  ['GODE561231GR8', 'México', true],  // RFC
  ['1032456789', 'Colombia', true],   // cédula
  ['20512345678', 'Perú', true],      // RUC
  ['48392017V', '', true],            // sin país: forma de documento
];

async function nueva({ numero, nif, creada = 'NOW()', estado = 'emitida' }) {
  const r = await one(
    `INSERT INTO invoices (project_id, ano, serie, numero, codigo, tipo, estado, fecha_emision, created_at,
                           cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                           items, base_imponible, iva_pct, iva_importe, total)
     VALUES ($1, $2, $3, $4, $5, 'normal', $6, CURRENT_DATE, ${creada}, $7, $8, 'Calle 1', 'Madrid', '28001', 'España',
             '[{"descripcion":"Curso","cantidad":1,"precio_unitario":100}]'::jsonb, 100, 21, 21, 121)
     RETURNING id`,
    [P, ANO, SERIE, numero, `${SERIE}-${ANO}/${String(numero).padStart(4, '0')}`, estado, `${MARCA} Cliente ${numero}`, nif]);
  return r.id;
}

const ANTES = `'${new Date(nifMod.NIF_ESTRICTO_DESDE.getTime() - 86400e3).toISOString()}'::timestamptz`;
const DESPUES = `'${new Date(Math.max(Date.now(), nifMod.NIF_ESTRICTO_DESDE.getTime() + 3600e3)).toISOString()}'::timestamptz`;
let VIEJA_RELLENO; let NUEVA_RELLENO; let NUEVA_BUENA; let VIEJA_SIN_NIF;

beforeAll(async () => {
  P = (await one(
    `INSERT INTO projects (nombre, slug, webhook_api_key, factura_serie_default) VALUES ($1, $2, $3, $4) RETURNING id`,
    [`${MARCA} campus`, `${MARCA.toLowerCase()}-a`, `${MARCA}-k`, SERIE])).id;
  ids.projects.push(P);
  ADMIN = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'admin') RETURNING id, role`,
    [`${MARCA} admin`, `admin@${MARCA.toLowerCase()}.test`]);
  ids.users.push(ADMIN.id);
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [ADMIN.id, P]);

  VIEJA_RELLENO = await nueva({ numero: 1, nif: '0000', creada: ANTES });
  NUEVA_RELLENO = await nueva({ numero: 2, nif: '00000000T', creada: DESPUES });
  NUEVA_BUENA = await nueva({ numero: 3, nif: '48392017V', creada: DESPUES });
  VIEJA_SIN_NIF = await nueva({ numero: 4, nif: '—', creada: ANTES });
}, 60000);

afterAll(async () => {
  for (const [sql, v] of [
    ['DELETE FROM invoices WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', ids.users],
    ['DELETE FROM users WHERE id = ANY($1::int[])', ids.users],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', ids.projects],
  ]) {
    try { await q(sql, [v]); } catch { /* sigue limpiando */ }
  }
  await pool.end();
}, 60000);

describe('#1396 · la regla del NIF', () => {
  it.each(CASOS)('«%s» (%s) → %s, en JS', (nif, pais, vale) => {
    expect(nifMod.motivoNifNoValido(nif, pais) === null).toBe(vale);
  });

  it('en SQL da lo mismo que en JS, caso por caso', async () => {
    for (const [nif, pais, vale] of CASOS) {
      const r = await one('SELECT nif_cliente_valido($1, $2) AS v', [nif, pais]);
      expect(r.v, `${nif} (${pais})`).toBe(vale);
    }
  });

  it('el aviso de un NIF escrito dice qué pasa; vacío no es error al escribir', () => {
    expect(nifMod.errorNifEscrito('00000000T', 'España')).toMatch(/de relleno/);
    expect(nifMod.errorNifEscrito('48392017A', 'España')).toMatch(/letra o el dígito de control/);
    expect(nifMod.errorNifEscrito('', 'España')).toBeNull();
    expect(nifMod.errorNifEscrito('48392017V', 'España')).toBeNull();
  });
});

describe('#1396 · «Completar datos»: lo estricto, solo en las nuevas', () => {
  it('una vieja con «0000» sigue como estaba; una nueva con «00000000T» pide un NIF válido', async () => {
    expect(model.invoiceFaltantes(await model.findById(VIEJA_RELLENO))).toEqual([]);
    expect(model.invoiceFaltantes(await model.findById(NUEVA_RELLENO)).join()).toMatch(/NIF\/DNI del cliente válido/);
    expect(model.invoiceFaltantes(await model.findById(NUEVA_BUENA))).toEqual([]);
  });

  // Desde el 09/12/2026 (Diego: «sin DNI se trabaja; sin DNI no sale») el NIF
  // que falta o no vale responde 409 FALTAN_DATOS_FISCALES, no 400
  // INVOICE_INCOMPLETE: el bloqueo es el mismo, el código dice por qué.
  it('la nueva con relleno no se descarga, ni con «forzar»; la vieja, como siempre', async () => {
    const nueva = await request.get(`/api/invoices/${NUEVA_RELLENO}/pdf`).set(como(ADMIN));
    expect(nueva.status, JSON.stringify(nueva.body)).toBe(409);
    expect(nueva.body.code).toBe('FALTAN_DATOS_FISCALES');
    const forzada = await request.get(`/api/invoices/${NUEVA_RELLENO}/pdf?forzar=1`).set(como(ADMIN));
    expect(forzada.status).toBe(409);
    const vieja = await request.get(`/api/invoices/${VIEJA_RELLENO}/pdf`).set(como(ADMIN));
    expect(vieja.status).not.toBe(400);
    expect(vieja.status).not.toBe(409);
  });

  it('la nueva con relleno no se envía', async () => {
    const r = await request.post(`/api/invoices/${NUEVA_RELLENO}/send`).set(como(ADMIN)).send({ email: 'alguien@example.com' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('FALTAN_DATOS_FISCALES');
  });

  it('una vieja SIN NIF tampoco sale, ni con «forzar» (09/12/2026)', async () => {
    const r = await request.get(`/api/invoices/${VIEJA_SIN_NIF}/pdf?forzar=1`).set(como(ADMIN));
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('FALTAN_DATOS_FISCALES');
  });

  it('«Faltan datos» en Facturas: la nueva con relleno y la vieja sin NIF; no la vieja con «0000» ni la buena', async () => {
    const r = await request.get(`/api/invoices?projectId=${P}&tipo=normal&faltanDatos=1`).set(como(ADMIN));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const salen = (r.body.data?.rows || r.body.data?.invoices || r.body.data || []).map((i) => i.id);
    expect(salen).toEqual(expect.arrayContaining([NUEVA_RELLENO, VIEJA_SIN_NIF]));
    expect(salen).not.toContain(VIEJA_RELLENO);
    expect(salen).not.toContain(NUEVA_BUENA);
  });
});

describe('#1396 · un NIF de relleno escrito a mano no se guarda', () => {
  it('completar datos con «00000000T»: 400 NIF_NO_VALIDO; con uno bueno, se guarda y ya se descarga', async () => {
    const mal = await request.post(`/api/invoices/${NUEVA_RELLENO}/completar-datos`).set(como(ADMIN))
      .send({ clienteNif: '12345678Z' });
    expect(mal.status).toBe(400);
    expect(mal.body.code).toBe('NIF_NO_VALIDO');

    // Emitida: solo se rellena lo que falta, y un NIF de relleno cuenta como que falta.
    const bien = await request.post(`/api/invoices/${NUEVA_RELLENO}/completar-datos`).set(como(ADMIN))
      .send({ clienteNif: '73915824B' });
    expect(bien.status, JSON.stringify(bien.body)).toBe(200);
    expect(bien.body.data.faltantes).toEqual([]);
  });

  it('en una emitida, un NIF bueno no se cambia por otro (CRM#793 sigue en pie)', async () => {
    const r = await request.post(`/api/invoices/${NUEVA_BUENA}/completar-datos`).set(como(ADMIN))
      .send({ clienteNif: '73915824B' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('FACTURA_EMITIDA');
  });

  it('un NIF que no cambia no se vuelve a mirar (corregir otra cosa de una vieja)', () => {
    expect(() => nifMod.exigirNifEscrito('0000', '0000', 'España')).not.toThrow();
    expect(() => nifMod.exigirNifEscrito('0000', undefined, 'España')).toThrow(/relleno/);
  });
});
