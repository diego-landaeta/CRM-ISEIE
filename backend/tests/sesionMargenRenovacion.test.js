import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import supertest from 'supertest';
import crypto from 'crypto';
import app from '../src/app.js';
import pool from '../src/shared/config/db.js';

/**
 * Renovar la sesión deja 30 segundos de margen al token viejo (#1216).
 *
 * Antes se anulaba en el acto: con dos pestañas, una recarga doble o un corte
 * de red, la segunda renovación daba 401 y la persona acababa en el acceso.
 * ANTES del arreglo, las dos primeras pruebas fallan.
 */

const request = supertest(app);
const MARCA = `margen_${Date.now().toString(36)}_${process.pid}`;
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
let usuario;
let token;

const crearToken = async () => {
  const t = crypto.randomBytes(40).toString('hex');
  await q(`INSERT INTO user_refresh_tokens (user_id, token_hash, expires_at)
           VALUES ($1, $2, NOW() + INTERVAL '30 days')`, [usuario.id, hash(t)]);
  return t;
};
const renovar = (t) => request.post('/api/auth/refresh').set('Cookie', `refreshToken=${t}`);
const tokenDe = (res) => decodeURIComponent(res.headers['set-cookie']
  .find((c) => c.startsWith('refreshToken=')).split(';')[0].split('=')[1]);
const fila = async (t) => (await q(
  `SELECT expires_at, revoked, EXTRACT(EPOCH FROM expires_at - NOW())::float AS quedan
     FROM user_refresh_tokens WHERE token_hash = $1`, [hash(t)]))[0];
const cerrar = (t, acceso) => request.post('/api/auth/logout')
  .set('Cookie', `refreshToken=${t}`).set('Authorization', `Bearer ${acceso}`);

beforeAll(async () => {
  [usuario] = await q(
    `INSERT INTO users (nombre, email, role, active, password_hash)
     VALUES ($1, $2, 'gestor', true, 'x') RETURNING id`, [MARCA, `${MARCA}@ejemplo.test`]);
});
beforeEach(async () => { token = await crearToken(); });
afterAll(async () => {
  if (!usuario) return;
  await q('DELETE FROM user_refresh_tokens WHERE user_id = $1', [usuario.id]);
  await q('DELETE FROM user_activity_log WHERE user_id = $1', [usuario.id]).catch(() => {});
  await q('DELETE FROM users WHERE id = $1', [usuario.id]).catch(() => {});
});

describe('margen de 30 segundos al renovar la sesión', () => {
  it('dos pestañas que renuevan a la vez con el mismo token entran las dos, cada una con el suyo', async () => {
    const [a, b] = await Promise.all([renovar(token), renovar(token)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(tokenDe(a)).not.toBe(tokenDe(b));
  });

  it('al viejo le quedan 30 segundos como mucho, y usarlo otra vez no los alarga', async () => {
    await renovar(token);
    const antes = await fila(token);
    expect(antes.quedan).toBeGreaterThan(0);
    expect(antes.quedan).toBeLessThanOrEqual(30);
    expect((await renovar(token)).status).toBe(200);
    expect((await fila(token)).expires_at).toEqual(antes.expires_at);
  });

  it('pasado el margen, el viejo ya no vale y el nuevo sí', async () => {
    const nuevo = tokenDe(await renovar(token));
    await q(`UPDATE user_refresh_tokens SET expires_at = expires_at - INTERVAL '31 seconds' WHERE token_hash = $1`, [hash(token)]);
    expect((await renovar(token)).status).toBe(401);
    expect((await renovar(nuevo)).status).toBe(200);
  });

  it('tras cerrar sesión no vale ni el nuevo ni el viejo, y la sesión de otro equipo sigue', async () => {
    const otroEquipo = await crearToken();
    const res = await renovar(token);
    const nuevo = tokenDe(res);
    expect((await cerrar(nuevo, res.body.data.accessToken)).status).toBe(200);
    expect((await renovar(nuevo)).status).toBe(401);
    expect((await renovar(token)).status).toBe(401);
    expect((await renovar(otroEquipo)).status).toBe(200);
  });
});
