import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

// Nada sale de verdad: Brevo, simulado.
vi.mock('../src/shared/services/brevo.service.js', () => ({ sendEmail: vi.fn(async () => ({ sent: true })) }));

import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import pool from '../src/shared/config/db.js';
import { sendEmail } from '../src/shared/services/brevo.service.js';
import { runFacturasColaborador } from '../src/jobs/facturasColaboradorJob.js';
import * as envio from '../src/modules/facturas-colaborador/envio-mes.js';
import * as novedades from '../src/modules/novedades/novedades.service.js';
import { ACTUAL } from '../src/modules/novedades/versiones.js';
import { enMadridA, desdeElCampo, paraElCampo } from '../src/shared/utils/horaMadrid.js';

/**
 * Los envíos se programan desde el CRM (CRM-ISEIE#1322): la fecha de los enlaces de cada
 * empresa, quién se queda fuera un mes, «Enviar ahora» y la nota de la versión.
 *
 * Marzo de 2031: un mes que no usa ninguna otra prueba (se ejecutan a la vez).
 */
const MARCA = `EP${Date.now().toString(36)}`;
const PERIODO = '2031-03-01';
const API = '/api/facturas-colaborador/envio';
const request = supertest(app);
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const una = async (sql, p) => (await q(sql, p))[0];
const correosA = (email) => sendEmail.mock.calls.filter(([c]) => [].concat(c.to)[0].email === email).length;
const token = (u, role) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role, roles_extra: [], customRoleId: null }, process.env.JWT_SECRET, { expiresIn: '1h' })}` });
const vuelta = (iso) => runFacturasColaborador({ ahora: new Date(iso) });

let A; let B; let ana; let beto; let caro; let jefe; let otro; let gestora;
const yo = () => ({ userId: jefe.id, role: 'superadmin' });

beforeAll(async () => {
  const empresa = (n) => una('INSERT INTO invoice_issuers (razon_social, nif, direccion) VALUES ($1, $2, $3) RETURNING id',
    [`${MARCA} ${n}`, `${n}${Date.now().toString().slice(-8)}`, 'Calle Mayor, 1']);
  A = (await empresa('A')).id; B = (await empresa('B')).id;
  const colaborador = async (n, issuer) => {
    const c = await una(`INSERT INTO colaboradores (nombre, email, area, alta_desde, baja_desde)
      VALUES ($1, $2, 'desarrollo', '2031-03-01', '2031-04-01') RETURNING id, email`, [`${MARCA} ${n}`, `${n}_${MARCA.toLowerCase()}@test.local`]);
    await q('INSERT INTO colaborador_empresas (colaborador_id, issuer_id, importe_acordado) VALUES ($1, $2, 100)', [c.id, issuer]);
    return c;
  };
  ana = await colaborador('ana', A); beto = await colaborador('beto', A); caro = await colaborador('caro', B);
  const persona = (n, role) => una(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id`,
    [`${MARCA} ${n}`, `${n}_${MARCA.toLowerCase()}@test.local`, role]);
  jefe = await persona('jefe', 'superadmin'); otro = await persona('otro', 'admin'); gestora = await persona('gestora', 'gestor');
});

const limpiar = async () => {
  await q('DELETE FROM facturas_colaborador_registro WHERE factura_id IN (SELECT id FROM facturas_colaborador WHERE periodo = $1)', [PERIODO]);
  await q('DELETE FROM facturas_colaborador WHERE periodo = $1', [PERIODO]);
  await q('DELETE FROM facturas_colaborador_envios WHERE issuer_id = ANY($1::int[])', [[A, B]]);
  await q('DELETE FROM facturas_colaborador_fuera WHERE issuer_id = ANY($1::int[])', [[A, B]]);
  await q('DELETE FROM novedades_programadas WHERE version = $1', [ACTUAL.version]);
  await q("DELETE FROM novedades_envios WHERE version = $1 AND alcance = 'equipo'", [ACTUAL.version]);
};

beforeEach(async () => {
  process.env.FACTURAS_COLABORADOR_CORREOS_ACTIVOS = 'true';
  await limpiar();
  sendEmail.mockClear();
});

afterAll(async () => {
  delete process.env.FACTURAS_COLABORADOR_CORREOS_ACTIVOS;
  await limpiar();
  await q('DELETE FROM colaboradores WHERE id = ANY($1::int[])', [[ana.id, beto.id, caro.id]]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [[jefe.id, otro.id, gestora.id]]);
  await q('DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', [[A, B]]);
  await pool.end();
});

describe('la hora de Madrid', () => {
  it('en invierno y en verano, y una fecha que no existe', () => {
    expect(enMadridA(2031, 1, 15, 10).toISOString()).toBe('2031-01-15T09:00:00.000Z');
    expect(enMadridA(2031, 7, 15, 10).toISOString()).toBe('2031-07-15T08:00:00.000Z');
    expect(paraElCampo(enMadridA(2026, 13, 4, 23))).toBe('2027-01-04T23:00');
    expect(desdeElCampo('2031-02-31T10:00')).toBeNull();
    expect(desdeElCampo('mañana')).toBeNull();
  });
  it('el mes que toca: del 1 al 4, el anterior', () => {
    expect(envio.periodoDeEnvio(new Date('2027-01-04T12:00:00Z'))).toBe('2026-12-01');
    expect(envio.periodoDeEnvio(new Date('2027-01-05T12:00:00Z'))).toBe('2027-01-01');
  });
});

describe('cuándo salen', () => {
  const HOY = new Date('2031-03-20T09:00:00Z');

  it('sin tocar nada, el último día a las 10:00 y no antes', async () => {
    await vuelta('2031-03-30T12:00:00Z');
    await vuelta('2031-03-31T07:50:00Z');
    expect(sendEmail).not.toHaveBeenCalled();
    await vuelta('2031-03-31T08:00:00Z');
    expect([ana, beto, caro].map((c) => correosA(c.email))).toEqual([1, 1, 1]);
  });

  it('adelantar una empresa no toca a la otra, y el último día no repite', async () => {
    await envio.programar(yo(), { issuerId: A, cuando: '2031-03-30T08:30' }, HOY);
    await vuelta('2031-03-30T06:20:00Z');
    expect(sendEmail).not.toHaveBeenCalled();
    await vuelta('2031-03-30T06:30:00Z');
    expect([ana, beto, caro].map((c) => correosA(c.email))).toEqual([1, 1, 0]);
    await vuelta('2031-03-31T08:00:00Z');
    expect([ana, beto, caro].map((c) => correosA(c.email))).toEqual([1, 1, 1]);
  });

  it('atrasarla: el último día espera, y sale en su fecha', async () => {
    await envio.programar(yo(), { issuerId: A, cuando: '2031-04-02T12:00' }, HOY);
    await vuelta('2031-03-31T08:00:00Z');
    await vuelta('2031-04-01T09:00:00Z');
    expect([ana, beto, caro].map((c) => correosA(c.email))).toEqual([0, 0, 1]);
    await vuelta('2031-04-02T10:00:00Z');
    expect(correosA(ana.email)).toBe(1);
  });

  it('volver a la de siempre, y las fechas que no valen', async () => {
    await envio.programar(yo(), { issuerId: A, cuando: '2031-03-25T08:30' }, HOY);
    const r = await envio.programar(yo(), { issuerId: A, cuando: null }, HOY);
    expect(r.empresas.find((e) => e.issuer_id === A)).toMatchObject({ cambiada: false, campo: '2031-03-31T10:00' });
    for (const cuando of ['2031-03-20T08:00', '2031-04-04T23:30', '2031-03-32T10:00']) {
      await expect(envio.programar(yo(), { issuerId: A, cuando }, HOY)).rejects.toMatchObject({ statusCode: 400 });
    }
  });
});

describe('a quién y «Enviar ahora»', () => {
  const HOY = new Date('2031-03-20T09:00:00Z');

  it('fuera este mes: no lo recibe ni el último día; vuelve a entrar y sí', async () => {
    await envio.dejarFuera(yo(), { issuerId: A, colaboradorId: beto.id, fuera: true }, HOY);
    await vuelta('2031-03-31T08:00:00Z');
    expect([ana, beto].map((c) => correosA(c.email))).toEqual([1, 0]);
    expect(await una('SELECT baja_desde::text AS b FROM colaboradores WHERE id = $1', [beto.id])).toEqual({ b: '2031-04-01' });
    await envio.dejarFuera(yo(), { issuerId: A, colaboradorId: beto.id, fuera: false }, HOY);
    await vuelta('2031-03-31T08:10:00Z');
    expect([ana, beto].map((c) => correosA(c.email))).toEqual([1, 1]);
  });

  it('a una persona, y después a los que faltan, sin repetir', async () => {
    await envio.enviarAhora(yo(), { issuerId: A, colaboradorId: ana.id }, HOY);
    expect([ana, beto, caro].map((c) => correosA(c.email))).toEqual([1, 0, 0]);
    const r = await envio.enviarAhora(yo(), { issuerId: A }, HOY);
    expect(r.mandados).toBe(1);
    expect([ana, beto, caro].map((c) => correosA(c.email))).toEqual([1, 1, 0]);
    await expect(envio.dejarFuera(yo(), { issuerId: A, colaboradorId: ana.id, fuera: true }, HOY)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('si Brevo falla, sigue pendiente y se puede repetir', async () => {
    sendEmail.mockResolvedValueOnce({ sent: false, reason: 'caído' });
    await envio.enviarAhora(yo(), { issuerId: B }, HOY);
    const estado = async () => (await envio.ver(yo(), HOY)).empresas.find((e) => e.issuer_id === B).personas[0].estado;
    expect(await estado()).toBe('pendiente');
    await envio.enviarAhora(yo(), { issuerId: B }, HOY);
    expect(await estado()).toBe('enviado');
  });

  it('con los correos apagados lo dice y no prepara nada', async () => {
    process.env.FACTURAS_COLABORADOR_CORREOS_ACTIVOS = 'false';
    await expect(envio.enviarAhora(yo(), { issuerId: A }, HOY)).rejects.toMatchObject({ statusCode: 409 });
    expect(await q('SELECT 1 FROM facturas_colaborador WHERE periodo = $1', [PERIODO])).toHaveLength(0);
  });

  it('cada uno, lo de sus empresas; una gestora, nada', async () => {
    const admin = token(otro, 'admin');
    const r = await request.get(API).set(admin);
    expect(r.status).toBe(200);
    expect(r.body.data.empresas.some((e) => [A, B].includes(e.issuer_id))).toBe(false);
    expect((await request.put(`${API}/persona`).set(admin).send({ issuerId: A, colaboradorId: ana.id, fuera: true })).status).toBe(403);
    expect((await request.post(`${API}/ahora`).set(admin).send({ issuerId: A })).status).toBe(403);
    expect((await request.get(API).set(token(gestora, 'gestor'))).status).toBe(403);
    expect((await request.put(`${API}/fecha`).set(token(jefe, 'superadmin')).send({ issuerId: A, cuando: 'ya' })).status).toBe(400);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('la nota de la versión, a su hora', () => {
  const V = ACTUAL.version;
  const tocar = () => q("UPDATE novedades_programadas SET enviar_at = NOW() - interval '1 minute' WHERE version = $1", [V]);

  it('espera a su hora, sale una sola vez y solo a gestión', async () => {
    const s = await una(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'soporte') RETURNING id, email`,
      [`${MARCA} soporte`, `soporte_${MARCA.toLowerCase()}@test.local`]);
    try {
      await novedades.programar(V, { cuando: '2031-03-20T09:00', aQuien: 'gestion', userId: jefe.id });
      expect((await novedades.mandarLasProgramadas()).mandadas).toBe(0);
      await tocar();
      const [a, b] = await Promise.all([novedades.mandarLasProgramadas(), novedades.mandarLasProgramadas()]);
      expect(a.mandadas + b.mandadas).toBe(1);
      expect(correosA(`jefe_${MARCA.toLowerCase()}@test.local`)).toBe(1);
      expect(correosA(s.email)).toBe(0);
      await expect(novedades.programar(V, { cuando: '2031-03-21T09:00' })).rejects.toMatchObject({ statusCode: 409 });
    } finally {
      await q('DELETE FROM admin_notifications WHERE type = $1 AND created_at > NOW() - interval \'5 minutes\'', ['novedades']);
      await q('DELETE FROM users WHERE id = $1', [s.id]);
    }
  }, 60_000);

  it('se puede cancelar, y una hora pasada no vale', async () => {
    await novedades.programar(V, { cuando: '2031-03-20T09:00', userId: jefe.id });
    expect((await novedades.programada(V)).campo).toBe('2031-03-20T09:00');
    await novedades.programar(V, { cuando: null });
    expect(await novedades.programada(V)).toBeNull();
    await expect(novedades.programar(V, { cuando: '2020-01-01T09:00' })).rejects.toMatchObject({ statusCode: 400 });
  });
});
