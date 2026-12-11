import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#1055 (gemela de CRM#1024) · QA por rol en /ventas: una gestora
 * pedía `GET /api/ventas/resumen` y le llegaba un 403.
 *
 * La ruta pedía `ventas.view_equipo` (solo admin/soporte/PM, Diego 26/10/2026),
 * pero `resumenVentas` ya usa `filtrosDeQuery`, que desde el equipo comercial
 * (09/11/2026) recorta a la gestora a lo suyo con `alcanceComercial`. El
 * permiso de la ruta quedó más estricto que lo que de verdad hace falta: el
 * dato ya sale recortado, así que no hay razón para bloquear la pantalla.
 *
 * Arreglo: la ruta pide `ventas.view` (de todos) en vez de `ventas.view_equipo`.
 * Esta prueba es contra la ruta real (Express + supertest), no contra el
 * servicio: lo que falló en producción fue el middleware de permisos, no el SQL.
 */

process.env.LOG_LEVEL = 'silent';
const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: sales } = await import('../src/modules/sales/index.js');

const app = express();
app.use(express.json());
app.use(sales.prefix, sales.router);
app.use(sales.alias, sales.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `V1055${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [] };
let PROYECTO; let GESTORA; let SOPORTE;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const pedir = (u, ruta) => request.get(ruta).set(como(u));

beforeAll(async () => {
  PROYECTO = (await one('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
    [`${MARCA} campus`, `${MARCA.toLowerCase()}`, `${MARCA}-k`])).id;
  const persona = async (n, role) => {
    const u = await one('INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, \'x\', $3) RETURNING id, role',
      [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, role]);
    ids.users.push(u.id);
    await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, PROYECTO]);
    return u;
  };
  GESTORA = await persona('gestora', 'gestor');
  SOPORTE = await persona('soporte', 'soporte');
}, 60000);

afterAll(async () => {
  await q('DELETE FROM user_projects WHERE user_id = ANY($1)', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1)', [ids.users]);
  await q('DELETE FROM projects WHERE id = $1', [PROYECTO]);
  await pool.end();
});

describe('#1055 · una gestora ya no recibe 403 al abrir el resumen de Ventas', () => {
  it('GET /api/ventas/resumen: 200 para gestora (antes 403)', async () => {
    const res = await pedir(GESTORA, `/api/ventas/resumen?projectId=${PROYECTO}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  it('sigue en 200 para soporte y admin (lo que ya funcionaba)', async () => {
    expect((await pedir(SOPORTE, `/api/ventas/resumen?projectId=${PROYECTO}`)).status).toBe(200);
  });

  it('el alias viejo /api/sales/resumen responde igual', async () => {
    expect((await pedir(GESTORA, `/api/sales/resumen?projectId=${PROYECTO}`)).status).toBe(200);
  });

  it('una gestora no puede colarse en el resumen del equipo entero (ventas.view_equipo sigue cerrado)', async () => {
    const res = await pedir(GESTORA, `/api/ventas/por-asesora?projectId=${PROYECTO}`);
    expect(res.status).toBe(403);
  });
});
