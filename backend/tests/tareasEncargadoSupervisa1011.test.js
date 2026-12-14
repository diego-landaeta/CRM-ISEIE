import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Brevo simulado: no sale ningún correo de verdad.
vi.mock('../src/shared/services/brevo.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  sendEmail: vi.fn(async () => ({ sent: true, messageId: '<prueba>' })),
}));

const supertest = (await import('supertest')).default;
const jwt = (await import('jsonwebtoken')).default;
const app = (await import('../src/app.js')).default;
const pool = (await import('../src/shared/config/db.js')).default;
const eqModel = await import('../src/modules/tasks/tasks.equipos.model.js');

/**
 * CRM-ISEIE#1011 · El encargado de las tutoras redactoras (José, 04/12/2026): «ellas ya
 * han subido algunas tareas, pero no las puedo ver ni en mi equipo ni en tareas
 * generales […] lo ideal sería que yo pudiera ver sus tareas, revisarlas y aprobarlas».
 *
 *   · Quien tiene el cargo más alto de un equipo de redactoras o de tutores (uno solo
 *     en ese nivel) es el supervisor por defecto de las tareas de su equipo: se pone
 *     solo al crearlas, salvo que se elija otro.
 *   · Así la redactora la manda a «En revisión» y la aprueba él; ella no la cierra.
 *   · El encargado ve las de su equipo en «Mi equipo» y en «Todo»; una redactora no
 *     ve la de otra; alguien de otro equipo no ve ninguna.
 *   · En un equipo de desarrollo (colaboradores) no cambia nada: sin supervisor solo.
 *
 *   cd backend && npx vitest run tests/tareasEncargadoSupervisa1011.test.js
 */

const request = supertest(app);
const MARCA = `T1011_${Date.now().toString(36)}`;
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const one = async (sql, params) => (await q(sql, params))[0];
const U = {};
const T = {};
const ids = { issuers: [], projects: [] };
let empresa;
let campus;
const equipo = {};
const cargo = {};
const tarea = {};

async function persona(clave, role, { campus: cs = [], empresas = [] } = {}) {
  const u = await one(
    `INSERT INTO users (nombre, email, password_hash, role, active)
     VALUES ($1, $2, 'x', $3, TRUE) RETURNING id, email`,
    [`${MARCA} ${clave}`, `${clave.toLowerCase()}_${MARCA.toLowerCase()}@test.local`, role]);
  for (const c of cs) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, c]);
  for (const e of empresas) await q('INSERT INTO user_empresas (user_id, issuer_id) VALUES ($1, $2)', [u.id, e]);
  U[clave] = u;
  T[clave] = jwt.sign({ userId: u.id, email: u.email, role, roles_extra: [], customRoleId: null }, process.env.JWT_SECRET, { expiresIn: '1h' });
}
const como = (c) => ({ Authorization: `Bearer ${T[c]}` });
const meter = (c, team, cargoId) => request.put(`/api/tasks/teams/${equipo[team].id}/members/${U[c].id}`).set(como('admin')).send({ team_role_id: cargoId });
const titulos = (r) => (r.body.data || []).filter((t) => t.title.startsWith(`${MARCA} `)).map((t) => t.title.replace(`${MARCA} `, '')).sort();
async function crear(c, body) {
  const r = await request.post('/api/tasks').set(como(c)).send({ ...body, title: `${MARCA} ${body.title}` });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
}

beforeAll(async () => {
  empresa = (await one('INSERT INTO invoice_issuers (razon_social, nif) VALUES ($1, $2) RETURNING id', [`${MARCA} ISEIE`, `${MARCA}-I`])).id;
  ids.issuers.push(empresa);
  campus = (await one('INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [`${MARCA} A`, `${MARCA.toLowerCase()}-a`, `${MARCA}-A`, empresa])).id;
  ids.projects.push(campus);

  await persona('admin', 'admin', { campus: [campus] });
  await persona('jose', 'tutor_redactor', { empresas: [empresa] });
  await persona('eddith', 'tutor_redactor', { empresas: [empresa] });
  await persona('wennys', 'tutor_redactor', { empresas: [empresa] });
  await persona('dev', 'colaborador', { empresas: [empresa] });
  await persona('jefedev', 'colaborador', { empresas: [empresa] });

  for (const [k, body] of [['red', { name: 'Redactoras', tipo: 'redactoras' }], ['dev', { name: 'Desarrollo' }]]) {
    const r = await request.post('/api/tasks/teams').set(como('admin')).send({ issuer_id: empresa, ...body });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    equipo[k] = r.body.data;
    cargo[k] = Object.fromEntries(r.body.data.cargos.map((c) => [c.name, c.id]));
  }
  for (const [c, team, nombre] of [
    ['jose', 'red', 'Encargado'], ['eddith', 'red', 'Miembro'], ['wennys', 'red', 'Miembro'],
    ['jefedev', 'dev', 'Encargado'], ['dev', 'dev', 'Miembro'],
  ]) {
    const r = await meter(c, team, cargo[team][nombre]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  }
}, 60000);

afterAll(async () => {
  const us = Object.values(U).map((u) => u.id);
  await q('DELETE FROM tasks WHERE created_by = ANY($1::int[]) OR assigned_to = ANY($1::int[])', [us]);
  await q('DELETE FROM task_teams WHERE issuer_id = ANY($1::int[])', [ids.issuers]);
  await q('DELETE FROM admin_notifications WHERE target_user_ids && $1::int[]', [us]);
  await q('DELETE FROM user_empresas WHERE user_id = ANY($1::int[])', [us]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [us]);
  await q('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [us]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [us]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', [ids.issuers]);
  await pool.end();
}, 60000);

describe('el encargado es el supervisor por defecto de su equipo', () => {
  it('la tarea que se crea una redactora la supervisa el encargado, sin elegirlo', async () => {
    tarea.eddith = await crear('eddith', { title: 'de eddith' });
    tarea.wennys = await crear('wennys', { title: 'de wennys' });
    expect(tarea.eddith.team_id).toBe(equipo.red.id);
    expect(tarea.eddith.supervisor_id).toBe(U.jose.id);
    expect(tarea.wennys.supervisor_id).toBe(U.jose.id);
  });

  it('también la que le da el encargado o un admin a una redactora', async () => {
    tarea.deJose = await crear('jose', { title: 'que da jose', assigned_to: U.eddith.id });
    expect(tarea.deJose.supervisor_id).toBe(U.jose.id);
    tarea.deAdmin = await crear('admin', { title: 'que da el admin', assigned_to: U.wennys.id });
    expect(tarea.deAdmin.supervisor_id).toBe(U.jose.id);
  });

  it('si se elige otro supervisor, manda el elegido', async () => {
    const t = await crear('admin', { title: 'con otro', assigned_to: U.eddith.id, supervisor_id: U.admin.id });
    expect(t.supervisor_id).toBe(U.admin.id);
  });

  it('una redactora no se quita el supervisor mandando «ninguno»; quien delega, sí', async () => {
    const suya = await crear('eddith', { title: 'sin supervisor pedido', supervisor_id: null });
    expect(suya.supervisor_id).toBe(U.jose.id);
    const quitar = await request.patch(`/api/tasks/${suya.id}`).set(como('eddith')).send({ supervisor_id: null });
    expect(quitar.status).toBe(403);
    const delAdmin = await crear('admin', { title: 'sin supervisor a propósito', assigned_to: U.eddith.id, supervisor_id: null });
    expect(delAdmin.supervisor_id).toBeNull();
  });

  it('la del propio encargado no se la supervisa nadie por defecto', async () => {
    const t = await crear('jose', { title: 'la suya' });
    expect(t.supervisor_id).toBeNull();
  });

  it('en un equipo de desarrollo no se pone supervisor solo (no cambia nada)', async () => {
    const t = await crear('dev', { title: 'de desarrollo' });
    expect(t.team_id).toBe(equipo.dev.id);
    expect(t.supervisor_id).toBeNull();
  });
});

describe('ver las del equipo', () => {
  it('el encargado ve las de sus redactoras en «Mi equipo» y en «Todo»', async () => {
    for (const ver of ['equipo', 'todo']) {
      const r = await request.get('/api/tasks').query({ ver }).set(como('jose'));
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(titulos(r), ver).toEqual(expect.arrayContaining(['de eddith', 'de wennys', 'que da el admin', 'que da jose']));
      expect(titulos(r), ver).not.toContain('de desarrollo');
    }
    expect((await request.get(`/api/tasks/${tarea.eddith.id}`).set(como('jose'))).status).toBe(200);
  });

  it('una redactora no ve la de otra', async () => {
    const r = await request.get('/api/tasks').query({ ver: 'equipo' }).set(como('eddith'));
    expect(titulos(r)).not.toContain('de wennys');
    expect([403, 404]).toContain((await request.get(`/api/tasks/${tarea.wennys.id}`).set(como('eddith'))).status);
  });

  it('alguien de otro equipo no ve ninguna de las redactoras', async () => {
    for (const c of ['dev', 'jefedev']) {
      const r = await request.get('/api/tasks').query({ ver: 'todo' }).set(como(c));
      expect(titulos(r).filter((t) => t !== 'de desarrollo'), c).toEqual([]);
      expect([403, 404]).toContain((await request.get(`/api/tasks/${tarea.eddith.id}`).set(como(c))).status);
    }
  });
});

describe('revisar y aprobar', () => {
  it('la redactora no la cierra: la manda a «En revisión»', async () => {
    const hecha = await request.patch(`/api/tasks/${tarea.eddith.id}/move`).set(como('eddith')).send({ status: 'hecha' });
    expect(hecha.status).toBe(403);
    const rev = await request.patch(`/api/tasks/${tarea.eddith.id}/move`).set(como('eddith')).send({ status: 'en_revision' });
    expect(rev.status, JSON.stringify(rev.body)).toBe(200);
  });

  it('el encargado la ve con permiso de revisar y la aprueba', async () => {
    const ficha = await request.get(`/api/tasks/${tarea.eddith.id}`).set(como('jose'));
    expect(ficha.body.data.permisos.revisar).toBe(true);
    const r = await request.patch(`/api/tasks/${tarea.eddith.id}/approve`).set(como('jose'));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.status).toBe('hecha');
  });

  it('otra redactora no aprueba la de su compañera', async () => {
    await request.patch(`/api/tasks/${tarea.wennys.id}/move`).set(como('wennys')).send({ status: 'en_revision' });
    const r = await request.patch(`/api/tasks/${tarea.wennys.id}/approve`).set(como('eddith'));
    expect([403, 404]).toContain(r.status);
  });
});

describe('supervisorPorDefecto (el modelo)', () => {
  it('con dos personas en el cargo más alto no elige a ninguna', async () => {
    await persona('jose2', 'tutor_redactor', { empresas: [empresa] });
    expect((await meter('jose2', 'red', cargo.red.Encargado)).status).toBe(200);
    expect(await eqModel.supervisorPorDefecto(equipo.red.id, U.eddith.id)).toBeNull();
    await request.delete(`/api/tasks/teams/${equipo.red.id}/members/${U.jose2.id}`).set(como('admin'));
    expect(await eqModel.supervisorPorDefecto(equipo.red.id, U.eddith.id)).toBe(U.jose.id);
  });

  it('en uno de tutores, sí; en uno de desarrollo, no', async () => {
    await q("UPDATE task_teams SET tipo = 'tutores' WHERE id = $1", [equipo.dev.id]);
    expect(await eqModel.supervisorPorDefecto(equipo.dev.id, U.dev.id)).toBe(U.jefedev.id);
    await q("UPDATE task_teams SET tipo = 'colaboradores' WHERE id = $1", [equipo.dev.id]);
    expect(await eqModel.supervisorPorDefecto(equipo.dev.id, U.dev.id)).toBeNull();
  });

  it('quien no es del equipo no tiene supervisor por defecto', async () => {
    expect(await eqModel.supervisorPorDefecto(equipo.red.id, U.dev.id)).toBeNull();
    expect(await eqModel.supervisorPorDefecto(null, U.eddith.id)).toBeNull();
  });
});
