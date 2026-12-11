import {
  describe, it, expect, beforeAll, afterAll, afterEach, vi,
} from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/*
  CRM-ISEIE#1001 (gemela de CRM#1393) · Qué roles del curso cuentan como tutora, por campus y
  desde la pantalla (Integraciones › Moodle), no solo con `MOODLE_ROLES_TUTORA` en el `.env`.

    · «Profesor» y «Profesor sin edición» cuentan siempre; se AÑADEN otros.
    · Lo guardado en el campus manda sobre el `.env` (aunque sea una lista vacía); sin nada
      guardado, vale el `.env` (valor de serie). «Volver al valor de serie» lo borra.
    · Un rol añadido es del equipo, nunca alumno, y no ve todos los grupos (como hoy).
    · Va por campus: lo de un campus no cambia otro.
    · Cada cambio queda en el Registro; guardar la tarjeta del Moodle no lo pisa.
    · El caso de Leo en ICTESS: matriculado como Gestor (`manager`), «Mi campus» no le
      contaba el curso; con `manager` añadido en su campus, sí.
    · ISEIE: el servidor tiene `MOODLE_ROLES_TUTORA=manager`. Con nada guardado en la
      pantalla, «manager» cuenta exactamente como hoy (mismo resultado con la conexión del
      campus que sin ella), y ninguna llamada se queda mirando solo el `.env`.

  Contra la base LOCAL desechable y un Moodle de mentira (`fetch`, sin red).
*/

vi.mock('../src/modules/permissions/permissions.service.js', async (original) => {
  const real = await original();
  const { resolverPermisos } = await import('../src/modules/permissions/resolver.js');
  const superadmin = { ...resolverPermisos({ role: 'superadmin', roles_extra: [], excepciones: {} }), persona: { id: 0, role: 'superadmin', roles_extra: [], active: true } };
  return { ...real, explicarPermisos: (id, ...resto) => (Number(id) === 0 ? Promise.resolve(superadmin) : real.explicarPermisos(id, ...resto)) };
});

const { query } = await import('../src/shared/config/db.js');
const { encrypt } = await import('../src/shared/utils/crypto.js');
const {
  esRolDeTutora, esRolExtraDeTutora, esAlumno, limpiarRolesDeTutora, rolesDeTutoraDelCampus,
} = await import('../src/shared/services/moodle.client.js');
const { alumnosDe, recortadaPorGrupos, veTodosLosGrupos, leerSusCampus } = await import('../src/modules/tutores/tutor.micampus.js');
const { estadoPorRoles } = await import('../src/modules/tutores/tutor.redaccion.js');
const { conexionDelCampus } = await import('../src/modules/tutores/tutor.campus.js');
const { contarRolesDeTutora, listar } = await import('../src/modules/registro/registro.model.js');
const { default: rutas } = await import('../src/modules/integrations/integrations.routes.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const antesEnv = process.env.MOODLE_ROLES_TUTORA;
afterEach(() => {
  if (antesEnv === undefined) delete process.env.MOODLE_ROLES_TUTORA;
  else process.env.MOODLE_ROLES_TUTORA = antesEnv;
});

// ─── 1. Las reglas, sin base ────────────────────────────────────────────────────
describe('#1001 · los roles añadidos de un campus', () => {
  it('se limpian: sin espacios ni repetidos, sin los de siempre y sin los de alumno', () => {
    expect(limpiarRolesDeTutora([' manager ', 'manager', 'editingteacher', 'teacher', 'student', 'guest', 'mal rol', '', 'redactora']))
      .toEqual(['manager', 'redactora']);
    expect(limpiarRolesDeTutora(null)).toEqual([]);
  });

  it('lo guardado en la pantalla manda sobre el .env, aunque sea una lista vacía', () => {
    const env = { MOODLE_ROLES_TUTORA: 'manager' };
    expect(rolesDeTutoraDelCampus({ roles_tutora: ['coursecreator'] }, env)).toEqual({ roles: ['coursecreator'], origen: 'pantalla' });
    expect(rolesDeTutoraDelCampus({ roles_tutora: [] }, env)).toEqual({ roles: [], origen: 'pantalla' });
    expect(rolesDeTutoraDelCampus({}, env)).toEqual({ roles: ['manager'], origen: 'servidor' });
    expect(rolesDeTutoraDelCampus({}, {})).toEqual({ roles: [], origen: 'serie' });
  });

  it('con la conexión de un campus, cuentan sus roles y no los del .env', () => {
    process.env.MOODLE_ROLES_TUTORA = 'manager';
    const ictess = { url: 'https://ictess.test', token: 'x', projectId: 1, rolesTutora: ['coursecreator'] };
    expect(esRolDeTutora('coursecreator', ictess)).toBe(true);
    expect(esRolDeTutora('manager', ictess)).toBe(false);
    expect(esRolDeTutora('editingteacher', ictess)).toBe(true);
    expect(esRolDeTutora('teacher', ictess)).toBe(true);
    expect(esRolDeTutora('student', ictess)).toBe(false);
    // La misma función, sin conexión: el .env, como antes.
    expect(esRolDeTutora('manager')).toBe(true);
  });

  it('una conexión sin `rolesTutora` (hecha a mano) usa el .env, como antes', () => {
    process.env.MOODLE_ROLES_TUTORA = 'manager';
    expect(esRolDeTutora('manager', { url: 'https://a.test', token: 'x' })).toBe(true);
    delete process.env.MOODLE_ROLES_TUTORA;
    expect(esRolDeTutora('manager', { url: 'https://a.test', token: 'x' })).toBe(false);
  });

  it('un rol añadido en el campus nunca es alumno; en otro campus, sí', () => {
    delete process.env.MOODLE_ROLES_TUTORA;
    const conRedactora = { url: 'u', rolesTutora: ['redactora'] };
    const sinNada = { url: 'u', rolesTutora: [] };
    expect(esAlumno({ roles: ['redactora'] }, conRedactora)).toBe(false);
    expect(esAlumno({ roles: ['redactora'] }, sinNada)).toBe(true);
    expect(esAlumno({ roles: ['redactora', 'student'] }, conRedactora)).toBe(true);
    // En `.filter(esAlumno)` llega el índice: el .env.
    expect([{ roles: ['redactora'] }].filter(esAlumno)).toHaveLength(1);
  });

  it('un rol añadido no ve todos los grupos: el Gestor-tutora en un grupo se recorta', () => {
    delete process.env.MOODLE_ROLES_TUTORA;
    const conGestor = { url: 'u', rolesTutora: ['manager'] };
    expect(esRolExtraDeTutora('manager', conGestor)).toBe(true);
    expect(veTodosLosGrupos('manager', conGestor)).toBe(false);
    expect(veTodosLosGrupos('manager')).toBe(true);
    expect(recortadaPorGrupos({ roles: ['manager'], grupos: [7] }, conGestor)).toBe(true);
    expect(recortadaPorGrupos({ roles: ['manager'], grupos: [7] })).toBe(false);
    const yo = { id: 1, roles: ['manager'], grupos: [7] };
    const gente = [yo, { id: 2, roles: ['student'], grupos: [7] }, { id: 3, roles: ['student'], grupos: [8] }];
    expect(alumnosDe(gente, yo, { modo: 1, conexion: conGestor }).map((a) => a.id)).toEqual([2]);
    expect(alumnosDe(gente, yo, { modo: 1 }).map((a) => a.id)).toEqual([2, 3]);
  });

  it('la redactora como Gestor está «lista» solo en el campus que lo añade', () => {
    delete process.env.MOODLE_ROLES_TUTORA;
    expect(estadoPorRoles(['manager'], { url: 'u', rolesTutora: ['manager'] })).toBe('profesora');
    expect(estadoPorRoles(['manager'], { url: 'u', rolesTutora: [] })).toBe('otro_rol');
  });

  it('el Registro lo cuenta en castellano', () => {
    expect(contarRolesDeTutora({
      servicio: 'moodle', project_id: 1,
      antes: { roles: ['manager'], origen: 'servidor' },
      despues: { roles: ['manager', 'coursecreator'], origen: 'pantalla' },
    })).toBe('Cambió los roles que cuentan como tutora en Moodle (campus 1): Profesor y Profesor sin edición, '
      + 'más manager, coursecreator (antes: Profesor y Profesor sin edición, más manager (del servidor))');
    expect(contarRolesDeTutora({
      project_id: 1, antes: { roles: ['manager'], origen: 'pantalla' }, despues: { roles: [], origen: 'serie' },
    })).toBe('Dejó en su valor de serie los roles que cuentan como tutora en Moodle (campus 1): '
      + 'solo Profesor y Profesor sin edición (antes: Profesor y Profesor sin edición, más manager)');
  });
});

// ─── 1b. ISEIE: `MOODLE_ROLES_TUTORA=manager` en el servidor y nada guardado ─────
describe('#1001 · ISEIE sin nada guardado: «manager» cuenta exactamente como hoy', () => {
  // La conexión de un campus que no ha tocado la pantalla: `conexionDelCampus` le pone los
  // roles del `.env` (aquí se construye igual, con `rolesDeTutoraDelCampus`).
  const conexionDeSerie = () => ({ url: 'u', token: 'x', projectId: 1, rolesTutora: rolesDeTutoraDelCampus({}).roles });
  const GENTE = [
    { id: 1, roles: ['manager'], grupos: [7] },
    { id: 2, roles: ['student'], grupos: [7] },
    { id: 3, roles: ['student'], grupos: [8] },
    { id: 4, roles: ['manager', 'student'], grupos: [8] },
    { id: 5, roles: ['teacher'], grupos: [7] },
  ];

  it('con la conexión del campus da lo mismo que sin ella (el .env), rol a rol y función a función', () => {
    process.env.MOODLE_ROLES_TUTORA = 'manager';
    const c = conexionDeSerie();
    expect(c.rolesTutora).toEqual(['manager']);
    for (const rol of ['manager', 'editingteacher', 'teacher', 'student', 'coursecreator', 'guest']) {
      expect(esRolDeTutora(rol, c)).toBe(esRolDeTutora(rol));
      expect(esRolExtraDeTutora(rol, c)).toBe(esRolExtraDeTutora(rol));
      expect(veTodosLosGrupos(rol, c)).toBe(veTodosLosGrupos(rol));
    }
    for (const g of GENTE) {
      expect(esAlumno(g, c)).toBe(esAlumno(g));
      expect(recortadaPorGrupos(g, c)).toBe(recortadaPorGrupos(g));
      expect(alumnosDe(GENTE, g, { modo: 1, conexion: c })).toEqual(alumnosDe(GENTE, g, { modo: 1 }));
    }
    expect(estadoPorRoles(['manager'], c)).toBe(estadoPorRoles(['manager']));
    // Y lo de hoy, escrito: el Gestor es tutora, nunca alumno, y no ve todos los grupos.
    expect(esRolDeTutora('manager', c)).toBe(true);
    expect(esAlumno({ roles: ['manager'] }, c)).toBe(false);
    expect(veTodosLosGrupos('manager', c)).toBe(false);
    expect(estadoPorRoles(['manager'], c)).toBe('profesora');
  });
});

// ─── 2. La pantalla, contra la base ─────────────────────────────────────────────
const MARCA = `t1001${Date.now().toString(36)}`;
const ids = { projects: [], users: [] };
const e = {};

// El Moodle de mentira: Leo (500) es Gestor en el curso 30 y profesor de nada más.
const LEO = 500;
vi.stubGlobal('fetch', vi.fn(async (_url, { body } = {}) => {
  const p = Object.fromEntries(new URLSearchParams(body));
  let r = [];
  if (p.wsfunction === 'core_enrol_get_users_courses') r = [{ id: 30, fullname: 'Curso de Leo', enablecompletion: false }];
  if (p.wsfunction === 'core_enrol_get_enrolled_users') {
    r = [
      { id: LEO, fullname: 'Leo Inventado', roles: [{ shortname: 'manager' }], groups: [] },
      { id: 601, fullname: 'Alumna Uno', roles: [{ shortname: 'student' }], groups: [] },
      { id: 602, fullname: 'Alumno Dos', roles: [{ shortname: 'student' }], groups: [] },
    ];
  }
  if (p.wsfunction === 'mod_assign_get_assignments') r = { courses: [] };
  return { ok: true, status: 200, json: async () => r };
}));

async function crearCampus(nombre, { moodle = true } = {}) {
  const { rows } = await query(
    `INSERT INTO projects (nombre, slug, webhook_api_key, active) VALUES ($1, $2, $3, true) RETURNING id`,
    [`${nombre} ${MARCA}`, `${nombre.toLowerCase()}-${MARCA}`, `k-${MARCA}-${ids.projects.length}`]);
  const id = Number(rows[0].id);
  ids.projects.push(id);
  if (moodle) {
    const enc = encrypt(`token-${nombre}`);
    await query(
      `INSERT INTO project_integrations (project_id, provider, active, encrypted_value, iv, auth_tag, config_public)
       VALUES ($1, 'moodle', true, $2, $3, $4, $5)`,
      [id, enc.encrypted, enc.iv, enc.authTag, JSON.stringify({ url: `https://${nombre.toLowerCase()}.campus.test` })]);
  }
  return id;
}

beforeAll(async () => {
  e.ictess = await crearCampus('Ictess');
  e.otro = await crearCampus('Otro');
  e.sinMoodle = await crearCampus('SinMoodle', { moodle: false });
  const { rows: [u] } = await query(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', 'tutor', true) RETURNING id`,
    [`Leo ${MARCA}`, `leo@${MARCA}.test`]);
  e.leo = Number(u.id);
  ids.users.push(e.leo);
  // Quien cambia los roles: una superadmin de verdad. El Registro exige un usuario que
  // exista (`user_activity_log.user_id`, NOT NULL y con clave ajena); con el id 0 la
  // anotación fallaba en silencio, como debe (nunca rompe el guardado).
  const { rows: [s] } = await query(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', 'superadmin', true) RETURNING id`,
    [`Super ${MARCA}`, `super@${MARCA}.test`]);
  e.superId = Number(s.id);
  ids.users.push(e.superId);
  SUPER.Authorization = `Bearer ${jwt.sign({ userId: e.superId, role: 'superadmin' }, process.env.JWT_SECRET)}`;
  await query(`INSERT INTO tutor_campus (tutor_id, project_id, estado, moodle_user_id) VALUES ($1, $2, 'activa', $3)`, [e.leo, e.ictess, LEO]);
}, 60_000);

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const [sql, p] of [
    [`DELETE FROM user_activity_log WHERE action = 'integracion.moodle.roles_tutora' AND (details->>'project_id')::int = ANY($1::int[])`, [ids.projects]],
    ['DELETE FROM tutor_campus WHERE tutor_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM project_integrations WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]],
  ]) {
    try { await query(sql, p); } catch { /* sigue limpiando */ }
  }
}, 60_000);

const app = express();
app.use(express.json());
app.use('/api/integrations', rutas);
app.use(errorHandler);
// El token se firma en `beforeAll`, con la superadmin que se crea allí.
const SUPER = { Authorization: '' };
const ver = (pid) => supertest(app).get(`/api/integrations/moodle/roles-tutora?projectId=${pid}`).set(SUPER);
const guardar = (pid, roles) => supertest(app).put('/api/integrations/moodle/roles-tutora').set(SUPER).send({ projectId: pid, roles });
const configDe = async (pid) => (await query(`SELECT config_public FROM project_integrations WHERE project_id = $1 AND provider = 'moodle'`, [pid])).rows[0].config_public;

describe('#1001 · Integraciones › Moodle: los roles que cuentan como tutora', () => {
  it('sin nada guardado, enseña los de siempre y el valor de serie (el .env)', async () => {
    process.env.MOODLE_ROLES_TUTORA = 'manager';
    const r = await ver(e.ictess);
    expect(r.status).toBe(200);
    expect(r.body.data.siempre.map((x) => x.rol)).toEqual(['editingteacher', 'teacher']);
    expect(r.body.data).toMatchObject({ anadidos: ['manager'], origen: 'servidor', servidor: ['manager'], guardados: null });
    expect(r.body.data.disponibles.map((x) => x.rol)).toEqual(expect.arrayContaining(['manager', 'coursecreator']));
    delete process.env.MOODLE_ROLES_TUTORA;
    expect((await ver(e.ictess)).body.data).toMatchObject({ anadidos: [], origen: 'serie' });
  });

  it('ISEIE (`MOODLE_ROLES_TUTORA=manager`, nada guardado): el Gestor ve su curso, como hoy', async () => {
    process.env.MOODLE_ROLES_TUTORA = 'manager';
    expect('roles_tutora' in await configDe(e.ictess)).toBe(false);
    expect((await conexionDelCampus(e.ictess)).rolesTutora).toEqual(['manager']);
    const [campus] = await leerSusCampus(e.leo, { conProgreso: false, conMensajes: false });
    expect(campus.error).toBe(null);
    expect(campus.cursos.map((k) => k.id)).toEqual([30]);
    expect(campus.cursos[0].alumnos.map((a) => a.id).sort()).toEqual([601, 602]);
  });

  it('Leo (Gestor) no ve su curso en «Mi campus» hasta que su campus añade «manager»', async () => {
    delete process.env.MOODLE_ROLES_TUTORA;
    let [campus] = await leerSusCampus(e.leo, { conProgreso: false, conMensajes: false });
    expect(campus.error).toBe(null);
    expect(campus.cursos).toHaveLength(0);

    const r = await guardar(e.ictess, ['manager']);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ anadidos: ['manager'], origen: 'pantalla', guardados: ['manager'] });
    expect((await configDe(e.ictess)).roles_tutora).toEqual(['manager']);

    [campus] = await leerSusCampus(e.leo, { conProgreso: false, conMensajes: false });
    expect(campus.cursos.map((k) => k.id)).toEqual([30]);
    // Él no sale entre sus alumnos: un rol añadido es del equipo.
    expect(campus.cursos[0].alumnos.map((a) => a.id).sort()).toEqual([601, 602]);
  });

  it('va por campus: lo de ICTESS no cambia el otro', async () => {
    delete process.env.MOODLE_ROLES_TUTORA;
    await guardar(e.ictess, ['manager']);
    expect((await conexionDelCampus(e.ictess)).rolesTutora).toEqual(['manager']);
    expect((await conexionDelCampus(e.otro)).rolesTutora).toEqual([]);
    expect((await ver(e.otro)).body.data.origen).toBe('serie');
  });

  it('la pantalla manda sobre el .env, también vacía; «valor de serie» lo borra', async () => {
    process.env.MOODLE_ROLES_TUTORA = 'manager';
    expect((await guardar(e.otro, [])).body.data).toMatchObject({ anadidos: [], origen: 'pantalla' });
    expect((await conexionDelCampus(e.otro)).rolesTutora).toEqual([]);
    const r = await guardar(e.otro, null);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ anadidos: ['manager'], origen: 'servidor', guardados: null });
    expect('roles_tutora' in await configDe(e.otro)).toBe(false);
    // Lo demás de la integración sigue ahí.
    expect((await configDe(e.otro)).url).toBe('https://otro.campus.test');
  });

  it('no deja añadir un rol de alumno ni un nombre mal escrito; los de siempre se ignoran', async () => {
    const alumno = await guardar(e.ictess, ['student']);
    expect(alumno.status).toBe(400);
    expect(alumno.body.error).toMatch(/student/);
    expect((await guardar(e.ictess, ['con espacio'])).status).toBe(400);
    expect((await guardar(e.ictess, 'manager')).status).toBe(400);
    const r = await guardar(e.ictess, ['editingteacher', 'manager', 'manager']);
    expect(r.body.data.guardados).toEqual(['manager']);
  });

  it('un campus sin Moodle conectado: 409', async () => {
    expect((await ver(e.sinMoodle)).status).toBe(409);
    expect((await guardar(e.sinMoodle, ['manager'])).status).toBe(409);
  });

  it('cada cambio queda en el Registro, con el antes y el después', async () => {
    delete process.env.MOODLE_ROLES_TUTORA;
    await guardar(e.ictess, null);
    await guardar(e.ictess, ['manager', 'coursecreator']);
    const { rows } = await query(
      `SELECT user_id, details FROM user_activity_log
        WHERE action = 'integracion.moodle.roles_tutora' AND (details->>'project_id')::int = $1
        ORDER BY id DESC LIMIT 1`, [e.ictess]);
    expect(rows[0].user_id).toBe(e.superId);
    expect(rows[0].details).toMatchObject({
      servicio: 'moodle', project_id: e.ictess,
      antes: { roles: [], origen: 'serie' },
      despues: { roles: ['manager', 'coursecreator'], origen: 'pantalla' },
    });
    // Y sale en la pantalla del Registro, contado en castellano y en su campus.
    const lista = await listar({ usuarioId: e.superId, fuentes: ['usuario'], limite: 50, verTodo: true });
    const { filas } = lista;
    const fila = filas.find((f) => f.accion === 'integracion.moodle.roles_tutora');
    expect(fila.resumen).toBe(`Cambió los roles que cuentan como tutora en Moodle (campus ${e.ictess}): `
      + 'Profesor y Profesor sin edición, más manager, coursecreator (antes: solo Profesor y Profesor sin edición)');
    expect(Number(fila.project_id)).toBe(e.ictess);
  });

  it('guardar la tarjeta del Moodle no cambia los roles (ni los pone ni los quita)', async () => {
    await guardar(e.ictess, ['manager']);
    const r = await supertest(app).put('/api/integrations').set(SUPER).send({
      projectId: e.ictess, provider: 'moodle', active: true,
      config_public: { url: 'https://ictess.campus.test', roles_tutora: ['student', 'coursecreator'] },
    });
    expect(r.status).toBe(200);
    expect((await configDe(e.ictess)).roles_tutora).toEqual(['manager']);
    await guardar(e.otro, null);
    await supertest(app).put('/api/integrations').set(SUPER).send({
      projectId: e.otro, provider: 'moodle', active: true,
      config_public: { url: 'https://otro.campus.test', roles_tutora: ['coursecreator'] },
    });
    expect('roles_tutora' in await configDe(e.otro)).toBe(false);
  });
});
