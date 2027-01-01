import {
  describe, it, expect, beforeAll, afterAll, afterEach, vi,
} from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import { query } from '../src/shared/config/db.js';
import { encrypt } from '../src/shared/utils/crypto.js';
import {
  esRolDeTutora, esRolDeRedactora, esAlumno, ROL_TUTOR_REDACTOR, ROLES_DE_EQUIPO,
} from '../src/shared/services/moodle.client.js';
import { estadoPorRoles } from '../src/modules/tutores/tutor.redaccion.js';
import { rolParaMostrar } from '../src/modules/tutores/tutor.cursosMoodle.js';
import { estadoDeLosRoles } from '../src/modules/integrations/moodle-roles-tutora.controller.js';
import * as campus from '../src/modules/tutores/tutor.campus.js';
import { calificar } from '../src/modules/tutores/tutor.correccion.js';
import tutorRoutes from '../src/modules/tutores/tutor.routes.js';
import { errorHandler } from '../src/shared/middleware/errorHandler.js';

// Como en tutoresVincularCuenta689: el superadmin de estas pruebas (`userId: 0`) no está en
// la base; solo a ese id se le da el mapa de un superadmin, los demás, el de verdad.
vi.mock('../src/modules/permissions/permissions.service.js', async (original) => {
  const real = await original();
  const { resolverPermisos } = await import('../src/modules/permissions/resolver.js');
  const superadmin = { ...resolverPermisos({ role: 'superadmin', roles_extra: [], excepciones: {} }), persona: { id: 0, role: 'superadmin', roles_extra: [], active: true } };
  return { ...real, explicarPermisos: (id, ...resto) => (Number(id) === 0 ? Promise.resolve(superadmin) : real.explicarPermisos(id, ...resto)) };
});

/*
  CRM-ISEIE#962 (gemela de CRM#1349) · El CRM reconoce «Tutor redactor» (`tutorredactor`, el
  rol que crea el plugin local_crm: Campus-Moodle#32) DE SERIE, sin `MOODLE_ROLES_TUTORA`.

  Como se propuso en la issue (CRM#1349, 02/12): cuenta SOLO para la redacción.
    · la redacción en Moodle la da por «lista» (en la ficha y en su «Mi campus»);
    · su cuenta del campus se puede vincular, que es lo que lee la redacción;
    · nunca es alumna;
    · NO es tutora: no corrige desde el CRM (el CRM califica con el token del campus, y el
      rol no califica en Moodle) ni le llegan las consultas. Con «Profesor» además, sí.
*/

const antesEnv = process.env.MOODLE_ROLES_TUTORA;
afterEach(() => {
  if (antesEnv === undefined) delete process.env.MOODLE_ROLES_TUTORA;
  else process.env.MOODLE_ROLES_TUTORA = antesEnv;
});

// Una conexión de campus sin roles añadidos (lo que da `conexionDelCampus` si no hay nada).
const sinAnadidos = { url: 'https://campus.prueba.local', token: 't', rolesTutora: [] };

describe('#962 · «Tutor redactor» de serie', () => {
  it('es el rol de redactora, sin MOODLE_ROLES_TUTORA ni nada guardado en el campus', () => {
    delete process.env.MOODLE_ROLES_TUTORA;
    expect(ROL_TUTOR_REDACTOR).toBe('tutorredactor');
    expect(esRolDeRedactora('tutorredactor')).toBe(true);
    for (const r of ['editingteacher', 'teacher', 'manager', 'student', '', undefined]) expect(esRolDeRedactora(r)).toBe(false);
  });

  it('no es tutora: ni de serie ni con MOODLE_ROLES_TUTORA=manager (no corrige ni recibe consultas)', () => {
    delete process.env.MOODLE_ROLES_TUTORA;
    expect(esRolDeTutora('tutorredactor')).toBe(false);
    expect(esRolDeTutora('tutorredactor', sinAnadidos)).toBe(false);
    expect(esRolDeTutora('tutorredactor', { MOODLE_ROLES_TUTORA: 'manager' })).toBe(false);
    expect(esRolDeTutora('tutorredactor', { ...sinAnadidos, rolesTutora: ['manager'] })).toBe(false);
  });

  it('si un campus lo añade en Integraciones › Moodle, cuenta también como tutora (decisión del campus)', () => {
    expect(esRolDeTutora('tutorredactor', { ...sinAnadidos, rolesTutora: ['tutorredactor'] })).toBe(true);
  });

  it('nunca es alumna, aunque nadie lo haya añadido', () => {
    delete process.env.MOODLE_ROLES_TUTORA;
    expect(ROLES_DE_EQUIPO.has('tutorredactor')).toBe(true);
    expect(esAlumno({ roles: ['tutorredactor'] }, sinAnadidos)).toBe(false);
    expect(esAlumno({ roles: ['tutorredactor'] })).toBe(false);
    expect([{ id: 1, roles: ['tutorredactor'] }, { id: 2, roles: ['student'] }].filter(esAlumno).map((g) => g.id)).toEqual([2]);
    // Los permisos se suman: quien además es alumna, lo es.
    expect(esAlumno({ roles: ['tutorredactor', 'student'] }, sinAnadidos)).toBe(true);
  });

  it('la redacción en Moodle la da por lista; «Profesor sin edición» sigue sin valer', () => {
    expect(estadoPorRoles(['tutorredactor'], {})).toBe('profesora');
    expect(estadoPorRoles(['tutorredactor'], sinAnadidos)).toBe('profesora');
    expect(estadoPorRoles(['student', 'tutorredactor'], {})).toBe('profesora');
    expect(estadoPorRoles(['teacher', 'tutorredactor'], {})).toBe('profesora');
    expect(estadoPorRoles(['teacher'], {})).toBe('sin_edicion');
    expect(estadoPorRoles(['student'], {})).toBe('otro_rol');
  });

  it('en la ficha (Cursos en Moodle) se llama «Tutor redactor», vale para redactar y no cuenta como tutora', () => {
    expect(rolParaMostrar({ shortname: 'tutorredactor' }, sinAnadidos)).toEqual({
      rol: 'tutorredactor', nombre: 'Tutor redactor', cuenta: false, anadido: false, redacta: true,
    });
    expect(rolParaMostrar({ shortname: 'editingteacher' }, sinAnadidos)).toMatchObject({ cuenta: true, redacta: false });
  });

  it('Integraciones › Moodle no lo propone para añadir (no hace falta), pero lo nombra si un campus lo añade', () => {
    const d = estadoDeLosRoles({}, {});
    expect(d.disponibles.map((r) => r.rol)).not.toContain('tutorredactor');
    const conEl = estadoDeLosRoles({ roles_tutora: ['tutorredactor'] }, {});
    expect(conEl.disponibles).toContainEqual({ rol: 'tutorredactor', nombre: 'Tutor redactor' });
  });
});

// --- Con base: vincular su cuenta y que no pueda corregir ------------------------------

const marca = `t962${Date.now()}`;
const ids = { users: [], projects: [], issuers: [] };
let hayBase = true;
let porQueNo = null;
const e = {};

// Un Moodle: la 10 solo es «Tutor redactor» del curso 100; la 11 es «Profesor» y además
// «Tutor redactor» del 101; la 20, alumna. El token es de `crm_servicio` (3).
const MOODLE = {
  usuarios: {
    3: { id: 3, email: 'crm@c.test', fullname: 'crm_servicio', suspended: 0 },
    10: { id: 10, email: 'redactora@c.test', fullname: 'Redactora', suspended: 0 },
    11: { id: 11, email: 'profe@c.test', fullname: 'Profe y redactora', suspended: 0 },
    20: { id: 20, email: 'alumna@c.test', fullname: 'Alumna', suspended: 0 },
  },
  cursos: { 10: [100], 11: [101], 20: [100, 101] },
  matriculados: {
    100: [{ id: 10, roles: [{ shortname: 'tutorredactor' }] }, { id: 20, roles: [{ shortname: 'student' }] }],
    101: [{ id: 11, roles: [{ shortname: 'editingteacher' }, { shortname: 'tutorredactor' }] }, { id: 20, roles: [{ shortname: 'student' }] }],
  },
};
// Lo que escribe en Moodle: no se debe pedir nunca en estas pruebas.
const QUE_ESCRIBEN = /grade|save|submit|enrol_manual|matricular|update|create|delete/i;
const pedidas = [];

const moodleFalso = vi.fn(async (_url, { body }) => {
  const p = new URLSearchParams(body);
  const json = (datos) => ({ ok: true, status: 200, json: async () => datos });
  pedidas.push(p.get('wsfunction'));
  if (p.get('wstoken') !== 'token-c') return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token' });
  switch (p.get('wsfunction')) {
    case 'core_webservice_get_site_info':
      return json({ sitename: 'Campus', userid: 3, userissiteadmin: false });
    case 'core_user_get_users_by_field': {
      const campo = p.get('field');
      const v = p.get('values[0]');
      const u = Object.values(MOODLE.usuarios).find((x) => String(x[campo]) === v);
      return json(u ? [u] : []);
    }
    case 'core_enrol_get_users_courses':
      return json((MOODLE.cursos[p.get('userid')] || []).map((id) => ({ id, fullname: `Curso ${id}` })));
    case 'core_enrol_get_enrolled_users':
      return json(MOODLE.matriculados[p.get('courseid')] || []);
    case 'local_crm_cuenta': {
      const id = Number(p.get('userid'));
      return json({ existe: Boolean(MOODLE.usuarios[id]), siteadmin: false });
    }
    default:
      return json({ exception: 'moodle_exception', errorcode: 'accessexception', message: 'Access control exception' });
  }
});

async function crearUsuario(role) {
  const { rows } = await query(
    `INSERT INTO users (nombre, email, password_hash, role, active)
     VALUES ($1, $2, 'x', $3, true) RETURNING id`,
    [`${role} ${marca}`, `${role}.${ids.users.length}.${marca}@test.local`, role]);
  ids.users.push(rows[0].id);
  return Number(rows[0].id);
}

const vinculada = async (tutorId, projectId) => {
  const { rows } = await query('SELECT moodle_user_id FROM tutor_campus WHERE tutor_id = $1 AND project_id = $2', [tutorId, projectId]);
  return rows[0] ? (rows[0].moodle_user_id == null ? null : Number(rows[0].moodle_user_id)) : undefined;
};

beforeAll(async () => {
  try {
    vi.stubGlobal('fetch', moodleFalso);
    const { rows: [emp] } = await query(
      `INSERT INTO invoice_issuers (razon_social, nif, pais, activo) VALUES ($1, $2, 'España', true) RETURNING id`,
      [`Empresa ${marca}`, `E${marca}`.slice(0, 20)]);
    ids.issuers.push(emp.id);
    const { rows: [pr] } = await query(
      `INSERT INTO projects (nombre, slug, webhook_api_key, active, sociedad_emisora_id)
       VALUES ($1, $2, $3, true, $4) RETURNING id`,
      [`CampusC ${marca}`, `campusc-${marca}`, `k-${marca}`, emp.id]);
    e.campus = Number(pr.id);
    ids.projects.push(e.campus);
    const enc = encrypt('token-c');
    await query(
      `INSERT INTO project_integrations (project_id, provider, active, encrypted_value, iv, auth_tag, config_public)
       VALUES ($1, 'moodle', true, $2, $3, $4, $5)`,
      [e.campus, enc.encrypted, enc.iv, enc.authTag, JSON.stringify({ url: 'https://campus.prueba.local' })]);
    // Sus correos del CRM no están en el Moodle: quedan «pendiente» y se vinculan a mano.
    e.redactora = await crearUsuario('tutor');
    e.profe = await crearUsuario('tutor');
    for (const t of [e.redactora, e.profe]) {
      await campus.asignarCampus(t, e.campus);
      await campus.comprobarTutor(t);
    }
  } catch (err) {
    hayBase = false;
    porQueNo = err.message;
  }
});

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const [sql, p] of [
    ['DELETE FROM tutor_campus WHERE tutor_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM tutor_empresas WHERE tutor_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM project_integrations WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM activity_log WHERE user_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', [ids.issuers]],
  ]) {
    try { await query(sql, p); } catch { /* sigue limpiando */ }
  }
});

const app = express();
app.use(express.json());
app.use('/api/tutores', tutorRoutes);
app.use(errorHandler);
const comoSuperadmin = () => {
  const token = jwt.sign({ userId: 0, role: 'superadmin' }, process.env.JWT_SECRET);
  return { post: (u, b = {}) => supertest(app).post(u).send(b).set('Authorization', `Bearer ${token}`) };
};

describe('hay base', () => {
  it('contra la que probar', () => { expect(hayBase, porQueNo || '').toBe(true); });
});

describe('#962 · la cuenta de una «Tutor redactor»', () => {
  it('se vincula aunque no sea «Profesor» de ningún curso (la redacción la necesita vinculada)', async () => {
    if (!hayBase) return;
    delete process.env.MOODLE_ROLES_TUTORA;
    const r = await comoSuperadmin().post(`/api/tutores/${e.redactora}/campus/${e.campus}/vincular`, { moodleUserId: 10 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await vinculada(e.redactora, e.campus)).toBe(10);
  });

  it('una alumna sigue sin vincularse', async () => {
    if (!hayBase) return;
    const r = await comoSuperadmin().post(`/api/tutores/${e.profe}/campus/${e.campus}/vincular`, { moodleUserId: 20 });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'NO_ES_PROFESORA' });
  });

  it('vinculada, no puede calificar desde el CRM en su curso: 403 y ni una llamada que escriba', async () => {
    if (!hayBase) return;
    delete process.env.MOODLE_ROLES_TUTORA;
    pedidas.length = 0;
    await expect(calificar(e.redactora, e.campus, 100, 1, { alumnoId: 20, nota: 7, comentario: '' }))
      .rejects.toMatchObject({ statusCode: 403, message: 'No eres profesora de este curso' });
    expect(pedidas.filter((f) => QUE_ESCRIBEN.test(f))).toEqual([]);
  });

  it('con «Profesor» y «Tutor redactor» en el mismo curso se suman: pasa como profesora', async () => {
    if (!hayBase) return;
    const r = await comoSuperadmin().post(`/api/tutores/${e.profe}/campus/${e.campus}/vincular`, { moodleUserId: 11 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    // No se queda en «No eres profesora»: llega a buscar la tarea (que este Moodle no tiene).
    const err = await calificar(e.profe, e.campus, 101, 1, { alumnoId: 20, nota: 7, comentario: '' }).catch((x) => x);
    expect(err?.message).not.toBe('No eres profesora de este curso');
  });
});
