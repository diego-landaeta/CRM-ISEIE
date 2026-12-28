import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * Preferencias personales (migración 394, gemela de la 138 de diego-landaeta/CRM).
 *
 * `user_views.table_density` era VARCHAR(10) con 'comfortable' (11 letras) por
 * defecto: cualquier preferencia que no dijera la densidad se caía con un 500
 * («value too long for type character varying(10)»), 17 veces en producción.
 *
 *   npx vitest run tests/preferenciasSeGuardan.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: users } = await import('../src/modules/users/index.js');

const app = express();
app.use(express.json());
app.use(users.prefix, users.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `PSG${Date.now().toString(36)}`;
let U;
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

beforeAll(async () => {
  U = (await pool.query(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id, role`,
    [`${MARCA} gestora`, `g@${MARCA.toLowerCase()}.test`])).rows[0];
});
afterAll(async () => {
  await pool.query('DELETE FROM user_views WHERE user_id = $1', [U.id]);
  await pool.query('DELETE FROM users WHERE id = $1', [U.id]);
});

describe('Preferencias de la gestora', () => {
  it('guardar el tema sin decir la densidad ya no da 500', async () => {
    const r = await request.patch(`/api/users/${U.id}/views`).set(como(U)).send({ theme_preference: 'dark' });
    expect(r.status).toBe(200);
  });

  it('«Cómodo» (comfortable) cabe y se guarda', async () => {
    const r = await request.patch(`/api/users/${U.id}/views`).set(como(U)).send({ table_density: 'comfortable' });
    expect(r.status).toBe(200);
    const { rows: [v] } = await pool.query('SELECT table_density FROM user_views WHERE user_id = $1', [U.id]);
    expect(v.table_density).toBe('comfortable');
  });
});
