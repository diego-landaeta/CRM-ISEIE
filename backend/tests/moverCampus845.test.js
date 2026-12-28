import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * Mover una matrícula y su venta a otro campus (CRM-ISEIE#845, gemela de CRM#1213), con la base de verdad.
 *
 * Lo que se defiende:
 *   · mueve la venta, sus cuotas y la matrícula al campus nuevo, con su historial;
 *   · con facturas emitidas y abonar_facturas, se abonan (anularEmitida) y no se tocan las originales — puede haber más de una (venta a plazos), y se puede elegir cuáles;
 *   · sin motivo, 400, sin tocar nada;
 *   · un campus que no es del que pide, 403, sin abrir transacción;
 *   · ATOMICIDAD: un destino inválido rompe la transacción y el rollback deja todo como estaba;
 *   · el prospecto se mueve con la venta, o se bloquea si tiene otra venta en origen;
 *   · avisos de lo que no se mueve (links de pago, proformas, apostillas, reparto) y bloqueo si el cobro automático está encendido;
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

/** Una venta con matrícula, cuotas y (opcional) facturas y matricula_moodle, en ORIGEN. Con `leadIdExistente`, cuelga de un prospecto ya creado (para probar varias ventas del mismo). */
async function ventaConMatricula({ clave, conFactura = false, conFacturas = 0, moodleEstado = null, leadIdExistente = null }) {
  let leadId = leadIdExistente;
  if (!leadId) {
    const [l] = await q('INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [ORIGEN, `${MARCA} Alumno ${clave}`, `${clave.toLowerCase()}@${MARCA.toLowerCase()}.test`, GESTORA.id]);
    leadId = l.id;
  }
  const [c] = await q(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, producto_contratado_id, importe_total, importe_pagado, vendedora_id, fecha_conversion)
     VALUES ($1, $2, 'Curso de prueba', $3, 300, 100, $4, CURRENT_DATE - 10) RETURNING id`,
    [leadId, ORIGEN, CURSO, GESTORA.id]);
  await q(
    `INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento, fecha_cobro, importe_cobrado)
     VALUES ($1, 1, 100, CURRENT_DATE - 10, CURRENT_DATE - 10, 100), ($1, 2, 100, CURRENT_DATE + 20, NULL, NULL)`, [c.id]);
  const [m] = await q(
    `INSERT INTO matriculas (project_id, conversion_id, lead_id, nombre, email, estado, source)
     VALUES ($1, $2, $3, $4, $5, 'validada', 'manual') RETURNING id`,
    [ORIGEN, c.id, leadId, `${MARCA} Alumno ${clave}`, `${clave.toLowerCase()}@${MARCA.toLowerCase()}.test`]);
  const numFacturas = conFacturas || (conFactura ? 1 : 0);
  const facturaIds = [];
  for (let i = 0; i < numFacturas; i += 1) {
    const numeroSuelto = 910000000 + Math.floor(Math.random() * 90000000);
    const [factura] = await q(
      `INSERT INTO invoices (project_id, serie, ano, numero, codigo, cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad,
                             cliente_cp, cliente_pais, items, base_imponible, total, estado, tipo, conversion_id)
       VALUES ($1, 'A', 2026, $4, $2, 'Alumno', '—', 'Calle 1', 'Madrid', '28001', 'España', '[]'::jsonb, 300, 300, 'emitida', 'normal', $3)
       RETURNING id`, [ORIGEN, `${MARCA}-${clave}-${i + 1}`, c.id, numeroSuelto]);
    facturaIds.push(factura.id);
  }
  if (moodleEstado) {
    await q(
      `INSERT INTO matriculas_moodle (conversion_id, lead_id, project_id, estado, programada_para, cursos, moodle_user_id)
       VALUES ($1, $2, $3, $4, NOW(), $5::jsonb, $6)`,
      [c.id, leadId, ORIGEN, moodleEstado, JSON.stringify([{ curso_moodle_id: 12, curso_nombre: 'Curso de prueba' }]),
        moodleEstado === 'hecha' ? 777 : null]);
  }
  return { ventaId: c.id, matriculaId: m.id, leadId, facturaId: facturaIds[0] || null, facturaIds };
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

describe('facturas emitidas', () => {
  it('con abonar_facturas, se abona (queda anulada con su rectificativa) y no se toca la original de otra forma', async () => {
    const { matriculaId, facturaId } = await ventaConMatricula({ clave: 'FACTURA', conFacturas: 1 });
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: 'Cambia de campus con factura', abonar_facturas: [facturaId] });
    expect(r.status).toBe(200);
    expect(r.body.data.abonos).toHaveLength(1);
    expect(r.body.data.abonos[0]).toMatchObject({ factura_id: facturaId });
    expect(r.body.data.movimiento.abonos_resultado[0].factura_id).toBe(facturaId);

    const [f] = await q('SELECT estado, anulada_at, project_id FROM invoices WHERE id = $1', [facturaId]);
    expect(f.anulada_at).not.toBeNull();
    expect(f.project_id).toBe(ORIGEN); // la factura original NO cambia de campus ni de serie
  });

  it('sin abonar_facturas, las facturas se quedan igual (no se tocan)', async () => {
    const { matriculaId, facturaId } = await ventaConMatricula({ clave: 'SINABONO', conFacturas: 1 });
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: 'No tocar la factura' });
    expect(r.status).toBe(200);
    expect(r.body.data.abonos).toHaveLength(0);
    const [f] = await q('SELECT anulada_at FROM invoices WHERE id = $1', [facturaId]);
    expect(f.anulada_at).toBeNull();
  });

  it('con dos facturas emitidas (una venta a plazos), se pueden abonar las dos a la vez', async () => {
    const { matriculaId, facturaIds } = await ventaConMatricula({ clave: 'DOSFACTURAS', conFacturas: 2 });
    expect(facturaIds).toHaveLength(2);
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: 'Abonar las dos facturas de la venta a plazos', abonar_facturas: facturaIds });
    expect(r.status).toBe(200);
    expect(r.body.data.abonos).toHaveLength(2);
    expect(r.body.data.abonos.map((a) => a.factura_id).sort()).toEqual([...facturaIds].sort());

    const facturas = await q('SELECT id, anulada_at FROM invoices WHERE id = ANY($1::int[])', [facturaIds]);
    expect(facturas.every((f) => f.anulada_at !== null)).toBe(true);
  });

  it('con dos facturas emitidas, se puede elegir abonar solo una', async () => {
    const { matriculaId, facturaIds } = await ventaConMatricula({ clave: 'ELIGEUNA', conFacturas: 2 });
    const [laQueSeAbona, laQueNo] = facturaIds;
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: 'Solo una de las dos', abonar_facturas: [laQueSeAbona] });
    expect(r.status).toBe(200);
    expect(r.body.data.abonos).toHaveLength(1);
    expect(r.body.data.abonos[0].factura_id).toBe(laQueSeAbona);

    const [abonada] = await q('SELECT anulada_at FROM invoices WHERE id = $1', [laQueSeAbona]);
    expect(abonada.anulada_at).not.toBeNull();
    const [sinTocar] = await q('SELECT anulada_at FROM invoices WHERE id = $1', [laQueNo]);
    expect(sinTocar.anulada_at).toBeNull();
  });
});

describe('el prospecto se mueve con la venta (CRM-ISEIE#845, punto de Diego)', () => {
  it('mueve también el lead al campus nuevo', async () => {
    const { matriculaId, leadId } = await ventaConMatricula({ clave: 'LEADMUEVE' });
    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: 'Se mueve con su prospecto' });
    expect(r.status).toBe(200);
    const [lead] = await q('SELECT project_id FROM leads WHERE id = $1', [leadId]);
    expect(lead.project_id).toBe(DESTINO);
  });

  it('si el prospecto tiene otra venta en el campus de origen, se bloquea (409) y no mueve nada', async () => {
    const { matriculaId: m1, ventaId: v1, leadId } = await ventaConMatricula({ clave: 'DOSVENTAS1' });
    const { ventaId: v2 } = await ventaConMatricula({ clave: 'DOSVENTAS2', leadIdExistente: leadId });
    const r = await request.post(`/api/matriculas/${m1}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: 'Intentar mover una de las dos' });
    expect(r.status).toBe(409);

    const [lead] = await q('SELECT project_id FROM leads WHERE id = $1', [leadId]);
    expect(lead.project_id).toBe(ORIGEN); // nada se movió, ni siquiera el lead
    const [c1] = await q('SELECT project_id FROM conversions WHERE id = $1', [v1]);
    expect(c1.project_id).toBe(ORIGEN);
    const [m1row] = await q('SELECT project_id FROM matriculas WHERE id = $1', [m1]);
    expect(m1row.project_id).toBe(ORIGEN);
    const [c2] = await q('SELECT project_id FROM conversions WHERE id = $1', [v2]);
    expect(c2.project_id).toBe(ORIGEN); // la otra venta, intacta
  });
});

describe('avisos de lo que no se mueve (CRM-ISEIE#845, punto 3 de Diego)', () => {
  it('la vista previa avisa de los links de pago, proformas, apostillas y el reparto', async () => {
    const { matriculaId, ventaId, leadId } = await ventaConMatricula({ clave: 'AVISOS' });
    await q(
      `INSERT INTO payment_links (project_id, lead_id, conversion_id, importe, estado)
       VALUES ($1, $2, $3, 150, 'abierto')`, [ORIGEN, leadId, ventaId]);
    await q(
      `INSERT INTO invoices (project_id, serie, ano, numero, codigo, cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad,
                             cliente_cp, cliente_pais, items, base_imponible, total, estado, tipo, conversion_id)
       VALUES ($1, 'A', 2026, $2, $3, 'Alumno', '—', 'Calle 1', 'Madrid', '28001', 'España', '[]'::jsonb, 300, 300, 'emitida', 'proforma', $4)`,
      [ORIGEN, 920000001 + Math.floor(Math.random() * 90000), `${MARCA}-PROFORMA`, ventaId]);
    await q(
      `INSERT INTO apostillas (project_id, lead_id, conversion_id, estado) VALUES ($1, $2, $3, 'en_tramite')`,
      [ORIGEN, leadId, ventaId]);
    await q(
      `INSERT INTO conversion_vendedoras (conversion_id, user_id, porcentaje) VALUES ($1, $2, 100)`,
      [ventaId, GESTORA.id]);

    const r = await request.get(`/api/matriculas/${matriculaId}/mover-campus/vista-previa`).set(como(ADMIN));
    expect(r.status).toBe(200);
    expect(r.body.data.avisos.links_pago_vivos).toMatchObject({ n: 1, importe: 150 });
    expect(r.body.data.avisos.proformas_pendientes).toBe(1);
    expect(r.body.data.avisos.apostillas_en_curso).toBe(1);
    expect(r.body.data.avisos.reparto).toHaveLength(1);
    expect(r.body.data.avisos.reparto[0]).toMatchObject({ nombre: `${MARCA} GESTORA` });
    expect(r.body.data.avisos.cobro_automatico_activo).toBe(false);
  });

  it('con el cobro automático encendido, se bloquea el mover (409) y no mueve nada', async () => {
    const { matriculaId, ventaId } = await ventaConMatricula({ clave: 'COBROAUTO' });
    await q(
      `INSERT INTO conversion_cobro_auto (conversion_id, project_id, activo, activado_el) VALUES ($1, $2, true, NOW())`,
      [ventaId, ORIGEN]);

    const prev = await request.get(`/api/matriculas/${matriculaId}/mover-campus/vista-previa`).set(como(ADMIN));
    expect(prev.body.data.avisos.cobro_automatico_activo).toBe(true);

    const r = await request.post(`/api/matriculas/${matriculaId}/mover-campus`).set(como(ADMIN))
      .send({ campus_destino_id: DESTINO, motivo: 'Intentar mover con el cobro automático encendido' });
    expect(r.status).toBe(409);

    const [c] = await q('SELECT project_id FROM conversions WHERE id = $1', [ventaId]);
    expect(c.project_id).toBe(ORIGEN);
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