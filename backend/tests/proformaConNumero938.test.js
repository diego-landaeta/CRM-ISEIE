import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * ISEIE#938 (gemela de CRM#1324) · Una proforma con número no se puede
 * cancelar sin su abono.
 *
 * Salió en la revisión de #1231 de CRM (Diego, 01/12/2026): POST
 * /invoices/:id/cancel dejaba pasar a «cancelada» una proforma con número,
 * porque `exigirNoEmitida` dejaba pasar cualquier proforma por serlo, sin
 * mirar si ya tenía número. La proforma toma número de la misma serie fiscal
 * (Diego, 19/11): cancelarla así deja un hueco en la serie sin su abono.
 *
 * Desde ahora (`esFacturaEmitida`, invoices.inmutable.js): con número, una
 * proforma se trata como una emitida (CRM#793) — se anula con su motivo (sale
 * su abono) o se borra solo por «emitida por error» (CRM#1034: sin enviar,
 * sin cobro, la última de su serie). Sin número (esperando aprobación), se
 * sigue cancelando y borrando como siempre.
 *
 *   npx vitest run tests/proformaConNumero938.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { default: modulo } = await import('../src/modules/invoices/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { getStats } = await import('../src/modules/invoices/invoices.model.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `P938${Date.now().toString(36)}`;
const SERIE = `Q${Date.now().toString(36).slice(-6)}`;
const ANO = new Date().getFullYear();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [] };
let P; let ADMIN;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const factura = (id) => one('SELECT * FROM invoices WHERE id = $1', [id]);
const abonosDe = (id) => q(`SELECT * FROM invoices WHERE rectifica_id = $1 AND tipo = 'rectificativa'`, [id]);

// Sin número (aún esperando aprobación): estado 'borrador', como cualquier
// proforma pendiente (`listProformasPendientes`). Con número: 'emitida',
// como sale de `emitirBorrador` al aprobarla.
async function nuevaProforma({ numero, sentAt = null, fechaPago = null, prefijo = 'PRO-' }) {
  const estado = numero == null ? 'borrador' : 'emitida';
  const r = await one(
    `INSERT INTO invoices (project_id, ano, serie, numero, codigo, tipo, estado, fecha_emision, sent_at, fecha_pago,
                           cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                           items, base_imponible, iva_pct, iva_importe, total)
     VALUES ($1, $2, $3, $4, $5, 'proforma', $6, CURRENT_DATE, $7, $8,
             $9, 'X1234567L', 'Calle 1', 'Madrid', '28001', 'España',
             '[{"descripcion":"Curso","cantidad":1,"precio_unitario":100}]'::jsonb, 100, 21, 21, 121)
     RETURNING id`,
    [P, ANO, SERIE, numero, numero == null ? null : `${prefijo}${ANO}/${String(numero).padStart(4, '0')}`,
     estado, sentAt, fechaPago, `${MARCA} Cliente`]);
  return r.id;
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

describe('#938 · sin número, se sigue cancelando y borrando como siempre', () => {
  it('cancel: 200, cancelada', async () => {
    const id = await nuevaProforma({ numero: null });
    const r = await request.post(`/api/invoices/${id}/cancel`).set(como(ADMIN)).send({ motivo: 'Error de carga' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await factura(id)).estado).toBe('cancelada');
  });

  it('DELETE: 200, desaparece', async () => {
    const id = await nuevaProforma({ numero: null });
    const r = await request.delete(`/api/invoices/${id}`).set(como(ADMIN));
    expect(r.status).toBe(200);
    expect(await factura(id)).toBeUndefined();
  });
});

describe('#938 · con número, no se cancela ni se borra sin más', () => {
  it('cancel: 409 FACTURA_EMITIDA, sigue con su número', async () => {
    const id = await nuevaProforma({ numero: 1 });
    const r = await request.post(`/api/invoices/${id}/cancel`).set(como(ADMIN)).send({ motivo: 'Error de carga' });
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.code).toBe('FACTURA_EMITIDA');
    const f = await factura(id);
    expect(f.estado).not.toBe('cancelada');
    expect(f.numero).toBe(1);
  });

  it('DELETE: 409 FACTURA_EMITIDA, también el admin', async () => {
    const id = await nuevaProforma({ numero: 2 });
    const r = await request.delete(`/api/invoices/${id}`).set(como(ADMIN));
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('FACTURA_EMITIDA');
    expect(await factura(id)).toBeTruthy();
  });
});

describe('#938 · se anula con su motivo y sale su abono', () => {
  it('anular: 200, queda anulada y sale su rectificativa por el total', async () => {
    const id = await nuevaProforma({ numero: 3 });
    const r = await request.post(`/api/invoices/${id}/anular`).set(como(ADMIN)).send({ motivo: 'Cliente equivocado' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const f = await factura(id);
    expect(f.anulada_at).not.toBeNull();
    expect(f.motivo_anulacion).toBe('Cliente equivocado');
    const [abono] = await abonosDe(id);
    expect(abono).toBeDefined();
    expect(abono.tipo).toBe('rectificativa');
    expect(Number(abono.total)).toBe(-121);
    expect(r.body.data.abono.id).toBe(abono.id);
  });
});

describe('#938 · se borra solo por «emitida por error»', () => {
  it('última de su serie, sin enviar ni cobrar: se puede, libera el número', async () => {
    const id = await nuevaProforma({ numero: 4 });
    const r = await request.post(`/api/invoices/${id}/eliminar-por-error`).set(como(ADMIN)).send({ motivo: 'Duplicada por error' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await factura(id)).toBeUndefined();
  });

  it('no es la última de su serie: 409, dice que se anule', async () => {
    const vieja = await nuevaProforma({ numero: 5 });
    const nueva = await nuevaProforma({ numero: 6 });
    const r = await request.post(`/api/invoices/${vieja}/eliminar-por-error`).set(como(ADMIN)).send({ motivo: 'Duplicada por error' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('NO_SE_PUEDE_ELIMINAR');
    expect(r.body.error).toMatch(/Anúlala/);
    expect(await factura(vieja)).toBeTruthy();
    expect(await factura(nueva)).toBeTruthy();
  });

  it('enviada: 409, dice que se anule', async () => {
    const id = await nuevaProforma({ numero: 7, sentAt: new Date() });
    const r = await request.post(`/api/invoices/${id}/eliminar-por-error`).set(como(ADMIN)).send({ motivo: 'Duplicada por error' });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('NO_SE_PUEDE_ELIMINAR');
    expect(await factura(id)).toBeTruthy();
  });
});

describe('#938 · con número, cuenta como facturado (Diego, 15/12): Reportes, Dashboard y Facturación, por la misma regla', () => {
  it('proforma de 500 €: +500 en «Facturado»; su abono: vuelve a 0', async () => {
    const antes = await getStats({ projectId: P });
    const id = (await one(
      `INSERT INTO invoices (project_id, ano, serie, numero, codigo, tipo, estado, fecha_emision,
                             cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                             items, base_imponible, iva_pct, iva_importe, total)
       VALUES ($1, $2, $3, 50, $4, 'proforma', 'emitida', CURRENT_DATE,
               $5, 'X1234567L', 'Calle 1', 'Madrid', '28001', 'España',
               '[{"descripcion":"Curso","cantidad":1,"precio_unitario":500}]'::jsonb, 500, 0, 0, 500)
       RETURNING id`,
      [P, ANO, SERIE, `PRO-${ANO}/0050`, `${MARCA} Cliente 500`]
    )).id;

    const conNumero = await getStats({ projectId: P });
    expect(Number(conNumero.total_facturado) - Number(antes.total_facturado)).toBe(500);

    const r = await request.post(`/api/invoices/${id}/anular`).set(como(ADMIN)).send({ motivo: 'Cliente equivocado' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);

    const conAbono = await getStats({ projectId: P });
    expect(Number(conAbono.total_facturado) - Number(antes.total_facturado)).toBe(0);
  });
});