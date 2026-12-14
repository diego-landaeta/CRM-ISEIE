import {
  describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi,
} from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/*
  CRM#1426 / CRM-ISEIE#1018 · En la ficha del tutor, sus cursos de Moodle campus a campus,
  con su rol en cada uno y si ese rol cuenta como tutora EN ESE CAMPUS (CRM#1393).

    · Se decide con la conexión del campus: «Gestor» cuenta en el campus que lo añade y en
      otro no; «Profesor» y «Profesor sin edición», siempre.
    · Matrícula no activa en un curso (no sale entre los activos): sin rol que valga.
    · Por páginas: con muchos cursos, el rol solo de los de la página (una llamada por curso).
    · Lo leído se guarda: abrir otra vez la ficha no vuelve a llamar; «Actualizar», sí.
    · Un curso que falla no tumba los demás; un campus que no contesta como Moodle es un
      error, no «sin cursos».
    · Sin cuenta vinculada o sin Moodle conectado: se dice, sin llamar.
    · Solo quien tiene `tutores.cursos_moodle`, y solo sus campus.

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
const cursosMoodle = await import('../src/modules/tutores/tutor.cursosMoodle.js');
const { default: rutas } = await import('../src/modules/tutores/tutor.routes.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const MARCA = `t1018${Date.now().toString(36)}`;
const ids = { projects: [], users: [] };
const e = {};

// ─── El Moodle de mentira ────────────────────────────────────────────────────────
// Marta (700): Profesor en el 11, Gestor en el 12, alumna en el 13, suspendida en el 14.
const MARTA = 700;
let llamadas = [];
let cursosDeMarta = [];
let rolesPorCurso = {};
let respuestaRara = false;
let campusCaido = false;
let cursoQueFalla = null;

function moodleDeMentira() {
  cursosDeMarta = [
    { id: 11, fullname: 'Logopedia infantil', shortname: 'LOG1', visible: 1 },
    { id: 12, fullname: 'Atención temprana', shortname: 'AT', visible: 1 },
    { id: 13, fullname: 'Bienestar &amp; salud', shortname: 'BS', visible: 0 },
    { id: 14, fullname: 'Curso de verano', shortname: 'CV', visible: 1 },
  ];
  rolesPorCurso = {
    11: [{ id: MARTA, roles: [{ shortname: 'editingteacher', name: '' }] }, { id: 801, roles: [{ shortname: 'student' }] }],
    12: [{ id: MARTA, roles: [{ shortname: 'manager', name: '' }] }],
    13: [{ id: MARTA, roles: [{ shortname: 'student', name: '' }] }],
    14: [{ id: 801, roles: [{ shortname: 'student' }] }],
  };
  respuestaRara = false;
  campusCaido = false;
  cursoQueFalla = null;
  llamadas = [];
}

vi.stubGlobal('fetch', vi.fn(async (url, { body } = {}) => {
  const p = Object.fromEntries(new URLSearchParams(body));
  llamadas.push({ url: String(url), f: p.wsfunction, curso: p.courseid ? Number(p.courseid) : null });
  if (campusCaido) return { ok: false, status: 503, json: async () => ({}), text: async () => '<h1>503</h1>' };
  let r = [];
  if (p.wsfunction === 'core_enrol_get_users_courses') r = respuestaRara ? { hola: 'proxy' } : cursosDeMarta;
  if (p.wsfunction === 'core_enrol_get_enrolled_users') {
    if (Number(p.courseid) === cursoQueFalla) r = { exception: 'dml_exception', errorcode: 'dbconnectionfailed', message: 'Database connection failed' };
    else r = rolesPorCurso[Number(p.courseid)] || [];
  }
  return { ok: true, status: 200, json: async () => r };
}));

async function crearCampus(nombre, { moodle = true, roles } = {}) {
  const { rows } = await query(
    `INSERT INTO projects (nombre, slug, webhook_api_key, active) VALUES ($1, $2, $3, true) RETURNING id`,
    [`${nombre} ${MARCA}`, `${nombre.toLowerCase()}-${MARCA}`, `k-${MARCA}-${ids.projects.length}`]);
  const id = Number(rows[0].id);
  ids.projects.push(id);
  if (moodle) {
    const enc = encrypt(`token-${nombre}`);
    const config = { url: `https://${nombre.toLowerCase()}.campus.test` };
    if (roles) config.roles_tutora = roles;
    await query(
      `INSERT INTO project_integrations (project_id, provider, active, encrypted_value, iv, auth_tag, config_public)
       VALUES ($1, 'moodle', true, $2, $3, $4, $5)`,
      [id, enc.encrypted, enc.iv, enc.authTag, JSON.stringify(config)]);
  }
  return id;
}

async function crearPersona(nombre, role) {
  const { rows: [u] } = await query(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', $3, true) RETURNING id`,
    [`${nombre} ${MARCA}`, `${nombre.toLowerCase()}@${MARCA}.test`, role]);
  ids.users.push(Number(u.id));
  return Number(u.id);
}

const antesEnv = { ...process.env };
beforeAll(async () => {
  delete process.env.MOODLE_ROLES_TUTORA;
  // ISEIE: «Gestor» cuenta como tutora. El otro campus no lo añade.
  e.conGestor = await crearCampus('ConGestor', { roles: ['manager'] });
  e.sinGestor = await crearCampus('SinGestor', { roles: [] });
  e.sinMoodle = await crearCampus('SinMoodle', { moodle: false });
  e.ajeno = await crearCampus('Ajeno', { roles: [] });
  e.marta = await crearPersona('Marta', 'tutor');
  e.noTutor = await crearPersona('Comercial', 'gestor');
  e.super = await crearPersona('Super', 'superadmin');
  e.admin = await crearPersona('Admin', 'admin');
  e.gestora = await crearPersona('Gestora', 'gestor');
  for (const pid of [e.conGestor, e.sinGestor, e.sinMoodle, e.ajeno]) {
    // Sus campus se le ponen en su ficha (`user_projects`); la matrícula, en `tutor_campus`.
    await query('INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true)', [e.marta, pid]);
    await query(`INSERT INTO tutor_campus (tutor_id, project_id, estado, moodle_user_id) VALUES ($1, $2, 'activa', $3)`,
      [e.marta, pid, pid === e.sinMoodle ? null : MARTA]);
  }
  // La admin lleva dos de los cuatro campus de Marta.
  for (const pid of [e.conGestor, e.sinGestor]) {
    await query('INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true)', [e.admin, pid]);
  }
  e.tokSuper = `Bearer ${jwt.sign({ userId: e.super, role: 'superadmin' }, process.env.JWT_SECRET)}`;
  e.tokAdmin = `Bearer ${jwt.sign({ userId: e.admin, role: 'admin' }, process.env.JWT_SECRET)}`;
  e.tokGestora = `Bearer ${jwt.sign({ userId: e.gestora, role: 'gestor' }, process.env.JWT_SECRET)}`;
}, 60_000);

afterAll(async () => {
  vi.unstubAllGlobals();
  process.env = antesEnv;
  for (const [sql, p] of [
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM tutor_campus WHERE tutor_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM project_integrations WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]],
  ]) {
    try { await query(sql, p); } catch { /* sigue limpiando */ }
  }
}, 60_000);

beforeEach(() => { moodleDeMentira(); cursosMoodle.olvidarLoLeido(); });
afterEach(() => { delete process.env.TUTORES_CURSOS_MOODLE_POR_PAGINA; delete process.env.TUTORES_CURSOS_MOODLE_CACHE_MS; });

const app = express();
app.use(express.json());
app.use('/api/tutores', rutas);
app.use(errorHandler);
const pedir = (ruta, tok = e.tokSuper) => supertest(app).get(`/api/tutores${ruta}`).set({ Authorization: tok });
const cursos = (pid, extra = '', tok) => pedir(`/${e.marta}/campus/${pid}/cursos-moodle${extra}`, tok);
const porId = (lista) => Object.fromEntries(lista.map((c) => [c.id, c]));

// ─── 1. Sin base: el rol como se enseña ─────────────────────────────────────────
describe('CRM-ISEIE#1018 · el rol de Moodle tal como sale en la ficha', () => {
  it('nombre en español de los de serie; cuenta o no según el campus', () => {
    const conGestor = { url: 'u', rolesTutora: ['manager'] };
    const sinNada = { url: 'u', rolesTutora: [] };
    expect(cursosMoodle.rolParaMostrar({ shortname: 'editingteacher', name: '' }, sinNada))
      .toMatchObject({ rol: 'editingteacher', nombre: 'Profesor', cuenta: true, anadido: false });
    expect(cursosMoodle.rolParaMostrar({ shortname: 'teacher' }, sinNada))
      .toMatchObject({ nombre: 'Profesor sin permiso de edición', cuenta: true });
    expect(cursosMoodle.rolParaMostrar({ shortname: 'manager' }, conGestor)).toMatchObject({ nombre: 'Gestor', cuenta: true, anadido: true });
    expect(cursosMoodle.rolParaMostrar({ shortname: 'manager' }, sinNada)).toMatchObject({ nombre: 'Gestor', cuenta: false, anadido: false });
    // Un rol propio del campus: el nombre que le dio el campus.
    expect(cursosMoodle.rolParaMostrar({ shortname: 'tutorx', name: 'Tutora &amp; guía' }, { url: 'u', rolesTutora: ['tutorx'] }))
      .toMatchObject({ nombre: 'Tutora & guía', cuenta: true, anadido: true });
    expect(cursosMoodle.rolParaMostrar({ shortname: 'student' }, conGestor)).toMatchObject({ cuenta: false });
    // QA: el de alumno sale en español, como «Profesor» o «Gestor», no con su nombre corto.
    expect(cursosMoodle.rolParaMostrar({ shortname: 'student', name: '' }, sinNada)).toMatchObject({ nombre: 'Estudiante', cuenta: false });
    expect(cursosMoodle.rolParaMostrar({ shortname: 'guest' }, sinNada)).toMatchObject({ nombre: 'Invitado' });
  });

  it('páginas y caché: valores de serie y con el .env', () => {
    expect(cursosMoodle.porPagina({})).toBe(20);
    expect(cursosMoodle.porPagina({ TUTORES_CURSOS_MOODLE_POR_PAGINA: '500' })).toBe(50);
    expect(cursosMoodle.porPagina({ TUTORES_CURSOS_MOODLE_POR_PAGINA: 'x' })).toBe(20);
    expect(cursosMoodle.cacheMs({})).toBe(600000);
  });
});

// ─── 2. Contra la base ───────────────────────────────────────────────────────────
describe('CRM-ISEIE#1018 · sus cursos en un campus', () => {
  it('cada curso con su rol y si cuenta como tutora en ESE campus', async () => {
    const r = await cursos(e.conGestor);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ project_id: e.conGestor, estado: 'activa', total: 4, pagina: 1, paginas: 1 });
    const c = porId(r.body.data.cursos);
    expect(c[11]).toMatchObject({ nombre: 'Logopedia infantil', activa: true, cuenta_como_tutora: true, error: null });
    expect(c[11].roles).toMatchObject([{ rol: 'editingteacher', nombre: 'Profesor', cuenta: true, anadido: false }]);
    expect(c[11].enlace).toBe('https://congestor.campus.test/user/index.php?id=11');
    expect(c[12]).toMatchObject({ cuenta_como_tutora: true });
    expect(c[12].roles[0]).toMatchObject({ rol: 'manager', nombre: 'Gestor', anadido: true });
    expect(c[13]).toMatchObject({ nombre: 'Bienestar & salud', visible: false, cuenta_como_tutora: false });
    // No sale entre los matriculados activos: matrícula no activa, sin rol.
    expect(c[14]).toMatchObject({ activa: false, roles: [], cuenta_como_tutora: false });
    // Ordenados por nombre.
    expect(r.body.data.cursos.map((k) => k.id)).toEqual([12, 13, 14, 11]);
  });

  it('el mismo Gestor no cuenta en el campus que no lo añade', async () => {
    const r = await cursos(e.sinGestor);
    expect(porId(r.body.data.cursos)[12]).toMatchObject({ cuenta_como_tutora: false });
    expect(porId(r.body.data.cursos)[12].roles[0]).toMatchObject({ rol: 'manager', cuenta: false });
  });

  it('por páginas: el rol solo de los cursos de la página, una llamada por curso', async () => {
    process.env.TUTORES_CURSOS_MOODLE_POR_PAGINA = '2';
    const p1 = await cursos(e.conGestor);
    expect(p1.body.data).toMatchObject({ total: 4, pagina: 1, paginas: 2, por_pagina: 2 });
    expect(p1.body.data.cursos.map((k) => k.id)).toEqual([12, 13]);
    expect(llamadas.filter((l) => l.f === 'core_enrol_get_enrolled_users').map((l) => l.curso).sort()).toEqual([12, 13]);
    llamadas = [];
    const p2 = await cursos(e.conGestor, '?pagina=2');
    expect(p2.body.data.cursos.map((k) => k.id)).toEqual([14, 11]);
    // La lista de cursos ya estaba: solo los roles de los dos nuevos.
    expect(llamadas.map((l) => l.f)).toEqual(['core_enrol_get_enrolled_users', 'core_enrol_get_enrolled_users']);
    // Una página que no existe: la última.
    expect((await cursos(e.conGestor, '?pagina=9')).body.data.pagina).toBe(2);
    expect((await cursos(e.conGestor, '?pagina=0')).status).toBe(400);
  });

  it('lo leído se guarda: abrir otra vez no llama; «Actualizar» vuelve a leer', async () => {
    await cursos(e.conGestor);
    const antes = llamadas.length;
    expect(antes).toBe(5);
    await cursos(e.conGestor);
    expect(llamadas.length).toBe(antes);
    rolesPorCurso[13] = [{ id: MARTA, roles: [{ shortname: 'teacher' }] }];
    const r = await cursos(e.conGestor, '?actualizar=1');
    expect(llamadas.length).toBe(antes * 2);
    expect(porId(r.body.data.cursos)[13]).toMatchObject({ cuenta_como_tutora: true });
  });

  it('un curso que falla no tumba los demás, y no se guarda', async () => {
    cursoQueFalla = 12;
    const r = await cursos(e.conGestor);
    const c = porId(r.body.data.cursos);
    expect(c[12]).toMatchObject({ roles: null, cuenta_como_tutora: null, activa: null });
    expect(c[12].error).toBeTruthy();
    expect(c[11]).toMatchObject({ cuenta_como_tutora: true });
    cursoQueFalla = null;
    llamadas = [];
    const otra = await cursos(e.conGestor);
    expect(llamadas.map((l) => l.curso)).toEqual([12]);
    expect(porId(otra.body.data.cursos)[12]).toMatchObject({ cuenta_como_tutora: true });
  });

  it('QA: un campus caído (503) dice qué hacer, no solo el código', async () => {
    campusCaido = true;
    const antes = process.env.MOODLE_REINTENTOS_BD;
    process.env.MOODLE_REINTENTOS_BD = '0';
    try {
      const r = await cursos(e.conGestor);
      expect(r.status).toBe(200);
      expect(r.body.data.error).toMatch(/error HTTP 503/);
      expect(r.body.data.error).toMatch(/pulsa «Reintentar» en unos minutos/);
      expect(r.body.data.cursos).toEqual([]);
    } finally {
      if (antes === undefined) delete process.env.MOODLE_REINTENTOS_BD; else process.env.MOODLE_REINTENTOS_BD = antes;
    }
  });

  it('un campus que no contesta como Moodle es un error, no «sin cursos»', async () => {
    respuestaRara = true;
    const r = await cursos(e.conGestor);
    expect(r.status).toBe(200);
    expect(r.body.data.error).toMatch(/no ha contestado como un Moodle/);
    expect(r.body.data.cursos).toEqual([]);
  });

  it('sin cuenta vinculada o sin Moodle conectado: se dice, sin llamar', async () => {
    const r = await cursos(e.sinMoodle);
    expect(r.body.data.aviso).toMatch(/Sin cuenta de Moodle vinculada/);
    await query('UPDATE tutor_campus SET moodle_user_id = $3 WHERE tutor_id = $1 AND project_id = $2', [e.marta, e.sinMoodle, MARTA]);
    const r2 = await cursos(e.sinMoodle);
    expect(r2.body.data.aviso).toMatch(/no tiene su Moodle conectado/);
    await query('UPDATE tutor_campus SET moodle_user_id = NULL WHERE tutor_id = $1 AND project_id = $2', [e.marta, e.sinMoodle]);
    expect(llamadas).toEqual([]);
  });

  it('la lista de sus campus no llama a Moodle', async () => {
    const r = await pedir(`/${e.marta}/cursos-moodle`);
    expect(r.status).toBe(200);
    const porCampus = Object.fromEntries(r.body.data.campus.map((c) => [c.project_id, c]));
    expect(porCampus[e.conGestor]).toMatchObject({ estado: 'activa', campus_conectado: true, con_cuenta: true });
    expect(porCampus[e.sinMoodle]).toMatchObject({ campus_conectado: false, con_cuenta: false });
    expect(llamadas).toEqual([]);
  });
});

describe('CRM-ISEIE#1018 · quién lo ve', () => {
  it('la admin: solo sus campus; uno de otra empresa, «no encontrado»', async () => {
    const r = await pedir(`/${e.marta}/cursos-moodle`, e.tokAdmin);
    expect(r.status).toBe(200);
    expect(r.body.data.campus.map((c) => c.project_id).sort()).toEqual([e.conGestor, e.sinGestor].sort());
    expect((await cursos(e.conGestor, '', e.tokAdmin)).status).toBe(200);
    expect((await cursos(e.ajeno, '', e.tokAdmin)).status).toBe(404);
    expect(llamadas.filter((l) => l.url.includes('ajeno'))).toEqual([]);
  });

  it('sin el permiso, 403; quien no es tutor, 404; un campus que no tiene, 409', async () => {
    expect((await pedir(`/${e.marta}/cursos-moodle`, e.tokGestora)).status).toBe(403);
    expect((await pedir(`/${e.noTutor}/cursos-moodle`)).status).toBe(404);
    const otro = await crearCampus('Suelto');
    expect((await pedir(`/${e.marta}/campus/${otro}/cursos-moodle`)).status).toBe(409);
  });

  it('el permiso está en el catálogo, de serie para admin', async () => {
    const { SECCIONES } = await import('../src/modules/permissions/catalogo.js');
    const acciones = SECCIONES.flatMap((s) => s.recursos).find((x) => x.clave === 'tutores').acciones;
    expect(acciones.find((a) => a.accion === 'cursos_moodle')).toMatchObject({ roles: ['admin'], requiere: ['tutores.gestionar'] });
  });
});
