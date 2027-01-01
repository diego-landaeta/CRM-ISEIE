import {
  describe, it, expect, beforeAll, afterAll, beforeEach, vi,
} from 'vitest';
import { query } from '../src/shared/config/db.js';
import { logger } from '../src/shared/utils/logger.js';
import { encrypt } from '../src/shared/utils/crypto.js';
import { list } from '../src/modules/notifications/notifications.service.js';
import { conexionDelCampus } from '../src/modules/tutores/tutor.campus.js';
import { llamar } from '../src/shared/services/moodle.client.js';
import * as ctrl from '../src/modules/integrations/integrations.controller.js';
import {
  TIPO, enlaceDelCampus, esperaTrasFallos, quienPuedeReconectar,
} from '../src/modules/moodle/moodle.tokenRechazado.js';

/**
 * CRM-ISEIE#871 · un campus que deja de aceptar el token del CRM, contra la base de verdad.
 *
 * El 28/11 (CRM#588) ISSLOGG tenía el token caducado y el CRM fallaba el login del web service cada
 * 5 minutos, sin que nadie se enterase. Aquí se comprueba que, con un Moodle que contesta
 * `invalidtoken` (simulado: nunca se llama a uno real):
 *   · con un solo fallo no se avisa; al segundo seguido sí, UNA vez, y no se repite;
 *   · los reintentos se espacian (15 min, 30, 1 h… hasta 6 h) y, mientras tanto, no se llama;
 *   · el aviso va a quien puede reconectar ESE campus (`integrations.edit` en su alcance);
 *   · el aviso lleva a Integraciones › Moodle de ese campus y dice cómo renovar el token;
 *   · se retira solo cuando el token vuelve a valer, o al guardar uno nuevo;
 *   · el token no sale: ni en el aviso, ni en el estado guardado, ni en los registros, ni en
 *     lo que recibe el frontal.
 *
 *   npx vitest run tests/moodleTokenRechazado871.test.js --testTimeout=60000
 */

const marca = `t871${Date.now()}`;
const TOKEN = `tok_${marca}_secretisimo`;
const TOKEN_NUEVO = `tok_nuevo_${marca}_secretisimo`;
const ids = { users: [], projects: [] };
let campusId;
let otroCampusId;
let superId;
let adminDelCampus;
let adminDeOtro;

/** Lo que contesta el Moodle simulado: `valido` pone el token que acepta. */
const moodle = { llamadas: 0, acepta: null };
vi.stubGlobal('fetch', vi.fn(async (url, { body } = {}) => {
  moodle.llamadas += 1;
  const token = new URLSearchParams(body).get('wstoken');
  const json = (d) => ({ ok: true, status: 200, json: async () => d });
  if (token === moodle.acepta) return json({ sitename: 'Campus de prueba', release: '4.5', functions: [{ name: 'core_webservice_get_site_info' }], userid: 2 });
  return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Token no válido: el token no existe' });
}));

async function usuario(role, nombre) {
  const { rows } = await query(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', $3, true) RETURNING id`,
    [`${nombre} ${marca}`, `${nombre.toLowerCase()}.${marca}@test.local`, role]);
  ids.users.push(Number(rows[0].id));
  return Number(rows[0].id);
}

async function campus(nombre, token) {
  const n = ids.projects.length;
  const { rows } = await query(
    `INSERT INTO projects (nombre, slug, webhook_api_key, active) VALUES ($1, $2, $3, true) RETURNING id`,
    [`${nombre} ${marca}`, `${nombre.toLowerCase()}-${marca}-${n}`, `k-${marca}-${n}`]);
  const id = Number(rows[0].id);
  ids.projects.push(id);
  const enc = encrypt(token);
  await query(
    `INSERT INTO project_integrations (project_id, provider, active, encrypted_value, iv, auth_tag, config_public)
     VALUES ($1, 'moodle', true, $2, $3, $4, $5)`,
    [id, enc.encrypted, enc.iv, enc.authTag, JSON.stringify({ url: `https://${marca}-${n}.campus.test`, consultas: true })]);
  return id;
}

const avisosDe = async (projectId) => (await query(
  `SELECT id, title, message, link_path, target_user_ids, read_by_user_ids, metadata FROM admin_notifications
    WHERE type = $1 AND (metadata->>'campus_id')::int = $2 ORDER BY id`, [TIPO, projectId])).rows;

const estadoDe = async (projectId) => (await query(
  `SELECT config_public->'token_rechazado' AS t FROM project_integrations WHERE project_id = $1 AND provider = 'moodle'`, [projectId])).rows[0]?.t;

/** Hace pasar el tiempo: corre hacia atrás lo que el estado apunta (la espera y el último fallo). */
async function pasarMinutos(projectId, minutos) {
  const t = await estadoDe(projectId);
  if (!t) return;
  const atras = (iso) => (iso ? new Date(new Date(iso).getTime() - minutos * 60000).toISOString() : iso);
  await query(
    `UPDATE project_integrations SET config_public = jsonb_set(config_public, '{token_rechazado}', $2::jsonb)
      WHERE project_id = $1 AND provider = 'moodle'`,
    [projectId, JSON.stringify({ ...t, ultimo_at: atras(t.ultimo_at), proximo_at: atras(t.proximo_at) })]);
}

/** Una tarea cualquiera que habla con el campus, como las de verdad: pide la conexión y llama. */
async function tarea(projectId) {
  const conexion = await conexionDelCampus(projectId);
  if (!conexion || conexion.error) return { sinLlamar: true, error: conexion?.error };
  try {
    await llamar(conexion, 'core_webservice_get_site_info');
    return { ok: true };
  } catch (err) {
    return { fallo: err.codigo };
  }
}

const logs = [];
// `registrarRechazo`/`levantarRechazo` nunca lanzan (a propósito, para no tumbar la tarea real):
// si su UPDATE falla por dentro (contención de Postgres bajo la carga de CI, por ejemplo), lo
// traga y solo deja un `logger.warn`. Sin esto, un fallo así queda invisible hasta que una
// prueba MUY posterior encuentra el aviso que faltaba, con un `undefined` sin pistas
// (CRM-ISEIE#967). Comprobarlo en varios puntos localiza el paso exacto que falló.
const sinFallosSilenciosos = () => {
  const malo = logs.find((l) => /no se ha podido (anotar el rechazo|retirar el aviso)/.test(l));
  if (malo) throw new Error(`registrarRechazo/levantarRechazo falló en silencio: ${malo}`);
};
beforeAll(async () => {
  for (const nivel of ['warn', 'info', 'error', 'debug']) {
    vi.spyOn(logger, nivel).mockImplementation((...a) => { logs.push(JSON.stringify(a)); });
  }
  superId = await usuario('superadmin', 'Super');
  campusId = await campus('Caducado', TOKEN);
  otroCampusId = await campus('Ajeno', TOKEN);
  adminDelCampus = await usuario('admin', 'AdminA');
  adminDeOtro = await usuario('admin', 'AdminB');
  await query('INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true), ($3, $4, true)',
    [adminDelCampus, campusId, adminDeOtro, otroCampusId]);
});

beforeEach(() => { moodle.llamadas = 0; moodle.acepta = null; });

afterAll(async () => {
  for (const [sql, p] of [
    ['DELETE FROM admin_notifications WHERE type = $1 AND (metadata->>\'campus_id\')::int = ANY($2::int[])', [TIPO, ids.projects]],
    ['DELETE FROM user_projects WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM project_integrations WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]],
  ]) {
    try { await query(sql, p); } catch { /* sigue limpiando */ }
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('CRM-ISEIE#871 · la cuenta de la espera', () => {
  it('sin espera con un fallo; 15 min con dos y se dobla hasta 6 h', () => {
    expect([0, 1].map(esperaTrasFallos)).toEqual([0, 0]);
    expect([2, 3, 4, 5, 6, 7, 50].map(esperaTrasFallos)).toEqual([15, 30, 60, 120, 240, 360, 360]);
  });
});

describe('CRM-ISEIE#871 · un invalidtoken da un solo aviso', () => {
  it('un fallo no avisa; el segundo seguido sí; los siguientes no repiten', async () => {
    expect(await tarea(campusId)).toEqual({ fallo: 'TOKEN' });
    expect((await estadoDe(campusId)).fallos).toBe(1);
    expect(await avisosDe(campusId)).toHaveLength(0);

    // Pasa el tiempo (la siguiente vuelta, 5 min después): el segundo fallo seguido.
    await pasarMinutos(campusId, 5);
    expect(await tarea(campusId)).toEqual({ fallo: 'TOKEN' });
    expect((await estadoDe(campusId)).fallos).toBe(2);
    expect(await avisosDe(campusId)).toHaveLength(1);

    // Y los siguientes (cuando toca reintentar) siguen sin avisar otra vez.
    for (let i = 0; i < 4; i += 1) {
      await pasarMinutos(campusId, 400);
      expect(await tarea(campusId)).toEqual({ fallo: 'TOKEN' });
    }
    expect((await estadoDe(campusId)).fallos).toBe(6);
    expect(await avisosDe(campusId)).toHaveLength(1);
    sinFallosSilenciosos();
  });

  it('el aviso va a quien puede reconectar ESE campus, y no a quien es de otro', async () => {
    const [aviso] = await avisosDe(campusId);
    const para = aviso.target_user_ids.map(Number);
    expect(para).toContain(superId);
    expect(para).toContain(adminDelCampus);
    expect(para).not.toContain(adminDeOtro);
    expect((await quienPuedeReconectar(campusId)).sort()).toEqual(expect.arrayContaining([superId, adminDelCampus]));
    // En la campana: lo ve, sin leer, quien lo tiene.
    const campana = await list({ userId: adminDelCampus, role: 'admin', unreadOnly: true, limit: 1000 });
    expect(campana.filter((n) => n.type === TIPO)).toHaveLength(1);
    const deOtro = await list({ userId: adminDeOtro, role: 'admin', unreadOnly: true, limit: 1000 });
    expect(deOtro.filter((n) => n.type === TIPO && Number(n.metadata?.campus_id) === campusId)).toHaveLength(0);
  });

  it('otro campus con el token bueno no se toca', async () => {
    moodle.acepta = TOKEN;
    expect(await tarea(otroCampusId)).toEqual({ ok: true });
    expect(await estadoDe(otroCampusId)).toBeFalsy();
    expect(await avisosDe(otroCampusId)).toHaveLength(0);
  });
});

describe('CRM-ISEIE#871 · los reintentos se espacian', () => {
  it('en espera, la conexión no se da y no se llama al campus; al tocar, se vuelve a intentar', async () => {
    // Estado de los fallos anteriores: 6 seguidos, espera de 4 h (240 min) desde el último.
    const t = await estadoDe(campusId);
    expect(t.fallos).toBe(6);
    const antes = Date.parse(t.proximo_at) - Date.parse(t.ultimo_at);
    expect(antes).toBe(240 * 60000);

    await pasarMinutos(campusId, 0); // sin mover nada: sigue en espera
    const r = await tarea(campusId);
    expect(r.sinLlamar).toBe(true);
    expect(r.error).toMatch(/Cursos de Moodle › Conexión del campus/);
    expect(moodle.llamadas).toBe(0);

    // Llega la hora: se intenta (y falla, con más espera).
    await pasarMinutos(campusId, 241);
    expect(await tarea(campusId)).toEqual({ fallo: 'TOKEN' });
    expect(moodle.llamadas).toBe(1);
    const despues = await estadoDe(campusId);
    expect(despues.fallos).toBe(7);
    expect(Date.parse(despues.proximo_at) - Date.parse(despues.ultimo_at)).toBe(360 * 60000);
  });

  it('dentro de una vuelta, tras el primer rechazo el resto de llamadas con esa conexión ni salen', async () => {
    await pasarMinutos(campusId, 400);
    const conexion = await conexionDelCampus(campusId);
    const antes = (await estadoDe(campusId)).fallos;
    moodle.llamadas = 0;
    for (let i = 0; i < 5; i += 1) await expect(llamar(conexion, 'core_webservice_get_site_info')).rejects.toMatchObject({ codigo: 'TOKEN' });
    expect(moodle.llamadas).toBe(1);
    expect((await estadoDe(campusId)).fallos).toBe(antes + 1);
    sinFallosSilenciosos();
  });
});

describe('CRM-ISEIE#871 · el aviso lleva a Integraciones › Moodle y dice cómo renovar', () => {
  it('el enlace es el de la tarjeta Moodle de ese campus', async () => {
    sinFallosSilenciosos();
    const [aviso] = await avisosDe(campusId);
    expect(aviso.link_path).toBe(enlaceDelCampus(campusId));
    expect(aviso.link_path).toBe(`/accounting/integrations?campus=${campusId}&seccion=moodle`);
    expect(aviso.title).toContain('Caducado');
    expect(aviso.message).toMatch(/Cursos de Moodle › Conexión del campus/);
    expect(aviso.message).toMatch(/Volver a conectar/);
    expect(aviso.message).toMatch(/Administrar tokens/);
    expect(aviso.message).toMatch(/Probar conexión/);
  });
});

describe('CRM-ISEIE#871 · el token no sale', () => {
  it('ni en el aviso, ni en el estado guardado, ni en los registros', async () => {
    const [aviso] = await avisosDe(campusId);
    for (const donde of [JSON.stringify(aviso), JSON.stringify(await estadoDe(campusId))]) {
      expect(donde).not.toContain(TOKEN);
      expect(donde).not.toContain('secretisimo');
    }
    expect(logs.length).toBeGreaterThan(0);
    for (const l of logs) expect(l).not.toContain('secretisimo');
  });

  it('ni en lo que recibe el frontal (la tarjeta de Integraciones)', async () => {
    const respuesta = {};
    await ctrl.getOne({ params: { provider: 'moodle' }, projectId: campusId, query: { projectId: String(campusId) }, user: { userId: superId, role: 'superadmin' } },
      { json: (d) => Object.assign(respuesta, d) }, (e) => { throw e; });
    const texto = JSON.stringify(respuesta);
    expect(respuesta.data.config_public.token_rechazado).toMatchObject({ fallos: expect.any(Number), desde: expect.any(String) });
    expect(texto).not.toContain(TOKEN);
    expect(texto).not.toContain('secretisimo');
  });
});

describe('CRM-ISEIE#871 · el aviso se retira solo cuando el token vuelve a funcionar', () => {
  it('una llamada que va bien borra el estado y retira el aviso (leído para todos, con resuelta_at)', async () => {
    await pasarMinutos(campusId, 400);
    moodle.acepta = TOKEN;
    expect(await tarea(campusId)).toEqual({ ok: true });
    expect(await estadoDe(campusId)).toBeFalsy();
    const [aviso] = await avisosDe(campusId);
    expect(aviso.metadata.resuelta_at).toBeTruthy();
    expect(aviso.metadata.resuelta).toBe('token_ok');
    expect(aviso.read_by_user_ids.map(Number)).toEqual(expect.arrayContaining(aviso.target_user_ids.map(Number)));
    const campana = await list({ userId: adminDelCampus, role: 'admin', unreadOnly: true, limit: 1000 });
    expect(campana.filter((n) => n.type === TIPO && Number(n.metadata?.campus_id) === campusId)).toHaveLength(0);
  });

  it('si vuelve a fallar más tarde, avisa de nuevo (es otro episodio)', async () => {
    sinFallosSilenciosos();
    moodle.acepta = null;
    expect(await tarea(campusId)).toEqual({ fallo: 'TOKEN' });
    await pasarMinutos(campusId, 5);
    expect(await tarea(campusId)).toEqual({ fallo: 'TOKEN' });
    const abiertos = (await avisosDe(campusId)).filter((a) => !a.metadata.resuelta_at);
    expect(abiertos).toHaveLength(1);
    expect(await avisosDe(campusId)).toHaveLength(2);
  });

  it('guardar un token nuevo en Integraciones borra el estado y retira el aviso; el navegador no puede inventarlo', async () => {
    const llamadaAlControlador = async (cuerpo) => {
      const respuesta = {};
      await ctrl.upsert({ body: cuerpo, projectId: campusId, user: { userId: superId, role: 'superadmin' } },
        { json: (d) => Object.assign(respuesta, d) }, (e) => { throw e; });
      return respuesta;
    };
    // Guardar otra cosa (sin token nuevo) no lo borra, aunque el navegador mande el estado a cero.
    await llamadaAlControlador({ projectId: campusId, provider: 'moodle', active: true, config_public: { url: `https://${marca}-0.campus.test`, token_rechazado: null } });
    expect(await estadoDe(campusId)).toBeTruthy();
    // Ni inventarlo en un campus que no lo tiene.
    await llamadaAlControlador({ projectId: otroCampusId, provider: 'moodle', active: true, config_public: { url: `https://${marca}-1.campus.test`, token_rechazado: { fallos: 9, proximo_at: '2999-01-01T00:00:00Z' } } })
      .catch(() => {});
    expect((await query(`SELECT config_public ? 'token_rechazado' AS hay FROM project_integrations WHERE project_id = $1 AND provider = 'moodle'`, [otroCampusId])).rows[0].hay).toBe(false);

    // Con un token nuevo, sí.
    const r = await llamadaAlControlador({ projectId: campusId, provider: 'moodle', active: true, api_key: TOKEN_NUEVO, config_public: { url: `https://${marca}-0.campus.test` } });
    expect(r.success).toBe(true);
    expect(JSON.stringify(r)).not.toContain(TOKEN_NUEVO);
    expect(await estadoDe(campusId)).toBeFalsy();
    const abiertos = (await avisosDe(campusId)).filter((a) => !a.metadata.resuelta_at);
    expect(abiertos).toHaveLength(0);
    expect((await avisosDe(campusId)).at(-1).metadata.resuelta).toBe('token_nuevo');
  });

  it('«Probar conexión» no espera: con un token que vale, retira el aviso', async () => {
    moodle.acepta = null;
    await tarea(campusId);
    await pasarMinutos(campusId, 5);
    await tarea(campusId);
    expect((await avisosDe(campusId)).filter((a) => !a.metadata.resuelta_at)).toHaveLength(1);

    moodle.acepta = TOKEN_NUEVO;
    const respuesta = {};
    await ctrl.test({ params: { provider: 'moodle' }, projectId: campusId, user: { userId: superId, role: 'superadmin' } },
      { json: (d) => Object.assign(respuesta, d), status: () => ({ json: () => {} }) }, (e) => { throw e; });
    expect(respuesta.success).toBe(false); // el simulado solo acepta el token en `acepta`: aquí vale pero faltan funciones
    expect(await estadoDe(campusId)).toBeFalsy();
    expect((await avisosDe(campusId)).filter((a) => !a.metadata.resuelta_at)).toHaveLength(0);
  });
});
