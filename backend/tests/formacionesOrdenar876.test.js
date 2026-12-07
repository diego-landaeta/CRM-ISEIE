import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#876 (gemela de CRM#1258) · Formaciones: renumerar 1…n desde la pantalla las formaciones con los
 * módulos fuera de orden (lo que CRM#1226 dejó como SQL en sus «Pasos para Diego»).
 *
 * Lo que se defiende, con la base de verdad:
 *   · con una formación 0–5 y otra 1–6, el aviso cuenta 1, en su campus;
 *   · «Ordenar» deja las dos 1–6 y el aviso desaparece;
 *   · conserva el orden que ya tenían (también con huecos y empates) y no toca nada
 *     más: ni títulos, ni horas, ni descripción, ni días de desbloqueo, ni updated_at;
 *   · queda en el Registro quién lo hizo y cuántas tocó;
 *   · alcance: un admin solo ve y ordena las de sus campus; sin el permiso, 403;
 *   · sin `confirmar: true`, no se toca nada.
 *
 *   npx vitest run tests/formacionesOrdenar876.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { default: modulo } = await import('../src/modules/products/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const Registro = await import('../src/modules/registro/registro.model.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `FO876${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = { users: [], projects: [] };
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

const TITULOS = ['Fundamentos', 'Evaluación', 'Diagnóstico', 'Intervención', 'Casos', 'Trabajo final'];
const UNO_A_SEIS = [1, 2, 3, 4, 5, 6];

let CAMPUS; let OTRO; let ADMIN; let ADMIN_OTRO; let GESTORA;
let CERO_A_CINCO; let UNO_A_SEIS_ID; let AJENA;

const enLaBase = (productId) => q(
  `SELECT id, orden, titulo, descripcion, horas, dias_desbloqueo, updated_at
     FROM product_modules WHERE product_id = $1 ORDER BY orden, id`, [productId]);

async function campus(nombre) {
  const [p] = await q('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
    [`${MARCA} ${nombre}`, `${MARCA.toLowerCase()}-${nombre.toLowerCase()}`, `${MARCA}-${nombre}-key`]);
  ids.projects.push(p.id);
  return p.id;
}
async function persona(role, projectId) {
  const [u] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
    [`${MARCA} ${role} ${projectId}`, `${role}${projectId}@${MARCA.toLowerCase()}.test`, role]);
  ids.users.push(u.id);
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, projectId]);
  return u;
}
/** Una formación con los seis módulos en los `ordenes` dados (en el orden de TITULOS). */
async function formacion(projectId, nombre, ordenes) {
  const [f] = await q(`INSERT INTO products (project_id, nombre, num_modulos) VALUES ($1, $2, $3) RETURNING id`,
    [projectId, `${MARCA} ${nombre}`, ordenes.length]);
  for (const [i, o] of ordenes.entries()) {
    await q(`INSERT INTO product_modules (product_id, titulo, descripcion, horas, orden, dias_desbloqueo, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, '2026-01-0${(i % 9) + 1}T10:00:00Z')`,
    [f.id, TITULOS[i] ?? `M${i}`, `Temario ${i}`, 10 + i, o, (i + 1) * 7]);
  }
  return f.id;
}

beforeAll(async () => {
  CAMPUS = await campus('Campus');
  OTRO = await campus('Otro');
  ADMIN = await persona('admin', CAMPUS);
  ADMIN_OTRO = await persona('admin', OTRO);
  GESTORA = await persona('gestor', CAMPUS);
  CERO_A_CINCO = await formacion(CAMPUS, 'Diplomado 0-5', [0, 1, 2, 3, 4, 5]);
  UNO_A_SEIS_ID = await formacion(CAMPUS, 'Curso 1-6', UNO_A_SEIS);
  AJENA = await formacion(OTRO, 'Ajena 0-5', [0, 1, 2, 3, 4, 5]);
}, 60000);

afterAll(async () => {
  await q('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM products WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await pool.end();
}, 60000);

describe('Formaciones: «Ordenar 1…n» los módulos fuera de sitio (CRM-ISEIE#876)', () => {
  it('sin el permiso (una gestora), 403 al ver y al ordenar', async () => {
    const ver = await request.get('/api/products/formaciones/orden-modulos').set(como(GESTORA));
    const ordenar = await request.post('/api/products/formaciones/orden-modulos').set(como(GESTORA)).send({ confirmar: true });
    expect([ver.status, ordenar.status]).toEqual([403, 403]);
  });

  it('con una formación 0–5 y otra 1–6, el aviso cuenta 1, en su campus y sin los de otros', async () => {
    const r = await request.get('/api/products/formaciones/orden-modulos').set(como(ADMIN));
    expect(r.status).toBe(200);
    expect(r.body.data.total).toBe(1);
    expect(r.body.data.modulos).toBe(6);
    expect(r.body.data.campus).toEqual([{
      project_id: CAMPUS, campus: `${MARCA} Campus`,
      formaciones: [{ id: CERO_A_CINCO, nombre: `${MARCA} Diplomado 0-5`, activa: true, modulos: 6, fuera: 6, desde: 0, hasta: 5 }],
    }]);
  });

  it('el admin del otro campus ve solo la suya', async () => {
    const r = await request.get('/api/products/formaciones/orden-modulos').set(como(ADMIN_OTRO));
    expect(r.body.data.total).toBe(1);
    expect(r.body.data.campus.map((c) => c.project_id)).toEqual([OTRO]);
    expect(r.body.data.campus[0].formaciones.map((f) => f.id)).toEqual([AJENA]);
  });

  it('sin confirmar no se toca nada', async () => {
    const antes = await enLaBase(CERO_A_CINCO);
    const r = await request.post('/api/products/formaciones/orden-modulos').set(como(ADMIN)).send({});
    expect(r.status).toBe(400);
    expect(await enLaBase(CERO_A_CINCO)).toEqual(antes);
  });

  it('«Ordenar»: las dos quedan 1–6, conserva el orden y no toca nada más; el aviso desaparece', async () => {
    const antes = await enLaBase(CERO_A_CINCO);
    const otraAntes = await enLaBase(UNO_A_SEIS_ID);
    const ajenaAntes = await enLaBase(AJENA);

    const r = await request.post('/api/products/formaciones/orden-modulos').set(como(ADMIN)).send({ confirmar: true });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ formaciones: 1, modulos: 6, campus: [{ project_id: CAMPUS, formaciones: 1, modulos: 6 }] });
    expect(r.body.data.quedan.total).toBe(0);

    const despues = await enLaBase(CERO_A_CINCO);
    expect(despues.map((m) => m.orden)).toEqual(UNO_A_SEIS);
    // Mismos módulos, en el mismo orden, con todo lo demás igual: solo cambia `orden`.
    const sinOrden = ({ orden: _orden, ...resto }) => resto;
    expect(despues.map(sinOrden)).toEqual(antes.map(sinOrden));
    expect(await enLaBase(UNO_A_SEIS_ID)).toEqual(otraAntes);
    // La del otro campus, intacta.
    expect(await enLaBase(AJENA)).toEqual(ajenaAntes);

    const aviso = await request.get('/api/products/formaciones/orden-modulos').set(como(ADMIN));
    expect(aviso.body.data).toEqual({ total: 0, modulos: 0, campus: [] });
  });

  it('queda en el Registro quién lo hizo y cuántas tocó', async () => {
    const filas = await q(
      `SELECT user_id, details FROM user_activity_log WHERE action = 'products.ordenar_modulos' AND user_id = $1`, [ADMIN.id]);
    expect(filas).toHaveLength(1);
    expect(filas[0].details).toMatchObject({ project_id: CAMPUS, campus: `${MARCA} Campus`, formaciones: 1, modulos: 6, product_ids: [CERO_A_CINCO] });
    // Y así lo ve el admin de ese campus en Registro (la vista general, de personas).
    const r = await Registro.listar({ vista: 'general', fuentes: ['usuario'], usuarioId: ADMIN.id, campus: [CAMPUS] });
    const fila = r.filas.find((f) => f.accion === 'products.ordenar_modulos');
    expect(fila).toMatchObject({ usuario_id: ADMIN.id, project_id: CAMPUS });
    expect(fila.resumen).toBe(`Ordenó 1…n los módulos de 1 formación (6 módulos renumerados) en ${MARCA} Campus`);
  });

  it('volver a pulsar no hace nada ni apunta nada', async () => {
    const r = await request.post('/api/products/formaciones/orden-modulos').set(como(ADMIN)).send({ confirmar: true });
    expect(r.body.data).toMatchObject({ formaciones: 0, modulos: 0, campus: [] });
    const filas = await q(`SELECT 1 FROM user_activity_log WHERE action = 'products.ordenar_modulos' AND user_id = $1`, [ADMIN.id]);
    expect(filas).toHaveLength(1);
  });

  it('con huecos y empates conserva el orden que ya tenían (orden, id)', async () => {
    // 10, 10, 3, 7, 0, 20 → por (orden, id): el 0, el 3, el 7, los dos 10 por id, y el 20.
    const f = await formacion(CAMPUS, 'Huecos', [10, 10, 3, 7, 0, 20]);
    const antes = await enLaBase(f);
    const r = await request.post('/api/products/formaciones/orden-modulos').set(como(ADMIN)).send({ confirmar: true });
    expect(r.body.data).toMatchObject({ formaciones: 1, modulos: 6 });
    const despues = await enLaBase(f);
    expect(despues.map((m) => m.orden)).toEqual(UNO_A_SEIS);
    expect(despues.map((m) => m.id)).toEqual(antes.map((m) => m.id));
    expect(despues.map((m) => m.titulo)).toEqual(['Casos', 'Diagnóstico', 'Intervención', 'Fundamentos', 'Evaluación', 'Trabajo final']);
  });

  it('la del otro campus la ordena su admin, no el de este', async () => {
    expect((await enLaBase(AJENA)).map((m) => m.orden)).toEqual([0, 1, 2, 3, 4, 5]);
    const r = await request.post('/api/products/formaciones/orden-modulos').set(como(ADMIN_OTRO)).send({ confirmar: true });
    expect(r.body.data).toMatchObject({ formaciones: 1, modulos: 6, campus: [{ project_id: OTRO }] });
    expect((await enLaBase(AJENA)).map((m) => m.orden)).toEqual(UNO_A_SEIS);
  });
});
