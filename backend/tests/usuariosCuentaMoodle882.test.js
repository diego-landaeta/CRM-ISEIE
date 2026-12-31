import {
  describe, it, expect, beforeAll, afterAll, vi,
} from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import { query } from '../src/shared/config/db.js';
import { encrypt } from '../src/shared/utils/crypto.js';
import * as campus from '../src/modules/tutores/tutor.campus.js';
import userRoutes from '../src/modules/users/user.routes.js';
import { errorHandler } from '../src/shared/middleware/errorHandler.js';

/*
  CRM-ISEIE#882 · «Cuenta de Moodle por campus» en la ficha de Usuarios.

    · Vale para cualquier rol que use «Mi campus» (aquí, una administradora con «Mi campus de
      administración»), no solo para tutoras; quien no lo usa (un gestor), no tiene nada que enlazar.
    · El permiso es `users.edit`; solo en campus de quien pide.
    · La cuenta de administración del sitio solo se enlaza confirmando la excepción, y quién y
      cuándo quedan en `tutor_campus` y en el Registro (`user_activity_log`). Sin migración.
    · Desenlazar también queda en el Registro.

  Contra la base local, con un Moodle de mentira (sin red).
*/

const marca = `t882${Date.now()}`;
const ids = { users: [], projects: [], issuers: [] };
let hayBase = true;
let porQueNo = null;
const e = {};

// Campus con plugin 1.10.2: el 5 es la administradora del sitio y da clase (curso 100); el 10 es una profesora
// normal con otro correo; el 20, una alumna; el 3, el usuario del servicio (el del token).
const USUARIOS = {
  3: { id: 3, email: 'crm@c.test', username: 'crm_servicio', fullname: 'crm_servicio', suspended: 0 },
  5: { id: 5, email: 'barbara.admin@c.test', username: 'barbara.admin', fullname: 'Barbara Admin', suspended: 0 },
  10: { id: 10, email: 'ana@c.test', username: 'ana.prof', fullname: 'Ana Profe', suspended: 0 },
  20: { id: 20, email: 'alumna@c.test', username: 'alumna', fullname: 'Alumna', suspended: 0 },
};
// Lo que cambia entre pruebas: si el plugin es el 1.21.0 y la lista «Administradoras que dan clase».
const plugin = { nuevo: true, permitidas: new Set(), rechazo: null };
const moodleFalso = vi.fn(async (_url, { body }) => {
  const p = new URLSearchParams(body);
  const json = (datos) => ({ ok: true, status: 200, json: async () => datos });
  if (p.get('wstoken') !== 'token-c') return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token' });
  switch (p.get('wsfunction')) {
    case 'core_webservice_get_site_info':
      return json({ sitename: 'Campus', userid: 3, userissiteadmin: false });
    case 'core_user_get_users_by_field': {
      const u = Object.values(USUARIOS).find((x) => String(x[p.get('field')]) === p.get('values[0]'));
      return json(u ? [u] : []);
    }
    case 'core_enrol_get_users_courses':
      return json([5, 10].includes(Number(p.get('userid'))) ? [{ id: 100, fullname: 'Curso 100' }] : []);
    case 'core_enrol_get_enrolled_users':
      return json([
        { id: 5, roles: [{ shortname: 'editingteacher' }] },
        { id: 10, roles: [{ shortname: 'editingteacher' }] },
        { id: 20, roles: [{ shortname: 'student' }] },
      ]);
    case 'local_crm_cuenta': {
      const id = Number(p.get('userid'));
      return json({ existe: Boolean(USUARIOS[id]), siteadmin: id === 5, permitida: plugin.permitidas.has(id) });
    }
    case 'local_crm_buscar_cuentas': {
      if (!plugin.nuevo) return json({ exception: 'x', errorcode: 'accessexception', message: 'Access control exception' });
      const t = p.get('texto').toLowerCase();
      return json({
        hay_mas: false,
        cuentas: [5, 10].map((id) => USUARIOS[id]).filter((u) => `${u.fullname} ${u.username} ${u.email}`.toLowerCase().includes(t))
          .map((u) => ({ id: u.id, nombre: u.fullname, usuario: u.username, correo: u.email, suspendida: false, siteadmin: u.id === 5, permitida: plugin.permitidas.has(u.id) })),
      });
    }
    case 'local_crm_admin_tutora_permitir': {
      if (!plugin.nuevo) return json({ exception: 'x', errorcode: 'accessexception', message: 'Access control exception' });
      if (plugin.rechazo) return json({ exception: 'moodle_exception', errorcode: plugin.rechazo, message: 'No' });
      const id = Number(p.get('userid'));
      if (p.get('permitir') === '1') plugin.permitidas.add(id); else plugin.permitidas.delete(id);
      return json({ permitida: plugin.permitidas.has(id), cambiado: true });
    }
    default:
      return json({ exception: 'moodle_exception', errorcode: 'accessexception', message: 'Access control exception' });
  }
});

async function crearUsuario(role, extra = '') {
  const { rows } = await query(
    `INSERT INTO users (nombre, email, password_hash, role, active)
     VALUES ($1, $2, 'x', $3, true) RETURNING id`,
    [`${role}${extra} ${marca}`, `${role}${extra}.${ids.users.length}.${marca}@test.local`, role]);
  ids.users.push(rows[0].id);
  return Number(rows[0].id);
}

async function crearCampus(nombre, issuerId, conMoodle = true) {
  const { rows } = await query(
    `INSERT INTO projects (nombre, slug, webhook_api_key, active, sociedad_emisora_id)
     VALUES ($1, $2, $3, true, $4) RETURNING id`,
    [`${nombre} ${marca}`, `${nombre.toLowerCase()}-${marca}`, `k-${marca}-${ids.projects.length}`, issuerId]);
  const id = Number(rows[0].id);
  ids.projects.push(id);
  if (conMoodle) {
    const enc = encrypt('token-c');
    await query(
      `INSERT INTO project_integrations (project_id, provider, active, encrypted_value, iv, auth_tag, config_public)
       VALUES ($1, 'moodle', true, $2, $3, $4, $5)`,
      [id, enc.encrypted, enc.iv, enc.authTag, JSON.stringify({ url: 'https://campus.prueba.local' })]);
  }
  return id;
}

const darCampus = (userId, projectId) => query(
  'INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true) ON CONFLICT DO NOTHING', [userId, projectId]);

const fila = async (userId, projectId) => (await query(
  'SELECT moodle_user_id, admin_sitio_excepcion_at, admin_sitio_excepcion_por FROM tutor_campus WHERE tutor_id = $1 AND project_id = $2',
  [userId, projectId])).rows[0];
const registro = async (accion, quien) => (await query(
  'SELECT user_id, details, created_at FROM user_activity_log WHERE action = $1 AND user_id = $2 ORDER BY id', [accion, quien])).rows;

beforeAll(async () => {
  try {
    vi.stubGlobal('fetch', moodleFalso);
    const { rows: [emp] } = await query(
      `INSERT INTO invoice_issuers (razon_social, nif, pais, activo) VALUES ($1, $2, 'España', true) RETURNING id`,
      [`Empresa ${marca}`, `E${marca}`.slice(0, 20)]);
    ids.issuers.push(emp.id);
    const { rows: [emp2] } = await query(
      `INSERT INTO invoice_issuers (razon_social, nif, pais, activo) VALUES ($1, $2, 'España', true) RETURNING id`,
      [`Otra ${marca}`, `O${marca}`.slice(0, 20)]);
    ids.issuers.push(emp2.id);
    e.campus = await crearCampus('CampusC', emp.id);
    e.sinMoodle = await crearCampus('SinMoodle', emp.id, false);
    e.otro = await crearCampus('CampusOtro', emp2.id);
    e.actor = await crearUsuario('admin', 'actor');       // quien enlaza: admin de la empresa, con users.edit
    e.soporte = await crearUsuario('soporte');
    e.sinPermiso = await crearUsuario('tutor', 'sinperm'); // no tiene users.edit
    e.otroAdmin = await crearUsuario('admin', 'otro');     // admin de OTRA empresa
    for (const u of [e.actor]) { await darCampus(u, e.campus); await darCampus(u, e.sinMoodle); }
    await darCampus(e.otroAdmin, e.otro);
    // Barbara: administradora con «Mi campus de administración», su correo del CRM no es el de Moodle.
    e.barbara = await crearUsuario('admin', 'barbara');
    await campus.asignarCampus(e.barbara, e.campus);
    await campus.asignarCampus(e.barbara, e.sinMoodle);
    await campus.comprobarTutor(e.barbara);
    // Un gestor: no usa «Mi campus».
    e.gestor = await crearUsuario('gestor');
    await campus.asignarCampus(e.gestor, e.campus);
  } catch (err) {
    hayBase = false;
    porQueNo = err.message;
  }
});

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const [sql, p] of [
    ['DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM tutor_campus WHERE tutor_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM tutor_empresas WHERE tutor_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM project_integrations WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', [ids.issuers]],
  ]) {
    try { await query(sql, p); } catch { /* sigue limpiando */ }
  }
});

const app = express();
app.use(express.json());
app.use('/api/users', userRoutes);
app.use(errorHandler);
const pide = (user) => {
  const token = jwt.sign(user, process.env.JWT_SECRET);
  return {
    get: (u) => supertest(app).get(u).set('Authorization', `Bearer ${token}`),
    post: (u, b = {}) => supertest(app).post(u).send(b).set('Authorization', `Bearer ${token}`),
  };
};
const comoActor = () => pide({ userId: e.actor, role: 'admin' });
const base = (id, projectId) => `/api/users/${id}/moodle-campus${projectId ? `/${projectId}` : ''}`;

describe('hay base', () => {
  it('contra la que probar', () => { expect(hayBase, porQueNo || '').toBe(true); });
});

describe('#882 · cuenta de Moodle por campus, en la ficha de Usuarios', () => {
  it('quien no tiene «Editar usuarios» no ve ni toca nada (403)', async () => {
    if (!hayBase) return;
    const t = pide({ userId: e.sinPermiso, role: 'tutor' });
    expect((await t.get(base(e.barbara))).status).toBe(403);
    expect((await t.get(`${base(e.barbara, e.campus)}/buscar-cuenta?q=ana@c.test`)).status).toBe(403);
    expect((await t.post(`${base(e.barbara, e.campus)}/vincular`, { moodleUserId: 10 })).status).toBe(403);
    expect((await t.post(`${base(e.barbara, e.campus)}/desvincular`)).status).toBe(403);
    expect((await fila(e.barbara, e.campus)).moodle_user_id).toBeNull();
  });

  it('el estado de cada campus conectado: sin cuenta o pendiente, y los campus sin Moodle no salen', async () => {
    if (!hayBase) return;
    const r = await comoActor().get(base(e.barbara));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.aplica).toBe(true);
    expect(r.body.data.campus.map((c) => c.project_id)).toEqual([e.campus]);
    expect(r.body.data.campus[0]).toMatchObject({ gestionable: true, estado: 'pendiente', cuenta: null, admin_sitio_excepcion: false });
  });

  it('quien no usa «Mi campus» (un gestor): nada que enlazar', async () => {
    if (!hayBase) return;
    const r = await comoActor().get(base(e.gestor));
    expect(r.body.data).toEqual({ aplica: false, campus: [] });
    const v = await comoActor().post(`${base(e.gestor, e.campus)}/vincular`, { moodleUserId: 10 });
    expect(v.status).toBe(409);
    expect(v.body.code).toBe('NO_USA_MI_CAMPUS');
    expect((await comoActor().get(`${base(e.gestor, e.campus)}/buscar-cuenta?q=ana@c.test`)).status).toBe(409);
  });

  it('un campus que no es de quien pide: 403 (y su estado, sin la cuenta)', async () => {
    if (!hayBase) return;
    const otro = pide({ userId: e.otroAdmin, role: 'admin' });
    expect((await otro.post(`${base(e.barbara, e.campus)}/vincular`, { moodleUserId: 10 })).status).toBe(403);
    expect((await otro.get(`${base(e.barbara, e.campus)}/buscar-cuenta?q=ana@c.test`)).status).toBe(403);
    expect((await otro.post(`${base(e.barbara, e.campus)}/desvincular`)).status).toBe(403);
    expect((await fila(e.barbara, e.campus)).moodle_user_id).toBeNull();
  });

  it('buscar solo por correo: una cuenta de profesora se ofrece; un texto que no es correo, 400', async () => {
    if (!hayBase) return;
    const a = comoActor();
    const ana = await a.get(`${base(e.barbara, e.campus)}/buscar-cuenta?q=ana@c.test`);
    expect(ana.status, JSON.stringify(ana.body)).toBe(200);
    expect(ana.body.data).toEqual({ id: 10, nombre: 'Ana Profe', email: 'ana@c.test', suspendido: false });
    expect((await a.get(`${base(e.barbara, e.campus)}/buscar-cuenta?q=nadie@c.test`)).body.data).toBeNull();
    expect((await a.get(`${base(e.barbara, e.campus)}/buscar-cuenta?q=ana.prof`)).status).toBe(400);
  });

  it('la cuenta de administración del sitio no se enlaza sin confirmar la excepción (409 con la cuenta y el aviso)', async () => {
    if (!hayBase) return;
    const r = await comoActor().post(`${base(e.barbara, e.campus)}/vincular`, { moodleUserId: 5 });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('ADMIN_DEL_SITIO');
    expect(r.body.data.cuenta).toMatchObject({ id: 5, nombre: 'Barbara Admin' });
    expect(r.body.data.aviso).toMatch(/administración del sitio/);
    // Ni un `"true"` o un `1` valen como confirmación.
    expect((await comoActor().post(`${base(e.barbara, e.campus)}/vincular`, { moodleUserId: 5, excepcionAdminDelSitio: 'true' })).status).toBe(409);
    expect((await fila(e.barbara, e.campus)).moodle_user_id).toBeNull();
    expect(await registro('moodle.enlazar_cuenta_admin', e.actor)).toHaveLength(0);
  });

  it('con la excepción confirmada se enlaza; quién y cuándo, en la ficha y en el Registro; sale la cuenta con nombre y usuario', async () => {
    if (!hayBase) return;
    const r = await comoActor().post(`${base(e.barbara, e.campus)}/vincular`, { moodleUserId: 5, excepcionAdminDelSitio: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.admin_del_sitio).toBe(true);
    expect(r.body.data.campus[0]).toMatchObject({
      estado: 'enlazada', moodle_user_id: 5, admin_sitio_excepcion: true,
      cuenta: { id: 5, nombre: 'Barbara Admin', usuario: 'barbara.admin' },
    });
    expect(r.body.data.campus[0].admin_sitio_excepcion_por).toContain('actor');
    const f = await fila(e.barbara, e.campus);
    expect(Number(f.moodle_user_id)).toBe(5);
    expect(Number(f.admin_sitio_excepcion_por)).toBe(e.actor);
    expect(f.admin_sitio_excepcion_at).not.toBeNull();
    const reg = await registro('moodle.enlazar_cuenta_admin', e.actor);
    expect(reg).toHaveLength(1);
    expect(reg[0].details).toMatchObject({ usuario_id: e.barbara, project_id: e.campus, moodle_user_id: 5, excepcion_admin_del_sitio: true });
    expect(reg[0].created_at).toBeTruthy();
  });

  it('desenlazar: olvida la cuenta, quita la excepción y queda en el Registro', async () => {
    if (!hayBase) return;
    const r = await comoActor().post(`${base(e.barbara, e.campus)}/desvincular`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.campus[0]).toMatchObject({ estado: 'sin_cuenta', cuenta: null, admin_sitio_excepcion: false });
    expect(await fila(e.barbara, e.campus)).toMatchObject({ moodle_user_id: null, admin_sitio_excepcion_at: null, admin_sitio_excepcion_por: null });
    const reg = await registro('moodle.desenlazar_cuenta', e.actor);
    expect(reg).toHaveLength(1);
    expect(reg[0].details).toMatchObject({ usuario_id: e.barbara, project_id: e.campus, moodle_user_id: 5, tenia_excepcion_admin_del_sitio: true });
  });

  it('una cuenta normal se enlaza sin excepción y el Registro lo dice como enlace normal; se ve en la lista del Registro', async () => {
    if (!hayBase) return;
    const r = await comoActor().post(`${base(e.barbara, e.campus)}/vincular`, { moodleUserId: 10 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.admin_del_sitio).toBe(false);
    expect(r.body.data.campus[0]).toMatchObject({ estado: 'enlazada', admin_sitio_excepcion: false, cuenta: { id: 10, usuario: 'ana.prof' } });
    const reg = await registro('moodle.enlazar_cuenta', e.actor);
    expect(reg).toHaveLength(1);
    expect(reg[0].details.excepcion_admin_del_sitio).toBe(false);
    const { listar } = await import('../src/modules/registro/registro.model.js');
    const lista = await listar({ usuarioId: e.actor, fuentes: ['usuario'], limite: 50, verTodo: true });
    const filas = lista.filas || lista;
    expect(filas.some((f) => f.accion === 'moodle.enlazar_cuenta' && /Enlazó a .*cuenta de Moodle Ana Profe/.test(f.resumen))).toBe(true);
  });

  it('la cuenta del token del CRM y una alumna no se enlazan; ni con la excepción', async () => {
    if (!hayBase) return;
    expect((await comoActor().post(`${base(e.barbara, e.campus)}/vincular`, { moodleUserId: 3, excepcionAdminDelSitio: true })).status).toBe(409);
    expect((await comoActor().post(`${base(e.barbara, e.campus)}/vincular`, { moodleUserId: 20, excepcionAdminDelSitio: true })).status).toBe(409);
  });

  it('#1002 (gemela de CRM#1394): de un campus que no puede gestionar, solo el estado: ni sus cursos ni «Sin cursos» (QA ronda 1)', async () => {
    if (!hayBase) return;
    // Bárbara también en el campus de la otra empresa, con cuenta, 0 cursos como tutora y 2 como alumna
    // (ahí le saldría «Sin cursos»), contados hace un momento para que abrir la ficha no vuelva a contar.
    await campus.asignarCampus(e.barbara, e.otro);
    await query(
      `UPDATE tutor_campus SET estado = 'activa', moodle_user_id = 77, cursos_tutora = 0, cursos_matriculada = 2,
              cursos_contados_at = NOW(), comprobado_at = NOW()
        WHERE tutor_id = $1 AND project_id = $2`, [e.barbara, e.otro]);
    try {
      const r = await comoActor().get(base(e.barbara));
      expect(r.status).toBe(200);
      const ajeno = r.body.data.campus.find((c) => c.project_id === e.otro);
      expect(ajeno).toMatchObject({ gestionable: false, moodle_user_id: null, cursos_tutora: null, cursos_matriculada: null, sin_cursos: false });
    } finally {
      await query('DELETE FROM tutor_campus WHERE tutor_id = $1 AND project_id = $2', [e.barbara, e.otro]);
    }
  });

  it('buscar por nombre o usuario: las que dan clase, con quién es administradora; con un plugin anterior o menos de 3 letras, se dice', async () => {
    if (!hayBase) return;
    const a = comoActor();
    const u = `${base(e.barbara, e.campus)}/buscar-cuentas?q=`;
    const ana = await a.get(`${u}${encodeURIComponent('  ana   profe ')}`);
    expect(ana.status, JSON.stringify(ana.body)).toBe(200);
    expect(ana.body.data).toEqual({ hay_mas: false, cuentas: [{ id: 10, nombre: 'Ana Profe', usuario: 'ana.prof', email: 'ana@c.test', suspendido: false, admin_del_sitio: false }] });
    expect((await a.get(`${u}barbara.admin`)).body.data.cuentas[0]).toMatchObject({ id: 5, admin_del_sitio: true });
    expect((await a.get(`${u}an`)).status).toBe(400);
    expect((await pide({ userId: e.sinPermiso, role: 'tutor' }).get(`${u}ana`)).status).toBe(403);
    expect((await pide({ userId: e.otroAdmin, role: 'admin' }).get(`${u}ana`)).status).toBe(403);
    plugin.nuevo = false;
    try {
      const viejo = await a.get(`${u}ana`);
      expect(viejo.status).toBe(409);
      expect(viejo.body.code).toBe('PLUGIN_ANTIGUO');
    } finally { plugin.nuevo = true; }
  });

  it('«Que pueda responder y corregir desde el CRM»: solo con la excepción; pone y quita, y queda en el Registro', async () => {
    if (!hayBase) return;
    const a = comoActor();
    const u = `${base(e.barbara, e.campus)}/responder`;
    // Enlazada con una cuenta normal: no hace falta, y no se llama al campus.
    const normal = await a.post(u, { permitir: true });
    expect(normal.status).toBe(409);
    expect(normal.body.code).toBe('SIN_EXCEPCION');
    expect(plugin.permitidas.size).toBe(0);

    await a.post(`${base(e.barbara, e.campus)}/vincular`, { moodleUserId: 5, excepcionAdminDelSitio: true });
    expect(await campus.soloDesdeMoodle(e.barbara, e.campus)).toBe(true);
    // Ni un `"true"` vale, ni quien no tiene permiso, ni quien es de otra empresa.
    expect((await a.post(u, { permitir: 'true' })).status).toBe(400);
    expect((await pide({ userId: e.sinPermiso, role: 'tutor' }).post(u, { permitir: true })).status).toBe(403);
    expect((await pide({ userId: e.otroAdmin, role: 'admin' }).post(u, { permitir: true })).status).toBe(403);
    expect(plugin.permitidas.size).toBe(0);

    const si = await a.post(u, { permitir: true });
    expect(si.status, JSON.stringify(si.body)).toBe(200);
    expect(si.body.data.campus[0]).toMatchObject({ admin_sitio_excepcion: true, admin_sitio_permitida: true });
    expect([...plugin.permitidas]).toEqual([5]);
    expect(await campus.soloDesdeMoodle(e.barbara, e.campus)).toBe(false);
    const no = await a.post(u, { permitir: false });
    expect(no.body.data.campus[0].admin_sitio_permitida).toBe(false);
    expect(await campus.soloDesdeMoodle(e.barbara, e.campus)).toBe(true);
    expect((await registro('moodle.permitir_responder', e.actor))[0].details).toMatchObject({ usuario_id: e.barbara, project_id: e.campus, moodle_user_id: 5 });
    expect(await registro('moodle.quitar_responder', e.actor)).toHaveLength(1);
  });

  it('si el campus no lo admite, se explica y no cambia nada', async () => {
    if (!hayBase) return;
    const u = `${base(e.barbara, e.campus)}/responder`;
    try {
      plugin.rechazo = 'admintutorasincursos';
      const r = await comoActor().post(u, { permitir: true });
      expect(r.status).toBe(409);
      expect(r.body.error).toMatch(/no da clase en ningún curso/);
      plugin.rechazo = null; plugin.nuevo = false;
      const viejo = await comoActor().post(u, { permitir: true });
      expect(viejo.status).toBe(409);
      expect(viejo.body.code).toBe('PLUGIN_ANTIGUO');
    } finally { plugin.rechazo = null; plugin.nuevo = true; }
    expect(await campus.soloDesdeMoodle(e.barbara, e.campus)).toBe(true);
    expect(await registro('moodle.permitir_responder', e.actor)).toHaveLength(1);
  });

  it('una persona que no es de la empresa de quien pide: 404 (no se ve su ficha)', async () => {
    if (!hayBase) return;
    const r = await comoActor().get(base(999999999));
    expect(r.status).toBe(404);
  });
});
