import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * Certifex desde Integraciones, sin `.env` (CRM-ISEIE#839, gemela de CRM#1206), contra la base de
 * verdad y con Certifex simulado (nada sale a la red):
 *
 *   · la clave y el secreto se guardan cifrados y ninguna respuesta los
 *     devuelve (el secreto, solo al generarlo);
 *   · lo de la pantalla manda sobre CERTIFEX_*, que queda de reserva;
 *   · «Probar» dice qué deja hacer Certifex, y una clave mala sale en castellano;
 *   · el webhook valida con el secreto guardado y apunta el último aviso;
 *   · el bloque «Diplomas» de un campus: apagar la confirmación en uno no toca
 *     los demás, y sus días e intentos mandan sobre el `.env`;
 *   · cada cambio va al Registro, y sin el permiso (o sin ver todo el CRM), 403.
 *
 *   cd backend && npx vitest run tests/certifexPantalla839.test.js   (en el 360, certifexPantalla1206)
 */

process.env.LOG_LEVEL = 'silent';
const { default: app } = await import('../src/app.js');
const { default: pool } = await import('../src/shared/config/db.js');
const { config, certifex, olvidarCapacidades } = await import('../src/modules/certifex/certifex.cliente.js');
const { ponerConexion, refrescarConexion } = await import('../src/modules/certifex/certifex.conexion.js');
const cfg = await import('../src/modules/diploma-confirmacion/diploma-confirmacion.config.js');
const { refrescarAjustesCampus } = await import('../src/modules/diploma-confirmacion/diploma-confirmacion.campus.js');
const { enCristiano } = await import('../src/modules/registro/registro.model.js');

const request = supertest(app);
const MARCA = `CFX1206${Date.now().toString(36).toUpperCase()}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];

const URL_PANTALLA = 'https://certifex-pantalla.test';
const URL_ENV = 'https://certifex-env.test';
const CLAVE = `cfx_crm_${'A1b2C3d4'.repeat(5)}`;
const CLAVE_MALA = `cfx_crm_${'Zz9Yy8Xx'.repeat(5)}`;
const CLAVE_ENV = `cfx_crm_${'EnvEnvEn'.repeat(5)}`;
const SECRETO_ENV = 'secreto-del-env-1206-0123456789abcdef';

const U = {};
const T = {};
const P = {};

async function persona(clave, role, overrides = [], campus = []) {
  const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, email`,
    [`${MARCA} ${clave}`, `${clave.toLowerCase()}_${MARCA.toLowerCase()}@test.local`, role]);
  for (const [resource, action, allowed] of overrides) {
    await q('INSERT INTO user_permission_overrides (user_id, resource, action, allowed) VALUES ($1, $2, $3, $4)',
      [u.id, resource, action, allowed]);
  }
  for (const pid of campus) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, pid]);
  U[clave] = u;
  T[clave] = jwt.sign({ userId: u.id, email: u.email, role, roles_extra: [], customRoleId: null }, process.env.JWT_SECRET, { expiresIn: '1h' });
}
const como = (c) => ({ Authorization: `Bearer ${T[c]}` });

// ── Certifex de mentira: los dos (el de la pantalla y el del .env) ──────────
const llamadas = [];
const resp = (status, body) => ({ ok: status < 400, status, json: async () => body });
function certifexFalso(url, opts = {}) {
  const u = new URL(url);
  const clave = String(opts.headers?.Authorization || '').replace(/^Bearer /, '');
  llamadas.push({ host: u.origin, ruta: u.pathname, clave });
  if (u.origin === URL_PANTALLA) {
    if (clave !== CLAVE) return resp(401, { error: 'Clave no válida' });
    if (u.pathname === '/api/crm/v1/yo') {
      return resp(200, { nombre: 'CRM', centros: [`${MARCA}A`, `${MARCA}B`], capacidades: ['revertir'], direccionPublica: { ok: true } });
    }
  }
  if (u.origin === URL_ENV) {
    if (clave !== CLAVE_ENV) return resp(401, { error: 'Clave no válida' });
    if (u.pathname === '/api/crm/v1/yo') return resp(200, { nombre: 'CRM del env', centros: [`${MARCA}A`] });
  }
  throw new TypeError('fetch failed');
}

const ENV = ['CERTIFEX_API_URL', 'CERTIFEX_CRM_CLAVE', 'CERTIFEX_PUBLICO_URL', 'CERTIFEX_WEBHOOK_SECRETO',
  'DIPLOMA_CONFIRMACION_ACTIVA', 'DIPLOMA_CONFIRMACION_CENTROS', 'DIPLOMA_CONFIRMACION_DIAS',
  'DIPLOMA_CONFIRMACION_INTENTOS', 'DIPLOMA_CONFIRMACION_ENVIAR_CORREO', 'DIPLOMA_CONFIRMACION_AUTO'];
const envAntes = {};
let fetchOriginal;

beforeAll(async () => {
  for (const k of ENV) { envAntes[k] = process.env[k]; delete process.env[k]; }
  process.env.CERTIFEX_API_URL = URL_ENV;
  process.env.CERTIFEX_CRM_CLAVE = CLAVE_ENV;
  process.env.CERTIFEX_WEBHOOK_SECRETO = SECRETO_ENV;
  process.env.DIPLOMA_CONFIRMACION_ACTIVA = '1';
  process.env.DIPLOMA_CONFIRMACION_DIAS = '9';
  for (const k of ['A', 'B']) {
    ({ id: P[k] } = await one(
      'INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
      [`${MARCA}${k}`, `${MARCA}${k}`.toLowerCase(), `${MARCA}${k}-key`]));
  }
  await persona('super', 'superadmin');
  await persona('adminA', 'admin', [], [P.A]);
  // Con la clave por excepción, pero recortado a su campus: la conexión es de todo el CRM.
  await persona('adminConClave', 'admin', [['integrations', 'certifex', true]], [P.A]);
  await persona('gestorA', 'gestor', [], [P.A]);
  await q("DELETE FROM api_credentials WHERE service = 'certifex'");
  await q('DELETE FROM certifex_avisos');
  ponerConexion(null);
  await refrescarAjustesCampus();
}, 60000);

afterAll(async () => {
  for (const k of ENV) { if (envAntes[k] === undefined) delete process.env[k]; else process.env[k] = envAntes[k]; }
  const us = Object.values(U).map((u) => u.id);
  await q("DELETE FROM api_credentials WHERE service = 'certifex'");
  await q('DELETE FROM certifex_avisos');
  await q('DELETE FROM diploma_ajustes_campus WHERE project_id = ANY($1::int[])', [Object.values(P)]);
  await q('DELETE FROM user_permission_overrides WHERE user_id = ANY($1::int[])', [us]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [us]);
  await q('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [us]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [us]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [Object.values(P)]);
  ponerConexion(null);
  await pool.end();
}, 60000);

beforeEach(() => {
  fetchOriginal = globalThis.fetch;
  globalThis.fetch = vi.fn(async (url, opts) => certifexFalso(String(url), opts));
  llamadas.length = 0;
  olvidarCapacidades();
});
afterEach(() => { globalThis.fetch = fetchOriginal; });

const sinSecretos = (cuerpo) => {
  const t = JSON.stringify(cuerpo);
  expect(t).not.toContain(CLAVE);
  expect(t).not.toContain(CLAVE_ENV);
  expect(t).not.toContain(SECRETO_ENV);
};

describe('permisos', () => {
  it('sin integrations.certifex (un admin de campus, una gestora): 403', async () => {
    for (const quien of ['adminA', 'gestorA']) {
      expect((await request.get('/api/integrations/certifex').set(como(quien))).status, quien).toBe(403);
      expect((await request.put('/api/integrations/certifex').set(como(quien)).send({ url: URL_PANTALLA, clave: CLAVE })).status, quien).toBe(403);
      expect((await request.post('/api/integrations/certifex/secreto').set(como(quien))).status, quien).toBe(403);
    }
  });

  it('con la clave por excepción pero recortado a su campus, tampoco: es de todo el CRM', async () => {
    const r = await request.get('/api/integrations/certifex').set(como('adminConClave'));
    expect(r.status).toBe(403);
    expect(r.body.error).toMatch(/todo el CRM/);
  });

  it('el bloque «Diplomas»: la gestora (sin Integraciones) ni lo ve ni lo cambia; el admin, en otro campus, tampoco', async () => {
    expect((await request.get(`/api/integrations/certifex/diplomas?projectId=${P.A}`).set(como('gestorA'))).status).toBe(403);
    expect((await request.get(`/api/integrations/certifex/diplomas?projectId=${P.B}`).set(como('adminA'))).status).toBe(403);
    expect((await request.put('/api/integrations/certifex/diplomas').set(como('gestorA')).send({ projectId: P.A, confirmacion: false })).status).toBe(403);
    expect((await request.put('/api/integrations/certifex/diplomas').set(como('adminA')).send({ projectId: P.B, confirmacion: false })).status).toBe(403);
  });
});

describe('la conexión', () => {
  it('sin nada en la pantalla, manda el .env y la tarjeta lo dice (sin enseñar la clave)', async () => {
    const r = await request.get('/api/integrations/certifex').set(como('super'));
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ falta_migracion: false, conectada: true, origen: 'servidor', url: URL_ENV });
    expect(r.body.data.servidor).toEqual({ url: URL_ENV, tiene_clave: true, tiene_secreto: true });
    expect(r.body.data.secreto).toEqual({ configurado: true, origen: 'servidor' });
    sinSecretos(r.body);
  });

  it('«Probar» con una clave mala lo dice en castellano y no guarda nada', async () => {
    const r = await request.post('/api/integrations/certifex/probar').set(como('super')).send({ url: URL_PANTALLA, clave: CLAVE_MALA });
    expect(r.status).toBe(200);
    expect(r.body.data.ok).toBe(false);
    expect(r.body.data.mensaje).toMatch(/Certifex no acepta esta clave/);
    expect(await one("SELECT count(*)::int AS n FROM api_credentials WHERE service = 'certifex'")).toEqual({ n: 0 });
  });

  it('una dirección que no es la principal o una clave sin su forma: 400 en castellano', async () => {
    const a = await request.put('/api/integrations/certifex').set(como('super')).send({ url: `${URL_PANTALLA}/api/crm/v1`, clave: CLAVE });
    expect(a.status).toBe(400);
    expect(a.body.error).toMatch(/dirección principal/);
    const b = await request.put('/api/integrations/certifex').set(como('super')).send({ url: URL_PANTALLA, clave: 'abc' });
    expect(b.status).toBe(400);
    expect(b.body.error).toMatch(/cfx_crm_/);
  });

  it('se guarda cifrada, «Probar» dice qué deja hacer y desde ahí manda la pantalla', async () => {
    const r = await request.put('/api/integrations/certifex').set(como('super')).send({ url: `${URL_PANTALLA}/`, clave: CLAVE });
    expect(r.status).toBe(200);
    sinSecretos(r.body);
    expect(r.body.data.prueba.ok).toBe(true);
    expect(r.body.data.prueba.mensaje).toMatch(/reconoce a este CRM como «CRM»/);
    expect(r.body.data.prueba.puede).toEqual(expect.arrayContaining(['emitir diplomas', 'revertir un diploma aún sin entregar']));
    expect(r.body.data.estado).toMatchObject({ conectada: true, origen: 'pantalla', url: URL_PANTALLA });
    expect(r.body.data.estado.guardada).toMatchObject({ hay: true, tiene_clave: true, clave_cola: CLAVE.slice(-4), tiene_secreto: false });
    expect(r.body.data.estado.ultima_prueba).toMatchObject({ ok: true });

    // En la base, cifrada: ni la clave ni un trozo largo de ella.
    const fila = await one("SELECT encrypted_value, metadata FROM api_credentials WHERE service = 'certifex' AND project_id IS NULL");
    expect(fila.encrypted_value).not.toContain(CLAVE);
    expect(JSON.stringify(fila.metadata)).not.toContain(CLAVE);
    // Aquí la cola no se guarda en metadata (en el 360 sí): se calcula al enseñarla, y va arriba.
    expect(fila.metadata).toMatchObject({ api_url: URL_PANTALLA });

    // La pantalla manda sobre el .env (que sigue puesto): todo lo que habla con Certifex va ahí.
    expect(config()).toMatchObject({ url: URL_PANTALLA, clave: CLAVE, origen: 'pantalla' });
    llamadas.length = 0;
    const yo = await certifex('GET', '/yo');
    expect(yo.nombre).toBe('CRM');
    expect(llamadas).toEqual([{ host: URL_PANTALLA, ruta: '/api/crm/v1/yo', clave: CLAVE }]);
  });

  it('cambiar solo la dirección pública no pide la clave otra vez', async () => {
    const r = await request.put('/api/integrations/certifex').set(como('super')).send({ url: URL_PANTALLA, publico_url: 'https://verificar.certifex.test' });
    expect(r.status).toBe(200);
    expect(r.body.data.estado).toMatchObject({ publico_url: 'https://verificar.certifex.test', origen: 'pantalla' });
    expect(config().clave).toBe(CLAVE);
  });

  it('otro proceso lo lee de la base (cada minuto): no hace falta reiniciar', async () => {
    ponerConexion(null);
    expect(config().origen).toBe('servidor');
    await refrescarConexion();
    expect(config()).toMatchObject({ url: URL_PANTALLA, origen: 'pantalla' });
  });
});

describe('el secreto de los avisos', () => {
  const consulta = (secreto) => request.post('/api/certifex/consultas').set('X-Certifex-Secreto', secreto).send({});

  it('«Generar» lo enseña una vez; después la tarjeta no lo devuelve', async () => {
    const g = await request.post('/api/integrations/certifex/secreto').set(como('super'));
    expect(g.status).toBe(200);
    expect(g.body.data.secreto).toMatch(/^[a-f0-9]{64}$/);
    expect(g.body.data.rotado).toBe(true); // ya había uno en el .env
    expect(g.headers['cache-control']).toBe('no-store');
    const secreto = g.body.data.secreto;

    const v = await request.get('/api/integrations/certifex').set(como('super'));
    expect(JSON.stringify(v.body)).not.toContain(secreto);
    expect(v.body.data.secreto).toEqual({ configurado: true, origen: 'pantalla' });
    expect(v.body.data.guardada.tiene_secreto).toBe(true);
    // Generar el secreto no se lleva la clave.
    expect(config().clave).toBe(CLAVE);

    // El webhook valida con el guardado: el del .env ya no entra.
    expect((await consulta(SECRETO_ENV)).status).toBe(401);
    const bueno = await consulta(secreto);
    expect(bueno.status).toBe(400); // pasa la puerta; el cuerpo vacío no vale
    await new Promise((r) => setTimeout(r, 150));
    const t = await request.get('/api/integrations/certifex').set(como('super'));
    expect(t.body.data.ultimo_aviso).toMatchObject({ tipo: 'consulta' });
    expect(new Date(t.body.data.ultimo_aviso.at).getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it('pegar el que ya tiene Certifex también vale', async () => {
    const pegado = 'f'.repeat(48);
    const r = await request.put('/api/integrations/certifex').set(como('super')).send({ url: URL_PANTALLA, webhook_secreto: pegado });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain(pegado);
    expect((await consulta(pegado)).status).toBe(400);
  });
});

describe('el bloque «Diplomas» de cada campus', () => {
  it('de serie: lo del servidor o lo de siempre, y la pantalla dice de dónde sale', async () => {
    const r = await request.get(`/api/integrations/certifex/diplomas?projectId=${P.A}`).set(como('adminA'));
    expect(r.status).toBe(200);
    expect(r.body.data.modulo_encendido).toBe(true);
    expect(r.body.data.ajustes.confirmacion).toMatchObject({ valor: true, origen: 'defecto', variable: 'DIPLOMA_CONFIRMACION_CENTROS' });
    expect(r.body.data.ajustes.dias).toMatchObject({ valor: 9, origen: 'servidor' });
    expect(r.body.data.ajustes.intentos).toMatchObject({ valor: 5, origen: 'defecto' });
    expect(r.body.data.ajustes.automatica).toMatchObject({ valor: false, origen: 'defecto' });
  });

  it('se apaga la confirmación en un campus: ese emite sin pedirla y el otro la sigue pidiendo', async () => {
    expect(cfg.activaEn(`${MARCA}A`)).toBe(true);
    const r = await request.put('/api/integrations/certifex/diplomas').set(como('adminA'))
      .send({ projectId: P.A, confirmacion: false, dias: 12, intentos: 3, enviar_correo: true, automatica: true });
    expect(r.status).toBe(200);
    expect(r.body.data.ajustes.confirmacion).toMatchObject({ valor: false, origen: 'pantalla', de_serie: true });
    expect(r.body.data.ajustes.dias).toMatchObject({ valor: 12, origen: 'pantalla', de_serie: 9 });
    expect(r.body.data.cambiado_por).toBe(`${MARCA} adminA`);

    expect(cfg.activaEn(`${MARCA}A`)).toBe(false);
    expect(cfg.activaEn(`${MARCA}B`)).toBe(true);
    // Lo de la pantalla manda sobre el .env (DIAS=9) solo en su campus.
    expect(cfg.diasDePlazo(`${MARCA}A`)).toBe(12);
    expect(cfg.diasDePlazo(`${MARCA}B`)).toBe(9);
    expect(cfg.intentosMaximos(`${MARCA}A`)).toBe(3);
    expect(cfg.intentosMaximos(`${MARCA}B`)).toBe(5);
    expect(cfg.enviarCorreo(`${MARCA}A`)).toBe(true);
    expect(cfg.enviarCorreo(`${MARCA}B`)).toBe(false);
    expect(cfg.automatica(P.A)).toBe(true);
    expect(cfg.automatica(P.B)).toBe(false);
  });

  it('con el interruptor general apagado, nada vale aunque el campus diga que sí', async () => {
    await request.put('/api/integrations/certifex/diplomas').set(como('adminA')).send({ projectId: P.A, confirmacion: true });
    process.env.DIPLOMA_CONFIRMACION_ACTIVA = '0';
    try {
      expect(cfg.activaEn(`${MARCA}A`)).toBe(false);
      expect(cfg.automatica(P.A)).toBe(false);
      const r = await request.get(`/api/integrations/certifex/diplomas?projectId=${P.A}`).set(como('adminA'));
      expect(r.body.data.modulo_encendido).toBe(false);
    } finally {
      process.env.DIPLOMA_CONFIRMACION_ACTIVA = '1';
    }
  });

  it('números fuera de rango: 400 en castellano; null vuelve al valor de serie', async () => {
    const mal = await request.put('/api/integrations/certifex/diplomas').set(como('adminA')).send({ projectId: P.A, dias: 0 });
    expect(mal.status).toBe(400);
    expect(mal.body.error).toMatch(/Días para contestar: de 1 a 60/);
    const r = await request.put('/api/integrations/certifex/diplomas').set(como('adminA'))
      .send({ projectId: P.A, confirmacion: null, dias: null, intentos: null, enviar_correo: null, automatica: null });
    expect(r.status).toBe(200);
    expect(r.body.data.ajustes.dias).toMatchObject({ valor: 9, origen: 'servidor' });
    expect(await one('SELECT count(*)::int AS n FROM diploma_ajustes_campus WHERE project_id = $1', [P.A])).toEqual({ n: 0 });
    expect(cfg.diasDePlazo(`${MARCA}A`)).toBe(9);
  });
});

describe('el Registro', () => {
  it('quién cambió qué y cuándo, en castellano, sin ningún valor secreto', async () => {
    const filas = await q(
      `SELECT action, details FROM user_activity_log WHERE user_id = ANY($1::int[]) ORDER BY id`,
      [[U.super.id, U.adminA.id]]);
    const frases = filas.map((f) => enCristiano(f.action, f.details, { campus: `${MARCA}A` }));
    expect(frases).toEqual(expect.arrayContaining([
      'Conectó Certifex',
      'Probó la conexión con Certifex',
      'Cambió la conexión con Certifex',
      'Rotó el secreto de los avisos de Certifex',
      'Puso a mano el secreto de los avisos de Certifex',
      `Cambió los ajustes de los diplomas de ${MARCA}A: confirmación previa de serie → no, días para contestar de serie → 12, intentos del enlace de serie → 3, correo al alumno de serie → sale, pedirla de serie → sola`,
    ]));
    const todo = JSON.stringify(filas);
    expect(todo).not.toContain(CLAVE);
    expect(todo).not.toContain('f'.repeat(48));
  });
});

describe('«Quitar»', () => {
  it('borra lo de la pantalla (nada cifrado se queda) y vuelve el .env', async () => {
    const r = await request.delete('/api/integrations/certifex').set(como('super'));
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ origen: 'servidor', url: URL_ENV });
    expect(r.body.data.guardada.hay).toBe(false);
    expect(await one("SELECT count(*)::int AS n FROM api_credentials WHERE service = 'certifex'")).toEqual({ n: 0 });
    expect(config()).toMatchObject({ url: URL_ENV, origen: 'servidor' });
    const frases = (await q("SELECT action, details FROM user_activity_log WHERE user_id = $1 AND action = 'credencial.borrar'", [U.super.id]))
      .map((f) => enCristiano(f.action, f.details));
    expect(frases).toEqual(['Quitó la conexión con Certifex']);
  });
});
