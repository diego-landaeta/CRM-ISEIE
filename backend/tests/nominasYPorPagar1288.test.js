import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * #1288 · Nóminas, Por pagar y el filtro «No factura este mes», contra la base.
 *
 * Dos campus y una persona que cobra en los dos. Lo borra todo al final.
 *
 *   npx vitest run tests/nominasYPorPagar1288.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { diasDelMes } = await import('../src/modules/payroll/payroll.model.js');
const { ESTADO } = await import('../src/modules/facturas-colaborador/facturas.model.js');
const { delMesSchema, vistaSchema } = await import('../src/modules/facturas-colaborador/facturas-colaborador.validation.js');
const modulos = await Promise.all(['payroll', 'accounts-payable', 'facturas-colaborador']
  .map((m) => import(`../src/modules/${m}/index.js`).then((x) => x.default)));

const app = express();
app.use(express.json());
for (const m of modulos) app.use(m.prefix, m.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `NP1288${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const P = []; // los dos campus
const U = {};
const E = {};
let yo;
let colaborador;
let lead;
const TZ = process.env.TZ;

const generar = (project_id, year, month, user_id = U.cobra.id) => request.post('/api/payroll/periods/generate').set(yo)
  .send({ project_id, user_id, year, month });
const cerrar = (id) => request.post(`/api/payroll/periods/${id}/close`).set(yo);
const pagar = (id, fecha_pago = '2026-10-31') => request.post(`/api/payroll/periods/${id}/pay`).set(yo).send({ fecha_pago });
const egresos = () => q(`SELECT project_id, importe FROM expenses WHERE project_id = ANY($1::int[]) AND categoria = 'nomina' ORDER BY project_id`, [P]);

beforeAll(async () => {
  for (const c of ['a', 'b']) {
    P.push((await one('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
      [`${MARCA} ${c}`, `${MARCA.toLowerCase()}-${c}`, `${MARCA}-k-${c}`])).id);
  }
  // La tocaya se llama igual que «cobra».
  for (const [c, role, nombre = c] of [['super', 'superadmin'], ['cobra', 'gestor'], ['tocaya', 'gestor', 'cobra']]) {
    U[c] = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
      [`${MARCA} ${nombre}`, `${c}@${MARCA.toLowerCase()}.test`, role]);
  }
  yo = { Authorization: `Bearer ${jwt.sign({ userId: U.super.id, role: U.super.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` };
  for (const p of P) {
    await q('INSERT INTO payroll_plans (project_id, user_id, modo_fijo, modo_horas, modo_comisiones) VALUES ($1, $2, 1000, 10, true)', [p, U.cobra.id]);
  }
  await q('INSERT INTO payroll_plans (project_id, user_id, modo_fijo) VALUES ($1, $2, 700)', [P[0], U.tocaya.id]);
  E.id = (await one('INSERT INTO invoice_issuers (razon_social, nif) VALUES ($1, $2) RETURNING id', [`${MARCA} Empresa`, `B${Date.now().toString().slice(-8)}`])).id;
  colaborador = (await one('INSERT INTO colaboradores (nombre, email) VALUES ($1, $2) RETURNING id', [`${MARCA} colab`, `colab@${MARCA.toLowerCase()}.test`])).id;
}, 60000);

afterAll(async () => {
  if (TZ === undefined) delete process.env.TZ; else process.env.TZ = TZ;
  await q('DELETE FROM facturas_colaborador WHERE colaborador_id = $1', [colaborador]);
  await q('DELETE FROM colaboradores WHERE id = $1', [colaborador]);
  await q('DELETE FROM invoice_issuers WHERE id = $1', [E.id]);
  await q('DELETE FROM expenses WHERE project_id = ANY($1::int[])', [P]);
  await q('DELETE FROM accounts_payable WHERE project_id = ANY($1::int[])', [P]);
  await q('DELETE FROM payroll_periods WHERE project_id = ANY($1::int[])', [P]);
  await q('DELETE FROM payroll_plans WHERE project_id = ANY($1::int[])', [P]);
  await q('DELETE FROM work_hours WHERE project_id = ANY($1::int[])', [P]);
  await q('DELETE FROM commissions WHERE user_id = $1', [U.cobra.id]);
  await q('DELETE FROM conversions WHERE project_id = ANY($1::int[])', [P]);
  if (lead) await q('DELETE FROM leads WHERE id = $1', [lead]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [[U.super.id, U.cobra.id, U.tocaya.id]]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [P]);
  await pool.end();
}, 60000);

describe('Nóminas: pagar (#1288)', () => {
  it('un periodo abierto no se paga: sigue abierto y sin egreso', async () => {
    const { body } = await generar(P[0], 2026, 10);
    const r = await pagar(body.data.id);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('PERIODO_ABIERTO');
    expect((await one('SELECT estado FROM payroll_periods WHERE id = $1', [body.data.id])).estado).toBe('abierto');
    expect(await egresos()).toEqual([]);
  });

  it('cerrado sí, y quien cobra en dos campus tiene un egreso en cada uno', async () => {
    for (const p of P) {
      const { body } = await generar(p, 2026, 10);
      expect((await cerrar(body.data.id)).status).toBe(200);
      expect((await pagar(body.data.id)).status).toBe(200);
    }
    expect((await egresos()).map((e) => [e.project_id, Number(e.importe)])).toEqual(P.map((p) => [p, 1000]));
  });

  it('pagarla otra vez se rechaza: ni cambia la fecha ni repite el egreso', async () => {
    const { id } = await one('SELECT id FROM payroll_periods WHERE project_id = $1', [P[0]]);
    const r = await pagar(id, '2026-12-01');
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('PERIODO_YA_PAGADO');
    expect((await one('SELECT fecha_pago::text AS f FROM payroll_periods WHERE id = $1', [id])).f).toBe('2026-10-31');
    expect(await egresos()).toHaveLength(2);
  });

  it('una que no existe, 404; y recalcular una cerrada, 409 con su código', async () => {
    expect((await pagar(2147483647)).status).toBe(404);
    const r = await generar(P[0], 2026, 10);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('PERIODO_CERRADO');
  });
});

describe('Nóminas: el mes va del día 1 al último (#1288)', () => {
  it.each(['Europe/Madrid', 'UTC', 'America/Caracas'])('con el servidor en %s', (tz) => {
    process.env.TZ = tz;
    expect(diasDelMes(2026, 9)).toEqual({ desde: '2026-09-01', hasta: '2026-09-30' });
    expect(diasDelMes(2026, 12)).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' });
    expect(diasDelMes(2028, 2)).toEqual({ desde: '2028-02-01', hasta: '2028-02-29' });
  });

  it('en España cuentan las horas y las comisiones del 1 y del 30, y no las de los meses vecinos', async () => {
    process.env.TZ = 'Europe/Madrid';
    lead = (await one(`INSERT INTO leads (project_id, nombre, email, telefono) VALUES ($1, $2, $3, '600000000') RETURNING id`,
      [P[0], `${MARCA} lead`, `lead@${MARCA.toLowerCase()}.test`])).id;
    // Cada día suma una cifra distinta: el total dice cuáles han entrado.
    for (const [fecha, n] of [['2026-08-31', 1], ['2026-09-01', 2], ['2026-09-30', 4], ['2026-10-01', 8]]) {
      await q('INSERT INTO work_hours (project_id, user_id, fecha, horas) VALUES ($1, $2, $3, $4)', [P[0], U.cobra.id, fecha, n]);
      const cv = await one(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, fecha_conversion)
        VALUES ($1, $2, 'Curso', 100, $3) RETURNING id`, [lead, P[0], fecha]);
      await q('INSERT INTO commissions (conversion_id, user_id, importe_base, pct, importe_comision) VALUES ($1, $2, 100, $3, $3)', [cv.id, U.cobra.id, n]);
    }
    const { body } = await generar(P[0], 2026, 9);
    expect(Number(body.data.horas_total)).toBe(6);
    expect(Number(body.data.monto_comisiones)).toBe(6);
    expect(Number(body.data.total)).toBe(1066);
  });
});

describe('Nóminas: un egreso por nómina, dos a la vez y el total (#1288)', () => {
  const delMes = async (mes) => (await q(
    `SELECT importe FROM expenses WHERE project_id = $1 AND categoria = 'nomina' AND concepto LIKE $2 ORDER BY importe`,
    [P[0], `% ${mes}`])).map((e) => Number(e.importe));
  const cerrada = async (year, month, user_id) => {
    const { body } = await generar(P[0], year, month, user_id);
    await cerrar(body.data.id);
    return body.data.id;
  };

  it('dos personas que se llaman igual tienen cada una su egreso', async () => {
    for (const u of [U.cobra, U.tocaya]) expect((await pagar(await cerrada(2027, 1, u.id))).status).toBe(200);
    expect(await delMes('2027-01')).toEqual([700, 1000]);
  });

  it('si el egreso ya se apuntó a mano, no se repite', async () => {
    await q(`INSERT INTO expenses (project_id, concepto, importe, fecha, categoria) VALUES ($1, $2, 1000, '2027-02-28', 'nomina')`,
      [P[0], `Nómina ${MARCA} cobra 2027-02`]);
    expect((await pagar(await cerrada(2027, 2))).status).toBe(200);
    expect(await delMes('2027-02')).toEqual([1000]);
  });

  it('generar varias veces a la vez da el mismo periodo, sin 500', async () => {
    const rs = await Promise.all(Array.from({ length: 5 }, () => generar(P[0], 2027, 3)));
    expect(rs.filter((r) => r.status >= 300).map((r) => r.status)).toEqual([]);
    expect(new Set(rs.map((r) => r.body.data.id)).size).toBe(1);
  });

  it('pagar dos veces a la vez: una se paga, la otra es un 409, y hay un egreso', async () => {
    const id = await cerrada(2027, 4);
    const rs = await Promise.all([pagar(id), pagar(id)]);
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await delMes('2027-04')).toEqual([1000]);
  });

  it('el total es la suma de las partes que se ven: 100 + 3,01 = 103,01', async () => {
    await q('UPDATE payroll_plans SET modo_fijo = 100, modo_horas = 4.02 WHERE user_id = $1', [U.tocaya.id]);
    await q(`INSERT INTO work_hours (project_id, user_id, fecha, horas) VALUES ($1, $2, '2027-05-03', 0.75)`, [P[0], U.tocaya.id]);
    for (const vez of ['al crearlo', 'al recalcularlo']) {
      const { body: { data } } = await generar(P[0], 2027, 5, U.tocaya.id);
      expect([data.fijo, data.monto_horas, data.total], vez).toEqual(['100.00', '3.01', '103.01']);
    }
  });
});

describe('Por pagar: a céntimos (#1288)', () => {
  const cuenta = async (total) => (await one(
    `INSERT INTO accounts_payable (project_id, proveedor, concepto, importe_total) VALUES ($1, 'Proveedor', $2, $3) RETURNING id`,
    [P[0], `${MARCA} ${total}`, total])).id;
  const abonar = (id, importe) => request.post(`/api/accounts-payable/${id}/payments`).set(yo).send({ importe, fecha_pago: '2026-10-15' });
  const estado = async (id) => {
    const r = await one('SELECT estado, importe_pagado FROM accounts_payable WHERE id = $1', [id]);
    return [r.estado, Number(r.importe_pagado)];
  };

  // 1.1 + 2.2 da de más; 0.7 + 0.1 da de menos y se quedaba en «parcial».
  it.each([[3.3, 1.1, 2.2], [0.8, 0.7, 0.1]])('%s: con %s y %s queda pagada', async (total, uno, dos) => {
    const id = await cuenta(total);
    expect((await abonar(id, uno)).status).toBe(201);
    expect(await estado(id)).toEqual(['parcial', uno]);
    expect((await abonar(id, dos)).status).toBe(201);
    expect(await estado(id)).toEqual(['pagado', total]);
  });

  it('un céntimo de más se sigue rechazando', async () => {
    const id = await cuenta(3.3);
    await abonar(id, 1.1);
    const r = await abonar(id, 2.21);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('PAYMENT_EXCEEDS_PENDING');
    expect(await estado(id)).toEqual(['parcial', 1.1]);
  });
});

describe('Facturas de colaboradores: el filtro por estado (#1288)', () => {
  it('los dos listados admiten todos los estados que calcula el servidor', () => {
    const estados = [...ESTADO.matchAll(/(?:THEN|ELSE) '(\w+)'/g)].map((m) => m[1]);
    expect(estados).toContain('sin_factura');
    for (const estado of estados) {
      expect(delMesSchema.safeParse({ periodo: '2026-10', estado }).success, estado).toBe(true);
      expect(vistaSchema.safeParse({ vista: 'historial', estado }).success, estado).toBe(true);
    }
    expect(delMesSchema.safeParse({ periodo: '2026-10', estado: 'inventado' }).success).toBe(false);
  });

  it('«No factura este mes» devuelve las suyas, y no las demás', async () => {
    const alta = (periodo, sinFactura) => one(
      'INSERT INTO facturas_colaborador (colaborador_id, issuer_id, periodo, sin_factura_at) VALUES ($1, $2, $3, $4) RETURNING id',
      [colaborador, E.id, periodo, sinFactura ? new Date() : null]);
    const suya = await alta('2026-10-01', true);
    await alta('2026-09-01', false);
    for (const ruta of ['mes?periodo=2026-10', 'facturas?vista=historial']) {
      const r = await request.get(`/api/facturas-colaborador/${ruta}&issuerId=${E.id}&estado=sin_factura`).set(yo);
      expect(r.status, ruta).toBe(200);
      expect(JSON.stringify(r.body.data)).toContain('"estado":"sin_factura"');
      const filas = Array.isArray(r.body.data) ? r.body.data : r.body.data.facturas;
      expect(filas.map((f) => f.id), ruta).toEqual([suya.id]);
    }
  });
});
