import {
  describe, it, expect, beforeAll, afterAll,
} from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import { query } from '../src/shared/config/db.js';
import { errorHandler } from '../src/shared/middleware/errorHandler.js';
import feedbackModule from '../src/modules/feedback/index.js';

/**
 * #788 (gemela de CRM#1132, punto 6 de la auditoría #593/#548): la ficha no
 * puede traer el token de la encuesta —es la credencial que la abre sin
 * contraseña—. El punto 2 del issue (enlace guardado en el registro de
 * correos) no aplica aquí: en este repo el cuerpo de los correos ENVIADOS no
 * se guarda (solo el de los recibidos, `correo-entrante.service.js`).
 */

const marca = `f788${Date.now()}`;
const ids = { users: [], projects: [], leads: [] };
let hayBase = true;
let porQueNo = null;
let proyecto;
let gestora;
let lead;

const uno = async (sql, p) => (await query(sql, p)).rows[0];

const app = express();
app.use(express.json());
app.use(feedbackModule.prefix, feedbackModule.router);
app.use(errorHandler);
const como = (user) => {
  const token = jwt.sign({ userId: user.id, role: user.role }, process.env.JWT_SECRET);
  return (url) => supertest(app).get(url).set('Authorization', `Bearer ${token}`);
};

beforeAll(async () => {
  try {
    proyecto = (await uno('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
      [`Campus ${marca}`, `campus-${marca}`, `${marca}-key`])).id;
    ids.projects.push(proyecto);
    gestora = await uno("INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id, role",
      [`gestora ${marca}`, `gestora@${marca}.test`]);
    ids.users.push(gestora.id);
    await query('INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true)', [gestora.id, proyecto]);
    lead = (await uno('INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [proyecto, `Prospecto ${marca}`, `prospecto@${marca}.test`, gestora.id])).id;
    ids.leads.push(lead);
  } catch (err) {
    hayBase = false;
    porQueNo = err.message;
  }
});

afterAll(async () => {
  for (const [sql, p] of [
    ['DELETE FROM feedback_envios WHERE lead_id = ANY($1::int[])', [ids.leads]],
    ['DELETE FROM leads WHERE id = ANY($1::int[])', [ids.leads]],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]],
  ]) {
    try { await query(sql, p); } catch { /* sigue limpiando */ }
  }
});

describe('la ficha no devuelve el token de la encuesta (#788, gemela de CRM#1132)', () => {
  it('contra la que probar', () => { expect(hayBase, porQueNo || '').toBe(true); });

  it('GET /api/feedback/lead/:leadId no trae el token', async () => {
    if (!hayBase) return;
    const token = `t788${marca}`.padEnd(24, 'x');
    await query(
      "INSERT INTO feedback_envios (lead_id, project_id, disparador, estado, token, email) VALUES ($1, $2, 'dia7', 'enviado', $3, 'x@x.test')",
      [lead, proyecto, token]);
    const res = await como(gestora)(`/api/feedback/lead/${lead}`);
    expect(res.status).toBe(200);
    expect(res.body.data).not.toHaveProperty('token');
    expect(JSON.stringify(res.body)).not.toContain(token);
  });
});