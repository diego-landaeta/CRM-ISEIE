import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM#873 · Formaciones: el aviso de «se desbloquea» distinto en Moodle, también en la ficha de
 * la formación y en el listado, y no solo en la vista previa de «Actualizar en Moodle» (CRM#1198).
 * Con la base de verdad y Moodle simulado (plugin local_crm 1.16.0: `local_crm_curso_desbloqueo`).
 *
 * Lo que se defiende:
 *   · lo leído en Moodle se apunta con su hora en el curso unido, y la ficha lo enseña sin
 *     volver a preguntar a Moodle; cambiar los días aquí quita el aviso sin preguntar;
 *   · un campus que no contesta no borra lo de la última vez; un plugin anterior, nada;
 *   · «Comprobar ahora» lee y apunta; «Traer lo de Moodle» copia esos días al CRM, módulo a módulo
 *     o todos, sin escribir en Moodle; lo que cuenta desde la matrícula no se trae;
 *   · el listado dice cuántos módulos distintos tiene cada formación, sin preguntar a Moodle;
 *   · llevarlo a Moodle deja lo leído por viejo (se vuelve a leer);
 *   · los permisos: comprobar pide `moodle.crear_cursos`; traer, editar la formación.
 *
 *   npx vitest run tests/formacionesDesbloqueoEnLaFicha873.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { default: modulo } = await import('../src/modules/products/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { encrypt } = await import('../src/shared/utils/crypto.js');
const {
  leidasParaGuardar, leidasGuardadas, desbloqueoParaLaFicha, sePuedeTraer, vaciarCacheDelCampus,
} = await import('../src/modules/products/formacion.moodle.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `FD1255${Date.now().toString(36)}`;
const PLUGIN = `https://${MARCA.toLowerCase()}.plugin.test`;
const TOKEN = `tok${MARCA}0123456789abcdef`;
const CURSO = 801;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = { users: [], projects: [] };
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const json = (c, status = 200) => new Response(JSON.stringify(c), { status, headers: { 'content-type': 'application/json' } });

let CAMPUS; let ADMIN; let GESTORA; let FORMACION; let MODULOS = [];
let llamadas = [];
/** Lo que contesta `local_crm_curso_desbloqueo`: null = plugin anterior; 'cae' = error HTTP; un objeto = la lectura. */
let moodle = null;

const relativa = (secciones, extra = {}) => ({
  cursoid: CURSO, delcrm: true, relativedate: true, avisos: [],
  secciones: secciones.map(([dias, desde], i) => ({ numero: i + 1, id: 100 + i, dias, desde })),
  ...extra,
});
const ficha = (u = ADMIN) => request.get(`/api/products/${FORMACION}/formacion?projectId=${CAMPUS}`).set(como(u));
const vista = () => request.get(`/api/products/${FORMACION}/formacion/moodle?projectId=${CAMPUS}`).set(como(ADMIN));
const comprobar = (u = ADMIN) => request.post(`/api/products/${FORMACION}/formacion/moodle/desbloqueo`).set(como(u)).send({ projectId: CAMPUS });
const traer = (cuerpo = {}, u = ADMIN) => request.post(`/api/products/${FORMACION}/formacion/moodle/desbloqueo/traer`).set(como(u)).send({ projectId: CAMPUS, ...cuerpo });
const listado = () => request.get(`/api/products/formaciones/desbloqueo?projectId=${CAMPUS}`).set(como(ADMIN));
const llevar = () => request.post(`/api/products/${FORMACION}/formacion/moodle`).set(como(ADMIN)).send({ projectId: CAMPUS });
const llamadasA = (f) => llamadas.filter((x) => x.get('wsfunction') === f);
const diasAqui = () => q('SELECT dias_desbloqueo FROM product_modules WHERE product_id = $1 ORDER BY orden, id', [FORMACION]).then((r) => r.map((x) => x.dias_desbloqueo));
const leido = () => q('SELECT desbloqueo_leido, desbloqueo_leido_at FROM moodle_cursos_producto WHERE product_id = $1', [FORMACION]).then((r) => r[0]);
const ponerModulos = async (dias) => {
  for (let i = 0; i < MODULOS.length; i += 1) await q('UPDATE product_modules SET dias_desbloqueo = $2 WHERE id = $1', [MODULOS[i], dias[i]]);
};
const unir = async (cursos) => {
  await q('DELETE FROM moodle_cursos_producto WHERE product_id = $1', [FORMACION]);
  for (const c of cursos) {
    await q(`INSERT INTO moodle_cursos_producto (product_id, project_id, curso_moodle_id, curso_nombre, dias_secciones)
             VALUES ($1, $2, $3, 'Máster en Voz', '[null, 7, 30]'::jsonb)`, [FORMACION, CAMPUS, c]);
  }
};

beforeAll(async () => {
  const [p] = await q('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
    [`${MARCA} campus`, `${MARCA.toLowerCase()}-campus`, `${MARCA}-key`]);
  ids.projects.push(p.id);
  CAMPUS = p.id;
  const enc = encrypt(TOKEN);
  await q(
    `INSERT INTO project_integrations (project_id, provider, active, encrypted_value, iv, auth_tag, config_public)
     VALUES ($1, 'moodle', true, $2, $3, $4, $5)`,
    [CAMPUS, enc.encrypted, enc.iv, enc.authTag, JSON.stringify({ url: `${PLUGIN}/` })]);
  for (const role of ['admin', 'gestor']) {
    const [u] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
      [`${MARCA} ${role}`, `${role}@${MARCA.toLowerCase()}.test`, role]);
    ids.users.push(u.id);
    await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, CAMPUS]);
    if (role === 'admin') ADMIN = u; else GESTORA = u;
  }
  const [f] = await q(`INSERT INTO products (project_id, nombre, tipo_formacion, fecha_inicio) VALUES ($1, $2, 'master', '2027-02-01') RETURNING id`,
    [CAMPUS, `${MARCA} Máster en Voz`]);
  FORMACION = f.id;
  const mods = await q(`INSERT INTO product_modules (product_id, titulo, orden, dias_desbloqueo)
           VALUES ($1, 'Fundamentos', 1, NULL), ($1, 'Práctica', 2, 7), ($1, 'Final', 3, 30) RETURNING id`, [FORMACION]);
  MODULOS = mods.map((m) => m.id).sort((a, b) => a - b);
}, 60000);

afterAll(async () => {
  await q('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM moodle_cursos_producto WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM products WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM project_integrations WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await pool.end();
}, 60000);

beforeEach(async () => {
  llamadas = [];
  moodle = null;
  vaciarCacheDelCampus();
  await ponerModulos([null, 7, 30]);
  await unir([CURSO]);
  const original = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    if (String(url) !== `${PLUGIN}/webservice/rest/server.php`) return original(url, init);
    const cuerpo = new URLSearchParams(String(init.body));
    llamadas.push(cuerpo);
    const funcion = cuerpo.get('wsfunction');
    if (funcion === 'local_crm_curso_desbloqueo') {
      if (moodle === 'cae') return json({}, 500);
      if (moodle) return json(moodle);
    }
    if (funcion !== 'local_crm_curso_guardar') return json({ exception: 'x', errorcode: 'invalidrecord', message: 'no' });
    return json({
      cursoid: CURSO, nombre: cuerpo.get('nombre'), nombrecorto: 'X', creado: false, visible: false, delcrm: true,
      secciones: [{ numero: 1, id: 1 }, { numero: 2, id: 2 }, { numero: 3, id: 3 }], sobran: 0, avisos: [],
    });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('lo leído, guardado (sin base)', () => {
  const leidas = (pares) => new Map(pares.map(([dias, desde], i) => [i + 1, { dias, desde }]));
  const mods = [{ id: 11, titulo: 'Uno', dias_desbloqueo: null }, { id: 12, titulo: 'Dos', dias_desbloqueo: 7 }];

  it('se guarda por sección y se vuelve a leer igual', () => {
    const l = leidas([[0, 0], [15, 1]]);
    const guardado = leidasParaGuardar(l);
    expect(guardado).toEqual([{ numero: 1, dias: 0, desde: 0 }, { numero: 2, dias: 15, desde: 1 }]);
    expect(leidasGuardadas(guardado)).toEqual(l);
    expect(leidasParaGuardar(null)).toBeNull();
    expect(leidasGuardadas(null)).toBeNull();
  });

  it('la ficha: los distintos con el id del módulo; sin lectura, nada', () => {
    const at = '2026-12-11T10:00:00.000Z';
    const r = desbloqueoParaLaFicha(mods, leidasParaGuardar(leidas([[0, 0], [15, 1]])), at);
    expect(r.se_sabe).toBe(true);
    expect(r.comprobado_at).toBe(at);
    expect(r.distintos).toHaveLength(1);
    expect(r.distintos[0]).toMatchObject({ posicion: 1, modulo: 'Dos', en_moodle: 15, aqui: 7, modulo_id: 12 });
    expect(desbloqueoParaLaFicha(mods, null, at)).toMatchObject({ se_sabe: false, distintos: [] });
    expect(desbloqueoParaLaFicha(mods, null, null)).toMatchObject({ se_sabe: false, comprobado_at: null, distintos: [] });
  });

  it('lo que cuenta desde la matrícula no se trae', () => {
    expect(sePuedeTraer({ en_moodle: 15, desde_moodle: 1 })).toBe(true);
    expect(sePuedeTraer({ en_moodle: null, desde_moodle: null })).toBe(true);
    expect(sePuedeTraer({ en_moodle: 15, desde_moodle: 3 })).toBe(false);
  });
});

describe('la ficha enseña lo último leído, sin preguntar a Moodle', () => {
  it('nunca leído: nada', async () => {
    const r = await ficha();
    expect(r.status).toBe(200);
    expect(r.body.data.desbloqueo_moodle).toMatchObject({ se_sabe: false, comprobado_at: null, distintos: [] });
    expect(llamadasA('local_crm_curso_desbloqueo')).toHaveLength(0);
  });

  it('la vista previa lo apunta con su hora y la ficha lo enseña en el módulo', async () => {
    moodle = relativa([[0, 0], [15, 1], [30, 1]]);
    const v = await vista();
    expect(v.body.data.desbloqueo_moodle).toMatchObject({ se_sabe: true });
    expect(v.body.data.desbloqueo_moodle.distintos).toHaveLength(1);
    const guardado = await leido();
    expect(guardado.desbloqueo_leido).toEqual([{ numero: 1, dias: 0, desde: 0 }, { numero: 2, dias: 15, desde: 1 }, { numero: 3, dias: 30, desde: 1 }]);
    expect(guardado.desbloqueo_leido_at).toBeInstanceOf(Date);

    llamadas = [];
    const r = await ficha();
    expect(llamadasA('local_crm_curso_desbloqueo')).toHaveLength(0);
    const d = r.body.data.desbloqueo_moodle;
    expect(d.se_sabe).toBe(true);
    expect(d.comprobado_at).toBe(guardado.desbloqueo_leido_at.toISOString());
    expect(d.distintos).toEqual([
      { posicion: 1, modulo: 'Práctica', en_moodle: 15, desde_moodle: 1, aqui: 7, modulo_id: MODULOS[1] },
    ]);
  });

  it('cambiar los días aquí quita el aviso sin volver a preguntar', async () => {
    moodle = relativa([[0, 0], [15, 1], [30, 1]]);
    await vista();
    await ponerModulos([null, 15, 30]);
    llamadas = [];
    const r = await ficha();
    expect(r.body.data.desbloqueo_moodle.distintos).toEqual([]);
    expect(llamadasA('local_crm_curso_desbloqueo')).toHaveLength(0);
  });

  it('el campus no contesta: se queda lo de la última vez', async () => {
    moodle = relativa([[0, 0], [15, 1], [30, 1]]);
    await vista();
    const antes = await leido();
    moodle = 'cae';
    const v = await vista();
    expect(v.status).toBe(200);
    // La vista previa no avisa sin leer (CRM#1198), pero la ficha conserva lo de antes.
    expect(v.body.data.desbloqueo_distinto).toEqual([]);
    expect(v.body.data.desbloqueo_moodle.distintos).toHaveLength(1);
    expect(await leido()).toEqual(antes);
  });

  it('plugin anterior a la 1.16.0: se apunta que no se puede saber y no sale nada', async () => {
    moodle = null;
    await vista();
    const g = await leido();
    expect(g.desbloqueo_leido).toBeNull();
    expect(g.desbloqueo_leido_at).toBeInstanceOf(Date);
    const r = await ficha();
    expect(r.body.data.desbloqueo_moodle).toMatchObject({ se_sabe: false, distintos: [] });
  });

  it('con varios cursos unidos, nada', async () => {
    await unir([CURSO, 802]);
    const r = await ficha();
    expect(r.body.data.desbloqueo_moodle).toBeNull();
  });
});

describe('«Comprobar ahora»', () => {
  it('lee Moodle, lo apunta y devuelve lo de la ficha', async () => {
    moodle = relativa([[12, 1], [7, 1], [30, 3]]);
    const r = await comprobar();
    expect(r.status).toBe(200);
    expect(r.body.data.se_sabe).toBe(true);
    expect(r.body.data.distintos.map((d) => d.modulo_id)).toEqual([MODULOS[0], MODULOS[2]]);
    expect(llamadasA('local_crm_curso_desbloqueo')).toHaveLength(1);
    expect(llamadasA('local_crm_curso_guardar')).toHaveLength(0);
    expect((await leido()).desbloqueo_leido).toHaveLength(3);
  });

  it('el campus no contesta: lo dice y no borra lo de antes', async () => {
    moodle = relativa([[0, 0], [15, 1], [30, 1]]);
    await comprobar();
    const antes = await leido();
    moodle = 'cae';
    const r = await comprobar();
    expect(r.status).toBe(502);
    expect(r.body.error).toMatch(/^No se ha podido comprobar en Moodle/);
    expect(await leido()).toEqual(antes);
  });

  it('sin curso unido: 409; sin el permiso de Moodle: 403', async () => {
    await unir([]);
    expect((await comprobar()).status).toBe(409);
    await unir([CURSO]);
    expect((await comprobar(GESTORA)).status).toBe(403);
  });
});

describe('«Traer lo de Moodle»', () => {
  it('un módulo: copia sus días al CRM, deja los demás y no escribe en Moodle', async () => {
    moodle = relativa([[12, 1], [15, 1], [0, 0]]);
    const r = await traer({ modulo_ids: [MODULOS[1]] });
    expect(r.status).toBe(200);
    expect(r.body.data.traidos).toEqual([{ modulo_id: MODULOS[1], modulo: 'Práctica', dias: 15 }]);
    expect(await diasAqui()).toEqual([null, 15, 30]);
    expect(llamadasA('local_crm_curso_guardar')).toHaveLength(0);
    // La ficha que vuelve ya no avisa de ese módulo; de los otros, sí.
    expect(r.body.data.formacion.desbloqueo_moodle.distintos.map((d) => d.modulo_id)).toEqual([MODULOS[0], MODULOS[2]]);
    const [log] = await q(`SELECT details FROM user_activity_log WHERE user_id = $1 AND action = 'products.formacion_traer_desbloqueo' ORDER BY id DESC LIMIT 1`, [ADMIN.id]);
    expect(log.details.modulos).toEqual([{ id: MODULOS[1], antes: 7, ahora: 15 }]);
  });

  it('todos: los deja iguales y el aviso se va, también en el listado', async () => {
    moodle = relativa([[12, 1], [15, 1], [0, 0]]);
    const r = await traer();
    expect(r.status).toBe(200);
    expect(await diasAqui()).toEqual([12, 15, null]);
    expect(r.body.data.formacion.desbloqueo_moodle.distintos).toEqual([]);
    expect((await listado()).body.data).toEqual({});
  });

  it('lo que cuenta desde la matrícula no se trae', async () => {
    moodle = relativa([[0, 0], [15, 3], [0, 0]]);
    const r = await traer();
    expect(r.status).toBe(200);
    expect(r.body.data.traidos.map((d) => d.modulo_id)).toEqual([MODULOS[2]]);
    expect(await diasAqui()).toEqual([null, 7, null]);
  });

  it('sin poder leerlo (plugin anterior): 409 y no cambia nada', async () => {
    moodle = null;
    const r = await traer();
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('SIN_LECTURA');
    expect(await diasAqui()).toEqual([null, 7, 30]);
  });

  it('pide poder editar la formación', async () => {
    moodle = relativa([[12, 1], [15, 1], [0, 0]]);
    const r = await traer({}, GESTORA);
    expect(r.status).toBe(403);
    expect(await diasAqui()).toEqual([null, 7, 30]);
  });

  it('módulos que no son números: 400', async () => {
    expect((await traer({ modulo_ids: ['abc'] })).status).toBe(400);
  });
});

describe('el listado de formaciones', () => {
  it('cuántos módulos distintos tiene cada una, sin preguntar a Moodle', async () => {
    expect((await listado()).body.data).toEqual({});
    moodle = relativa([[12, 1], [15, 1], [30, 1]]);
    await comprobar();
    llamadas = [];
    const r = await listado();
    expect(r.status).toBe(200);
    expect(r.body.data).toEqual({ [FORMACION]: 2 });
    expect(llamadas).toHaveLength(0);
  });
});

describe('al llevarlo a Moodle', () => {
  it('lo leído queda por viejo: se vuelve a leer en la próxima vista previa', async () => {
    moodle = relativa([[12, 1], [15, 1], [30, 1]]);
    await comprobar();
    expect((await llevar()).status).toBe(200);
    expect(await leido()).toEqual({ desbloqueo_leido: null, desbloqueo_leido_at: null });
    expect((await ficha()).body.data.desbloqueo_moodle).toMatchObject({ se_sabe: false, distintos: [] });
  });
});
