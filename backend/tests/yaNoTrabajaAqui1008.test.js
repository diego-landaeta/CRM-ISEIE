import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#1008/#1022 · "Ya no trabaja aquí" distinto de "no recibe prospectos".
 *
 * Cubre los 5 puntos que pide el ticket: reparto, rankings/"Cómo voy", avisos
 * del equipo, listas de filtro (findAll) y que active (login) no se toque.
 * Más el endpoint nuevo y su permiso.
 *
 *   npx vitest run tests/yaNoTrabajaAqui1008.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { default: modulo } = await import('../src/modules/users/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { gestoresDelReparto } = await import('../src/modules/leads/reparto.js');
const { getGestoresStats } = await import('../src/modules/sales/sales.goals.js');
const { _internos } = await import('../src/jobs/resumenDiarioScheduler.js');
const { findAll } = await import('../src/modules/users/user.model.js');
const { miPuesto } = await import('../src/modules/reports/report.model.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `YNT1008${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

const ids = { users: [], projects: [], leads: [], ventas: [] };
let P; let ADMIN; let GESTORA_NORMAL; let GESTORA_BAJA;

beforeAll(async () => {
  P = (await one(
    `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} campus`, `${MARCA.toLowerCase()}`, `${MARCA}-k`]
  )).id;
  ids.projects.push(P);

  const persona = async (n, role) => {
    const u = await one(
      `INSERT INTO users (nombre, email, password_hash, role, active, is_available)
       VALUES ($1, $2, 'x', $3, true, true) RETURNING id, role, email`,
      [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, role]
    );
    ids.users.push(u.id);
    await q('INSERT INTO user_projects (user_id, project_id, active, recibe_leads) VALUES ($1, $2, true, true)', [u.id, P]);
    return u;
  };

  ADMIN = await persona('admin', 'gestor');
  await q(`INSERT INTO user_permission_overrides (user_id, resource, action, allowed) VALUES ($1, 'users', 'edit', true)`, [ADMIN.id]);
  await q(`INSERT INTO user_permission_overrides (user_id, resource, action, allowed) VALUES ($1, 'users', 'view', true)`, [ADMIN.id]);
  GESTORA_NORMAL = await persona('normal', 'gestor');
  GESTORA_BAJA = await persona('baja', 'gestor');
  // Se marca a mano, como lo deja el endpoint real (fuerza is_available=false
  // en la misma operación): si no, reparto seguiría viéndola disponible.
  await q('UPDATE users SET ya_no_trabaja_aqui = true, ya_no_trabaja_aqui_desde = NOW(), is_available = false WHERE id = $1', [GESTORA_BAJA.id]);

  // Una venta real suya dentro del periodo, para probar que "Cómo voy" la
  // deja fuera del ranking aunque haya vendido (miPuesto, ver más abajo).
  const leadBaja = await one(
    `INSERT INTO leads (project_id, nombre, email, telefono, responsable_id, status, fecha_solicitud)
     VALUES ($1, $2, $3, '+34600000000', $4, 'convertido', CURRENT_DATE) RETURNING id`,
    [P, `${MARCA} lead baja`, `lead-baja@${MARCA.toLowerCase()}.test`, GESTORA_BAJA.id]
  );
  ids.leads.push(leadBaja.id);
  const ventaBaja = await one(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, fecha_conversion, vendedora_id)
     VALUES ($1, $2, 'Curso', 1000, 1000, CURRENT_DATE, $3) RETURNING id`,
    [leadBaja.id, P, GESTORA_BAJA.id]
  );
  ids.ventas.push(ventaBaja.id);
  await q(`INSERT INTO conversion_payments (conversion_id, importe, fecha, metodo) VALUES ($1, 1000, CURRENT_DATE, 'tarjeta')`, [ventaBaja.id]);
}, 60000);

afterAll(async () => {
  for (const [sql, v] of [
    ['DELETE FROM conversion_payments WHERE conversion_id = ANY($1::int[])', ids.ventas],
    ['DELETE FROM conversions WHERE id = ANY($1::int[])', ids.ventas],
    ['DELETE FROM leads WHERE id = ANY($1::int[])', ids.leads],
    ['DELETE FROM user_projects WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM users WHERE id = ANY($1::int[])', ids.users],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', ids.projects],
  ]) {
    await q(sql, [v]);
  }
});

describe('reparto', () => {
  it('ya no trabaja aquí no sale como candidata', async () => {
    const candidatas = await gestoresDelReparto(pool.query.bind(pool), P);
    const idsCandidatas = candidatas.map((c) => c.id);
    expect(idsCandidatas).toContain(GESTORA_NORMAL.id);
    expect(idsCandidatas).not.toContain(GESTORA_BAJA.id);
  });
});

describe('rankings / "Cómo voy" (getGestoresStats)', () => {
  it('ya no trabaja aquí no sale en la tabla, aunque siga active', async () => {
    const { gestores } = await getGestoresStats({ projectId: P, periodo: 'all' });
    const idsTabla = gestores.map((s) => s.user_id);
    expect(idsTabla).toContain(GESTORA_NORMAL.id);
    expect(idsTabla).not.toContain(GESTORA_BAJA.id);
  });
});

describe('"Cómo voy" del equipo (miPuesto, ruta separada de getGestoresStats)', () => {
  it('ya no trabaja aquí no compite en el ranking aunque tenga una venta del periodo', async () => {
    const hoy = new Date().toISOString().slice(0, 10);
    const hace30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const r = await miPuesto({ userId: GESTORA_NORMAL.id, projectIds: [P], from: hace30, to: hoy, esJefe: true });
    const idsTabla = r.tabla.map((f) => f.user_id);
    expect(idsTabla).not.toContain(GESTORA_BAJA.id);
    expect(r.total.cobrado).toBeGreaterThanOrEqual(1000);
  });
});

describe('avisos del equipo (resumenDiarioScheduler)', () => {
  it('no recibe el resumen del día', async () => {
    const destinatarios = await _internos.destinatarios('resumen_diario', ['gestor', 'admin']);
    const emails = destinatarios.map((d) => d.email);
    expect(emails).toContain(GESTORA_NORMAL.email);
    expect(emails).not.toContain(GESTORA_BAJA.email);
  });

  it('tampoco recibe el plan de mañana', async () => {
    const destinatarios = await _internos.destinatariosDelPlan('plan_de_manana');
    const emails = destinatarios.map((d) => d.email);
    expect(emails).toContain(GESTORA_NORMAL.email);
    expect(emails).not.toContain(GESTORA_BAJA.email);
  });
});

describe('listas de filtro (user.model.findAll)', () => {
  it('no sale por defecto', async () => {
    const { users } = await findAll({ projectId: P, page: 1, limit: 100 });
    const idsLista = users.map((u) => u.id);
    expect(idsLista).toContain(GESTORA_NORMAL.id);
    expect(idsLista).not.toContain(GESTORA_BAJA.id);
  });

  it('sale con incluirTodos (pantalla de Usuarios)', async () => {
    const { users } = await findAll({ projectId: P, page: 1, limit: 100, incluirTodos: true });
    expect(users.map((u) => u.id)).toContain(GESTORA_BAJA.id);
  });
});

describe('active (login) no se toca', () => {
  it('la cuenta sigue activa', async () => {
    const u = await one('SELECT active FROM users WHERE id = $1', [GESTORA_BAJA.id]);
    expect(u.active).toBe(true);
  });
});

describe('PATCH /:id/ya-no-trabaja', () => {
  it('marcarlo fuerza is_available=false, sin tocar active', async () => {
    const res = await request.patch(`/api/users/${GESTORA_NORMAL.id}/ya-no-trabaja`)
      .set(como(ADMIN))
      .send({ ya_no_trabaja_aqui: true });
    expect(res.status).toBe(200);
    expect(res.body.data.ya_no_trabaja_aqui).toBe(true);
    expect(res.body.data.is_available).toBe(false);

    const u = await one('SELECT active FROM users WHERE id = $1', [GESTORA_NORMAL.id]);
    expect(u.active).toBe(true);

    await request.patch(`/api/users/${GESTORA_NORMAL.id}/ya-no-trabaja`).set(como(ADMIN)).send({ ya_no_trabaja_aqui: false });
  });

  it('sin permiso users.edit, rechazado', async () => {
    const res = await request.patch(`/api/users/${GESTORA_NORMAL.id}/ya-no-trabaja`)
      .set(como(GESTORA_NORMAL))
      .send({ ya_no_trabaja_aqui: true });
    expect(res.status).toBe(403);
  });
});

describe('GET /availability trae el campo (lo necesita el diálogo del frontend)', () => {
  it('incluye ya_no_trabaja_aqui y su fecha en la lista', async () => {
    const res = await request.get('/api/users/availability').set(como(ADMIN));
    expect(res.status).toBe(200);
    const fila = res.body.data.find((u) => u.id === GESTORA_BAJA.id);
    expect(fila.ya_no_trabaja_aqui).toBe(true);
    expect(fila.ya_no_trabaja_aqui_desde).toBeTruthy();
  });
});

describe('PATCH /:id/availability no puede reactivar a quien está de baja', () => {
  it('rechaza is_available=true mientras ya_no_trabaja_aqui sea true', async () => {
    const res = await request.patch(`/api/users/${GESTORA_BAJA.id}/availability`)
      .set(como(ADMIN))
      .send({ is_available: true });
    expect(res.status).toBe(409);

    const u = await one('SELECT is_available FROM users WHERE id = $1', [GESTORA_BAJA.id]);
    expect(u.is_available).toBe(false);
  });
});

describe('GET /ya-no-trabajan', () => {
  it('devuelve el id de quien está marcado, sin permiso especial', async () => {
    const res = await request.get('/api/users/ya-no-trabajan').set(como(GESTORA_NORMAL));
    expect(res.status).toBe(200);
    expect(res.body.data).toContain(GESTORA_BAJA.id);
    expect(res.body.data).not.toContain(GESTORA_NORMAL.id);
  });
});