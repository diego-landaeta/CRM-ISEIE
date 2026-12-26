import {
  describe, it, expect, beforeAll, afterAll, afterEach, vi,
} from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/*
  CRM-ISEIE#868 (gemela de CRM#1244) · El ritmo de las llamadas del CRM a los Moodle, desde la pantalla
  (Integraciones › Moodle › «Ritmo de llamadas»), no solo con el `.env`.

    · Lo de la pantalla manda sobre el `.env`, que queda como valor de serie; null vuelve a él.
    · El freno usa el valor nuevo en la siguiente llamada, sin reiniciar.
    · Fuera de rango, decimal o desconocido: 400 y no se guarda nada (todo o nada).
    · Cada cambio queda en el Registro, con el antes y el después.
    · Sin `integrations.moodle_ritmo`: 403 al guardar (verlo, con `integrations.view`).
    · De solo lectura: llamadas en la última hora, la cola y los `dbconnectionfailed`.

  Contra la base LOCAL desechable y un Moodle de mentira (`fetchImpl`, sin red).

    npx vitest run tests/ritmoMoodlePantalla868.test.js
*/

const { query } = await import('../src/shared/config/db.js');
const ritmo = await import('../src/shared/services/moodle.ritmo.js');
const limitador = await import('../src/shared/services/moodle.limitador.js');
const { llamar } = await import('../src/shared/services/moodle.client.js');
const { desfaseDe } = await import('../src/jobs/latido.js');
const { ritmoDeMoodleEnCristiano } = await import('../src/modules/registro/registro.model.js');
const contarIntegracion = (_action, details) => ritmoDeMoodleEnCristiano(details);
const { default: rutas } = await import('../src/modules/integrations/integrations.routes.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const VARIABLES = ritmo.CLAVES;
const envAntes = Object.fromEntries(VARIABLES.map((k) => [k, process.env[k]]));
function restaurarEnv() {
  for (const [k, v] of Object.entries(envAntes)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}
afterEach(() => {
  restaurarEnv();
  vi.useRealTimers();
});

// ─── 1. Las reglas, sin base ────────────────────────────────────────────────────
describe('#868 · de dónde sale cada valor', () => {
  afterEach(() => ritmo.ponerAjustesDePantallaParaPruebas({}));

  it('la pantalla manda sobre el .env; sin pantalla, el .env; sin los dos, el de siempre', () => {
    const env = { MOODLE_LLAMADAS_POR_SEGUNDO: '7' };
    expect(ritmo.valorDe('MOODLE_LLAMADAS_POR_SEGUNDO', {})).toBe(4);
    expect(ritmo.valorDe('MOODLE_LLAMADAS_POR_SEGUNDO', env)).toBe(7);
    expect(ritmo.origenDe('MOODLE_LLAMADAS_POR_SEGUNDO', env)).toBe('servidor');
    ritmo.ponerAjustesDePantallaParaPruebas({ MOODLE_LLAMADAS_POR_SEGUNDO: '2' });
    expect(ritmo.valorDe('MOODLE_LLAMADAS_POR_SEGUNDO', env)).toBe(2);
    expect(ritmo.origenDe('MOODLE_LLAMADAS_POR_SEGUNDO', env)).toBe('pantalla');
    // Un 0 en la pantalla también manda: apaga el freno aunque el .env diga 7.
    ritmo.ponerAjustesDePantallaParaPruebas({ MOODLE_LLAMADAS_POR_SEGUNDO: '0' });
    expect(ritmo.valorDe('MOODLE_LLAMADAS_POR_SEGUNDO', env)).toBe(0);
    // Lo que no se entiende en el .env no cuenta: el de siempre.
    expect(ritmo.valorDe('MOODLE_LLAMADAS_A_LA_VEZ', { MOODLE_LLAMADAS_A_LA_VEZ: 'muchas' })).toBe(2);
  });

  it('el freno, las repeticiones y el desfase leen la pantalla en cada llamada', () => {
    process.env.MOODLE_LLAMADAS_POR_SEGUNDO = '0';
    process.env.MOODLE_LLAMADAS_A_LA_VEZ = '0';
    expect(limitador.configDelLimitador()).toMatchObject({ porSegundo: 0, aLaVez: 0 });
    ritmo.ponerAjustesDePantallaParaPruebas({
      MOODLE_LLAMADAS_POR_SEGUNDO: '3', MOODLE_LLAMADAS_A_LA_VEZ: '1', MOODLE_ESPERA_TURNO_MS: '5000',
    });
    expect(limitador.configDelLimitador()).toEqual({ porSegundo: 3, aLaVez: 1, esperaMs: 5000, esperaFondoMs: 300_000 });
    // El desfase: una tarea de una hora sale con su desfase; con 0 en la pantalla, sin él.
    process.env.TAREAS_DESFASE_MAX_MS = '600000';
    const conDesfase = desfaseDe('consultas_campus', 3_600_000);
    ritmo.ponerAjustesDePantallaParaPruebas({ TAREAS_DESFASE_MAX_MS: '0' });
    expect(desfaseDe('consultas_campus', 3_600_000)).toBe(0);
    expect(conDesfase).toBeGreaterThanOrEqual(0);
  });

  it('avisa a quien escucha cuando cambia lo de la pantalla (latido reprograma el desfase)', () => {
    const oyente = vi.fn();
    const quitar = ritmo.alCambiarRitmo(oyente);
    ritmo.ponerAjustesDePantallaParaPruebas({ TAREAS_DESFASE_MAX_MS: '60000' });
    ritmo.ponerAjustesDePantallaParaPruebas({ TAREAS_DESFASE_MAX_MS: '60000' }); // lo mismo: no avisa
    expect(oyente).toHaveBeenCalledTimes(1);
    quitar();
  });

  it('valida en las unidades de la pantalla y guarda en las del .env', () => {
    expect(ritmo.validar('MOODLE_ESPERA_TURNO_MS', 45)).toBe('45000');
    expect(ritmo.validar('MOODLE_LLAMADAS_POR_SEGUNDO', 0)).toBe('0');
    expect(ritmo.validar('MOODLE_LLAMADAS_POR_SEGUNDO', null)).toBe(null);
    for (const [clave, valor] of [
      ['MOODLE_LLAMADAS_POR_SEGUNDO', 21], ['MOODLE_LLAMADAS_POR_SEGUNDO', -1], ['MOODLE_LLAMADAS_A_LA_VEZ', 1.5],
      ['MOODLE_REINTENTOS_BD', 6], ['MOODLE_REINTENTO_MS', 50], ['MOODLE_ESPERA_TURNO_MS', '30'], ['NODE_ENV', 1],
    ]) {
      expect(() => ritmo.validar(clave, valor), `${clave}=${valor}`).toThrow(expect.objectContaining({ statusCode: 400 }));
    }
  });

  it('el Registro lo cuenta en castellano, con el antes y el después', () => {
    expect(contarIntegracion('integracion.moodle.ritmo', {
      servicio: 'moodle',
      cambios: [
        { clave: 'MOODLE_LLAMADAS_POR_SEGUNDO', nombre: 'llamadas por segundo', antes: { texto: '4 por segundo', origen: 'servidor' }, despues: { texto: '2 por segundo', origen: 'pantalla' } },
        { clave: 'MOODLE_ESPERA_TURNO_MS', nombre: 'espera de una persona', antes: { texto: '45 s', origen: 'pantalla' }, despues: { texto: '30 s', origen: 'defecto' } },
      ],
    })).toBe('Cambió el ritmo de llamadas a los Moodle: llamadas por segundo 4 por segundo → 2 por segundo, '
      + 'espera de una persona 45 s → 30 s (de serie)');
  });
});

// ─── 2. El freno usa el valor nuevo sin reiniciar ───────────────────────────────
describe('#868 · el freno cambia de ritmo en caliente', () => {
  afterEach(() => ritmo.ponerAjustesDePantallaParaPruebas({}));

  it('a 1 por segundo salen de una en una; con 0 en la pantalla, las que esperan salen ya', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
    ritmo.ponerAjustesDePantallaParaPruebas({ MOODLE_LLAMADAS_POR_SEGUNDO: '1', MOODLE_LLAMADAS_A_LA_VEZ: '0', MOODLE_ESPERA_TURNO_MS: '0' });
    const salidas = [];
    const llamadas = [1, 2, 3, 4].map((n) => limitador.conTurno(async () => { salidas.push(n); }));
    await vi.advanceTimersByTimeAsync(0);
    expect(salidas).toEqual([1]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(salidas).toEqual([1, 2]);
    // Se cambia en la pantalla: sin freno. La que ya tenía cita sale a su hora; las demás,
    // al repartir de nuevo, sin esperar un segundo cada una.
    ritmo.ponerAjustesDePantallaParaPruebas({ MOODLE_LLAMADAS_POR_SEGUNDO: '0', MOODLE_LLAMADAS_A_LA_VEZ: '0' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(salidas).toEqual([1, 2, 3, 4]);
    await Promise.all(llamadas);
  });

  it('las llamadas de la última hora y los «Database connection failed» se cuentan', async () => {
    ritmo.ponerAjustesDePantallaParaPruebas({ MOODLE_REINTENTOS_BD: '0', MOODLE_LLAMADAS_POR_SEGUNDO: '0', MOODLE_LLAMADAS_A_LA_VEZ: '0' });
    const antes = limitador.estadoDelLimitador();
    const lleno = async () => ({ ok: true, status: 200, json: async () => ({ exception: 'dml_connection_exception', errorcode: 'dbconnectionfailed', message: 'Database connection failed' }) });
    const bien = async () => ({ ok: true, status: 200, json: async () => ({ sitename: 'Campus Demo' }) });
    await expect(llamar({ url: 'https://campus-demo.test', token: 't' }, 'core_webservice_get_site_info', {}, { fetchImpl: lleno }))
      .rejects.toMatchObject({ codigo: 'BD_CAMPUS' });
    await llamar({ url: 'https://campus-demo.test', token: 't' }, 'core_webservice_get_site_info', {}, { fetchImpl: bien });
    const despues = limitador.estadoDelLimitador();
    expect(despues.llamadasUltimaHora - antes.llamadasUltimaHora).toBe(2);
    expect(despues.dbconnectionfailedUltimaHora - antes.dbconnectionfailedUltimaHora).toBe(1);
    expect(despues.ultimoDbconnectionfailed).toMatchObject({ campus: 'campus-demo.test' });
    expect(despues.enCola).toEqual({ personas: 0, tareas: 0 });
    // Ni rastro del token.
    expect(JSON.stringify(despues)).not.toContain('wstoken');
  });
});

// ─── 3. La pantalla, contra la base ─────────────────────────────────────────────
const MARCA = `t868${Date.now().toString(36)}`;
const ids = { users: [] };
const tokens = {};

async function crearPersona(role) {
  const { rows: [u] } = await query(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', $3, true) RETURNING id`,
    [`${role} ${MARCA}`, `${role}@${MARCA}.test`, role]);
  ids.users.push(Number(u.id));
  tokens[role] = `Bearer ${jwt.sign({ userId: Number(u.id), role, roles_extra: [] }, process.env.JWT_SECRET)}`;
  return Number(u.id);
}

const app = express();
app.use(express.json());
app.use('/api/integrations', rutas);
app.use(errorHandler);
const ver = (quien = 'superadmin') => supertest(app).get('/api/integrations/moodle/ritmo').set('Authorization', tokens[quien]);
const guardar = (cambios, quien = 'superadmin') => supertest(app).put('/api/integrations/moodle/ritmo')
  .set('Authorization', tokens[quien]).send({ cambios });
const ajuste = (body, clave) => body.data.grupos.flatMap((g) => g.ajustes).find((a) => a.clave === clave);
const filas = async () => (await query('SELECT clave, valor FROM moodle_ajustes ORDER BY clave')).rows;

beforeAll(async () => {
  await query('DELETE FROM moodle_ajustes');
  await ritmo.refrescar();
  await crearPersona('superadmin');
  await crearPersona('admin');
  await crearPersona('soporte');
}, 60_000);

afterAll(async () => {
  for (const [sql, p] of [
    ['DELETE FROM moodle_ajustes', []],
    [`DELETE FROM user_activity_log WHERE action = 'integracion.moodle.ritmo' AND user_id = ANY($1::int[])`, [ids.users]],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]],
  ]) {
    try { await query(sql, p); } catch { /* sigue limpiando */ }
  }
  await ritmo.refrescar();
}, 60_000);

describe('#868 · Integraciones › Moodle › «Ritmo de llamadas»', () => {
  afterEach(async () => {
    await query('DELETE FROM moodle_ajustes');
    await ritmo.refrescar();
  });

  it('enseña cada valor, de dónde sale, el de serie y lo que está pasando', async () => {
    process.env.MOODLE_LLAMADAS_POR_SEGUNDO = '7';
    delete process.env.MOODLE_LLAMADAS_A_LA_VEZ;
    const r = await ver('soporte');
    expect(r.status).toBe(200);
    expect(r.body.data.grupos.map((g) => g.clave)).toEqual(['ritmo', 'esperas', 'reintentos', 'tareas']);
    expect(ajuste(r.body, 'MOODLE_LLAMADAS_POR_SEGUNDO')).toMatchObject({ valor: 7, origen: 'servidor', servidor: 7, defecto: 4, min: 1, max: 20 });
    expect(ajuste(r.body, 'MOODLE_LLAMADAS_A_LA_VEZ')).toMatchObject({ valor: 2, origen: 'defecto', servidor: null });
    // Las esperas, en segundos.
    expect(ajuste(r.body, 'MOODLE_ESPERA_TURNO_FONDO_MS')).toMatchObject({ unidad: 's', defecto: 300 });
    expect(ajuste(r.body, 'MOODLE_LLAMADAS_POR_SEGUNDO').ayuda).toMatch(/hosting/);
    expect(r.body.data.estado).toMatchObject({ enCola: { personas: 0, tareas: 0 } });
    expect(typeof r.body.data.estado.llamadasUltimaHora).toBe('number');
    expect(typeof r.body.data.estado.dbconnectionfailedUltimaHora).toBe('number');
  });

  it('lo guardado manda sobre el .env y el freno lo usa en la siguiente llamada, sin reiniciar', async () => {
    process.env.MOODLE_LLAMADAS_POR_SEGUNDO = '7';
    const r = await guardar({ MOODLE_LLAMADAS_POR_SEGUNDO: 2, MOODLE_ESPERA_TURNO_MS: 45 }, 'admin');
    expect(r.status).toBe(200);
    expect(ajuste(r.body, 'MOODLE_LLAMADAS_POR_SEGUNDO')).toMatchObject({ valor: 2, origen: 'pantalla', servidor: 7 });
    expect(ajuste(r.body, 'MOODLE_LLAMADAS_POR_SEGUNDO').cambiadoPor).toMatch(/admin/);
    expect(await filas()).toEqual([
      { clave: 'MOODLE_ESPERA_TURNO_MS', valor: '45000' },
      { clave: 'MOODLE_LLAMADAS_POR_SEGUNDO', valor: '2' },
    ]);
    expect(limitador.configDelLimitador()).toMatchObject({ porSegundo: 2, esperaMs: 45_000 });
  });

  it('null vuelve al valor de serie: el .env, o el de siempre', async () => {
    process.env.MOODLE_LLAMADAS_POR_SEGUNDO = '7';
    delete process.env.MOODLE_LLAMADAS_A_LA_VEZ;
    await guardar({ MOODLE_LLAMADAS_POR_SEGUNDO: 2, MOODLE_LLAMADAS_A_LA_VEZ: 1 });
    const r = await guardar({ MOODLE_LLAMADAS_POR_SEGUNDO: null, MOODLE_LLAMADAS_A_LA_VEZ: null });
    expect(r.status).toBe(200);
    expect(ajuste(r.body, 'MOODLE_LLAMADAS_POR_SEGUNDO')).toMatchObject({ valor: 7, origen: 'servidor' });
    expect(ajuste(r.body, 'MOODLE_LLAMADAS_A_LA_VEZ')).toMatchObject({ valor: 2, origen: 'defecto' });
    expect(await filas()).toEqual([]);
    expect(limitador.configDelLimitador()).toMatchObject({ porSegundo: 7 });
  });

  it('fuera de rango, decimal, en texto o desconocido: 400 y no se guarda nada', async () => {
    for (const cambios of [
      { MOODLE_LLAMADAS_POR_SEGUNDO: 50 },
      { MOODLE_LLAMADAS_A_LA_VEZ: -1 },
      { MOODLE_REINTENTO_MS: 2.5 },
      { MOODLE_ESPERA_TURNO_MS: '30' },
      { JWT_SECRET: 1 },
      // Uno bueno y uno malo: ni el bueno (todo o nada).
      { MOODLE_LLAMADAS_POR_SEGUNDO: 2, MOODLE_REINTENTOS_BD: 9 },
    ]) {
      const r = await guardar(cambios);
      expect(r.status, JSON.stringify(cambios)).toBe(400);
      expect(r.body.success).toBe(false);
    }
    expect((await guardar({})).status).toBe(400);
    expect((await supertest(app).put('/api/integrations/moodle/ritmo').set('Authorization', tokens.superadmin).send({ MOODLE_LLAMADAS_POR_SEGUNDO: 2 })).status).toBe(400);
    expect(await filas()).toEqual([]);
  });

  it('cada cambio queda en el Registro, con el antes y el después', async () => {
    delete process.env.MOODLE_LLAMADAS_POR_SEGUNDO;
    const cuantas = async () => (await query(
      `SELECT COUNT(*)::int AS n FROM user_activity_log WHERE action = 'integracion.moodle.ritmo' AND user_id = $1`, [ids.users[1]])).rows[0].n;
    const antes = await cuantas();
    await guardar({ MOODLE_LLAMADAS_POR_SEGUNDO: 2 }, 'admin');
    expect(await cuantas()).toBe(antes + 1);
    const { rows } = await query(
      `SELECT user_id, details FROM user_activity_log
        WHERE action = 'integracion.moodle.ritmo' AND user_id = $1 ORDER BY id DESC LIMIT 1`, [ids.users[1]]);
    expect(rows).toHaveLength(1);
    expect(rows[0].details).toMatchObject({
      servicio: 'moodle',
      cambios: [{
        clave: 'MOODLE_LLAMADAS_POR_SEGUNDO',
        nombre: 'llamadas por segundo',
        antes: { valor: 4, origen: 'defecto', texto: '4 por segundo' },
        despues: { valor: 2, origen: 'pantalla', texto: '2 por segundo' },
      }],
    });
    expect(contarIntegracion('integracion.moodle.ritmo', rows[0].details))
      .toBe('Cambió el ritmo de llamadas a los Moodle: llamadas por segundo 4 por segundo → 2 por segundo');
    // Guardar lo mismo otra vez no es un cambio: no se anota.
    await guardar({ MOODLE_LLAMADAS_POR_SEGUNDO: 2 }, 'admin');
    expect(await cuantas()).toBe(antes + 1);
  });

  it('sin «Cambiar el ritmo de llamadas a los campus»: lo ve, pero guardar da 403', async () => {
    expect((await ver('soporte')).status).toBe(200);
    const r = await guardar({ MOODLE_LLAMADAS_POR_SEGUNDO: 1 }, 'soporte');
    expect(r.status).toBe(403);
    expect(await filas()).toEqual([]);
    // Y sin sesión, nada.
    expect((await supertest(app).get('/api/integrations/moodle/ritmo')).status).toBe(401);
  });
});
