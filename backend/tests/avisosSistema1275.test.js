import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * Gemela de CRM#1275 · A quién llegan los avisos del sistema (soporte,
 * suscripciones) y la lista blanca de pruebas, desde la pantalla
 * (Configuración → «Avisos del sistema»).
 *
 * La pantalla manda y el `.env` queda de reserva: si en el CRM hay valor, ese;
 * si no, el del servidor; y si tampoco, no sale nada. Se prueban las tres
 * situaciones, que de verdad lo usa el freno de correos (EMAIL_LISTA_BLANCA),
 * quién puede tocarlo, y que quede en el Registro sin las direcciones.
 *
 * Contra la base LOCAL (tests/setup.js), con la migración 383.
 *
 *   npx vitest run tests/avisosSistema1275.test.js
 */

process.env.LOG_LEVEL = 'silent';
const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: avisosSistema } = await import('../src/modules/avisos-sistema/index.js');
const ajustes = await import('../src/modules/avisos-sistema/avisos.ajustes.js');
const { textoAviso, avisoActivo, ponerAjustesDePantalla } = await import('../src/modules/avisos-sistema/avisos.config.js');
const { dejaPasar } = await import('../src/shared/services/email-freno.service.js');
const { destinatariosVigilancia } = await import('../src/modules/mcp/mcp.alertas.js');

const app = express();
app.use(express.json());
app.use(avisosSistema.prefix, avisosSistema.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `AVI${Date.now().toString(36)}`;
const m = MARCA.toLowerCase();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = [];
let SUPER; let ADMIN;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const ver = (u) => request.get('/api/avisos-sistema').set(como(u));
const poner = (u, cambios) => request.put('/api/avisos-sistema').set(como(u)).send({ cambios });
const ajusteDe = (body, clave) => body.data.grupos.flatMap((g) => g.ajustes).find((a) => a.clave === clave);

const VARIABLES = ['SOPORTE_EMAIL', 'SUSCRIPCION_AVISO_PARA', 'EMAIL_LISTA_BLANCA', 'MCP_AVISO_EMAIL'];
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
  await q('DELETE FROM avisos_sistema');
}, 60000);

afterEach(async () => {
  for (const k of VARIABLES) {
    if (envAntes[k] === undefined) delete process.env[k]; else process.env[k] = envAntes[k];
  }
  await q('DELETE FROM avisos_sistema');
  ponerAjustesDePantalla({});
});

afterAll(async () => {
  await q(`DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])`, [ids]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids]);
  await pool.end();
}, 60000);

describe('de dónde sale cada valor: pantalla, servidor o sin configurar', () => {
  it('sin nada en ningún sitio: no sale nada', async () => {
    delete process.env.SOPORTE_EMAIL;
    await ajustes.refrescar();
    expect(textoAviso('SOPORTE_EMAIL')).toBe('');
    const r = await ver(SUPER);
    expect(r.status).toBe(200);
    expect(ajusteDe(r.body, 'SOPORTE_EMAIL')).toMatchObject({ valor: '', origen: 'defecto', servidor: null });
  });

  it('solo en el .env: el del servidor, y la pantalla lo dice', async () => {
    process.env.SOPORTE_EMAIL = 'soporte@del-servidor.test';
    await ajustes.refrescar();
    expect(textoAviso('SOPORTE_EMAIL')).toBe('soporte@del-servidor.test');
    const r = await ver(SUPER);
    expect(ajusteDe(r.body, 'SOPORTE_EMAIL')).toMatchObject({ valor: 'soporte@del-servidor.test', origen: 'servidor' });
  });

  it('puesto en el CRM: manda sobre el servidor', async () => {
    process.env.SOPORTE_EMAIL = 'del-servidor@test.test';
    const r1 = await poner(SUPER, { SOPORTE_EMAIL: 'del-crm@test.test' });
    expect(r1.status).toBe(200);
    expect(textoAviso('SOPORTE_EMAIL')).toBe('del-crm@test.test');
    expect(ajusteDe(r1.body, 'SOPORTE_EMAIL')).toMatchObject({ valor: 'del-crm@test.test', origen: 'pantalla', servidor: 'del-servidor@test.test' });
  });

  it('devolver al servidor: null quita la fila y vuelve a mandar el .env', async () => {
    process.env.SOPORTE_EMAIL = 'del-servidor@test.test';
    await poner(SUPER, { SOPORTE_EMAIL: 'del-crm@test.test' });
    const r = await poner(SUPER, { SOPORTE_EMAIL: null });
    expect(r.status).toBe(200);
    expect(textoAviso('SOPORTE_EMAIL')).toBe('del-servidor@test.test');
    expect(ajusteDe(r.body, 'SOPORTE_EMAIL')).toMatchObject({ origen: 'servidor' });
  });
});

describe('se valida lo que se guarda', () => {
  it('rechaza algo que no es un correo', async () => {
    const r = await poner(SUPER, { SOPORTE_EMAIL: 'no-es-un-correo' });
    expect(r.status).toBe(400);
  });

  it('la lista blanca admite un dominio entero con @', async () => {
    const r = await poner(SUPER, { EMAIL_LISTA_BLANCA: '@empresa.test, alguien@fuera.test' });
    expect(r.status).toBe(200);
    expect(textoAviso('EMAIL_LISTA_BLANCA')).toContain('@empresa.test');
  });

  it('la lista blanca rechaza algo que no es ni correo ni dominio', async () => {
    const r = await poner(SUPER, { EMAIL_LISTA_BLANCA: 'cualquier-cosa' });
    expect(r.status).toBe(400);
  });
});

describe('solo super admin', () => {
  it('un admin no puede ver ni guardar', async () => {
    expect((await ver(ADMIN)).status).toBe(403);
    expect((await poner(ADMIN, { SOPORTE_EMAIL: 'x@test.test' })).status).toBe(403);
  });
});

describe('se usa de verdad: el freno de correos de pruebas', () => {
  it('sin lista blanca en ningún sitio, no sale nada fuera de producción', async () => {
    process.env.NODE_ENV = 'development';
    delete process.env.EMAIL_LISTA_BLANCA;
    await ajustes.refrescar();
    expect(dejaPasar('quien.sea@gmail.com').pasa).toBe(false);
  });

  it('con la lista puesta en el CRM, deja pasar a quien está en ella', async () => {
    process.env.NODE_ENV = 'development';
    await poner(SUPER, { EMAIL_LISTA_BLANCA: 'si.pasa@test.test' });
    expect(dejaPasar('si.pasa@test.test').pasa).toBe(true);
    expect(dejaPasar('no.pasa@test.test').pasa).toBe(false);
  });
});

describe('queda en el Registro, sin las direcciones', () => {
  it('anota qué avisos se tocaron y quién, nunca el valor', async () => {
    await poner(SUPER, { SOPORTE_EMAIL: 'secreto-que-no-debe-salir@test.test' });
    const [fila] = await q(
      `SELECT * FROM user_activity_log WHERE user_id = $1 AND action = 'avisos_sistema.editar' ORDER BY id DESC LIMIT 1`,
      [SUPER.id]
    );
    expect(fila).toBeTruthy();
    expect(fila.details.claves).toContain('SOPORTE_EMAIL');
    expect(JSON.stringify(fila.details)).not.toContain('secreto-que-no-debe-salir');
  });
});

describe('se usa de verdad: a quién avisa el MCP', () => {
  it('solo en el .env: avisa a quien diga el servidor', async () => {
    process.env.MCP_AVISO_EMAIL = 'vigila@del-servidor.test';
    await ajustes.refrescar();
    expect(await destinatariosVigilancia()).toEqual(['vigila@del-servidor.test']);
  });

  it('puesto en el CRM: manda sobre el .env', async () => {
    process.env.MCP_AVISO_EMAIL = 'del-servidor@test.test';
    await poner(SUPER, { MCP_AVISO_EMAIL: 'del-crm@test.test' });
    expect(await destinatariosVigilancia()).toEqual(['del-crm@test.test']);
  });
});

describe('tipo booleano: soporte genérico (el primer ajuste real es SUPERVISION_RESUMEN_CORREOS_ACTIVOS, CRM#1576, probado en supervisionResumen877.test.js)', () => {
  it('interpretar: texto "true"/"false" tal cual, cualquier otra cosa a undefined', () => {
    expect(ajustes.interpretar({ tipo: 'booleano' }, 'true')).toBe('true');
    expect(ajustes.interpretar({ tipo: 'booleano' }, 'false')).toBe('false');
    expect(ajustes.interpretar({ tipo: 'booleano' }, 'basura')).toBeUndefined();
  });

  it('avisoActivo: pantalla manda sobre el servidor, y si no hay nada, el valor de serie', () => {
    delete process.env.UN_INTERRUPTOR_DE_PRUEBA;
    expect(avisoActivo('UN_INTERRUPTOR_DE_PRUEBA', false)).toBe(false);
    expect(avisoActivo('UN_INTERRUPTOR_DE_PRUEBA', true)).toBe(true);

    process.env.UN_INTERRUPTOR_DE_PRUEBA = 'true';
    expect(avisoActivo('UN_INTERRUPTOR_DE_PRUEBA', false)).toBe(true);

    ponerAjustesDePantalla({ UN_INTERRUPTOR_DE_PRUEBA: 'false' });
    expect(avisoActivo('UN_INTERRUPTOR_DE_PRUEBA', false)).toBe(false);

    delete process.env.UN_INTERRUPTOR_DE_PRUEBA;
  });
});


