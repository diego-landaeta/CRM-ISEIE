import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * Mover una matrícula y su venta a otro campus (CRM-ISEIE#845, gemela de CRM#1213), con la base de verdad.
 *
 * Lo que se defiende:
 *   · mueve la venta, sus cuotas y la matrícula al campus nuevo, con su historial;
 *   · con una factura emitida y abonar_factura, se abona (anularEmitida) y no se toca la original;
 *   · sin motivo, 400, sin tocar nada;
 *   · un campus que no es del que pide, 403, sin abrir transacción;
 *   · ATOMICIDAD: un destino inválido rompe la transacción y el rollback deja todo como estaba;
 *   · matriculas_moodle sin 'hecha': se mueve sola, sin tarea;
 *   · matriculas_moodle 'hecha': se crea una tarea, no se toca Moodle de verdad.
 *
 *   npx vitest run tests/moverCampus845.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { default: matriculas } = await import('../src/modules/matriculas/index.js');
const { default: ventas } = await import('../src/modules/conversions/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const app = express();
app.use(express.json());
app.use(matriculas.prefix, matriculas.router);
app.use(ventas.prefix, ventas.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `MOVCAMP${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = { users: [], projects: [], tasks: [] };
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

let ORIGEN; let DESTINO; let OTRO_CAMPUS_AJENO;
let ADMIN; let GESTORA; let SUPERADMIN;
let CURSO;

async function campus(nombre) {
  const [p] = await q('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
    [`${MARCA} ${nombre}`, `${MARCA.toLowerCase()}-${nombre.toLowerCase()}`, `${MARCA}-${nombre}-key`]);
  ids.projects.push(p.id);
  return p.id;
}

async function persona(n, role, campusId) {
  const [u] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
    [`${MARCA} ${n}`, `${n.toLowerCase()}@${MARCA.toLowerCase()}.test`, role]);
  ids.users.push(u.id);
  if (campusId) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, campusId]);
  return u;
}

/** Una venta con matrícula, cuotas y (opcional) factura y matricula_moodle, en ORIGEN. */
async function ventaConMatricula({ clave, conFactura = false, moodleEstado = null }) {
  const [l] = await q('INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [ORIGEN, `${MARCA} Alumno ${clave}`, `${clave.toLowerCase()}@${MARCA.toLowerCase()}.test`, GESTORA.id]);
  const [c] = await q(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, producto_contratado_id, importe_total, importe_pagado, vendedora_id, fecha_conversion)
     VALUES ($1, $2, 'Curso de prueba', $3, 300, 100, $4, CURRENT_DATE - 10) RETURNING id`,
    [l.id, ORIGEN, CURSO, GESTORA.id]);
  await q(
    `INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento, fecha_cobro, importe_cobrado)
     VALUES ($1, 1, 100, CURRENT_DATE - 10, CURRENT_DATE - 10, 100), ($1, 2, 100, CURRENT_DATE + 20, NULL, NULL)`, [c.id]);
  const [m] = await q(
    `INSERT INTO matriculas (project_id, conversion_id, lead_id, nombre, email, estado, source)
     VALUES ($1, $2, $3, $4, $5, 'validada', 'manual') RETURNING id`,
    [ORIGEN, c.id, l.id, `${MARCA} Alumno ${clave}`, `${clave.toLowerCase()}@${MARCA.toLowerCase()}.test`]);
  let factura = null;
  if (conFactura) {
    const numeroSuelto = 910000000 + Math.floor(Math.random() * 90000000);
    [factura] = await q(
      `INSERT INTO invoices (project_id, serie, ano, numero, codigo, cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad,
                             cliente_cp, cliente_pais, items, base_imponible, total, estado, tipo, conversion_id)
       VALUES ($1, 'A', 2026, $4, $2, 'Alumno', '—', 'Calle 1', 'Madrid', '28001', 'España', '[]'::jsonb, 300, 300, 'emitida', 'normal', $3)
       RETURNING id`, [ORIGEN, `${MARCA}-${clave}`, c.id, numeroSuelto]);
  }
  if (moodleEstado) {
    await q(
      `INSERT INTO matriculas_moodle (conversion_id, lead_id, project_id, estado, programada_para, cursos, moodle_user_id)
       VALUES ($1, $2, $3, $4, NOW(), $5::jsonb, $6)`,
      [c.id, l.id, ORIGEN, moodleEstado, JSON.stringify([{ curso_moodle_id: 12, curso_nombre: 'Curso de prueba' }]),
        moodleEstado === 'hecha' ? 777 : null]);
  }
  return { ventaId: c.id, matriculaId: m.id, leadId: l.id, facturaId: factura?.id || null };
}

beforeAll(async () => {
  ORIGEN = await campus('Origen');
  DESTINO = await campus('Destino');
  OTRO_CAMPUS_AJENO = await campus('Ajeno');
  ADMIN = await persona('ADMIN', 'admin', ORIGEN);
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [ADMIN.id, DESTINO]);
  GESTORA = await persona('GESTORA', 'gestor', ORIGEN);
  SUPERADMIN = await persona('SUPER', 'superadmin', null);
  const [curso] = await q('INSERT INTO products (project_id, nombre, duracion) VALUES ($1, $2, $3) RETURNING id',
    [ORIGEN, `${MARCA} Curso`, '2 meses']);
  CURSO = curso.id;
}, 60000);

afterAll(async () => {
  await q('DELETE FROM tasks WHERE id = ANY($1::int[])', [ids.tasks]);
  await q('DELETE FROM matriculas_movimientos_campus WHERE matricula_id IN (SELECT id FROM matriculas WHERE project_id = ANY($1::int[]) OR project_id = ANY($2::int[]))', [ids.projects, ids.projects]);
  await q('DELETE FROM matriculas_moodle WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM matriculas WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM invoices WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM conversion_installments WHERE conversion_id IN (SELECT id FROM conversions WHERE project_id = ANY($1::int[]))', [ids.projects]);
  await q('DELETE FROM conversions WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM leads WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM products WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await pool.end();
});

describe('mover una venta con cuotas y su matrícula', () => {
  it('las dos pasan al campus nuevo, con sus cuotas, y el historial queda apuntado', async () => {
    const { ventaId, matriculaId } = await ventaConMatricula({ clave: 'MUEVE' });
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: 'Error al matricular en el campus' });
    expect(r.status).toBe(200);
    expect(r.body.data.matricula.project_id).toBe(DESTINO);

    const [c] = await q('SELECT project_id FROM conversions WHERE id = $1', [ventaId]);
    expect(c.project_id).toBe(DESTINO);
    const [{ n: cuotas }] = await q('SELECT COUNT(*)::int AS n FROM conversion_installments WHERE conversion_id = $1', [ventaId]);
    expect(cuotas).toBe(2);

    const hist = await request.get(`/api/matriculas/${matriculaId}/movimientos-campus`).set(como(ADMIN));
    expect(hist.body.data).toHaveLength(1);
    expect(hist.body.data[0]).toMatchObject({ motivo: 'Error al matricular en el campus', usuario: `${MARCA} ADMIN` });
  });

  it('sin motivo, 400 y no toca nada', async () => {
    const { ventaId, matriculaId } = await ventaConMatricula({ clave: 'SINMOTIVO' });
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: '' });
    expect(r.status).toBe(400);
    const [c] = await q('SELECT project_id FROM conversions WHERE id = $1', [ventaId]);
    expect(c.project_id).toBe(ORIGEN);
  });

  it('un campus que no es del que pide: 403, sin abrir transacción', async () => {
    const { ventaId, matriculaId } = await ventaConMatricula({ clave: 'AJENO' });
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: OTRO_CAMPUS_AJENO, motivo: 'Probar el muro' });
    expect(r.status).toBe(403);
    const [c] = await q('SELECT project_id FROM conversions WHERE id = $1', [ventaId]);
    expect(c.project_id).toBe(ORIGEN);
  });

  it('una gestora sin el permiso: 403 en la ruta', async () => {
    const { matriculaId } = await ventaConMatricula({ clave: 'GESTORA' });
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(GESTORA))
      .send({ campus_destino_id: DESTINO, motivo: 'No debería poder' });
    expect(r.status).toBe(403);
  });
});

describe('atomicidad (lo que pide el issue): si algo falla, no se queda nada a medias', () => {
  it('un campus de destino inexistente rompe la transacción, y el rollback deja todo como estaba', async () => {
    const { ventaId, matriculaId } = await ventaConMatricula({ clave: 'ATOMICO' });
    const CAMPUS_INEXISTENTE = 999999999;
    // Solo superadmin (veTodoElCrm) puede pasar un id que no está en su lista de campus
    // sin que el 403 de arriba lo pare antes de llegar a la transacción.
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(SUPERADMIN))
      .send({ campus_destino_id: CAMPUS_INEXISTENTE, motivo: 'Forzar el rollback' });
    expect(r.status).toBe(500);

    const [c] = await q('SELECT project_id FROM conversions WHERE id = $1', [ventaId]);
    expect(c.project_id).toBe(ORIGEN); // ni conversions ni matriculas quedaron a medio mover
    const [m] = await q('SELECT project_id FROM matriculas WHERE id = $1', [matriculaId]);
    expect(m.project_id).toBe(ORIGEN);
    const [{ n: historial }] = await q('SELECT COUNT(*)::int AS n FROM matriculas_movimientos_campus WHERE matricula_id = $1', [matriculaId]);
    expect(historial).toBe(0); // tampoco quedó la fila del historial a medias
  });
});

describe('factura emitida', () => {
  it('con abonar_factura, se abona (queda anulada con su rectificativa) y no se toca la original de otra forma', async () => {
    const { matriculaId, facturaId } = await ventaConMatricula({ clave: 'FACTURA', conFactura: true });
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: 'Cambia de campus con factura', abonar_factura: true });
    expect(r.status).toBe(200);
    expect(r.body.data.abono).toBeTruthy();
    expect(r.body.data.movimiento.abono_factura_id).toBe(r.body.data.abono.id);

    const [f] = await q('SELECT estado, anulada_at, project_id FROM invoices WHERE id = $1', [facturaId]);
    expect(f.anulada_at).not.toBeNull();
    expect(f.project_id).toBe(ORIGEN); // la factura original NO cambia de campus ni de serie
  });

  it('sin abonar_factura, la factura se queda igual (no se toca)', async () => {
    const { matriculaId, facturaId } = await ventaConMatricula({ clave: 'SINABONO', conFactura: true });
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: 'No tocar la factura' });
    expect(r.status).toBe(200);
    expect(r.body.data.abono).toBeNull();
    const [f] = await q('SELECT anulada_at FROM invoices WHERE id = $1', [facturaId]);
    expect(f.anulada_at).toBeNull();
  });
});

describe('Moodle', () => {
  it('sin matriculas_moodle «hecha»: la fila se mueve sola al campus nuevo, sin tarea', async () => {
    const { matriculaId, ventaId } = await ventaConMatricula({ clave: 'MOODLEPROG', moodleEstado: 'programada' });
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: 'Moodle aún no hecho' });
    expect(r.status).toBe(200);
    expect(r.body.data.movimiento.moodle_resultado).toMatchObject({ accion: 'movida_sola' });
    const [mm] = await q('SELECT project_id, estado FROM matriculas_moodle WHERE conversion_id = $1', [ventaId]);
    expect(mm).toMatchObject({ project_id: DESTINO, estado: 'programada' });
  });

  it('con matriculas_moodle «hecha»: se crea una tarea, Moodle no se toca', async () => {
    const { matriculaId, ventaId } = await ventaConMatricula({ clave: 'MOODLEHECHO', moodleEstado: 'hecha' });
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: 'Ya matriculado de verdad' });
    expect(r.status).toBe(200);
    expect(r.body.data.movimiento.moodle_resultado.accion).toBe('tarea');
    const tareaId = r.body.data.movimiento.moodle_resultado.tarea_id;
    expect(tareaId).toBeTruthy();
    ids.tasks.push(tareaId);
    const [t] = await q('SELECT title, priority, project_id FROM tasks WHERE id = $1', [tareaId]);
    expect(t).toMatchObject({ priority: 'alta', project_id: DESTINO });
    const [mm] = await q('SELECT project_id, estado FROM matriculas_moodle WHERE conversion_id = $1', [ventaId]);
    expect(mm).toMatchObject({ project_id: ORIGEN, estado: 'hecha' }); // Moodle de origen, intacto
  });
});