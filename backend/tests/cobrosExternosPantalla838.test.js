import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * #838 (gemela de CRM#1205) · PayPal y los extractos del banco se encienden desde la pantalla
 * (Configuración › Módulos y tareas programadas), sin `.env` ni reinicio.
 *
 *   · apagados de serie; el `.env` queda de respaldo y la pantalla manda;
 *   · las rutas pasan de 404 a contestar, y al revés, en la petición siguiente;
 *   · la tarea de PayPal está siempre programada y no da la vuelta apagada.
 *
 * Contra la base LOCAL (tests/setup.js). No llama a PayPal.
 *
 *   npx vitest run tests/cobrosExternosPantalla838.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: modulos } = await import('../src/modules/tareas-programadas/index.js');
const { default: cobros } = await import('../src/modules/cobros-externos/cobros-externos.routes.js');
const { paypalActivo, santanderActivo } = await import('../src/modules/cobros-externos/interruptores.js');
const { refrescarModulos, ponerModulos } = await import('../src/shared/config/modulosPantalla.js');
const { startPaypalCobrosSyncScheduler } = await import('../src/jobs/paypalCobrosSyncScheduler.js');
const latido = await import('../src/jobs/latido.js');

const app = express();
app.use(express.json());
app.use(modulos.prefix, modulos.router);
app.use('/api/cobros-externos', cobros);
app.use(errorHandler);
const request = supertest(app);

const CLAVES = ['PAYPAL_COBROS_ACTIVO', 'SANTANDER_EXTRACTOS_ACTIVO'];
const MARCA = `CP${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const limpiar = async () => {
  await q('DELETE FROM modulos_ajustes WHERE clave = ANY($1::text[])', [CLAVES]);
  await refrescarModulos();
};
let SUPER;
const sesion = () => ({ Authorization: `Bearer ${jwt.sign({ userId: SUPER.id, role: SUPER.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const poner = (clave, encendido) => request.patch(`/api/tareas-programadas/modulos/${clave}`).set(sesion()).send({ encendido });
const listar = () => request.get('/api/tareas-programadas').set(sesion());
const pedir = (ruta) => request.get(`/api/cobros-externos${ruta}`).set(sesion());

beforeAll(async () => {
  [SUPER] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'superadmin') RETURNING id, role`,
    [MARCA, `${MARCA.toLowerCase()}@prueba.test`]);
  await limpiar();
}, 60000);

afterEach(async () => { vi.unstubAllEnvs(); await limpiar(); });

afterAll(async () => {
  await q('DELETE FROM user_activity_log WHERE user_id = $1', [SUPER.id]);
  await q('DELETE FROM users WHERE id = $1', [SUPER.id]);
  ponerModulos([]);
  await pool.end();
}, 60000);

describe('los dos interruptores', () => {
  it('apagados de serie, y salen en la pantalla en su grupo', async () => {
    for (const clave of CLAVES) vi.stubEnv(clave, '');
    const { data } = (await listar()).body;
    for (const clave of CLAVES) {
      expect(data.modulos.find((m) => m.clave === clave)).toMatchObject({ encendido: false, origen: 'serie', grupo: 'cobros', solo_apagar: false });
    }
    expect(data.grupos.cobros).toBe('PayPal y banco');
  });

  it('el .env los enciende si en la pantalla no hay nada, y la pantalla manda', async () => {
    vi.stubEnv('PAYPAL_COBROS_ACTIVO', '1');
    expect(paypalActivo()).toBe(true);
    expect((await poner('PAYPAL_COBROS_ACTIVO', false)).status).toBe(200);
    expect(paypalActivo()).toBe(false);
    expect((await poner('PAYPAL_COBROS_ACTIVO', null)).status).toBe(200);
    expect(paypalActivo()).toBe(true);
    expect(santanderActivo()).toBe(false);
  });
});

describe('sin reiniciar', () => {
  it.each([
    ['PAYPAL_COBROS_ACTIVO', '/paypal', { paypal: true, santander: false }],
    ['SANTANDER_EXTRACTOS_ACTIVO', '/banco/movimientos', { paypal: false, santander: true }],
  ])('%s: su ruta contesta en cuanto se enciende, sin abrir la otra', async (clave, ruta, estado) => {
    for (const c of CLAVES) vi.stubEnv(c, '');
    expect((await pedir(ruta)).status).toBe(404);
    await poner(clave, true);
    expect((await pedir(ruta)).status).toBe(200);
    expect((await pedir('/estado')).body.data).toEqual(estado);
    await poner(clave, false);
    expect((await pedir(ruta)).status).toBe(404);
  });

  it('la tarea de PayPal queda programada apagada, y la pantalla dice de qué módulo depende', async () => {
    vi.stubEnv('PAYPAL_COBROS_ACTIVO', '');
    startPaypalCobrosSyncScheduler();
    try {
      const deLaLista = async () => (await listar()).body.data.tareas.find((t) => t.nombre === 'paypal');
      expect((await deLaLista()).modulo).toEqual({ clave: 'PAYPAL_COBROS_ACTIVO', encendido: false });
      await latido._internos.tareas.get('paypal').envuelto();
      expect(latido._internos.tareas.get('paypal').vueltas).toBe(0);

      await poner('PAYPAL_COBROS_ACTIVO', true);
      expect((await deLaLista()).modulo).toEqual({ clave: 'PAYPAL_COBROS_ACTIVO', encendido: true });
    } finally {
      latido.pararTarea('paypal');
      latido._internos.tareas.delete('paypal');
    }
  });
});
