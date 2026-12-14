import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * #1276 (primera parte) · Las tareas programadas desde la pantalla:
 * Configuración › Módulos y tareas programadas.
 *
 * La pantalla manda y el `.env` queda de reserva: si hay valor en el CRM, ese;
 * si no, el del servidor (*_DISABLED, *_TICK_MS, *_HORA); y si tampoco, el de
 * siempre. Se prueban las tres situaciones para el encendido, el ritmo y la
 * hora, que valen sin reiniciar; quién puede verlo y cambiarlo; y el Registro.
 *
 * Contra la base LOCAL (tests/setup.js), con la migración 367 (la 347 en el 360).
 *
 *   npx vitest run tests/tareasProgramadas1276.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: modulo } = await import('../src/modules/tareas-programadas/index.js');
const latido = await import('../src/jobs/latido.js');
const ajustes = await import('../src/jobs/tareas.ajustes.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `TP${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = [];
let SUPER; let ADMIN;
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const listar = (u) => request.get('/api/tareas-programadas').set(como(u));
const cambiar = (u, nombre, cambios) => request.patch(`/api/tareas-programadas/${nombre}`).set(como(u)).send(cambios);

// Una tarea de prueba, como las de verdad: con su *_DISABLED, su *_TICK_MS y una hora.
const NOMBRE = 'prueba_1276';
const vueltas = { n: 0 };
let reloj;
let desfaseAntes;
const fila = (body) => body.data.tareas.find((t) => t.nombre === NOMBRE);

beforeAll(async () => {
  const persona = async (n, role) => {
    const [u] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
      [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, role]);
    ids.push(u.id);
    return u;
  };
  SUPER = await persona('super', 'superadmin');
  ADMIN = await persona('admin', 'admin');
  await q(`DELETE FROM tareas_ajustes WHERE nombre = $1`, [NOMBRE]);
  // Sin el desfase propio de cada tarea (hasta 10 min): las vueltas, a su hora exacta.
  desfaseAntes = process.env.TAREAS_DESFASE_MAX_MS;
  process.env.TAREAS_DESFASE_MAX_MS = '0';
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  reloj = latido.vigilar(NOMBRE, 'Tarea de prueba #1276', async () => { vueltas.n += 1; }, 15 * 60_000, {
    apagadaCon: 'PRUEBA1276_DISABLED', cadaCon: 'PRUEBA1276_TICK_MS',
    horas: [{ con: 'PRUEBA1276_HORA', defecto: 8, etiqueta: 'Hora del aviso' }],
  });
}, 60000);

afterEach(async () => {
  vi.unstubAllEnvs();
  await q(`DELETE FROM tareas_ajustes WHERE nombre = $1`, [NOMBRE]);
  await ajustes.refrescar();
});

afterAll(async () => {
  reloj?.parar();
  latido._internos.tareas.delete(NOMBRE);
  vi.useRealTimers();
  if (desfaseAntes === undefined) delete process.env.TAREAS_DESFASE_MAX_MS; else process.env.TAREAS_DESFASE_MAX_MS = desfaseAntes;
  await q(`DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])`, [ids]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids]);
  await pool.end();
}, 60000);

/** Hace pasar el reloj y espera a que la vuelta (que es async) termine. */
async function pasar(ms) {
  await vi.advanceTimersByTimeAsync(ms);
}

describe('encendida o apagada: pantalla, servidor o de serie', () => {
  it('sin nada: encendida, de serie, y da sus vueltas', async () => {
    const r = await listar(SUPER);
    expect(r.status).toBe(200);
    expect(fila(r.body).apagada).toMatchObject({ valor: false, origen: 'defecto', variable: 'PRUEBA1276_DISABLED' });
    const antes = vueltas.n;
    await pasar(15 * 60_000);
    expect(vueltas.n).toBe(antes + 1);
  });

  it('con *_DISABLED=1 en el servidor: apagada, «fijado en el servidor», y no da vueltas', async () => {
    vi.stubEnv('PRUEBA1276_DISABLED', '1');
    const r = await listar(SUPER);
    expect(fila(r.body).apagada).toMatchObject({ valor: true, origen: 'servidor' });
    const antes = vueltas.n;
    await pasar(15 * 60_000);
    expect(vueltas.n).toBe(antes);
    expect(latido.tareasProgramadas().find((t) => t.nombre === NOMBRE).estado).toBe('apagada');
  });

  it('en la pantalla: manda sobre el servidor, al momento y sin reiniciar', async () => {
    vi.stubEnv('PRUEBA1276_DISABLED', '1');
    const r = await cambiar(SUPER, NOMBRE, { apagada: false });
    expect(r.status).toBe(200);
    expect(r.body.data.tarea.apagada).toMatchObject({ valor: false, origen: 'pantalla' });
    const antes = vueltas.n;
    await pasar(15 * 60_000);
    expect(vueltas.n).toBe(antes + 1);
    // Y apagarla desde la pantalla también vale sin reiniciar.
    await cambiar(SUPER, NOMBRE, { apagada: true });
    await pasar(15 * 60_000);
    expect(vueltas.n).toBe(antes + 1);
  });

  it('«devolver al servidor» (null): vuelve a mandar el .env', async () => {
    vi.stubEnv('PRUEBA1276_DISABLED', '1');
    await cambiar(SUPER, NOMBRE, { apagada: false });
    const r = await cambiar(SUPER, NOMBRE, { apagada: null });
    expect(r.body.data.tarea.apagada).toMatchObject({ valor: true, origen: 'servidor' });
    expect(await q('SELECT 1 FROM tareas_ajustes WHERE nombre = $1', [NOMBRE])).toEqual([]);
  });
});

describe('cada cuánto: pantalla, servidor o de serie', () => {
  it('de serie, o el del servidor, dice de dónde sale', async () => {
    let r = await listar(SUPER);
    expect(fila(r.body).cada).toMatchObject({ minutos: 15, origen: 'defecto', variable: 'PRUEBA1276_TICK_MS' });
    vi.stubEnv('PRUEBA1276_TICK_MS', String(15 * 60_000));
    r = await listar(SUPER);
    expect(fila(r.body).cada).toMatchObject({ minutos: 15, origen: 'servidor' });
  });

  it('en la pantalla: se reprograma al momento', async () => {
    const r = await cambiar(SUPER, NOMBRE, { cada_minutos: 2 });
    expect(r.body.data.tarea.cada).toMatchObject({ minutos: 2, origen: 'pantalla' });
    const antes = vueltas.n;
    await pasar(6 * 60_000 + 1000);
    expect(vueltas.n).toBe(antes + 3);
    await cambiar(SUPER, NOMBRE, { cada_minutos: null });
    expect(latido._internos.tareas.get(NOMBRE).cadaMs).toBe(15 * 60_000);
  });

  // La «próxima vuelta» de la tarjeta de GA4 y Search Console (CRM#1210) sale de
  // aquí. Con un reloj aparte (cada TICK_MS desde el arranque) mentía en cuanto
  // se cambiaba el ritmo en esta pantalla, que reprograma la tarea al momento.
  it('la próxima vuelta sigue al ritmo de la pantalla, y apagada no hay', async () => {
    await cambiar(SUPER, NOMBRE, { cada_minutos: 2 });
    const t = latido._internos.tareas.get(NOMBRE);
    const desde = t.programadaEn;
    expect(latido.proximaVueltaDe(NOMBRE, desde + 1000).getTime()).toBe(desde + 2 * 60_000);
    expect(latido.proximaVueltaDe(NOMBRE, desde + 2 * 60_000 + 1).getTime()).toBe(desde + 4 * 60_000);

    await cambiar(SUPER, NOMBRE, { cada_minutos: null });
    const otra = latido._internos.tareas.get(NOMBRE).programadaEn;
    expect(latido.proximaVueltaDe(NOMBRE, otra + 1000).getTime()).toBe(otra + 15 * 60_000);

    await cambiar(SUPER, NOMBRE, { apagada: true });
    expect(latido.proximaVueltaDe(NOMBRE)).toBeNull();
    expect(latido.proximaVueltaDe('no_existe')).toBeNull();
  });

  it('con su módulo apagado no hay próxima vuelta (no la va a dar)', () => {
    const modulo = { clave: 'PRUEBA1276_MODULO', encendido: vi.fn(() => false) };
    const timer = latido.vigilar('prueba_1276_modulo', 'Tarea de prueba con módulo', async () => {}, 60 * 60_000, { modulo });
    try {
      expect(latido.proximaVueltaDe('prueba_1276_modulo')).toBeNull();
      modulo.encendido.mockReturnValue(true);
      expect(latido.proximaVueltaDe('prueba_1276_modulo')).toBeInstanceOf(Date);
    } finally {
      timer.parar();
      latido._internos.tareas.delete('prueba_1276_modulo');
    }
  });
});

describe('la hora: pantalla, servidor o de serie', () => {
  it('las tres situaciones, y horaDe() la lee en cada vuelta', async () => {
    expect(latido.horaDe(NOMBRE, 'PRUEBA1276_HORA', 8)).toBe(8);
    vi.stubEnv('PRUEBA1276_HORA', '6');
    expect(latido.horaDe(NOMBRE, 'PRUEBA1276_HORA', 8)).toBe(6);
    const r = await cambiar(SUPER, NOMBRE, { horas: { PRUEBA1276_HORA: 21 } });
    expect(r.body.data.tarea.horas).toEqual([
      expect.objectContaining({ variable: 'PRUEBA1276_HORA', valor: 21, origen: 'pantalla', defecto: 8 }),
    ]);
    expect(latido.horaDe(NOMBRE, 'PRUEBA1276_HORA', 8)).toBe(21);
    await cambiar(SUPER, NOMBRE, { horas: { PRUEBA1276_HORA: null } });
    expect(latido.horaDe(NOMBRE, 'PRUEBA1276_HORA', 8)).toBe(6);
  });
});

describe('lo que no vale', () => {
  it.each([
    [{ cada_minutos: 0 }, /un minuto como poco/],
    [{ cada_minutos: 20000 }, /una semana como mucho/],
    [{ horas: { PRUEBA1276_HORA: 24 } }, /de 0 a 23/],
    [{ horas: { OTRA_HORA: 5 } }, /no tiene la hora OTRA_HORA/],
    [{}, /nada que cambiar/],
  ])('%j → 400 en castellano', async (cambios, mensaje) => {
    const r = await cambiar(SUPER, NOMBRE, cambios);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(mensaje);
  });

  it('una tarea que no está programada: 404', async () => {
    expect((await cambiar(SUPER, 'no_existe', { apagada: true })).status).toBe(404);
  });
});

describe('quién puede', () => {
  it('un admin no la ve ni la cambia: 403', async () => {
    expect((await listar(ADMIN)).status).toBe(403);
    expect((await cambiar(ADMIN, NOMBRE, { apagada: true })).status).toBe(403);
    expect(await q('SELECT 1 FROM tareas_ajustes WHERE nombre = $1', [NOMBRE])).toEqual([]);
  });
});

describe('el Registro', () => {
  it('qué tarea, qué cambió y quién; nada si no cambia nada', async () => {
    const [{ desde }] = await q('SELECT clock_timestamp() AS desde');
    await cambiar(SUPER, NOMBRE, { apagada: true });
    await cambiar(SUPER, NOMBRE, { apagada: true }); // igual: no se anota
    const filas = await q(`SELECT details FROM user_activity_log WHERE user_id = $1 AND action = 'tareas.ajuste' AND created_at >= $2`, [SUPER.id, desde]);
    expect(filas).toHaveLength(1);
    expect(filas[0].details).toMatchObject({ tarea: NOMBRE, titulo: 'Tarea de prueba #1276', cambios: { apagada: true } });
  });

  it('la última vuelta sale de registro_tareas, con cómo le fue', async () => {
    await q(`INSERT INTO registro_tareas (nombre, titulo, empezo, termino, duracion_ms, ok, mensaje)
             VALUES ($1, 'x', NOW(), NOW(), 12, false, 'Moodle no contesta')`, [NOMBRE]);
    const r = await listar(SUPER);
    expect(fila(r.body).ultima).toMatchObject({ ok: false, mensaje: 'Moodle no contesta', duracionMs: 12 });
    await q('DELETE FROM registro_tareas WHERE nombre = $1', [NOMBRE]);
  });
});

// ─── Revisión de Diego en la #1288 (01/12) ───────────────────────────────
describe('revisión de Diego (#1288)', () => {
  it('una tarea con hora fija: cada 60 minutos como mucho (con 90 se saltaría su hora)', async () => {
    const r = await cambiar(SUPER, NOMBRE, { cada_minutos: 90 });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/hora fija: cada 60 minutos como mucho/);
    expect((await cambiar(SUPER, NOMBRE, { cada_minutos: 60 })).status).toBe(200);
    expect(fila((await listar(SUPER)).body).cada).toMatchObject({ minutos: 60, maxMinutos: 60 });
  });

  it('uno guardado antes del tope (en la base) tampoco pasa de 60', async () => {
    await q(`INSERT INTO tareas_ajustes (nombre, cada_minutos) VALUES ($1, 120)`, [NOMBRE]);
    await ajustes.refrescar();
    expect(latido.cadaEfectivo(latido._internos.tareas.get(NOMBRE)).ms).toBe(60 * 60_000);
  });

  it('una tarea sin hora sigue pudiendo ir cada 90 minutos (hasta una semana)', async () => {
    const h = latido.vigilar('prueba_1288_sin_hora', 'Sin hora #1288', async () => {}, 15 * 60_000);
    try {
      const r = await cambiar(SUPER, 'prueba_1288_sin_hora', { cada_minutos: 90 });
      expect(r.status).toBe(200);
      expect(r.body.data.tarea.cada).toMatchObject({ minutos: 90, maxMinutos: 10080 });
    } finally {
      await q(`DELETE FROM tareas_ajustes WHERE nombre = 'prueba_1288_sin_hora'`);
      h.parar();
    }
  });

  it('del .env solo apaga «1», como antes de la #1276: desplegar no cambia nada', async () => {
    const t = latido._internos.tareas.get(NOMBRE);
    for (const v of ['true', 'sí', 'yes', 'on', '0']) {
      expect(latido.apagadaEfectiva(t, { PRUEBA1276_DISABLED: v }).valor, v).toBe(false);
    }
    expect(latido.apagadaEfectiva(t, { PRUEBA1276_DISABLED: '1' })).toEqual({ valor: true, origen: 'servidor' });
    expect(latido.apagadaEfectiva(t, { PRUEBA1276_DISABLED: ' 1 ' }).valor).toBe(true);
  });

  it('el asa de vigilar() para la tarea aunque se haya reprogramado después', async () => {
    let n = 0;
    const h = latido.vigilar('prueba_1288_asa', 'Asa #1288', async () => { n += 1; }, 15 * 60_000);
    try {
      await cambiar(SUPER, 'prueba_1288_asa', { cada_minutos: 2 }); // reprograma: otro timer
      expect(h.parar()).toBe(true);
      await pasar(10 * 60_000);
      expect(n).toBe(0);
      expect(latido._internos.tareas.has('prueba_1288_asa')).toBe(false);
    } finally {
      await q(`DELETE FROM tareas_ajustes WHERE nombre = 'prueba_1288_asa'`);
      await ajustes.refrescar();
    }
  });
});

describe('la lectura de consultas sigue al repaso del plugin (#1288)', () => {
  it('apagado o con otro ritmo en la pantalla: campusConPluginAlDia y su margen lo ven', async () => {
    const plugin = await import('../src/modules/consultas/consultas.plugin.js');
    const env = { PLUGIN_MOODLE_EN_PRODUCCION: '1', NODE_ENV: 'test' };
    expect(plugin.minutosPluginAlDia(env)).toBe(35); // 2 × 15 + 5, de serie
    await q(`INSERT INTO tareas_ajustes (nombre, cada_minutos) VALUES ('moodle_sincronizacion', 30)
             ON CONFLICT (nombre) DO UPDATE SET cada_minutos = 30, apagada = NULL`);
    await ajustes.refrescar();
    try {
      expect(plugin.minutosPluginAlDia(env)).toBe(65); // 2 × 30 + 5: el de la pantalla
      await q(`UPDATE tareas_ajustes SET apagada = TRUE WHERE nombre = 'moodle_sincronizacion'`);
      await ajustes.refrescar();
      // Apagado en la pantalla: ningún campus se salta la lectura de 5 minutos.
      expect((await plugin.campusConPluginAlDia(env)).size).toBe(0);
    } finally {
      await q(`DELETE FROM tareas_ajustes WHERE nombre = 'moodle_sincronizacion'`);
      await ajustes.refrescar();
    }
  });
});
