import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * #891 (gemela de CRM#1277) · La seguridad del MCP desde la pantalla
 * (Conexión → MCP → Seguridad).
 *
 * La pantalla manda y el `.env` queda de reserva, como Brevo: si en el CRM hay
 * valor, ese; si no, el del servidor; y si tampoco, el de siempre. Se prueban
 * las tres situaciones, que lo leen los que de verdad lo usan (desbloqueo,
 * rotación de URLs, alertas, máximo de filas), quién puede tocarlo y que quede
 * en el Registro sin los valores.
 *
 * Contra la base LOCAL (tests/setup.js), con la migración 400.
 *
 *   npx vitest run tests/mcpSeguridadPantalla891.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: mcp } = await import('../src/modules/mcp/index.js');
const ajustes = await import('../src/modules/mcp/mcp.ajustes.js');
const { enteroEnv, siNoEnv, textoEnv, ponerAjustesDePantalla } = await import('../src/modules/mcp/mcp.config.js');
const desbloqueo = await import('../src/modules/mcp/mcp.desbloqueo.js');
const { configRotacion } = await import('../src/modules/mcp/mcp.acceso.js');
const { configAlertas, destinatariosVigilancia } = await import('../src/modules/mcp/mcp.alertas.js');
const { maxFilas } = await import('../src/modules/mcp/mcp.privacidad.js');

const app = express();
app.use(express.json());
app.use(mcp.prefix, mcp.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `SEG${Date.now().toString(36)}`;
const m = MARCA.toLowerCase();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = [];
let SUPER; let ADMIN;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const ver = (u) => request.get('/api/mcp/panel/seguridad').set(como(u));
const poner = (u, cambios) => request.put('/api/mcp/panel/seguridad').set(como(u)).send({ cambios });
const ajusteDe = (body, clave) => body.data.grupos.flatMap((g) => g.ajustes).find((a) => a.clave === clave);

// Lo que estas pruebas tocan del .env, para dejarlo como estaba.
const VARIABLES = ['MCP_CODIGO_OBLIGATORIO', 'MCP_CODIGO_MINUTOS', 'MCP_TOKEN_DIAS', 'MCP_MAX_FILAS', 'MCP_ALERTA_MADRUGADA', 'MCP_AVISO_EMAIL'];
const envAntes = Object.fromEntries(VARIABLES.map((k) => [k, process.env[k]]));

beforeAll(async () => {
  const persona = async (n, role) => {
    const [u] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
      [`${MARCA} ${n}`, `${n}@${m}.test`, role]);
    ids.push(u.id);
    return u;
  };
  SUPER = await persona('super', 'superadmin');
  ADMIN = await persona('admin', 'admin');
  await q('DELETE FROM mcp_ajustes');
}, 60000);

afterEach(async () => {
  for (const k of VARIABLES) {
    if (envAntes[k] === undefined) delete process.env[k]; else process.env[k] = envAntes[k];
  }
  await q('DELETE FROM mcp_ajustes');
  ponerAjustesDePantalla({});
});

afterAll(async () => {
  await q(`DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])`, [ids]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids]);
  await pool.end();
}, 60000);

describe('de dónde sale cada valor: pantalla, servidor o de serie', () => {
  it('sin nada en ningún sitio: el de siempre', async () => {
    delete process.env.MCP_CODIGO_MINUTOS; delete process.env.MCP_MAX_FILAS;
    await ajustes.refrescar();
    expect(enteroEnv('MCP_CODIGO_MINUTOS', 10)).toBe(10);
    expect(maxFilas()).toBe(100);
    const r = await ver(SUPER);
    expect(r.status).toBe(200);
    expect(ajusteDe(r.body, 'MCP_MAX_FILAS')).toMatchObject({ valor: 100, origen: 'defecto', servidor: null });
  });

  it('solo en el .env: el del servidor, y la pantalla lo dice', async () => {
    process.env.MCP_MAX_FILAS = '250';
    process.env.MCP_CODIGO_OBLIGATORIO = '1';
    await ajustes.refrescar();
    expect(maxFilas()).toBe(250);
    expect(desbloqueo.config().obligatorio).toBe(true);
    const r = await ver(SUPER);
    expect(ajusteDe(r.body, 'MCP_MAX_FILAS')).toMatchObject({ valor: 250, origen: 'servidor', servidor: 250 });
    expect(ajusteDe(r.body, 'MCP_CODIGO_OBLIGATORIO')).toMatchObject({ valor: true, origen: 'servidor' });
  });

  it('en la pantalla: manda sobre el .env, al momento y sin reiniciar', async () => {
    process.env.MCP_MAX_FILAS = '250';
    process.env.MCP_CODIGO_OBLIGATORIO = '1';
    process.env.MCP_TOKEN_DIAS = '90';
    const r = await poner(SUPER, { MCP_MAX_FILAS: 40, MCP_CODIGO_OBLIGATORIO: false, MCP_TOKEN_DIAS: 0 });
    expect(r.status).toBe(200);
    expect(r.body.data.cambiadas.sort()).toEqual(['MCP_CODIGO_OBLIGATORIO', 'MCP_MAX_FILAS', 'MCP_TOKEN_DIAS']);
    // Lo leen los que de verdad lo usan.
    expect(maxFilas()).toBe(40);
    expect(desbloqueo.config().obligatorio).toBe(false);
    expect(configRotacion().diasDeVida).toBeNull(); // 0 = no caducan
    const fila = ajusteDe(r.body, 'MCP_MAX_FILAS');
    expect(fila).toMatchObject({ valor: 40, origen: 'pantalla', servidor: 250, cambiadoPor: `${MARCA} super` });
  });

  it('«Devolver al servidor» (null): vuelve a mandar el .env', async () => {
    process.env.MCP_MAX_FILAS = '250';
    await poner(SUPER, { MCP_MAX_FILAS: 40 });
    expect(maxFilas()).toBe(40);
    const r = await poner(SUPER, { MCP_MAX_FILAS: null });
    expect(r.status).toBe(200);
    expect(maxFilas()).toBe(250);
    expect(ajusteDe(r.body, 'MCP_MAX_FILAS')).toMatchObject({ valor: 250, origen: 'servidor' });
    expect(await q(`SELECT 1 FROM mcp_ajustes WHERE clave = 'MCP_MAX_FILAS'`)).toEqual([]);
  });

  it('las alertas: la franja de madrugada y a quién llegan', async () => {
    process.env.MCP_ALERTA_MADRUGADA = '0-6';
    process.env.MCP_AVISO_EMAIL = 'servidor@empresa.test';
    await poner(SUPER, { MCP_ALERTA_MADRUGADA: '1-5', MCP_AVISO_EMAIL: 'seguridad@empresa.test, diego@empresa.test' });
    expect(configAlertas().madrugada).toEqual({ desde: 1, hasta: 5 });
    expect(await destinatariosVigilancia()).toEqual(['seguridad@empresa.test', 'diego@empresa.test']);
    // Vacía en la pantalla: sin alerta de madrugada, aunque el .env diga otra cosa.
    await poner(SUPER, { MCP_ALERTA_MADRUGADA: '' });
    expect(configAlertas().madrugada).toBeNull();
    expect(textoEnv('MCP_ALERTA_MADRUGADA', '0-6')).toBe('');
  });

  it('otros procesos lo ven al refrescar (lo hace cada minuto)', async () => {
    await q(`INSERT INTO mcp_ajustes (clave, valor) VALUES ('MCP_CODIGO_OBLIGATORIO', '1')`);
    ponerAjustesDePantalla({});
    expect(siNoEnv('MCP_CODIGO_OBLIGATORIO', false)).toBe(false);
    await ajustes.refrescar();
    expect(siNoEnv('MCP_CODIGO_OBLIGATORIO', false)).toBe(true);
  });
});

describe('lo que no vale', () => {
  it.each([
    [{ MCP_MAX_FILAS: 0 }, /entre 1 y 500./],
    [{ MCP_MAX_FILAS: 99999 }, /entre 1 y 500./],
    [{ MCP_MAX_FILAS: '' }, /número entero/],
    [{ MCP_CODIGO_OBLIGATORIO: 'quizá' }, /sí o no/],
    [{ MCP_ALERTA_MADRUGADA: 'por la noche' }, /0-6/],
    [{ MCP_AVISO_EMAIL: 'esto no es un correo' }, /no es un correo/],
    [{ MCP_DISABLED: true }, /no es un ajuste de seguridad/],
  ])('%j → 400 en castellano, y no se guarda nada', async (cambios, mensaje) => {
    const r = await poner(SUPER, cambios);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(mensaje);
    expect(await q('SELECT * FROM mcp_ajustes')).toEqual([]);
  });

  it('0 sí vale donde apaga', async () => {
    const r = await poner(SUPER, { MCP_TOKEN_SIN_USO_DIAS: 0 });
    expect(r.status).toBe(200);
    expect(configRotacion().diasSinUso).toBeNull();
  });
});

describe('quién puede', () => {
  it('un admin no ve ni toca la seguridad: 403', async () => {
    expect((await ver(ADMIN)).status).toBe(403);
    expect((await poner(ADMIN, { MCP_MAX_FILAS: 40 })).status).toBe(403);
    expect(await q('SELECT * FROM mcp_ajustes')).toEqual([]);
  });

  it('el panel dice a cada uno si puede', async () => {
    const s = await request.get('/api/mcp/panel').set(como(SUPER));
    const a = await request.get('/api/mcp/panel').set(como(ADMIN));
    expect(s.body.data.puedeSeguridad).toBe(true);
    expect(a.body.data.puedeSeguridad).toBe(false);
  });
});

describe('el Registro', () => {
  it('quién y qué ajustes, sin los valores; y nada si no cambia nada', async () => {
    const [{ desde }] = await q('SELECT clock_timestamp() AS desde');
    await poner(SUPER, { MCP_MAX_FILAS: 40, MCP_AVISO_EMAIL: 'secreto@empresa.test' });
    await poner(SUPER, { MCP_MAX_FILAS: 40 }); // igual: no cambia nada
    const filas = await q(`SELECT action, details FROM user_activity_log WHERE user_id = $1 AND action = 'mcp.seguridad' AND created_at >= $2`, [SUPER.id, desde]);
    expect(filas).toHaveLength(1);
    expect(filas[0].details.claves.sort()).toEqual(['MCP_AVISO_EMAIL', 'MCP_MAX_FILAS']);
    expect(JSON.stringify(filas[0].details)).not.toMatch(/40|secreto/);
  });
});

