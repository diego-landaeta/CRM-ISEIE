import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import express, { Router } from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * #1276 (segunda parte) · Los módulos desde la pantalla: Configuración ›
 * Módulos y tareas programadas.
 *
 * La pantalla manda y el `.env` queda de respaldo. Las tres situaciones, para
 * los dos tipos de módulo:
 *   · lo que aún está en pruebas (`*_EN_PRODUCCION`): en la pantalla, el
 *     servidor (`=1`) o lo de siempre (encendido en pruebas, apagado en producción);
 *   · los interruptores (`*_ACTIVO`): en la pantalla, el servidor o su valor de serie.
 * Y que vale SIN REINICIAR: las rutas contestan 404 o no según el interruptor
 * de ese momento, y las tareas de un módulo apagado no dan la vuelta.
 *
 * Contra la base LOCAL (tests/setup.js), con la migración 368 (la 351 en el 360).
 *
 *   npx vitest run tests/modulosPantalla1276.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: modulo } = await import('../src/modules/tareas-programadas/index.js');
const { soloConModulo } = await import('../src/shared/middleware/soloConModulo.js');
const { tareasActivas, cobroAutomaticoActivo, deModulo } = await import('../src/shared/config/soloEnPruebas.js');
const { monitaskActivo } = await import('../src/modules/monitask/interruptor.js');
const { refrescarModulos, ponerModulos } = await import('../src/shared/config/modulosPantalla.js');
const { MODULOS } = await import('../src/modules/tareas-programadas/modulos.catalogo.js');
const latido = await import('../src/jobs/latido.js');

// Una ruta de un módulo «en pruebas», montada como en app.js: siempre, con su filtro.
const deTareas = Router();
deTareas.get('/hola', (_req, res) => res.json({ success: true, data: 'hola' }));

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use('/api/de-tareas', soloConModulo(tareasActivas), deTareas);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `MP${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = [];
let SUPER; let ADMIN;
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const listar = (u = SUPER) => request.get('/api/tareas-programadas').set(como(u));
const poner = (clave, encendido, u = SUPER) => request.patch(`/api/tareas-programadas/modulos/${clave}`).set(como(u)).send({ encendido });
const moduloEn = (body, clave) => body.data.modulos.find((m) => m.clave === clave);
const PROBADAS = ['TAREAS_EN_PRODUCCION', 'MONITASK_ACTIVO', 'TAREAS_RESUMEN_ACTIVO', 'LINKS_PAGO_EN_PRODUCCION', 'COBRO_AUTOMATICO_EN_PRODUCCION'];

/** Producción de verdad: sin /testeo. */
function enProduccion() {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('CRM_BASE_URL', 'https://360crm.tech/crm');
}

beforeAll(async () => {
  const persona = async (n, role) => {
    const [u] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
      [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, role]);
    ids.push(u.id);
    return u;
  };
  SUPER = await persona('super', 'superadmin');
  ADMIN = await persona('admin', 'admin');
  await q('DELETE FROM modulos_ajustes WHERE clave = ANY($1::text[])', [PROBADAS]);
  await refrescarModulos();
}, 60000);

afterEach(async () => {
  vi.unstubAllEnvs();
  await q('DELETE FROM modulos_ajustes WHERE clave = ANY($1::text[])', [PROBADAS]);
  await refrescarModulos();
});

afterAll(async () => {
  await q(`DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])`, [ids]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids]);
  ponerModulos([]);
  await pool.end();
}, 60000);

describe('lo que aún está en pruebas (*_EN_PRODUCCION): pantalla, servidor o lo de siempre', () => {
  it('sin nada, en producción: apagado hasta aprobarlo', async () => {
    enProduccion();
    vi.stubEnv('TAREAS_EN_PRODUCCION', '');
    const m = moduloEn((await listar()).body, 'TAREAS_EN_PRODUCCION');
    expect(m).toMatchObject({ encendido: false, origen: 'serie', tipo: 'pruebas', en_pantalla: null });
  });

  it('sin nada, en /testeo: encendido por ser un servidor de pruebas', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CRM_BASE_URL', 'https://360crm.tech/testeo/');
    vi.stubEnv('TAREAS_EN_PRODUCCION', '');
    expect(moduloEn((await listar()).body, 'TAREAS_EN_PRODUCCION')).toMatchObject({ encendido: true, origen: 'pruebas' });
  });

  it('solo en el .env (=1): encendido, «fijado en el servidor»', async () => {
    enProduccion();
    vi.stubEnv('TAREAS_EN_PRODUCCION', '1');
    expect(moduloEn((await listar()).body, 'TAREAS_EN_PRODUCCION')).toMatchObject({ encendido: true, origen: 'servidor' });
  });

  it('en la pantalla: manda sobre el servidor y sobre lo de siempre', async () => {
    enProduccion();
    vi.stubEnv('TAREAS_EN_PRODUCCION', '1');
    const r = await poner('TAREAS_EN_PRODUCCION', false);
    expect(r.status).toBe(200);
    expect(r.body.data.modulo).toMatchObject({ encendido: false, origen: 'pantalla', en_pantalla: false, cambiado_por: `${MARCA} super` });
    expect(tareasActivas()).toBe(false);
    // Y devolverlo al servidor (null): vuelve a mandar el .env.
    const d = await poner('TAREAS_EN_PRODUCCION', null);
    expect(d.body.data.modulo).toMatchObject({ encendido: true, origen: 'servidor', en_pantalla: null });
    expect(tareasActivas()).toBe(true);
  });

  it('lo que necesita otro módulo no se enciende solo: el cobro automático sin links de pago', async () => {
    enProduccion();
    vi.stubEnv('COBRO_AUTOMATICO_EN_PRODUCCION', '1');
    vi.stubEnv('LINKS_PAGO_EN_PRODUCCION', '');
    expect(cobroAutomaticoActivo()).toBe(false);
    let m = moduloEn((await listar()).body, 'COBRO_AUTOMATICO_EN_PRODUCCION');
    expect(m).toMatchObject({ encendido: false, origen: 'servidor', requiere: { clave: 'LINKS_PAGO_EN_PRODUCCION' } });
    vi.stubEnv('LINKS_PAGO_EN_PRODUCCION', '1');
    expect(cobroAutomaticoActivo()).toBe(true);
    m = moduloEn((await listar()).body, 'COBRO_AUTOMATICO_EN_PRODUCCION');
    expect(m.encendido).toBe(true);
  });

  // Revisión de Diego en la #1299: «a producción, solo lo que él revisó».
  it('en producción la pantalla APAGA, pero no enciende: 409 y no cambia nada', async () => {
    enProduccion();
    vi.stubEnv('COBRO_AUTOMATICO_EN_PRODUCCION', '');
    vi.stubEnv('LINKS_PAGO_EN_PRODUCCION', '1');
    expect(moduloEn((await listar()).body, 'COBRO_AUTOMATICO_EN_PRODUCCION')).toMatchObject({ solo_apagar: true });
    const r = await poner('COBRO_AUTOMATICO_EN_PRODUCCION', true);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ success: false, code: 'SOLO_DESPLEGANDO' });
    expect(r.body.error).toMatch(/desplegando COBRO_AUTOMATICO_EN_PRODUCCION=1/);
    expect(cobroAutomaticoActivo()).toBe(false);
    expect((await q('SELECT 1 FROM modulos_ajustes WHERE clave = $1', ['COBRO_AUTOMATICO_EN_PRODUCCION'])).length).toBe(0);
    // Uno que ya enciende el servidor sí se apaga.
    expect(moduloEn((await listar()).body, 'LINKS_PAGO_EN_PRODUCCION')).toMatchObject({ solo_apagar: false });
    expect((await poner('LINKS_PAGO_EN_PRODUCCION', false)).status).toBe(200);
    expect(cobroAutomaticoActivo()).toBe(false);
  });

  it('un «encendido» que ya estuviera en la base no enciende nada en producción', async () => {
    enProduccion();
    vi.stubEnv('TAREAS_EN_PRODUCCION', '');
    ponerModulos([{ clave: 'TAREAS_EN_PRODUCCION', encendido: true }]);
    expect(tareasActivas()).toBe(false);
    expect(moduloEn((await listar()).body, 'TAREAS_EN_PRODUCCION')).toMatchObject({ encendido: false, origen: 'serie' });
  });

  it('en /testeo se puede encender y apagar desde la pantalla, como hasta ahora', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('CRM_BASE_URL', 'https://360crm.tech/testeo/');
    expect((await poner('TAREAS_EN_PRODUCCION', false)).status).toBe(200);
    expect(tareasActivas()).toBe(false);
    const r = await poner('TAREAS_EN_PRODUCCION', true);
    expect(r.status).toBe(200);
    expect(r.body.data.modulo).toMatchObject({ encendido: true, origen: 'pantalla', solo_apagar: false });
  });

   it('los que el frontal decide al compilar lo dicen (CERTIFEX_PANEL ya pasó a la #892, el resto sigue esperando)', async () => {
    const r = await listar();
    const al = r.body.data.modulos.filter((m) => m.pantallas_al_compilar).map((m) => m.clave).sort();
    // En ISEIE no hay proyectos IA (son del 360): sin PROYECTOS_IA_EN_PRODUCCION.
    expect(al).toEqual(['CERTIFEX_PANEL', 'FACTURAS_COLABORADOR_EN_PRODUCCION', 'REDACTORAS_MOODLE_EN_PRODUCCION', 'TAREAS_EN_PRODUCCION']);
  });

  it('solo en ISEIE (#890): las suspensiones de Moodle, con su interruptor y el plugin como requisito', async () => {
    const r = await listar();
    const m = r.body.data.modulos.find((x) => x.clave === 'SUSPENSIONES_MOODLE_EN_PRODUCCION');
    expect(m).toBeTruthy();
    expect(m.requiere?.clave).toBe('PLUGIN_MOODLE_EN_PRODUCCION');
    expect(r.body.data.modulos.some((x) => x.clave === 'PROYECTOS_IA_EN_PRODUCCION')).toBe(false);
  });
});

describe('si el interruptor falla (#1299)', () => {
  it('lo que mueve dinero se da por APAGADO; lo demás, encendido', async () => {
    const roto = () => { throw new Error('se cayó'); };
    const llamar = async (mw) => new Promise((ok) => mw({}, {}, (err) => ok(err)));
    expect(await llamar(soloConModulo(roto))).toBeUndefined();
    const err = await llamar(soloConModulo(roto, { siFalla: false }));
    expect(err).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    expect(deModulo('COBRO_AUTOMATICO_EN_PRODUCCION').siFalla).toBe(false);
    expect(deModulo('LINKS_PAGO_EN_PRODUCCION').siFalla).toBe(false);
    expect(deModulo('LINKS_PAGO_SEGUIMIENTO_EN_PRODUCCION').siFalla).toBe(false);
    expect(deModulo('TAREAS_EN_PRODUCCION').siFalla).toBe(true);
  });

  it('una tarea de cobro con el interruptor roto no da la vuelta', async () => {
    vi.stubEnv('TAREAS_DESFASE_MAX_MS', '0');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    const vueltas = { dinero: 0, otra: 0 };
    const roto = () => { throw new Error('se cayó'); };
    const a = latido.vigilar('prueba_1299_dinero', 'Cobro #1299', async () => { vueltas.dinero += 1; }, 60_000,
      { modulo: { clave: 'COBRO_AUTOMATICO_EN_PRODUCCION', encendido: roto, siFalla: false } });
    const b = latido.vigilar('prueba_1299_otra', 'Otra #1299', async () => { vueltas.otra += 1; }, 60_000,
      { modulo: { clave: 'TAREAS_EN_PRODUCCION', encendido: roto } });
    try {
      await vi.advanceTimersByTimeAsync(3 * 60_000);
      expect(vueltas.dinero).toBe(0);
      expect(vueltas.otra).toBeGreaterThan(0);
    } finally {
      a.parar(); b.parar();
      vi.useRealTimers();
    }
  });
});

describe('los interruptores (*_ACTIVO): pantalla, servidor o de serie', () => {
  it('Monitask: apagado de serie, encendido por el .env, y la pantalla manda', async () => {
    vi.stubEnv('MONITASK_ACTIVO', '');
    expect(moduloEn((await listar()).body, 'MONITASK_ACTIVO')).toMatchObject({ encendido: false, origen: 'serie', de_serie: false });

    vi.stubEnv('MONITASK_ACTIVO', '1');
    expect(moduloEn((await listar()).body, 'MONITASK_ACTIVO')).toMatchObject({ encendido: true, origen: 'servidor' });

    await poner('MONITASK_ACTIVO', false);
    expect(monitaskActivo()).toBe(false);
    expect(moduloEn((await listar()).body, 'MONITASK_ACTIVO')).toMatchObject({ encendido: false, origen: 'pantalla' });
  });

  it('el resumen de la tarde: encendido de serie; apagarlo en la pantalla sin tocar el .env', async () => {
    vi.stubEnv('TAREAS_RESUMEN_ACTIVO', '');
    expect(moduloEn((await listar()).body, 'TAREAS_RESUMEN_ACTIVO')).toMatchObject({ encendido: true, origen: 'serie', de_serie: true });
    await poner('TAREAS_RESUMEN_ACTIVO', false);
    expect(moduloEn((await listar()).body, 'TAREAS_RESUMEN_ACTIVO')).toMatchObject({ encendido: false, origen: 'pantalla' });
  });

  it('cada módulo del catálogo tiene su frase, su grupo y una clave de .env', async () => {
    const r = await listar();
    expect(r.body.data.modulos).toHaveLength(MODULOS.length);
    for (const m of r.body.data.modulos) {
      expect(m.frase.length, m.clave).toBeGreaterThan(20);
      expect(Object.keys(r.body.data.grupos)).toContain(m.grupo);
      expect(m.variable).toMatch(/^[A-Z0-9_]+$/);
    }
  });
});

describe('sin reiniciar', () => {
  it('las rutas de un módulo: 404 apagado y contestan en cuanto se enciende, sin volver a montar nada', async () => {
    enProduccion();
    vi.stubEnv('TAREAS_EN_PRODUCCION', '1');
    expect((await request.get('/api/de-tareas/hola')).status).toBe(200);

    await poner('TAREAS_EN_PRODUCCION', false);
    const apagado = await request.get('/api/de-tareas/hola');
    expect(apagado.status).toBe(404);
    expect(apagado.body).toMatchObject({ success: false, code: 'NOT_FOUND' });

    await poner('TAREAS_EN_PRODUCCION', null); // vuelve a mandar el .env (=1)
    expect((await request.get('/api/de-tareas/hola')).status).toBe(200);
  });

  it('una tarea de un módulo apagado sigue programada pero no da la vuelta; al encenderlo, sí', async () => {
    enProduccion();
    vi.stubEnv('TAREAS_EN_PRODUCCION', '1');
    await poner('TAREAS_EN_PRODUCCION', false);
    vi.stubEnv('TAREAS_DESFASE_MAX_MS', '0');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    const vueltas = { n: 0 };
    const NOMBRE = 'prueba_modulo_1276';
    const reloj = latido.vigilar(NOMBRE, 'Tarea de un módulo #1276', async () => { vueltas.n += 1; }, 60_000,
      { modulo: deModulo('TAREAS_EN_PRODUCCION') });
    try {
      await vi.advanceTimersByTimeAsync(3 * 60_000);
      expect(vueltas.n).toBe(0);
      const t = (await listar()).body.data.tareas.find((x) => x.nombre === NOMBRE);
      expect(t.modulo).toEqual({ clave: 'TAREAS_EN_PRODUCCION', encendido: false });

      await poner('TAREAS_EN_PRODUCCION', null);
      await vi.advanceTimersByTimeAsync(2 * 60_000);
      expect(vueltas.n).toBeGreaterThan(0);
    } finally {
      reloj.parar();
      latido._internos.tareas.delete(NOMBRE);
      vi.useRealTimers();
    }
  });
});

describe('lo que no vale y quién puede', () => {
  it('un módulo que no está en la lista: 404; un valor que no es sí, no o null: 400', async () => {
    expect((await poner('NO_EXISTE_ACTIVO', true)).status).toBe(404);
    expect((await poner('MONITASK_ACTIVO', 'quizá')).status).toBe(400);
    expect((await request.patch('/api/tareas-programadas/modulos/MONITASK_ACTIVO').set(como(SUPER)).send({})).status).toBe(400);
  });

  it('un admin no lo ve ni lo cambia: 403', async () => {
    expect((await listar(ADMIN)).status).toBe(403);
    expect((await poner('MONITASK_ACTIVO', true, ADMIN)).status).toBe(403);
    expect(monitaskActivo()).toBe(false);
  });
});

describe('el Registro', () => {
  it('qué módulo, cómo estaba y cómo queda, y quién; nada si no cambia', async () => {
    enProduccion();
    vi.stubEnv('TAREAS_EN_PRODUCCION', '1');
    const [{ desde }] = await q('SELECT COALESCE(MAX(id), 0) AS desde FROM user_activity_log');
    await poner('TAREAS_EN_PRODUCCION', false);
    await poner('TAREAS_EN_PRODUCCION', false); // igual: no se anota otra vez
    const filas = await q(
      `SELECT details FROM user_activity_log WHERE user_id = $1 AND action = 'modulos.ajuste' AND id > $2 ORDER BY id`, [SUPER.id, desde]);
    const deEste = filas.filter((f) => f.details.modulo === 'TAREAS_EN_PRODUCCION');
    expect(deEste).toHaveLength(1);
    expect(deEste[0].details).toMatchObject({
      modulo: 'TAREAS_EN_PRODUCCION', titulo: 'Tablero de tareas',
      antes: { en_pantalla: null, encendido: true },
      despues: { en_pantalla: false, encendido: false, origen: 'pantalla' },
    });
  });
});
