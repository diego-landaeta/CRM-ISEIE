import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#1025 · Un abono por el total anula la factura original.
 *
 * El botón "Abono" (ruta /rectificar) creaba la rectificativa pero nunca
 * marcaba la original como anulada, ni siquiera cuando el abono cubría todo
 * el importe — a diferencia del botón "Anular", que sí lo hace. Desde ahora
 * /rectificar marca la original automáticamente cuando el abono (uno solo o
 * varios parciales sumados) deja el pendiente en 0. Y para las que ya
 * quedaron así antes de este cambio, hay una lista de revisión
 * (/pendientes-de-anular) con una marca manual revalidada en el servidor
 * (/marcar-anulada-por-abono).
 *
 *   npx vitest run tests/facturaAutoAnuladaPorAbono1025.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { default: modulo } = await import('../src/modules/invoices/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { olvidarPermisos } = await import('../src/modules/permissions/permissions.service.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `FA1025${Date.now().toString(36)}`;
// Marcada con "1025" para no chocar con la SERIE de otros ficheros de test
// que también usan Date.now(): si dos arrancan en el mismo milisegundo,
// uq_invoice_ano_serie_numero (global, sin project_id) los rechaza (CI 25/11).
// Solo 4 dígitos de reloj (no 5): el abono le antepone una "R" (serie VARCHAR(10)).
const SERIE = `E1025${Date.now().toString(36).slice(-4)}`;
const SERIE_PRO = `P1025${Date.now().toString(36).slice(-4)}`;
const ANO = new Date().getFullYear();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [] };
let P; let ADMIN;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const factura = (id) => one('SELECT * FROM invoices WHERE id = $1', [id]);
const abonosDe = (id) => q(`SELECT * FROM invoices WHERE rectifica_id = $1 AND tipo = 'rectificativa' ORDER BY created_at ASC`, [id]);

let numero = 0;
async function nueva({ total = 121, tipo = 'normal' } = {}) {
  numero += 1;
  const r = await one(
    `INSERT INTO invoices (project_id, ano, serie, numero, codigo, tipo, estado, fecha_emision,
                           cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                           items, base_imponible, iva_pct, iva_importe, total)
     VALUES ($1, $2, $3, $4, $5, $6, 'emitida', CURRENT_DATE, $7, 'X1234567L', 'Calle 1', 'Madrid', '28001', 'España',
             '[{"descripcion":"Curso","cantidad":1,"precio_unitario":100}]'::jsonb, 100, 21, 21, $8)
     RETURNING id`,
    [P, ANO, tipo === 'proforma' ? SERIE_PRO : SERIE, numero,
     `${tipo === 'proforma' ? 'PRO-' : ''}${ANO}/${String(numero).padStart(4, '0')}`,
     tipo, `${MARCA} Cliente`, total]);
  return r.id;
}

// Simula un abono ya creado "a mano" (el hueco histórico, de antes de
// rectificarConAutoAnulacion): inserta la rectificativa directo en SQL, sin
// pasar por el endpoint, así la original se queda sin marcar.
async function abonoHistorico(originalId, total) {
  numero += 1;
  const r = await one(
    `INSERT INTO invoices (project_id, ano, serie, numero, codigo, tipo, estado, fecha_emision,
                           cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                           items, base_imponible, iva_pct, iva_importe, total, rectifica_id, motivo_rectificacion)
     VALUES ($1, $2, $3, $4, $5, 'rectificativa', 'emitida', CURRENT_DATE, $6, 'X1234567L', 'Calle 1', 'Madrid', '28001', 'España',
             '[]'::jsonb, 0, 21, 0, $7, $8, 'Histórico')
     RETURNING id, codigo`,
    [P, ANO, `R${SERIE}`, numero, `R-${ANO}/${String(numero).padStart(4, '0')}`,
     `${MARCA} Cliente`, total, originalId]);
  return r;
}

beforeAll(async () => {
  P = (await one(
    `INSERT INTO projects (nombre, slug, webhook_api_key, factura_serie_default) VALUES ($1, $2, $3, $4) RETURNING id`,
    [`${MARCA} campus`, `${MARCA.toLowerCase()}-a`, `${MARCA}-k`, SERIE])).id;
  ids.projects.push(P);
  ADMIN = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'admin') RETURNING id, role`,
    [`${MARCA} admin`, `admin@${MARCA.toLowerCase()}.test`]);
  ids.users.push(ADMIN.id);
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [ADMIN.id, P]);
}, 60000);

afterAll(async () => {
  for (const [sql, v] of [
    ['UPDATE invoices SET anulada_abono_id = NULL WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM invoices WHERE project_id = ANY($1::int[]) AND rectifica_id IS NOT NULL', ids.projects],
    ['DELETE FROM invoices WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM invoice_sequences WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', ids.users],
    ['DELETE FROM users WHERE id = ANY($1::int[])', ids.users],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', ids.projects],
  ]) {
    try { await q(sql, [v]); } catch { /* sigue limpiando */ }
  }
  await pool.end();
}, 60000);

describe('#1025 · abono por el total anula la original', () => {
  it('un abono por el total vía /rectificar marca la original', async () => {
    const id = await nueva({ total: 121 });
    const r = await request.post(`/api/invoices/${id}/rectificar`).set(como(ADMIN)).send({ motivo: 'Devolución' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.anulada_automaticamente).toBe(true);
    const f = await factura(id);
    expect(f.anulada_at).not.toBeNull();
    expect(f.motivo_anulacion).toContain('Anulación automática');
    const [abono] = await abonosDe(id);
    expect(f.anulada_abono_id).toBe(abono.id);
  });

  it('un abono parcial no marca la original', async () => {
    const id = await nueva({ total: 121 });
    const r = await request.post(`/api/invoices/${id}/rectificar`).set(como(ADMIN)).send({ motivo: 'Parcial', parcial: 60 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.anulada_automaticamente).toBe(false);
    expect((await factura(id)).anulada_at).toBeNull();
  });

  it('dos abonos parciales que juntos cubren el total: se marca con el segundo', async () => {
    const id = await nueva({ total: 100 });
    const r1 = await request.post(`/api/invoices/${id}/rectificar`).set(como(ADMIN)).send({ motivo: 'Parte 1', parcial: 40 });
    expect(r1.body.data.anulada_automaticamente).toBe(false);
    expect((await factura(id)).anulada_at).toBeNull();
    const r2 = await request.post(`/api/invoices/${id}/rectificar`).set(como(ADMIN)).send({ motivo: 'Parte 2', parcial: 60 });
    expect(r2.body.data.anulada_automaticamente).toBe(true);
    const f = await factura(id);
    expect(f.anulada_at).not.toBeNull();
    const abonos = await abonosDe(id);
    expect(abonos).toHaveLength(2);
    expect(f.anulada_abono_id).toBe(abonos[1].id);
  });

  it('una factura ya anulada a mano sigue rechazando el abono (regresión)', async () => {
    const id = await nueva({ total: 121 });
    const anular = await request.post(`/api/invoices/${id}/anular`).set(como(ADMIN)).send({ motivo: 'Anulación manual' });
    expect(anular.status, JSON.stringify(anular.body)).toBe(200);
    const r = await request.post(`/api/invoices/${id}/rectificar`).set(como(ADMIN)).send({ motivo: 'Otra vez' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('YA_ANULADA');
  });
});

describe('#1025 · lista de revisión de las históricas', () => {
  it('sale una factura normal con abono íntegro hecho a mano, nunca una proforma', async () => {
    const normal = await nueva({ total: 80 });
    await abonoHistorico(normal, -80);
    const proforma = await nueva({ total: 80, tipo: 'proforma' });
    await abonoHistorico(proforma, -80);

    const r = await request.get(`/api/invoices/pendientes-de-anular?projectId=${P}`).set(como(ADMIN));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const idsEnLista = r.body.data.map((f) => f.id);
    expect(idsEnLista).toContain(normal);
    expect(idsEnLista).not.toContain(proforma);
  });

  it('no sale una ya anulada, ni una con abono solo parcial', async () => {
    const yaAnulada = await nueva({ total: 50 });
    await request.post(`/api/invoices/${yaAnulada}/anular`).set(como(ADMIN)).send({ motivo: 'Manual' });
    const parcial = await nueva({ total: 50 });
    await abonoHistorico(parcial, -20);

    const r = await request.get(`/api/invoices/pendientes-de-anular?projectId=${P}`).set(como(ADMIN));
    const idsEnLista = r.body.data.map((f) => f.id);
    expect(idsEnLista).not.toContain(yaAnulada);
    expect(idsEnLista).not.toContain(parcial);
  });

  it('marcar a mano revalida en el servidor', async () => {
    const id = await nueva({ total: 90 });
    await abonoHistorico(id, -90);
    const r = await request.post(`/api/invoices/${id}/marcar-anulada-por-abono`).set(como(ADMIN));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const f = await factura(id);
    expect(f.anulada_at).not.toBeNull();
    expect(f.motivo_anulacion).toContain('histórica');

    const sinAbono = await nueva({ total: 90 });
    const r2 = await request.post(`/api/invoices/${sinAbono}/marcar-anulada-por-abono`).set(como(ADMIN));
    expect(r2.status).toBe(409);
    expect(r2.body.code).toBe('NO_CUMPLE');
  });
});

describe('#1025 · alcance de /pendientes-de-anular (revisión del PR #1085)', () => {
  const idsAlcance = { users: [], projects: [], leads: [], conversions: [] };
  let OTRO; let GESTORA_OTRO; let GESTORA1; let GESTORA2; let F1; let F2;

  beforeAll(async () => {
    OTRO = (await one(
      `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
      [`${MARCA} otro campus`, `${MARCA.toLowerCase()}-otro`, `${MARCA}-otro-k`])).id;
    idsAlcance.projects.push(OTRO);
    GESTORA_OTRO = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id, role`,
      [`${MARCA} gestora otro campus`, `gestoraotro@${MARCA.toLowerCase()}.test`]);
    idsAlcance.users.push(GESTORA_OTRO.id);
    await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [GESTORA_OTRO.id, OTRO]);

    const gestora = async (n) => {
      const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id, role`,
        [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`]);
      idsAlcance.users.push(u.id);
      await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, P]);
      return u;
    };
    GESTORA1 = await gestora('gestora1');
    GESTORA2 = await gestora('gestora2');
    // Por catálogo, TODO rol 'gestor' tiene facturas.gestionar por defecto, así
    // que alcanceDeFacturas() da null (sin recorte) salvo que se le quite.
    for (const g of [GESTORA1, GESTORA2]) {
      await q(`INSERT INTO user_permission_overrides (user_id, resource, action, allowed) VALUES ($1, 'facturas', 'gestionar', false)
               ON CONFLICT (user_id, resource, action) DO UPDATE SET allowed = false`, [g.id]);
    }
    olvidarPermisos();

    const ventaDe = async (g) => {
      const l = await one(`INSERT INTO leads (nombre, project_id, responsable_id) VALUES ($1, $2, $3) RETURNING id`,
        [`${MARCA} alumno de ${g.id}`, P, g.id]);
      idsAlcance.leads.push(l.id);
      const v = await one(
        `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, vendedora_id)
         VALUES ($1, $2, 'Curso', 70, 0, $3) RETURNING id`, [l.id, P, g.id]);
      idsAlcance.conversions.push(v.id);
      return v.id;
    };
    const v1 = await ventaDe(GESTORA1);
    const v2 = await ventaDe(GESTORA2);

    F1 = await nueva({ total: 70 });
    await q('UPDATE invoices SET conversion_id = $1 WHERE id = $2', [v1, F1]);
    await abonoHistorico(F1, -70);

    F2 = await nueva({ total: 70 });
    await q('UPDATE invoices SET conversion_id = $1 WHERE id = $2', [v2, F2]);
    await abonoHistorico(F2, -70);
  }, 60000);

  afterAll(async () => {
    await q('DELETE FROM user_permission_overrides WHERE user_id = ANY($1::int[])', [idsAlcance.users]);
    olvidarPermisos();
    await q('DELETE FROM conversions WHERE id = ANY($1::int[])', [idsAlcance.conversions]);
    await q('DELETE FROM leads WHERE id = ANY($1::int[])', [idsAlcance.leads]);
    await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [idsAlcance.users]);
    await q('DELETE FROM users WHERE id = ANY($1::int[])', [idsAlcance.users]);
    await q('DELETE FROM projects WHERE id = ANY($1::int[])', [idsAlcance.projects]);
  }, 60000);

  it('con un campus ajeno: 403 (projectAccess, como /siguiente-numero)', async () => {
    const r = await request.get(`/api/invoices/pendientes-de-anular?projectId=${P}`).set(como(GESTORA_OTRO));
    expect(r.status).toBe(403);
  });

  it('una gestora solo ve en la lista las de sus propias ventas, no las de otra gestora del mismo campus', async () => {
    const r1 = await request.get(`/api/invoices/pendientes-de-anular?projectId=${P}`).set(como(GESTORA1));
    expect(r1.status, JSON.stringify(r1.body)).toBe(200);
    const idsG1 = r1.body.data.map((f) => f.id);
    expect(idsG1).toContain(F1);
    expect(idsG1).not.toContain(F2);

    const r2 = await request.get(`/api/invoices/pendientes-de-anular?projectId=${P}`).set(como(GESTORA2));
    expect(r2.status, JSON.stringify(r2.body)).toBe(200);
    const idsG2 = r2.body.data.map((f) => f.id);
    expect(idsG2).toContain(F2);
    expect(idsG2).not.toContain(F1);

    const rAdmin = await request.get(`/api/invoices/pendientes-de-anular?projectId=${P}`).set(como(ADMIN));
    const idsAdmin = rAdmin.body.data.map((f) => f.id);
    expect(idsAdmin).toContain(F1);
    expect(idsAdmin).toContain(F2);
  });
});

