import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#615 (gemela de CRM#935) · Registro visible de los cambios de
 * fecha y de número de una factura emitida (lo que queda de «cambiar la
 * fecha en su sitio de la serie»): quién, cuándo, el valor de antes y el de
 * después.
 *
 *   npx vitest run tests/facturasCambiosDeFecha615.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { default: modulo } = await import('../src/modules/invoices/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { cambiosDeFecha } = await import('../src/modules/invoices/invoices.model.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `FCF615${Date.now().toString(36)}`;
const ANO = new Date().getFullYear();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [] };
let P; let GESTORA;
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const factura = (id) => one('SELECT * FROM invoices WHERE id = $1', [id]);

let serieN = 0;
async function nueva({ numero = 1 } = {}) {
  serieN += 1;
  // Cada factura en su propia serie: no choca con el orden de ninguna otra.
  const serie = `S${Date.now().toString(36).slice(-5)}${serieN}`;
  const r = await one(
    `INSERT INTO invoices (project_id, ano, serie, numero, codigo, tipo, estado, fecha_emision,
                           cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                           items, base_imponible, iva_pct, iva_importe, total)
     VALUES ($1, $2, $3, $4, $5, 'normal', 'emitida', CURRENT_DATE,
             $6, 'X1234567L', 'Calle 1', 'Madrid', '28001', 'España',
             '[{"descripcion":"Curso","cantidad":1,"precio_unitario":100}]'::jsonb, 100, 21, 21, 121)
     RETURNING id`,
    [P, ANO, serie, numero, `${serie}-${ANO}/${String(numero).padStart(4, '0')}`, `${MARCA} Cliente`]);
  return r.id;
}

beforeAll(async () => {
  P = (await one(
    `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`${MARCA} campus`, `${MARCA.toLowerCase()}`, `${MARCA}-k`])).id;
  ids.projects.push(P);
  GESTORA = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'gestor') RETURNING id, role, nombre`,
    [`${MARCA} gestora`, `gestora@${MARCA.toLowerCase()}.test`]);
  ids.users.push(GESTORA.id);
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [GESTORA.id, P]);
  // «Cambiar fechas» es de serie admin/superadmin, o quien tenga la excepción
  // (editar_fechas_factura): se da por excepción, sin usar el rol admin —
  // evita que un usuario con ese rol contamine consultas globales por rol
  // (p. ej. idsAdministracion() de Certifex, visto en CRM-ISEIE#920).
  await q(`INSERT INTO user_permission_overrides (user_id, resource, action, allowed) VALUES ($1, 'facturas', 'editar_fechas', true)`, [GESTORA.id]);
}, 60000);

afterAll(async () => {
  for (const [sql, v] of [
    ['DELETE FROM invoice_cambios_fecha WHERE invoice_id IN (SELECT id FROM invoices WHERE project_id = ANY($1::int[]))', ids.projects],
    ['DELETE FROM invoices WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM invoice_sequences WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', ids.users],
    ['DELETE FROM users WHERE id = ANY($1::int[])', ids.users],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', ids.projects],
  ]) {
    try { await q(sql, [v]); } catch { /* sigue limpiando */ }
  }
}, 60000);

describe('CRM-ISEIE#615 · registro visible de cambios de fecha y de número', () => {
  it('PATCH /:id/fechas registra el antes y el después de la fecha de emisión', async () => {
    const id = await nueva({ numero: 1 });
    const r = await request.patch(`/api/invoices/${id}/fechas`).set(como(GESTORA)).send({ fechaEmision: '2026-01-15' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const cambios = await cambiosDeFecha(id);
    expect(cambios).toHaveLength(1);
    expect(cambios[0]).toMatchObject({ campo: 'fecha_emision', valor_nuevo: '2026-01-15', usuario_nombre: GESTORA.nombre });
  });

  it('PATCH /:id/fechas registra el cambio de fecha de pago', async () => {
    const id = await nueva({ numero: 1 });
    const r = await request.patch(`/api/invoices/${id}/fechas`).set(como(GESTORA)).send({ fechaPago: '2026-02-01' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const cambios = await cambiosDeFecha(id);
    expect(cambios).toHaveLength(1);
    expect(cambios[0]).toMatchObject({ campo: 'fecha_pago', valor_nuevo: '2026-02-01' });
  });

  it('PATCH /:id/fechas con la MISMA fecha que ya tenía no registra nada', async () => {
    const id = await nueva({ numero: 1 });
    const antes = await factura(id);
    const hoy = String(antes.fecha_emision).slice(0, 10);
    const r = await request.patch(`/api/invoices/${id}/fechas`).set(como(GESTORA)).send({ fechaEmision: hoy });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await cambiosDeFecha(id)).toHaveLength(0);
  });

  it('PATCH /:id/corregir con un número distinto registra el código de antes y el de después', async () => {
    const id = await nueva({ numero: 20 });
    const antes = await factura(id);
    const r = await request.patch(`/api/invoices/${id}/corregir`).set(como(GESTORA)).send({ numero: 21 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const cambios = await cambiosDeFecha(id);
    expect(cambios).toHaveLength(1);
    expect(cambios[0]).toMatchObject({ campo: 'numero', valor_anterior: antes.codigo, valor_nuevo: expect.stringContaining('/0021') });
  });

  it('PATCH /:id/corregir sin cambiar el número ni la fecha no registra nada', async () => {
    const id = await nueva({ numero: 30 });
    const r = await request.patch(`/api/invoices/${id}/corregir`).set(como(GESTORA)).send({
      items: [{ descripcion: 'Otro', cantidad: 1, precio_unitario: 50 }], ivaPct: 21,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await cambiosDeFecha(id)).toHaveLength(0);
  });

  it('GET /:id devuelve cambios_fecha ordenado del más antiguo al más reciente', async () => {
    const id = await nueva({ numero: 40 });
    await request.patch(`/api/invoices/${id}/fechas`).set(como(GESTORA)).send({ fechaEmision: '2026-01-10' });
    await request.patch(`/api/invoices/${id}/fechas`).set(como(GESTORA)).send({ fechaPago: '2026-01-20' });
    const r = await request.get(`/api/invoices/${id}`).set(como(GESTORA));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.cambios_fecha.map((c) => c.campo)).toEqual(['fecha_emision', 'fecha_pago']);
  });

  it('borrar la factura borra en cascada su registro de cambios', async () => {
    const id = await nueva({ numero: 50 });
    await request.patch(`/api/invoices/${id}/fechas`).set(como(GESTORA)).send({ fechaEmision: '2026-01-10' });
    expect(await cambiosDeFecha(id)).toHaveLength(1);
    await q('DELETE FROM invoices WHERE id = $1', [id]);
    expect(await cambiosDeFecha(id)).toHaveLength(0);
  });
});