import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * Revisión de producción por roles (16/12/2026): lo que fallaba de verdad.
 *
 *   1. Soporte, en «Actividad comercial», se quedaba sin campus (403
 *      MCP_SIN_PROYECTOS) y, con campus, sin nadie a quien ver. Ve lo de todos,
 *      como en el resto del CRM. Por Claude (MCP) sigue con lo suyo.
 *   2. Las facturas de una venta: quien tiene acceso a facturación ve todas las
 *      de su campus (Diego, 19/11), también desde el botón de la venta. Fuera de
 *      su campus, «Venta no encontrada», como siempre.
 *   3. La vista previa de una plantilla con un prospecto daba un 500 (columna
 *      `producto_interes` que ya no existe): ahora sale el curso de interés.
 *
 * Contra la base LOCAL (tests/setup.js).
 *
 *   npx vitest run tests/revisionRoles1612.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { default: facturas } = await import('../src/modules/invoices/index.js');
const { default: plantillas } = await import('../src/modules/email-templates/index.js');
const { actividadComercial } = await import('../src/modules/reports/report.controller.js');
const { proyectosDeLaPersona } = await import('../src/modules/mcp/mcp.model.js');

const app = express();
app.use(express.json());
app.use(facturas.prefix, facturas.router);
app.use(plantillas.prefix, plantillas.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `RVR${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [], leads: [], ventas: [], plantillas: [], productos: [] };
let P; let OTRO; let SOPORTE; let G1; let G2; let G_OTRO; let ADMIN; let VENTA_G2; let LEAD_G2; let PLANTILLA;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

async function persona(n, role, campus = []) {
  const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
    [`${MARCA} ${n}`, `${n.toLowerCase()}@${MARCA.toLowerCase()}.test`, role]);
  ids.users.push(u.id);
  for (const c of campus) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, c]);
  return u;
}

beforeAll(async () => {
  const proy = async (c) => {
    const p = await one(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
      [`${MARCA} ${c}`, `${MARCA.toLowerCase()}-${c}`, `${MARCA}-key-${c}`]);
    ids.projects.push(p.id);
    return p.id;
  };
  P = await proy('a'); OTRO = await proy('b');
  SOPORTE = await persona('SOPORTE', 'soporte');
  ADMIN = await persona('ADMIN', 'admin', [P]);
  G1 = await persona('G1', 'gestor', [P]);
  G2 = await persona('G2', 'gestor', [P]);
  G_OTRO = await persona('GOTRO', 'gestor', [OTRO]);
  const prod = await one(`INSERT INTO products (project_id, nombre, precio) VALUES ($1, $2, 100) RETURNING id`, [P, `${MARCA} Curso de interés`]);
  ids.productos.push(prod.id);
  const l = await one(`INSERT INTO leads (project_id, nombre, email, responsable_id, producto_interes_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [P, `${MARCA} Ana`, `ana@lead.${MARCA.toLowerCase()}.test`, G2.id, prod.id]);
  LEAD_G2 = l.id; ids.leads.push(l.id);
  const v = await one(`INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, vendedora_id)
                       VALUES ($1, $2, 'Curso', 300, $3) RETURNING id`, [LEAD_G2, P, G2.id]);
  VENTA_G2 = v.id; ids.ventas.push(v.id);
  const t = await one(`INSERT INTO email_templates (project_id, name, subject, body_html) VALUES ($1, $2, 'Hola', '<p>{{lead.producto}}</p>') RETURNING id`,
    [P, `${MARCA} plantilla`]);
  PLANTILLA = t.id; ids.plantillas.push(t.id);
});

afterAll(async () => {
  await q('DELETE FROM email_templates WHERE id = ANY($1)', [ids.plantillas]);
  await q('DELETE FROM conversions WHERE id = ANY($1)', [ids.ventas]);
  await q('DELETE FROM leads WHERE id = ANY($1)', [ids.leads]);
  await q('DELETE FROM products WHERE id = ANY($1)', [ids.productos]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1)', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1)', [ids.users]);
  await q('DELETE FROM projects WHERE id = ANY($1)', [ids.projects]);
});

describe('1 · Soporte en «Actividad comercial»', () => {
  async function pedir(u, consulta = {}) {
    const req = { user: { userId: u.id, role: u.role }, query: consulta };
    let data; let error;
    await actividadComercial(req, { json: (b) => { data = b.data; } }, (e) => { error = e; });
    if (error) throw error;
    return data;
  }

  it('soporte, sin campus asignados, ya no recibe «No tienes ningún campus»', async () => {
    await expect(pedir(SOPORTE)).resolves.toBeTruthy();
    await expect(pedir(SOPORTE, { projectId: String(P) })).resolves.toBeTruthy();
  });

  it('por Claude (MCP), soporte sigue con sus campus y nada más', async () => {
    const u = { id: SOPORTE.id, role: 'soporte' };
    expect(await proyectosDeLaPersona(u)).toEqual([]);
    const enPantalla = await proyectosDeLaPersona(u, { conPruebas: true, pantalla: true });
    expect(enPantalla.map((p) => Number(p.id))).toEqual(expect.arrayContaining([P, OTRO]));
  });

  it('una gestora sigue viendo solo sus campus', async () => {
    const suyos = await proyectosDeLaPersona({ id: G1.id, role: 'gestor' }, { conPruebas: true, pantalla: true });
    expect(suyos.map((p) => Number(p.id))).toEqual([P]);
  });
});

describe('2 · Las facturas de una venta de su campus', () => {
  it('una gestora con facturación abre las de la venta de una compañera de su campus', async () => {
    const r = await request.get(`/api/invoices/by-conversion/${VENTA_G2}?projectId=${P}`).set(como(G1));
    expect(r.status).toBe(200);
  });

  it('la dueña de la venta y la admin, también', async () => {
    expect((await request.get(`/api/invoices/by-conversion/${VENTA_G2}?projectId=${P}`).set(como(G2))).status).toBe(200);
    expect((await request.get(`/api/invoices/by-conversion/${VENTA_G2}?projectId=${P}`).set(como(ADMIN))).status).toBe(200);
  });

  it('de otro campus, «Venta no encontrada», igual que una que no existe', async () => {
    const ajena = await request.get(`/api/invoices/by-conversion/${VENTA_G2}`).set(como(G_OTRO));
    const noExiste = await request.get('/api/invoices/by-conversion/999999999').set(como(G1));
    expect(ajena.status).toBe(404);
    expect(ajena.body.code).toBe('CONVERSION_NOT_FOUND');
    expect(noExiste.status).toBe(404);
    expect(noExiste.body.code).toBe('CONVERSION_NOT_FOUND');
  });

  it('un identificador que no es un número sigue siendo un 400', async () => {
    expect((await request.get('/api/invoices/by-conversion/7e1').set(como(G1))).status).toBe(400);
  });
});

describe('3 · Vista previa de una plantilla con un prospecto', () => {
  it('ya no da 500 y pone el curso de interés', async () => {
    const r = await request.post(`/api/email-templates/${PLANTILLA}/render?projectId=${P}`)
      .set(como(ADMIN)).send({ leadId: LEAD_G2 });
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body.data)).toContain(`${MARCA} Curso de interés`);
  });
});
