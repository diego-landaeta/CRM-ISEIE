import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * #1252 · El freno de correos a tutores, desde la pantalla.
 *
 * Hasta hoy solo se levantaba con CORREOS_A_TUTORES=1 en el `.env` y
 * reiniciando. Ahora es un módulo más de Configuración › Módulos y tareas
 * programadas («Correos a los tutores»), con su permiso propio
 * (`correos_tutores.edit`, de serie solo el super admin):
 *   · la pantalla manda; si no dice nada, la variable del `.env`; y si
 *     tampoco, el freno SIGUE PUESTO (olvidarlo nunca suelta correos);
 *   · se lee en cada envío: vale sin reiniciar;
 *   · cada cambio queda en el Registro con quién y cuándo.
 *
 * Contra la base LOCAL (tests/setup.js), con la migración 351.
 *
 *   npx vitest run tests/frenoTutoresPantalla1252.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: modulo } = await import('../src/modules/tareas-programadas/index.js');
const { refrescarModulos } = await import('../src/shared/config/modulosPantalla.js');
const { moduloDe } = await import('../src/modules/tareas-programadas/modulos.catalogo.js');
const { noEscribirATutores } = await import('../src/shared/config/frenoTutores.js');
const { codigoFrenadoPara } = await import('../src/modules/users/cambio-de-correo.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const CLAVE = 'CORREOS_A_TUTORES';
const MARCA = `FT${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = [];
const proyectos = [];
let SUPER; let ADMIN; let ADMIN_SOLO_MODULOS; let ADMIN_CON_FRENO;
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const listar = (u = SUPER) => request.get('/api/tareas-programadas').set(como(u));
const poner = (encendido, u = SUPER) => request.patch(`/api/tareas-programadas/modulos/${CLAVE}`).set(como(u)).send({ encendido });
const elModulo = (body) => body.data.modulos.find((m) => m.clave === CLAVE);
const TUTOR = { role: 'tutor', roles_extra: [] };

beforeAll(async () => {
  const persona = async (n, role) => {
    const [u] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
      [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, role]);
    ids.push(u.id);
    return u;
  };
  const dar = (u, resource, action) => q(
    'INSERT INTO user_permission_overrides (user_id, resource, action, allowed) VALUES ($1, $2, $3, true)',
    [u.id, resource, action]);
  SUPER = await persona('super', 'superadmin');
  ADMIN = await persona('admin', 'admin');
  // Con la pantalla entera (puede encender Monitask o el cobro automático)
  // pero sin el permiso del freno: no lo levanta.
  ADMIN_SOLO_MODULOS = await persona('modulos', 'admin');
  await dar(ADMIN_SOLO_MODULOS, 'tareas_programadas', 'view');
  await dar(ADMIN_SOLO_MODULOS, 'tareas_programadas', 'edit');
  // Con el permiso del freno (y ver la pantalla), sin poder tocar lo demás.
  ADMIN_CON_FRENO = await persona('freno', 'admin');
  await dar(ADMIN_CON_FRENO, 'tareas_programadas', 'view');
  await dar(ADMIN_CON_FRENO, 'correos_tutores', 'edit');
  await q('DELETE FROM modulos_ajustes WHERE clave = $1', [CLAVE]);
  await refrescarModulos();
}, 60000);

afterEach(async () => {
  vi.unstubAllEnvs();
  await q('DELETE FROM modulos_ajustes WHERE clave = $1', [CLAVE]);
  await refrescarModulos();
});

afterAll(async () => {
  await q('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [ids]);
  await q('DELETE FROM user_permission_overrides WHERE user_id = ANY($1::int[])', [ids]);
  await q('DELETE FROM modulos_ajustes WHERE clave = $1', [CLAVE]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [proyectos]);
});

describe('#1252 · de dónde sale el freno: pantalla, .env o puesto', () => {
  it('sin nada en la pantalla ni en el .env, el freno SIGUE PUESTO', async () => {
    vi.stubEnv(CLAVE, '');
    expect(noEscribirATutores()).toBe(true);
    expect(codigoFrenadoPara(TUTOR)).toBe(true);
    const r = await listar();
    expect(r.status).toBe(200);
    const m = elModulo(r.body);
    expect(m).toMatchObject({ encendido: false, origen: 'serie', de_serie: false, permiso: 'correos_tutores.edit' });
    // La pantalla dice qué deja de salir.
    expect(m.frase).toMatch(/Avisar al tutor/);
    expect(m.frase).toMatch(/cambiar su correo/);
    expect(m.frase).toMatch(/bienvenida/);
  });

  it('solo en el .env (=1): levantado, «fijado en el servidor»; cualquier otro valor lo deja puesto', async () => {
    vi.stubEnv(CLAVE, '1');
    expect(noEscribirATutores()).toBe(false);
    expect(elModulo((await listar()).body)).toMatchObject({ encendido: true, origen: 'servidor' });
    for (const v of ['true', 'si', '0']) {
      vi.stubEnv(CLAVE, v);
      expect(noEscribirATutores(), v).toBe(true);
    }
  });

  it('la pantalla manda sobre el .env, en los dos sentidos', async () => {
    vi.stubEnv(CLAVE, '1');
    expect((await poner(false)).status).toBe(200);
    expect(noEscribirATutores()).toBe(true);
    expect(elModulo((await listar()).body)).toMatchObject({ encendido: false, origen: 'pantalla', en_pantalla: false });

    vi.stubEnv(CLAVE, '');
    expect((await poner(true)).status).toBe(200);
    expect(noEscribirATutores()).toBe(false);
  });

  it('devolverlo al servidor (null): vuelve a mandar el .env, y sin .env, puesto', async () => {
    vi.stubEnv(CLAVE, '');
    await poner(true);
    expect(noEscribirATutores()).toBe(false);
    const r = await poner(null);
    expect(r.status).toBe(200);
    expect(r.body.data.modulo).toMatchObject({ encendido: false, origen: 'serie', en_pantalla: null });
    expect(noEscribirATutores()).toBe(true);
  });
});

describe('#1252 · sin reiniciar: el siguiente envío lo respeta', () => {
  it('al tutor le sale o no el código de cambio de correo según la pantalla de ese momento', async () => {
    vi.stubEnv(CLAVE, '');
    expect(codigoFrenadoPara(TUTOR)).toBe(true);
    await poner(true);
    expect(codigoFrenadoPara(TUTOR)).toBe(false);
    await poner(false);
    expect(codigoFrenadoPara(TUTOR)).toBe(true);
  });

  it('el aviso de las consultas al tutor no sale con el freno y sí sin él, sin reimportar nada', async () => {
    const { avisarAlTutor } = await import('../src/modules/consultas/consultas.service.js');
    const [p] = await q('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
      [`${MARCA} campus`, MARCA.toLowerCase(), `${MARCA}-key`]);
    proyectos.push(p.id);
    const [tutor] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'tutor') RETURNING id`,
      [`${MARCA} tutor`, `tutor@${MARCA.toLowerCase()}.test`]);
    ids.push(tutor.id);
    const consulta = { id: 1, tutor_id: tutor.id, project_id: p.id, alumno_nombre: 'Alumna' };
    vi.stubEnv(CLAVE, '');
    expect(await avisarAlTutor(consulta, 'hola')).toMatchObject({ sent: false, frenado: true });
    await poner(true);
    // Levantado: ya no se queda en el freno (sin Brevo en pruebas, no sale, pero no por el freno).
    const r = await avisarAlTutor(consulta, 'hola');
    expect(r.frenado).not.toBe(true);
  });
});

describe('#1252 · quién lo cambia', () => {
  it('un admin sin permisos no lo ve ni lo cambia: 403', async () => {
    expect((await listar(ADMIN)).status).toBe(403);
    expect((await poner(true, ADMIN)).status).toBe(403);
    expect(noEscribirATutores()).toBe(true);
  });

  it('con la pantalla de módulos pero sin «Levantar el freno»: 403 y el freno sigue', async () => {
    vi.stubEnv(CLAVE, '');
    expect((await listar(ADMIN_SOLO_MODULOS)).status).toBe(200);
    const r = await poner(true, ADMIN_SOLO_MODULOS);
    expect(r.status).toBe(403);
    expect(noEscribirATutores()).toBe(true);
    const [fila] = await q('SELECT 1 FROM modulos_ajustes WHERE clave = $1', [CLAVE]);
    expect(fila).toBeUndefined();
  });

  it('con «Levantar el freno» lo cambia aunque no pueda tocar los demás módulos', async () => {
    vi.stubEnv(CLAVE, '');
    expect((await poner(true, ADMIN_CON_FRENO)).status).toBe(200);
    expect(noEscribirATutores()).toBe(false);
    const otro = await request.patch('/api/tareas-programadas/modulos/MONITASK_ACTIVO').set(como(ADMIN_CON_FRENO)).send({ encendido: true });
    expect(otro.status).toBe(403);
  });

  it('el catálogo lo pide también por la ruta genérica', () => {
    expect(moduloDe(CLAVE)).toMatchObject({ permiso: 'correos_tutores.edit', deSerie: false });
  });
});

describe('#1252 · el Registro', () => {
  it('quién lo levantó y lo volvió a poner, y cuándo; la pantalla lo enseña', async () => {
    vi.stubEnv(CLAVE, '');
    await q('DELETE FROM user_activity_log WHERE user_id = $1', [SUPER.id]);
    await poner(true);
    await poner(false);
    const filas = await q(
      `SELECT action, details FROM user_activity_log WHERE user_id = $1 AND action = 'modulos.ajuste' ORDER BY id`, [SUPER.id]);
    const delFreno = filas.filter((f) => f.details.modulo === CLAVE);
    expect(delFreno).toHaveLength(2);
    expect(delFreno[0].details).toMatchObject({ antes: { encendido: false }, despues: { encendido: true, origen: 'pantalla' } });
    expect(delFreno[1].details).toMatchObject({ antes: { encendido: true }, despues: { encendido: false } });
    const m = elModulo((await listar()).body);
    expect(m.cambiado_por).toBe(`${MARCA} super`);
    expect(m.cambiado_at).toBeTruthy();
  });
});
