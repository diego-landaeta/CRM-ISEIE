import {
  describe, it, expect, beforeAll, afterAll, beforeEach, vi,
} from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/*
  CRM-ISEIE#1003 (gemela de CRM#1395) · Matricular a un tutor como profesor en los cursos de
  su campus desde su ficha. CRM-ISEIE#1017 (gemela de CRM#1425) · Al retirarlo, quitarle esa
  matrícula de profesor.

    · Matricular: un curso por llamada a `enrol_manual_enrol_users`, con el id del rol del
      campus; «ya estaba» no escribe; se comprueba leyendo el curso otra vez; queda en
      `tutor_moodle_matriculas` y en el Registro. Solo cursos de ESE campus.
    · Quitar: solo a un tutor retirado, solo donde lo puso el CRM o es de sus formaciones y
      solo si todos sus roles allí son de tutora (si además es alumna, no se toca). Nunca
      toca la cuenta. Un campus caído no deja nada a medias sin decirlo: cada curso dice si
      se hizo y lo que falló se reintenta.
    · Si al servicio del campus le falta la función, se dice antes de intentar nada.
    · Permiso `tutores.matricular_moodle` y solo los campus de quien lo hace.

  Contra la base LOCAL desechable y un Moodle de mentira (`fetch`, sin red). Datos inventados.
*/

vi.mock('../src/modules/permissions/permissions.service.js', async (original) => {
  const real = await original();
  const { resolverPermisos } = await import('../src/modules/permissions/resolver.js');
  const superadmin = { ...resolverPermisos({ role: 'superadmin', roles_extra: [], excepciones: {} }), persona: { id: 0, role: 'superadmin', roles_extra: [], active: true } };
  return { ...real, explicarPermisos: (id, ...resto) => (Number(id) === 0 ? Promise.resolve(superadmin) : real.explicarPermisos(id, ...resto)) };
});

const { query } = await import('../src/shared/config/db.js');
const { encrypt } = await import('../src/shared/utils/crypto.js');
const { MoodleError } = await import('../src/shared/services/moodle.client.js');
const mm = await import('../src/modules/tutores/tutor.matriculaMoodle.js');
const cursosMoodle = await import('../src/modules/tutores/tutor.cursosMoodle.js');
const { contarMatriculaDeTutor } = await import('../src/modules/registro/registro.model.js');
const { default: rutas } = await import('../src/modules/tutores/tutor.routes.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const MARCA = `t1003${Date.now().toString(36)}`;
const ids = { projects: [], users: [], products: [] };
const e = {};

// ─── El Moodle de mentira ────────────────────────────────────────────────────────
// Marta (700). Ids de rol de ESTE campus: Profesor es el 30 (no el 3 de serie), para ver que
// se toma el del campus cuando alguien ya lo tiene en el curso.
const MARTA = 700;
const ROL_POR_ID = { 30: 'editingteacher', 3: 'editingteacher', 4: 'teacher', 1: 'manager', 5: 'student' };
const PERMITIDAS = new Set([
  'core_webservice_get_site_info', 'core_course_get_courses_by_field', 'core_enrol_get_users_courses',
  'core_enrol_get_enrolled_users', 'enrol_manual_enrol_users', 'enrol_manual_unenrol_users',
]);
let llamadas;
let cursos;
let gente;          // cursoId → [{ id, roles: [{ roleid, shortname }] }]
let funciones;      // las del servicio del token
let campusCaido;
let noManual;       // cursos donde la matrícula no es manual: quitarla no hace nada
let sinEfecto;      // cursos donde matricular no hace nada

const rol = (roleid) => ({ roleid, shortname: ROL_POR_ID[roleid], name: '' });

function moodleDeMentira() {
  cursos = [
    { id: 1, fullname: 'Sitio', format: 'site' },
    { id: 11, fullname: 'Logopedia infantil', visible: 1 },
    { id: 12, fullname: 'Atención temprana', visible: 1 },
    { id: 13, fullname: 'Bienestar &amp; salud', visible: 0 },
    { id: 14, fullname: 'Curso de verano', visible: 1 },
    { id: 15, fullname: 'Voz y habla', visible: 1 },
  ];
  gente = {
    11: [{ id: MARTA, roles: [rol(30)] }, { id: 801, roles: [rol(5)] }],
    12: [{ id: 802, roles: [rol(30)] }],
    13: [{ id: 801, roles: [rol(5)] }],
    14: [],
    15: [],
  };
  funciones = [...PERMITIDAS];
  campusCaido = false;
  noManual = new Set();
  sinEfecto = new Set();
  llamadas = [];
}

const ok = (r) => ({ ok: true, status: 200, json: async () => r });

vi.stubGlobal('fetch', vi.fn(async (url, { body } = {}) => {
  const p = Object.fromEntries(new URLSearchParams(body));
  const f = p.wsfunction;
  llamadas.push({ url: String(url), f, p });
  if (campusCaido) return { ok: false, status: 503, json: async () => ({}) };
  if (!funciones.includes(f)) return ok({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
  if (f === 'core_webservice_get_site_info') return ok({ sitename: 'Campus', functions: funciones.map((name) => ({ name })) });
  if (f === 'core_course_get_courses_by_field') return ok({ courses: cursos });
  if (f === 'core_enrol_get_users_courses') {
    return ok(cursos.filter((c) => (gente[c.id] || []).some((u) => u.id === Number(p.userid))));
  }
  if (f === 'core_enrol_get_enrolled_users') return ok(gente[Number(p.courseid)] || []);
  if (f === 'enrol_manual_enrol_users') {
    const curso = Number(p['enrolments[0][courseid]']);
    const yo = Number(p['enrolments[0][userid]']);
    if (!sinEfecto.has(curso)) {
      const lista = gente[curso] || (gente[curso] = []);
      let u = lista.find((x) => x.id === yo);
      if (!u) { u = { id: yo, roles: [] }; lista.push(u); }
      u.roles.push(rol(Number(p['enrolments[0][roleid]'])));
    }
    return ok(null);
  }
  if (f === 'enrol_manual_unenrol_users') {
    const curso = Number(p['enrolments[0][courseid]']);
    if (!noManual.has(curso)) gente[curso] = (gente[curso] || []).filter((u) => u.id !== Number(p['enrolments[0][userid]']));
    return ok(null);
  }
  return ok([]);
}));

async function crearCampus(nombre, { roles = [] } = {}) {
  const { rows } = await query(
    `INSERT INTO projects (nombre, slug, webhook_api_key, active) VALUES ($1, $2, $3, true) RETURNING id`,
    [`${nombre} ${MARCA}`, `${nombre.toLowerCase()}-${MARCA}`, `k-${MARCA}-${ids.projects.length}`]);
  const id = Number(rows[0].id);
  ids.projects.push(id);
  const enc = encrypt(`token-${nombre}`);
  await query(
    `INSERT INTO project_integrations (project_id, provider, active, encrypted_value, iv, auth_tag, config_public)
     VALUES ($1, 'moodle', true, $2, $3, $4, $5)`,
    [id, enc.encrypted, enc.iv, enc.authTag, JSON.stringify({ url: `https://${nombre.toLowerCase()}.campus.test`, roles_tutora: roles })]);
  return id;
}

async function crearPersona(nombre, role) {
  const { rows: [u] } = await query(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', $3, true) RETURNING id`,
    [`${nombre} ${MARCA}`, `${nombre.toLowerCase()}@${MARCA}.test`, role]);
  ids.users.push(Number(u.id));
  return Number(u.id);
}

beforeAll(async () => {
  delete process.env.MOODLE_ROLES_TUTORA;
  e.norte = await crearCampus('Norte', { roles: ['manager'] });
  e.ajeno = await crearCampus('Ajeno');
  e.marta = await crearPersona('Marta', 'tutor');
  e.super = await crearPersona('Super', 'superadmin');
  e.admin = await crearPersona('Admin', 'admin');
  e.gestora = await crearPersona('Gestora', 'gestor');
  for (const pid of [e.norte, e.ajeno]) {
    await query('INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true)', [e.marta, pid]);
    await query(`INSERT INTO tutor_campus (tutor_id, project_id, estado, moodle_user_id) VALUES ($1, $2, 'activa', $3)`, [e.marta, pid, MARTA]);
  }
  // La admin lleva Norte, no Ajeno.
  await query('INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true)', [e.admin, e.norte]);
  // Una formación de Marta cuyo curso de Moodle es el 13 de Norte.
  const { rows: [pr] } = await query(
    'INSERT INTO products (project_id, nombre, precio) VALUES ($1, $2, 100) RETURNING id', [e.norte, `Bienestar ${MARCA}`]);
  ids.products.push(Number(pr.id));
  await query(`INSERT INTO tutor_collaborations (tutor_id, product_id, pct, vigente_desde, activa) VALUES ($1, $2, 10, '2026-01-01', true)`, [e.marta, pr.id]);
  await query('INSERT INTO moodle_cursos_producto (product_id, project_id, curso_moodle_id, curso_nombre) VALUES ($1, $2, 13, $3)', [pr.id, e.norte, 'Bienestar & salud']);
  e.tokSuper = `Bearer ${jwt.sign({ userId: e.super, role: 'superadmin' }, process.env.JWT_SECRET)}`;
  e.tokAdmin = `Bearer ${jwt.sign({ userId: e.admin, role: 'admin' }, process.env.JWT_SECRET)}`;
  e.tokGestora = `Bearer ${jwt.sign({ userId: e.gestora, role: 'gestor' }, process.env.JWT_SECRET)}`;
}, 60_000);

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const [sql, p] of [
    ['DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM tutor_moodle_matriculas WHERE tutor_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM moodle_cursos_producto WHERE product_id = ANY($1::int[])', [ids.products]],
    ['DELETE FROM tutor_collaborations WHERE tutor_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM products WHERE id = ANY($1::int[])', [ids.products]],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM tutor_campus WHERE tutor_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM project_integrations WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]],
  ]) {
    try { await query(sql, p); } catch { /* sigue limpiando */ }
  }
}, 60_000);

beforeEach(async () => {
  moodleDeMentira();
  cursosMoodle.olvidarLoLeido();
  await query('UPDATE users SET active = true WHERE id = $1', [e.marta]);
  await query('DELETE FROM tutor_moodle_matriculas WHERE tutor_id = $1', [e.marta]);
  await query('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [ids.users]);
});

const app = express();
app.use(express.json());
app.use('/api/tutores', rutas);
app.use(errorHandler);
const ruta = (que, pid = e.norte, tutor = e.marta) => `/api/tutores/${tutor}/campus/${pid}/${que}`;
const ver = (que, pid, tok = e.tokSuper, tutor) => supertest(app).get(ruta(que, pid, tutor)).set({ Authorization: tok });
const mandar = (que, body, pid, tok = e.tokSuper, tutor) => supertest(app).post(ruta(que, pid, tutor)).set({ Authorization: tok }).send(body);
const escrituras = () => llamadas.filter((l) => l.f.startsWith('enrol_manual_'));
const porId = (lista) => Object.fromEntries(lista.map((c) => [c.id, c]));
const retirar = () => query('UPDATE users SET active = false WHERE id = $1', [e.marta]);
const registro = async () => (await query(
  'SELECT action, details FROM user_activity_log WHERE user_id = $1 ORDER BY id', [e.super])).rows;

// ─── 1. Sin base ─────────────────────────────────────────────────────────────────
describe('CRM-ISEIE#1003 · roles, ids y mensajes', () => {
  it('se ofrecen los roles de tutora con número de serie; uno propio del campus, no', () => {
    expect(mm.rolesQueSePuedenDar({ url: 'u', rolesTutora: [] }).map((r) => r.rol)).toEqual(['editingteacher', 'teacher']);
    expect(mm.rolesQueSePuedenDar({ url: 'u', rolesTutora: ['manager', 'tutorx'] }))
      .toEqual([{ rol: 'editingteacher', nombre: 'Profesor' }, { rol: 'teacher', nombre: 'Profesor sin permiso de edición' }, { rol: 'manager', nombre: 'Gestor' }]);
  });

  it('el id del rol: el del campus si alguien lo tiene en el curso; si no, el de serie', () => {
    expect(mm.idDelRol([{ id: 1, roles: [rol(30)] }], 'editingteacher')).toBe(30);
    expect(mm.idDelRol([], 'editingteacher')).toBe(3);
    expect(mm.idDelRol([{ id: 1, roles: [rol(5)] }], 'teacher')).toBe(4);
  });

  it('lo que dice Moodle al escribir, en palabras de quien lo arregla', () => {
    expect(mm.explicarEscritura(new MoodleError('x', 'PERMISO'), 'matricular')).toMatch(/falta «enrol_manual_enrol_users».*actualizar el plugin local_crm/);
    expect(mm.explicarEscritura(new MoodleError('x', 'SIN_FUNCION'), 'quitar')).toMatch(/enrol_manual_unenrol_users/);
    expect(mm.explicarEscritura(new MoodleError('x', 'MOODLE', 'wsusercannotassign'), 'matricular')).toMatch(/no tiene permiso para matricular con ese rol/);
    expect(mm.explicarEscritura(new MoodleError('x', 'MOODLE', 'wsnoinstance'), 'quitar')).toMatch(/no tiene la matrícula manual/);
    expect(mm.explicarEscritura(new MoodleError('El campus ha contestado con un error HTTP 503.', 'HTTP'), 'quitar')).toMatch(/pulsa «Reintentar»/);
  });

  it('el Registro lo cuenta en cristiano', () => {
    expect(contarMatriculaDeTutor('moodle.matricular_tutor', {
      nombre: 'Marta', campus: 'Norte', rol_nombre: 'Profesor',
      cursos: [{ resultado: 'matriculado' }, { resultado: 'ya_estaba' }, { resultado: 'error' }],
    })).toBe('Matriculó a Marta como Profesor en 1 curso de Moodle (Norte); en 1 ya estaba; 1 sin hacer');
    expect(contarMatriculaDeTutor('moodle.quitar_cursos_tutor', { nombre: 'Marta', campus: 'Norte', cursos: [{ resultado: 'quitado' }, { resultado: 'quitado' }] }))
      .toBe('Quitó a Marta la matrícula de profesor en 2 cursos de Moodle (Norte)');
    expect(contarMatriculaDeTutor('moodle.quitar_cursos_tutor', null)).toMatch(/en 0 cursos/);
  });
});

// ─── 2. Matricular ───────────────────────────────────────────────────────────────
describe('CRM-ISEIE#1003 · matricular en cursos', () => {
  it('vista previa: los cursos del campus, en cuáles ya está y los roles; sin escribir nada', async () => {
    const r = await ver('matricular-moodle');
    expect(r.status).toBe(200);
    const d = r.body.data;
    expect(d).toMatchObject({ project_id: e.norte, activo: true, rol_de_serie: 'editingteacher', falta: null });
    expect(d.roles.map((x) => x.rol)).toEqual(['editingteacher', 'teacher', 'manager']);
    expect(d.cursos.map((c) => c.id)).toEqual([12, 13, 14, 11, 15]);
    const c = porId(d.cursos);
    expect(c[11]).toMatchObject({ ya_esta: true, nombre: 'Logopedia infantil' });
    expect(c[13]).toMatchObject({ ya_esta: false, visible: false, nombre: 'Bienestar & salud', enlace: 'https://norte.campus.test/user/index.php?id=13' });
    expect(escrituras()).toEqual([]);
  });

  it('vista previa: si al servicio del campus le falta la función, se dice antes de intentar', async () => {
    funciones = funciones.filter((f) => f !== 'enrol_manual_enrol_users');
    const r = await ver('matricular-moodle');
    expect(r.body.data.falta).toMatch(/falta «enrol_manual_enrol_users»/);
  });

  it('matricula curso a curso con el id del rol del campus, lo comprueba y lo apunta', async () => {
    const r = await mandar('matricular-moodle', { rol: 'editingteacher', cursos: [12, 14, 11] });
    expect(r.status).toBe(200);
    const d = r.body.data;
    expect(d).toMatchObject({ matriculados: 2, ya_estaban: 1, fallidos: 0, rol_nombre: 'Profesor' });
    const res = porId(d.resultados);
    expect(res[12]).toMatchObject({ resultado: 'matriculado', comprobado: true });
    expect(res[14]).toMatchObject({ resultado: 'matriculado', comprobado: true });
    expect(res[11]).toMatchObject({ resultado: 'ya_estaba' });
    // Una llamada por curso; en el 12 alguien ya es Profesor con el 30 del campus; en el 14, nadie: el 3 de serie.
    const w = escrituras();
    expect(w.map((l) => Number(l.p['enrolments[0][courseid]'])).sort()).toEqual([12, 14]);
    expect(w.find((l) => l.p['enrolments[0][courseid]'] === '12').p).toMatchObject({ 'enrolments[0][roleid]': '30', 'enrolments[0][userid]': String(MARTA), 'enrolments[0][suspend]': '0' });
    expect(w.find((l) => l.p['enrolments[0][courseid]'] === '14').p['enrolments[0][roleid]']).toBe('3');
    const { rows } = await query('SELECT curso_moodle_id, rol, matriculado_por, quitada_at FROM tutor_moodle_matriculas WHERE tutor_id = $1 ORDER BY 1', [e.marta]);
    expect(rows.map((x) => [Number(x.curso_moodle_id), x.rol, x.matriculado_por, x.quitada_at])).toEqual([[12, 'editingteacher', e.super, null], [14, 'editingteacher', e.super, null]]);
    const [reg] = await registro();
    expect(reg.action).toBe('moodle.matricular_tutor');
    expect(reg.details).toMatchObject({ usuario_id: e.marta, project_id: e.norte, rol: 'editingteacher' });
    expect(reg.details.cursos).toHaveLength(3);
    // Nada más que lo de matricular y leer.
    expect(llamadas.every((l) => PERMITIDAS.has(l.f))).toBe(true);
  });

  it('si Moodle no da error pero no sale con el rol, se dice: no se da por hecho', async () => {
    sinEfecto.add(14);
    const r = await mandar('matricular-moodle', { rol: 'teacher', cursos: [14] });
    expect(r.body.data.resultados[0]).toMatchObject({ resultado: 'error' });
    expect(r.body.data.resultados[0].motivo).toMatch(/no sale como «Profesor sin permiso de edición»/);
  });

  it('sin la función en el plugin: cada curso dice qué falta', async () => {
    funciones = funciones.filter((f) => f !== 'enrol_manual_enrol_users');
    const r = await mandar('matricular-moodle', { rol: 'editingteacher', cursos: [14] });
    expect(r.body.data).toMatchObject({ matriculados: 0, fallidos: 1 });
    expect(r.body.data.resultados[0].motivo).toMatch(/actualizar el plugin local_crm/);
    expect((await query('SELECT 1 FROM tutor_moodle_matriculas WHERE tutor_id = $1', [e.marta])).rowCount).toBe(0);
  });

  it('campus caído: nada a medias sin decirlo, cada curso con su error', async () => {
    const antes = process.env.MOODLE_REINTENTOS_BD;
    process.env.MOODLE_REINTENTOS_BD = '0';
    try {
      // La lista de cursos sí llega; al ir a matricular, el campus se cae.
      const llamarOriginal = globalThis.fetch;
      let n = 0;
      vi.stubGlobal('fetch', vi.fn(async (url, opts) => { n += 1; if (n > 1) campusCaido = true; return llamarOriginal(url, opts); }));
      const r = await mandar('matricular-moodle', { rol: 'editingteacher', cursos: [12, 14] });
      vi.stubGlobal('fetch', llamarOriginal);
      expect(r.status).toBe(200);
      expect(r.body.data).toMatchObject({ matriculados: 0, fallidos: 2 });
      expect(r.body.data.resultados[0].motivo).toMatch(/pulsa «Reintentar» en unos minutos/);
    } finally {
      if (antes === undefined) delete process.env.MOODLE_REINTENTOS_BD; else process.env.MOODLE_REINTENTOS_BD = antes;
    }
  });

  it('no se manda a Moodle un curso de otro campus, ni un rol que no es de tutora, ni a un retirado', async () => {
    expect((await mandar('matricular-moodle', { rol: 'editingteacher', cursos: [99] })).status).toBe(400);
    expect((await mandar('matricular-moodle', { rol: 'student', cursos: [12] })).status).toBe(400);
    expect((await mandar('matricular-moodle', { rol: 'editingteacher', cursos: [] })).status).toBe(400);
    expect((await mandar('matricular-moodle', { rol: 'editingteacher', cursos: Array.from({ length: 31 }, (_, i) => i + 2) })).status).toBe(400);
    await retirar();
    expect((await mandar('matricular-moodle', { rol: 'editingteacher', cursos: [12] })).status).toBe(409);
    expect(escrituras()).toEqual([]);
  });
});

// ─── 3. Quitar al retirarlo ──────────────────────────────────────────────────────
describe('CRM-ISEIE#1017 · quitarle los cursos al retirarlo', () => {
  async function prepararMarta() {
    // El CRM la puso en el 12 y en el 14; el 13 es de su formación; el 15 lo puso otro.
    await mandar('matricular-moodle', { rol: 'editingteacher', cursos: [12, 14] });
    gente[13].push({ id: MARTA, roles: [rol(4)] });
    gente[14].find((u) => u.id === MARTA).roles.push(rol(5));   // en el 14 además es alumna
    gente[15].push({ id: MARTA, roles: [rol(30)] });
    await query('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [ids.users]);
    llamadas = [];
  }

  it('vista previa: qué se quita y qué no, con el porqué; solo lee el rol de los que se podrían quitar', async () => {
    await prepararMarta();
    await retirar();
    const r = await ver('quitar-moodle');
    expect(r.status).toBe(200);
    const d = r.body.data;
    expect(d).toMatchObject({ activo: false, falta: null });
    const c = porId(d.cursos);
    expect(c[12]).toMatchObject({ estado: 'se_quita', por: ['crm'], roles: ['Profesor'] });
    expect(c[13]).toMatchObject({ estado: 'se_quita', por: ['formacion'], formaciones: `Bienestar ${MARCA}` });
    expect(c[14]).toMatchObject({ estado: 'no_se_toca' });
    expect(c[14].motivo).toMatch(/También es Estudiante.*a mano/);
    expect(c[11]).toMatchObject({ estado: 'no_se_toca', por: [] });
    expect(c[15]).toMatchObject({ estado: 'no_se_toca', por: [] });
    const leidos = llamadas.filter((l) => l.f === 'core_enrol_get_enrolled_users').map((l) => Number(l.p.courseid)).sort();
    expect(leidos).toEqual([12, 13, 14]);
    expect(escrituras()).toEqual([]);
  });

  it('a un tutor activo, no: primero se retira', async () => {
    await prepararMarta();
    const r = await mandar('quitar-moodle', { cursos: [12] });
    expect(r.status).toBe(409);
    expect(escrituras()).toEqual([]);
  });

  it('quita solo lo que puede, nunca la cuenta, lo comprueba y lo apunta', async () => {
    await prepararMarta();
    await retirar();
    const r = await mandar('quitar-moodle', { cursos: [12, 13, 14, 15] });
    expect(r.status).toBe(200);
    const d = r.body.data;
    expect(d).toMatchObject({ quitados: 2, no_se_tocan: 2, fallidos: 0 });
    const res = porId(d.resultados);
    expect(res[12].resultado).toBe('quitado');
    expect(res[13].resultado).toBe('quitado');
    expect(res[14].resultado).toBe('no_se_toca');
    expect(res[15].resultado).toBe('no_se_toca');
    expect(escrituras().map((l) => [l.f, Number(l.p['enrolments[0][courseid]'])]).sort()).toEqual([
      ['enrol_manual_unenrol_users', 12], ['enrol_manual_unenrol_users', 13],
    ]);
    // Nada de borrar ni suspender cuentas: solo leer y quitar matrículas.
    expect(llamadas.every((l) => PERMITIDAS.has(l.f) && l.f !== 'enrol_manual_enrol_users')).toBe(true);
    expect(gente[14].find((u) => u.id === MARTA)).toBeTruthy();
    const { rows } = await query('SELECT curso_moodle_id, quitada_at, quitada_por FROM tutor_moodle_matriculas WHERE tutor_id = $1 ORDER BY 1', [e.marta]);
    expect(rows.map((x) => [Number(x.curso_moodle_id), x.quitada_at !== null, x.quitada_por])).toEqual([[12, true, e.super], [14, false, null]]);
    const [reg] = await registro();
    expect(reg.action).toBe('moodle.quitar_cursos_tutor');
    expect(reg.details.cursos.map((x) => x.resultado).sort()).toEqual(['no_se_toca', 'no_se_toca', 'quitado', 'quitado']);
  });

  it('campus caído: lo que no se pudo vuelve como fallido y se reintenta', async () => {
    await prepararMarta();
    await retirar();
    const antes = process.env.MOODLE_REINTENTOS_BD;
    process.env.MOODLE_REINTENTOS_BD = '0';
    try {
      campusCaido = true;
      const r1 = await mandar('quitar-moodle', { cursos: [12, 13] });
      expect(r1.status).toBe(200);
      expect(r1.body.data).toMatchObject({ quitados: 0, fallidos: 2 });
      expect(r1.body.data.resultados[0].motivo).toMatch(/pulsa «Reintentar»/);
      const v = await ver('quitar-moodle');
      expect(v.body.data.error).toMatch(/error HTTP 503/);
      campusCaido = false;
      const r2 = await mandar('quitar-moodle', { cursos: [12, 13] });
      expect(r2.body.data).toMatchObject({ quitados: 2, fallidos: 0 });
    } finally {
      if (antes === undefined) delete process.env.MOODLE_REINTENTOS_BD; else process.env.MOODLE_REINTENTOS_BD = antes;
    }
  });

  it('si su matrícula no es manual y sigue en el curso, se dice que se quite a mano', async () => {
    await prepararMarta();
    await retirar();
    noManual.add(12);
    const r = await mandar('quitar-moodle', { cursos: [12] });
    expect(r.body.data.resultados[0]).toMatchObject({ resultado: 'error' });
    expect(r.body.data.resultados[0].motivo).toMatch(/no es manual.*a mano/);
    const { rows } = await query('SELECT quitada_at FROM tutor_moodle_matriculas WHERE tutor_id = $1 AND curso_moodle_id = 12', [e.marta]);
    expect(rows[0].quitada_at).toBeNull();
  });

  it('la lista de sus campus dice si está retirado', async () => {
    await retirar();
    const r = await supertest(app).get(`/api/tutores/${e.marta}/cursos-moodle`).set({ Authorization: e.tokSuper });
    expect(r.body.data.activo).toBe(false);
  });
});

// ─── 4. Quién puede ──────────────────────────────────────────────────────────────
describe('CRM-ISEIE#1003 · quién puede', () => {
  it('sin el permiso, 403; la admin, solo en sus campus; nadie sobre sí mismo', async () => {
    expect((await ver('matricular-moodle', e.norte, e.tokGestora)).status).toBe(403);
    expect((await ver('matricular-moodle', e.norte, e.tokAdmin)).status).toBe(200);
    expect((await ver('matricular-moodle', e.ajeno, e.tokAdmin)).status).toBe(404);
    expect((await mandar('quitar-moodle', { cursos: [12] }, e.ajeno, e.tokAdmin)).status).toBe(404);
    expect(llamadas.filter((l) => l.url.includes('ajeno'))).toEqual([]);
    const tokMarta = `Bearer ${jwt.sign({ userId: e.marta, role: 'tutor' }, process.env.JWT_SECRET)}`;
    expect([403]).toContain((await mandar('matricular-moodle', { rol: 'editingteacher', cursos: [12] }, e.norte, tokMarta)).status);
  });

  it('el permiso está en el catálogo, de serie para admin', async () => {
    const { SECCIONES } = await import('../src/modules/permissions/catalogo.js');
    const acciones = SECCIONES.flatMap((s) => s.recursos).find((x) => x.clave === 'tutores').acciones;
    expect(acciones.find((a) => a.accion === 'matricular_moodle'))
      .toMatchObject({ roles: ['admin'], requiere: ['tutores.gestionar', 'tutores.cursos_moodle'] });
  });
});
