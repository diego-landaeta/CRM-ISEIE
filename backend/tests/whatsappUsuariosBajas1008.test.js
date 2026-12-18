import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#1008 (gemela de CRM#1401) — el selector de WhatsApp
 * (GET /api/whatsapp/usuarios) deja de enseñar a quien ya no trabaja aquí,
 * pero con ?conBajas=1 un admin la puede seguir viendo para abrir un chat
 * antiguo suyo.
 *
 * Contra la base LOCAL (tests/setup.js):
 *   npx vitest run tests/whatsappUsuariosBajas1008.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { olvidarPermisos } = await import('../src/modules/permissions/permissions.service.js');
const whatsapp = await import('../src/modules/whatsapp/index.js').then((m) => m.default);

const app = express();
app.use(express.json());
app.use(whatsapp.prefix, whatsapp.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `WAB${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [] };

let PROYECTO;
let SUPERADMIN; let ADMIN; let GESTORA_ACTIVA; let GESTORA_BAJA;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const ok = (r) => { expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body.data; };

async function persona(n, role, { campus = [], bajaDesde = false } = {}) {
  const u = await one(
    `INSERT INTO users (nombre, email, password_hash, role, ya_no_trabaja_aqui)
     VALUES ($1, $2, 'x', $3, $4) RETURNING id, role`,
    [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, role, bajaDesde]);
  ids.users.push(u.id);
  for (const c of campus) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, c]);
  return u;
}

beforeAll(async () => {
  const p = await one(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} Proyecto`, MARCA.toLowerCase(), `${MARCA}-key`]);
  PROYECTO = p.id; ids.projects.push(PROYECTO);

  SUPERADMIN = await persona('Super', 'superadmin');
  ADMIN = await persona('Admin', 'admin', { campus: [PROYECTO] });
  GESTORA_ACTIVA = await persona('Activa', 'gestor', { campus: [PROYECTO] });
  GESTORA_BAJA = await persona('Baja', 'gestor', { campus: [PROYECTO], bajaDesde: true });

  olvidarPermisos();
});

afterAll(async () => {
  if (ids.users.length) await q(`DELETE FROM users WHERE id = ANY($1::int[])`, [ids.users]);
  if (ids.projects.length) await q(`DELETE FROM projects WHERE id = ANY($1::int[])`, [ids.projects]);
});

describe('whatsapp/usuarios: quien ya no trabaja aqui (CRM-ISEIE#1008)', () => {
  it('como admin (EXISTS, no superadmin): por defecto no sale', async () => {
    const data = ok(await request.get('/api/whatsapp/usuarios').set(como(ADMIN)));
    expect(data.some((u) => u.id === GESTORA_BAJA.id)).toBe(false);
    expect(data.some((u) => u.id === GESTORA_ACTIVA.id)).toBe(true);
  });

  it('como admin, con ?conBajas=1: sale, marcada', async () => {
    const data = ok(await request.get('/api/whatsapp/usuarios?conBajas=1').set(como(ADMIN)));
    const baja = data.find((u) => u.id === GESTORA_BAJA.id);
    expect(baja).toBeTruthy();
    expect(baja.yaNoTrabajaAqui).toBe(true);
  });

  it('como superadmin: por defecto no sale', async () => {
    const data = ok(await request.get('/api/whatsapp/usuarios').set(como(SUPERADMIN)));
    expect(data.some((u) => u.id === GESTORA_BAJA.id)).toBe(false);
  });

  it('como superadmin, con ?conBajas=1: sale, marcada', async () => {
    const data = ok(await request.get('/api/whatsapp/usuarios?conBajas=1').set(como(SUPERADMIN)));
    const baja = data.find((u) => u.id === GESTORA_BAJA.id);
    expect(baja).toBeTruthy();
    expect(baja.yaNoTrabajaAqui).toBe(true);
  });

  it('una gestora (solo la suya): ?conBajas=1 no le cambia nada', async () => {
    const data = ok(await request.get('/api/whatsapp/usuarios?conBajas=1').set(como(GESTORA_ACTIVA)));
    expect(data).toHaveLength(1);
    expect(data[0].id).toBe(GESTORA_ACTIVA.id);
  });
});