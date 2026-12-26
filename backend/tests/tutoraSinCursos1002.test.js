import {
  describe, it, expect, beforeAll, afterAll, afterEach, vi,
} from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import { query } from '../src/shared/config/db.js';
import { encrypt } from '../src/shared/utils/crypto.js';
import { cursosComoTutora, MoodleError, usuarioPor } from '../src/shared/services/moodle.client.js';
import * as campus from '../src/modules/tutores/tutor.campus.js';
import { avisosDeLaComprobacion } from '../src/modules/tutores/tutor.controller.js';
import tutorRoutes from '../src/modules/tutores/tutor.routes.js';
import { errorHandler } from '../src/shared/middleware/errorHandler.js';

// Como en tutoresCampus187: el superadmin de las pruebas (`userId: 0`) no está en la base.
vi.mock('../src/modules/permissions/permissions.service.js', async (original) => {
  const real = await original();
  const { resolverPermisos } = await import('../src/modules/permissions/resolver.js');
  const superadmin = { ...resolverPermisos({ role: 'superadmin', roles_extra: [], excepciones: {} }), persona: { id: 0, role: 'superadmin', roles_extra: [], active: true } };
  return { ...real, explicarPermisos: (id, ...resto) => (Number(id) === 0 ? Promise.resolve(superadmin) : real.explicarPermisos(id, ...resto)) };
});

/*
  CRM-ISEIE#1002 (gemela de CRM#1394) · Tutores: que «activa» no salga si la cuenta no da
  clase en ningún curso.

    · La cuenta existe y no está suspendida, pero no tiene ningún curso con rol de tutora:
      «Sin cursos» (`sin_cursos`), con el aviso de qué hacer. El estado guardado sigue
      siendo `activa`: no cambia quién recibe consultas.
    · En cuántos cursos da clase en cada campus (`cursos_tutora`) y en cuántos está
      (`cursos_matriculada`), en la ficha de Tutores y en la de Usuarios.
    · Un campus caído, lento o que contesta con un error o con algo que no es de un Moodle
      no da de baja a nadie ni la deja «Sin cursos»: todo se queda como estaba.

  Contra la base local, con un Moodle de mentira (sin red, nunca un campus de verdad).
*/

const marca = `t1394${Date.now()}`;
const ids = { users: [], projects: [] };
let hayBase = true;
let porQueNo = null;

/**
 * Un Moodle de mentira. `usuarios`: correo → cuenta. `cursos`: id de Moodle → [{ id, rol }].
 * `fallos`: función de Moodle → lo que hace en vez de contestar ('red', 'tiempo', 'null',
 * 'objeto', 'permiso').
 */
function moodleFalso({ usuarios = {}, cursos = {}, fallos = {} } = {}) {
  const porCurso = new Map();
  for (const [uid, lista] of Object.entries(cursos)) {
    for (const k of lista) {
      if (!porCurso.has(k.id)) porCurso.set(k.id, []);
      porCurso.get(k.id).push({ id: Number(uid), roles: [{ shortname: k.rol }] });
    }
  }
  return vi.fn(async (_url, { body }) => {
    const p = new URLSearchParams(body);
    const funcion = p.get('wsfunction');
    const json = (datos) => ({ ok: true, status: 200, json: async () => datos });
    const fallo = fallos[funcion];
    if (fallo === 'red') throw new TypeError('fetch failed');
    if (fallo === 'null') return json(null);
    if (fallo === 'objeto') return json({ estado: 'mantenimiento' });
    if (fallo === 'permiso') return json({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
    if (fallo === 'tiempo') {
      const e = new Error('aborted'); e.name = 'AbortError'; throw e;
    }
    switch (funcion) {
      case 'core_webservice_get_site_info':
        return json({ sitename: 'Campus', userid: 2, userissiteadmin: false, functions: [] });
      case 'core_user_get_users_by_field': {
        const campo = p.get('field');
        const valor = p.get('values[0]');
        const u = Object.values(usuarios).find((x) => String(campo === 'email' ? x.email : x.id) === valor);
        return json(u ? [u] : []);
      }
      case 'core_enrol_get_users_courses':
        return json((cursos[p.get('userid')] || []).map((k) => ({ id: k.id, fullname: `Curso ${k.id}` })));
      case 'core_enrol_get_enrolled_users':
        return json(porCurso.get(Number(p.get('courseid'))) || []);
      default:
        return json({ exception: 'moodle_exception', errorcode: 'accessexception', message: 'Access control exception' });
    }
  });
}

const llamadasA = (f, funcion) => f.mock.calls.filter(([, { body }]) => new URLSearchParams(body).get('wsfunction') === funcion).length;

async function crearTutora() {
  const { rows } = await query(
    `INSERT INTO users (nombre, email, password_hash, role, active)
     VALUES ($1, $2, 'x', 'tutor', true) RETURNING id, email`,
    [`Tutora ${marca}`, `tutora.${ids.users.length}.${marca}@test.local`]);
  ids.users.push(rows[0].id);
  return { id: Number(rows[0].id), email: rows[0].email };
}

async function crearCampusConectado(nombre) {
  const { rows } = await query(
    `INSERT INTO projects (nombre, slug, webhook_api_key, active) VALUES ($1, $2, $3, true) RETURNING id`,
    [`${nombre} ${marca}`, `${nombre.toLowerCase()}-${marca}-${ids.projects.length}`, `k-${marca}-${ids.projects.length}`]);
  const id = Number(rows[0].id);
  ids.projects.push(id);
  const enc = encrypt('token-1394');
  await query(
    `INSERT INTO project_integrations (project_id, provider, active, encrypted_value, iv, auth_tag, config_public)
     VALUES ($1, 'moodle', true, $2, $3, $4, $5)`,
    [id, enc.encrypted, enc.iv, enc.authTag, JSON.stringify({ url: 'https://campus.prueba.local' })]);
  return id;
}

/** Una tutora con su campus, ya asignado y conectado. */
async function preparar(nombre) {
  const t = await crearTutora();
  const p = await crearCampusConectado(nombre);
  await campus.asignarCampus(t.id, p);
  return { t, p, cuenta: { id: 40 + ids.users.length, email: t.email, fullname: 'Tutora', suspended: 0 } };
}

const fila = async (t, p) => (await query(
  'SELECT estado, error, cursos_tutora, cursos_matriculada, cursos_contados_at FROM tutor_campus WHERE tutor_id = $1 AND project_id = $2',
  [t, p])).rows[0];

beforeAll(async () => {
  try {
    const r = await query(`SELECT column_name FROM information_schema.columns
                            WHERE table_name = 'tutor_campus' AND column_name = 'cursos_tutora'`);
    if (!r.rows.length) throw new Error('Falta la migración 376 (tutor_campus.cursos_*).');
  } catch (err) {
    hayBase = false;
    porQueNo = err.message;
  }
});

afterEach(() => { vi.unstubAllGlobals(); });

afterAll(async () => {
  for (const [sql, p] of [
    ['DELETE FROM tutor_campus WHERE tutor_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM project_integrations WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]],
  ]) {
    try { await query(sql, p); } catch { /* sigue limpiando */ }
  }
});

describe('hay base', () => {
  it('contra la que probar', () => { expect(hayBase, porQueNo || '').toBe(true); });
});

// ─── El cliente de Moodle ────────────────────────────────────────────────────
describe('#1394 · contar sus cursos en el campus', () => {
  const conexion = { url: 'https://campus.prueba.local', token: 'token-1394' };

  it('cuenta solo los cursos en los que tiene un rol de tutora', async () => {
    const f = moodleFalso({ cursos: { 7: [{ id: 1, rol: 'editingteacher' }, { id: 2, rol: 'teacher' }, { id: 3, rol: 'student' }] } });
    expect(await cursosComoTutora(conexion, 7, { fetchImpl: f })).toEqual({ matriculada: 3, comoTutora: 2 });
  });

  it('en ISEIE, con MOODLE_ROLES_TUTORA=manager, los cursos como Gestor también cuentan', async () => {
    const antes = process.env.MOODLE_ROLES_TUTORA;
    try {
      const f = moodleFalso({ cursos: { 7: [{ id: 1, rol: 'manager' }, { id: 2, rol: 'student' }] } });
      delete process.env.MOODLE_ROLES_TUTORA;
      expect(await cursosComoTutora(conexion, 7, { fetchImpl: f })).toEqual({ matriculada: 2, comoTutora: 0 });
      process.env.MOODLE_ROLES_TUTORA = 'manager';
      expect(await cursosComoTutora(conexion, 7, { fetchImpl: f })).toEqual({ matriculada: 2, comoTutora: 1 });
    } finally {
      if (antes === undefined) delete process.env.MOODLE_ROLES_TUTORA; else process.env.MOODLE_ROLES_TUTORA = antes;
    }
  });

  it('un rol que el campus añadió en Integraciones › Moodle (gemela de CRM#1490) cuenta, aunque el `.env` no lo tenga', async () => {
    const antes = process.env.MOODLE_ROLES_TUTORA;
    try {
      delete process.env.MOODLE_ROLES_TUTORA;
      const f = moodleFalso({ cursos: { 7: [{ id: 1, rol: 'manager' }, { id: 2, rol: 'student' }] } });
      // El campus que añadió «Gestor» (las redactoras): ese curso es suyo.
      expect(await cursosComoTutora({ ...conexion, rolesTutora: ['manager'] }, 7, { fetchImpl: f }))
        .toEqual({ matriculada: 2, comoTutora: 1 });
      // Y al revés: el `.env` con «manager», pero el campus lo quitó en su pantalla. No cuenta.
      process.env.MOODLE_ROLES_TUTORA = 'manager';
      expect(await cursosComoTutora({ ...conexion, rolesTutora: [] }, 7, { fetchImpl: f }))
        .toEqual({ matriculada: 2, comoTutora: 0 });
    } finally {
      if (antes === undefined) delete process.env.MOODLE_ROLES_TUTORA; else process.env.MOODLE_ROLES_TUTORA = antes;
    }
  });

  it('sin cursos: 0, con una sola llamada', async () => {
    const f = moodleFalso();
    expect(await cursosComoTutora(conexion, 7, { fetchImpl: f })).toEqual({ matriculada: 0, comoTutora: 0 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('con más cursos que el tope no los mira uno a uno: no se sabe', async () => {
    const f = moodleFalso({ cursos: { 7: [{ id: 1, rol: 'student' }, { id: 2, rol: 'student' }, { id: 3, rol: 'student' }] } });
    expect(await cursosComoTutora(conexion, 7, { fetchImpl: f, tope: 2 })).toEqual({ matriculada: 3, comoTutora: null });
    expect(llamadasA(f, 'core_enrol_get_enrolled_users')).toBe(0);
  });

  it('una respuesta que no es una lista es un error, no «0 cursos» ni «no existe»', async () => {
    await expect(cursosComoTutora(conexion, 7, { fetchImpl: moodleFalso({ fallos: { core_enrol_get_users_courses: 'null' } }) }))
      .rejects.toBeInstanceOf(MoodleError);
    await expect(cursosComoTutora(conexion, 7, {
      fetchImpl: moodleFalso({ cursos: { 7: [{ id: 1, rol: 'teacher' }] }, fallos: { core_enrol_get_enrolled_users: 'objeto' } }),
    })).rejects.toBeInstanceOf(MoodleError);
    await expect(usuarioPor(conexion, 'email', 'x@y.z', { fetchImpl: moodleFalso({ fallos: { core_user_get_users_by_field: 'objeto' } }) }))
      .rejects.toMatchObject({ codigo: 'NO_ES_MOODLE' });
  });
});

// ─── La comprobación ─────────────────────────────────────────────────────────
describe('#1394 · «Sin cursos» en vez de «activa»', () => {
  it('la cuenta está, pero no da clase en ningún curso: sin_cursos, con el aviso', async () => {
    if (!hayBase) return;
    const { t, p, cuenta } = await preparar('SinCursos');
    // Cuenta activa, en 2 cursos, pero en ninguno como profesora.
    const f = moodleFalso({ usuarios: { a: cuenta }, cursos: { [cuenta.id]: [{ id: 11, rol: 'student' }, { id: 12, rol: 'student' }] } });
    const r = await campus.comprobarTutor(t.id, { fetchImpl: f });
    expect(r.campus[0]).toMatchObject({ estado: 'activa', cursos_tutora: 0, cursos_matriculada: 2, sin_cursos: true });
    expect(r.resultados[0]).toMatchObject({ estado: 'activa', sin_cursos: true });
    const avisos = avisosDeLaComprobacion(r.resultados, r.campus);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain('sin cursos');
    expect(avisos[0]).toContain(campus.AVISO_SIN_CURSOS);
    // Sigue «activa» en la base: no cambia quién recibe consultas.
    expect((await fila(t.id, p)).estado).toBe('activa');
  });

  it('con cursos como tutora: activa, con cuántos, y sin aviso', async () => {
    if (!hayBase) return;
    const { t, cuenta } = await preparar('ConCursos');
    const f = moodleFalso({ usuarios: { a: cuenta }, cursos: { [cuenta.id]: [{ id: 21, rol: 'editingteacher' }, { id: 22, rol: 'teacher' }, { id: 23, rol: 'student' }] } });
    const r = await campus.comprobarTutor(t.id, { fetchImpl: f });
    expect(r.campus[0]).toMatchObject({ estado: 'activa', cursos_tutora: 2, cursos_matriculada: 3, sin_cursos: false });
    expect(avisosDeLaComprobacion(r.resultados, r.campus)).toEqual([]);
  });

  it('si el token no tiene las funciones de matrículas, no se sabe: ni «Sin cursos» ni error', async () => {
    if (!hayBase) return;
    const { t, cuenta } = await preparar('SinFunciones');
    const f = moodleFalso({ usuarios: { a: cuenta }, fallos: { core_enrol_get_users_courses: 'permiso' } });
    const r = await campus.comprobarTutor(t.id, { fetchImpl: f });
    expect(r.campus[0]).toMatchObject({ estado: 'activa', cursos_tutora: null, cursos_matriculada: null, sin_cursos: false, error: null });
  });

  it('suspendida: baja, y sus cursos se olvidan', async () => {
    if (!hayBase) return;
    const { t, cuenta } = await preparar('Suspendida');
    await campus.comprobarTutor(t.id, { fetchImpl: moodleFalso({ usuarios: { a: cuenta }, cursos: { [cuenta.id]: [{ id: 31, rol: 'teacher' }] } }) });
    const r = await campus.comprobarTutor(t.id, { fetchImpl: moodleFalso({ usuarios: { a: { ...cuenta, suspended: 1 } } }) });
    expect(r.campus[0]).toMatchObject({ estado: 'baja', cursos_tutora: null, sin_cursos: false });
  });

  it('al abrir la ficha no vuelve a contar si se contó hace poco; «Comprobar» sí', async () => {
    if (!hayBase) return;
    const { t, p, cuenta } = await preparar('Fresca');
    const f = moodleFalso({ usuarios: { a: cuenta }, cursos: { [cuenta.id]: [{ id: 41, rol: 'teacher' }] } });
    await campus.comprobarTutor(t.id, { fetchImpl: f });
    expect(llamadasA(f, 'core_enrol_get_users_courses')).toBe(1);
    // La comprobación (no el recuento) ya es vieja: se repite la comprobación, pero no el recuento.
    await query("UPDATE tutor_campus SET comprobado_at = NOW() - INTERVAL '1 hour' WHERE tutor_id = $1", [t.id]);
    await campus.comprobarSiHaceFalta(t.id, { fetchImpl: f });
    expect(llamadasA(f, 'core_user_get_users_by_field')).toBe(2);
    expect(llamadasA(f, 'core_enrol_get_users_courses')).toBe(1);
    // El botón cuenta siempre.
    await campus.comprobarTutor(t.id, { fetchImpl: f, recontar: true });
    expect(llamadasA(f, 'core_enrol_get_users_courses')).toBe(2);
    // Y con el recuento viejo (la vuelta de cada hora), también.
    await query("UPDATE tutor_campus SET cursos_contados_at = NOW() - INTERVAL '1 hour' WHERE tutor_id = $1 AND project_id = $2", [t.id, p]);
    await campus.comprobarTutor(t.id, { fetchImpl: f });
    expect(llamadasA(f, 'core_enrol_get_users_courses')).toBe(3);
  });
});

describe('#1394 · un campus caído no cambia nada', () => {
  /** Una tutora activa con 2 cursos en un campus que luego falla de la forma que se pida. */
  async function activaConDosCursos(nombre) {
    const x = await preparar(nombre);
    const bien = moodleFalso({ usuarios: { a: x.cuenta }, cursos: { [x.cuenta.id]: [{ id: 51, rol: 'teacher' }, { id: 52, rol: 'editingteacher' }] } });
    await campus.comprobarTutor(x.t.id, { fetchImpl: bien });
    expect(await fila(x.t.id, x.p)).toMatchObject({ estado: 'activa', cursos_tutora: 2, error: null });
    return x;
  }

  const casos = [
    ['sin red', { core_user_get_users_by_field: 'red' }],
    ['no contesta a tiempo', { core_user_get_users_by_field: 'tiempo' }],
    ['contesta null en vez de la lista de usuarios', { core_user_get_users_by_field: 'null' }],
    ['contesta algo que no es de Moodle', { core_user_get_users_by_field: 'objeto' }],
    ['la tutora «no aparece» y el campus no contesta al confirmarlo', { core_webservice_get_site_info: 'red' }, { sinUsuarios: true }],
    ['falla al contar sus cursos', { core_enrol_get_enrolled_users: 'red' }],
    ['contesta algo raro al contar sus cursos', { core_enrol_get_users_courses: 'objeto' }],
  ];

  for (const [nombre, fallos, { sinUsuarios = false } = {}] of casos) {
    it(`${nombre}: sigue activa, con sus cursos, y el error apuntado`, async () => {
      if (!hayBase) return;
      const { t, p, cuenta } = await activaConDosCursos(`Caido${casos.findIndex((c) => c[0] === nombre)}`);
      const mal = moodleFalso({
        usuarios: sinUsuarios ? {} : { a: cuenta },
        cursos: { [cuenta.id]: [{ id: 51, rol: 'teacher' }, { id: 52, rol: 'editingteacher' }] },
        fallos,
      });
      const r = await campus.comprobarTutor(t.id, { fetchImpl: mal, recontar: true });
      expect(r.resultados[0].error).toBeTruthy();
      expect(r.campus[0]).toMatchObject({ estado: 'activa', cursos_tutora: 2, cursos_matriculada: 2, sin_cursos: false });
      expect((await fila(t.id, p)).error).toBeTruthy();
    });
  }

  it('la vuelta de cada hora con el campus caído: ningún cambio', async () => {
    if (!hayBase) return;
    const { t } = await activaConDosCursos('VueltaCaido');
    const caido = vi.fn(async () => { throw new TypeError('fetch failed'); });
    const r = await campus.comprobarTodos({ fetchImpl: caido });
    expect(r.cambios.filter((c) => c.tutor_id === t.id)).toEqual([]);
    expect((await campus.campusDelTutor(t.id))[0]).toMatchObject({ estado: 'activa', cursos_tutora: 2 });
  });

  it('si el campus contesta bien y la cuenta ya no está, sí es baja', async () => {
    if (!hayBase) return;
    const { t } = await activaConDosCursos('BajaDeVerdad');
    const r = await campus.comprobarTutor(t.id, { fetchImpl: moodleFalso() });
    expect(r.campus[0]).toMatchObject({ estado: 'baja', cursos_tutora: null, error: null });
  });
});

// ─── La ficha de Tutores, por la API ─────────────────────────────────────────
describe('#1394 · la ficha de Tutores lo enseña', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/tutores', tutorRoutes);
  app.use(errorHandler);
  const token = jwt.sign({ userId: 0, role: 'superadmin' }, process.env.JWT_SECRET);

  it('«Comprobar en los campus»: cuántos cursos y «Sin cursos» con su aviso', async () => {
    if (!hayBase) return;
    const { t, cuenta } = await preparar('Api');
    // Las rutas no reciben un fetch de mentira: se cambia el de todo el proceso (nunca va a la red).
    vi.stubGlobal('fetch', moodleFalso({ usuarios: { a: cuenta }, cursos: { [cuenta.id]: [{ id: 61, rol: 'student' }] } }));
    const r = await supertest(app).post(`/api/tutores/${t.id}/campus/comprobar`).send({}).set('Authorization', `Bearer ${token}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.campus[0]).toMatchObject({ estado: 'activa', cursos_tutora: 0, cursos_matriculada: 1, sin_cursos: true });
    expect(r.body.data.avisos.join(' ')).toContain('no da clase en ningún curso');
  });
});
