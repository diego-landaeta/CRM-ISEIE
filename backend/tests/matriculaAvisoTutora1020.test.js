import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';

/**
 * #1020 (gemela de CRM#1429) · la matrícula automática avisa a la tutora.
 *
 * Cuando el CRM matricula solo a alguien en Moodle (#455, fase 2), la tutora de cada
 * curso recibe un aviso en la campana: uno por día con todos los nuevos, no uno por
 * alumno. Y «Mi campus» le enseña los nuevos de la semana. Con base real (db-preparar)
 * y Moodle simulado por debajo de `llamar`, como en matriculaMoodle767fase2.
 */

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const { default: pool } = await import('../src/shared/config/db.js');
const conversionModel = await import('../src/modules/conversions/conversion.model.js');
const mm = await import('../src/modules/matricula-moodle/matricula-moodle.service.js');
const tutoras = await import('../src/modules/matricula-moodle/matricula-moodle.tutoras.js');
const mmModel = await import('../src/modules/matricula-moodle/matricula-moodle.model.js');
const micampus = await import('../src/modules/tutores/tutor.micampus.js');
const { TIPOS, claseDe, tiposApagables } = await import('../src/modules/notifications/tipos.js');
const { llamar } = await import('../src/shared/services/moodle.client.js');

const MARCA = `T1020_${Date.now().toString(36)}`;
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const TIPO = tutoras.TIPO_ALUMNO_NUEVO;
const ENV = ['MATRICULA_MOODLE_ACTIVA', 'MATRICULA_MOODLE_CAMPUS', 'MATRICULA_MOODLE_INTENTOS', 'MATRICULA_MOODLE_HORA', 'NODE_ENV'];
const guardadas = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));

let proyecto;
let producto;   // dos cursos: 41 y 42
let marta;      // tutora del 41
let rosa;       // tutora del 42
let n = 0;
// Empiezan mañana (en Madrid): se matriculan hoy a las 00:00 (MATRICULA_MOODLE_HORA=0), así
// la vuelta ya las coge a cualquier hora que se pase la prueba.
const MANANA = tutoras.diaDe(Date.now() + 24 * 3600 * 1000);
const MANANA_CORTA = `${MANANA.slice(8, 10)}/${MANANA.slice(5, 7)}`;

async function venta(nombre) {
  n += 1;
  const [lead] = await q('INSERT INTO leads (nombre, email, project_id) VALUES ($1, $2, $3) RETURNING id',
    [nombre, `alumna${n}.t1020@ejemplo.test`, proyecto.id]);
  const v = await conversionModel.create({
    lead_id: lead.id, project_id: proyecto.id, producto_contratado: producto.nombre,
    producto_contratado_id: producto.id, importe_total: 900, importe_pagado: 0, metodo_pago: 'transferencia',
    fecha_conversion: new Date().toISOString().slice(0, 10), fecha_inicio: MANANA, iva_incluido: true,
  });
  await conversionModel.addPayment(v.id, { importe: 300, metodo: 'transferencia' }, { allowDuplicate: true });
  return v;
}

/** Moodle simulado: contesta lo que se le diga, sin red. */
function moodleQueContesta(respuesta) {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => (typeof respuesta === 'function' ? respuesta() : respuesta) });
  return (fila, cursos) => mm.hacerEnMoodle(fila, cursos, {
    conexionImpl: async () => ({ url: 'https://campus.ejemplo.test', token: 'token-de-prueba' }),
    llamarImpl: (con, f, p) => llamar(con, f, p, { fetchImpl }),
  });
}
let userid = 500;
const ok = (cursos) => ({
  userid: (userid += 1), nuevo: false, estado: 'ok', enlace: '', mensaje: '',
  cursos: cursos.map(([id, resultado, mensaje = '']) => ({ id, resultado, mensaje })),
});

/** Las profesoras de cada curso, sin preguntar a Moodle: Marta da el 41 y Rosa el 42. */
const tutorasDe = async (_projectId, c) => (Number(c.curso_moodle_id) === 41 ? [marta.id] : Number(c.curso_moodle_id) === 42 ? [rosa.id] : []);
const vuelta = (moodle) => mm.vuelta({ destinatarios: [987654321], moodle, enviar: async () => ({ sent: true }), tutorasDe });

const avisosDe = (userId) => q(
  `SELECT * FROM admin_notifications WHERE type = $1 AND target_user_ids @> ARRAY[$2::int] ORDER BY id`, [TIPO, userId]);

function encender() {
  process.env.MATRICULA_MOODLE_ACTIVA = '1';
  process.env.MATRICULA_MOODLE_CAMPUS = String(proyecto.id);
  process.env.MATRICULA_MOODLE_HORA = '0';
}

beforeAll(async () => {
  [proyecto] = await q('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id, nombre',
    [`Campus ${MARCA}`, MARCA.toLowerCase(), MARCA]);
  [producto] = await q('INSERT INTO products (project_id, nombre) VALUES ($1, $2) RETURNING id, nombre', [proyecto.id, `${MARCA} Máster`]);
  await q(`INSERT INTO moodle_cursos_producto (product_id, project_id, curso_moodle_id, curso_nombre)
           VALUES ($1, $2, 41, 'Máster de prueba'), ($1, $2, 42, 'Prácticas')`, [producto.id, proyecto.id]);
  [marta] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'tutor') RETURNING id`,
    [`Marta ${MARCA}`, `marta.${MARCA.toLowerCase()}@ejemplo.test`]);
  [rosa] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', 'tutor') RETURNING id`,
    [`Rosa ${MARCA}`, `rosa.${MARCA.toLowerCase()}@ejemplo.test`]);
});

afterEach(async () => {
  for (const k of ENV) {
    if (guardadas[k] === undefined) delete process.env[k]; else process.env[k] = guardadas[k];
  }
  await q(`UPDATE matriculas_moodle SET estado = 'cancelada' WHERE project_id = $1 AND estado = 'programada'`, [proyecto.id]);
  await q('DELETE FROM admin_notifications WHERE type = $1 AND target_user_ids && ARRAY[$2::int, $3::int]', [TIPO, marta.id, rosa.id]);
});

afterAll(async () => {
  if (proyecto) {
    const c = [[proyecto.id]];
    const ventas = 'SELECT id FROM conversions WHERE project_id = ANY($1::int[])';
    await q(`DELETE FROM admin_notifications WHERE (metadata->>'campus_id')::int = ANY($1::int[])`, c);
    await q('DELETE FROM admin_notifications WHERE type = $1 AND target_user_ids && ARRAY[$2::int, $3::int]', [TIPO, marta.id, rosa.id]);
    await q('DELETE FROM tutor_collaborations WHERE tutor_id = ANY($1::int[])', [[marta.id, rosa.id]]);
    await q('DELETE FROM email_envios WHERE project_id = ANY($1::int[])', c);
    await q('DELETE FROM matriculas_moodle WHERE project_id = ANY($1::int[])', c);
    await q(`DELETE FROM conversion_installments WHERE conversion_id IN (${ventas})`, c);
    await q(`DELETE FROM conversion_payments WHERE conversion_id IN (${ventas})`, c);
    await q(`DELETE FROM conversion_items WHERE conversion_id IN (${ventas})`, c);
    await q('DELETE FROM conversions WHERE project_id = ANY($1::int[])', c);
    await q('DELETE FROM lead_interactions WHERE lead_id IN (SELECT id FROM leads WHERE project_id = ANY($1::int[]))', c);
    await q('DELETE FROM leads WHERE project_id = ANY($1::int[])', c);
    await q('DELETE FROM moodle_cursos_producto WHERE project_id = ANY($1::int[])', c);
    await q('DELETE FROM products WHERE project_id = ANY($1::int[])', c);
    await q('DELETE FROM projects WHERE id = ANY($1::int[])', c);
    await q('DELETE FROM users WHERE id = ANY($1::int[])', [[marta.id, rosa.id]]);
  }
  await pool.end();
});

describe('#1020 · el tipo de aviso', () => {
  it('existe, solo cuenta (no pide acción) y se puede apagar desde Preferencias', () => {
    expect(TIPOS[TIPO]).toBeTruthy();
    expect(claseDe(TIPO)).toBe('aviso');
    expect(tiposApagables().map((t) => t.tipo)).toContain(TIPO);
  });
});

describe('#1020 · un aviso por tutora y día, con todos los nuevos', () => {
  it('dos alumnos matriculados el mismo día: UN aviso para la tutora, con los dos', async () => {
    encender();
    await venta('Lucía Pérez');
    await venta('Andrés Gómez');
    const r = await vuelta(moodleQueContesta(() => ok([[41, 'matriculado'], [42, 'ya_estaba']])));
    expect(r.hecha).toBe(2);

    const avisos = await avisosDe(marta.id);
    expect(avisos).toHaveLength(1);
    const a = avisos[0];
    expect(a.target_user_ids).toEqual([marta.id]);
    expect(a.title).toMatch(/^2 matrículas nuevas en tus cursos \(\d{2}\/\d{2}\)$/);
    expect(a.message).toContain('Lucía Pérez en «Máster de prueba»');
    expect(a.message).toContain('Andrés Gómez en «Máster de prueba»');
    expect(a.message).toContain(`empieza el ${MANANA_CORTA}`);
    expect(a.link_path).toBe('/mis-cursos/campus');
    expect(a.metadata.dia).toBe(tutoras.diaDe(new Date()));
    expect(a.metadata.alumnos.map((x) => x.alumno).sort()).toEqual(['Andrés Gómez', 'Lucía Pérez']);
    expect(a.metadata.alumnos.every((x) => x.curso_moodle_id === 41 && x.moodle_user_id > 500)).toBe(true);
  });

  it('a la tutora de cada curso, y solo con lo suyo; un «ya_estaba» no es nuevo', async () => {
    encender();
    await venta('Elena Ruiz');
    await vuelta(moodleQueContesta(ok([[41, 'ya_estaba'], [42, 'matriculado']])));
    expect(await avisosDe(marta.id)).toHaveLength(0);
    const [aRosa] = await avisosDe(rosa.id);
    expect(aRosa.title).toMatch(/^Nueva matrícula en tu curso: Elena Ruiz \(\d{2}\/\d{2}\)$/);
    expect(aRosa.metadata.alumnos).toHaveLength(1);
    expect(aRosa.metadata.alumnos[0]).toMatchObject({ curso_moodle_id: 42, curso: 'Prácticas', alumno: 'Elena Ruiz' });
  });

  it('si la matrícula falla, no se avisa a ninguna tutora', async () => {
    encender();
    await venta('Sara Fallo');
    const r = await vuelta(moodleQueContesta({
      userid: 9, nuevo: false, estado: 'ok', enlace: '',
      cursos: [{ id: 41, resultado: 'error', mensaje: 'no' }, { id: 42, resultado: 'error', mensaje: 'no' }],
    }));
    expect(r.fallo + r.suspendido).toBe(1);
    expect(await avisosDe(marta.id)).toHaveLength(0);
    expect(await avisosDe(rosa.id)).toHaveLength(0);
  });

  it('si la cuenta está suspendida, tampoco', async () => {
    encender();
    await venta('Íñigo Suspendido');
    const r = await vuelta(moodleQueContesta({ userid: 10, nuevo: false, estado: 'suspendido', enlace: '', cursos: [] }));
    expect(r.suspendido).toBe(1);
    expect(await avisosDe(marta.id)).toHaveLength(0);
  });

  it('ya leído, otro alumno más ese día: el mismo aviso vuelve a estar sin leer', async () => {
    const hoy = new Date('2026-12-07T09:00:00Z');
    const fila = (id, nombre) => ({ id, lead_id: null, project_id: proyecto.id, campus_nombre: 'Psiko', alumno_nombre: nombre, fecha_inicio: '2026-12-08' });
    const r1 = await tutoras.avisarALasTutoras(fila(900001, 'Ana'), [{ curso_moodle_id: 41, curso_nombre: 'Máster', resultado: 'matriculado' }], { tutorasDe, ahora: hoy });
    expect(r1.avisos).toHaveLength(1);
    await q('UPDATE admin_notifications SET read_by_user_ids = ARRAY[$2::int] WHERE id = $1', [r1.avisos[0].avisoId, marta.id]);

    const r2 = await tutoras.avisarALasTutoras(fila(900002, 'Bea'), [{ curso_moodle_id: 41, curso_nombre: 'Máster', resultado: 'matriculado' }], { tutorasDe, ahora: hoy });
    expect(r2.avisos[0].avisoId).toBe(r1.avisos[0].avisoId);
    const [a] = await avisosDe(marta.id);
    expect(a.read_by_user_ids).not.toContain(marta.id);
    expect(a.title).toBe('2 matrículas nuevas en tus cursos (07/12)');

    // La misma matrícula otra vez (una vuelta repetida): no se suma dos veces.
    const r3 = await tutoras.avisarALasTutoras(fila(900002, 'Bea'), [{ curso_moodle_id: 41, curso_nombre: 'Máster', resultado: 'matriculado' }], { tutorasDe, ahora: hoy });
    expect(r3.avisos).toHaveLength(0);
    expect((await avisosDe(marta.id))[0].metadata.alumnos).toHaveLength(2);
  });

  it('otro día, otro aviso (el día es el de Madrid)', async () => {
    const fila = { id: 900010, lead_id: null, project_id: proyecto.id, campus_nombre: 'Psiko', alumno_nombre: 'Clara', fecha_inicio: null };
    const curso = [{ curso_moodle_id: 41, curso_nombre: 'Máster', resultado: 'matriculado' }];
    // 23:30 UTC del 07/12 ya es 08/12 en Madrid.
    await tutoras.avisarALasTutoras(fila, curso, { tutorasDe, ahora: new Date('2026-12-07T10:00:00Z') });
    await tutoras.avisarALasTutoras({ ...fila, id: 900011 }, curso, { tutorasDe, ahora: new Date('2026-12-07T23:30:00Z') });
    const avisos = await avisosDe(marta.id);
    expect(avisos.map((a) => a.metadata.dia)).toEqual(['2026-12-07', '2026-12-08']);
    expect(avisos[0].message).not.toContain('empieza');
  });

  it('sin profesoras en Moodle, la tutora de la formación (colaboración vigente); sin nadie, ningún aviso', async () => {
    // El campus de la prueba no está conectado en Integraciones: Moodle no dice nada.
    expect(await tutoras.tutorasDelCursoMatriculado(proyecto.id, { curso_moodle_id: 41, product_id: producto.id })).toEqual([]);
    await q(`INSERT INTO tutor_collaborations (tutor_id, product_id, vigente_desde) VALUES ($1, $2, CURRENT_DATE - 1)`, [rosa.id, producto.id]);
    expect(await tutoras.tutorasDelCursoMatriculado(proyecto.id, { curso_moodle_id: 41, product_id: producto.id })).toEqual([rosa.id]);
    // Una tutora dada de baja en el CRM no recibe nada.
    await q('UPDATE users SET active = false WHERE id = $1', [rosa.id]);
    expect(await tutoras.tutorasDelCursoMatriculado(proyecto.id, { curso_moodle_id: 41, product_id: producto.id })).toEqual([]);
    await q('UPDATE users SET active = true WHERE id = $1', [rosa.id]);
  });

  it('el texto: con más de cinco, nombra cinco y «y N más»', () => {
    const al = Array.from({ length: 7 }, (_, i) => ({ alumno: `A${i}`, curso: 'Curso', campus: 'Psiko', curso_moodle_id: 1 }));
    const { title, message } = tutoras.textoDelAviso(al, '2026-12-07');
    expect(title).toBe('7 matrículas nuevas en tus cursos (07/12)');
    expect(message).toContain('A4 en «Curso» (Psiko); y 2 más.');
    expect(message).not.toContain('A5');
  });
});

describe('#1020 · «Mi campus»: los alumnos nuevos de la semana', () => {
  it('salen los que el CRM matriculó en sus cursos, con la marca en su fila', async () => {
    encender();
    await venta('Nora Nueva');
    await vuelta(moodleQueContesta(ok([[41, 'matriculado'], [42, 'matriculado']])));
    const [m] = await q(`SELECT * FROM matriculas_moodle WHERE project_id = $1 AND estado = 'hecha' ORDER BY id DESC LIMIT 1`, [proyecto.id]);

    // Una hecha hace más de una semana ya no es nueva.
    const viejas = await venta('Vieja Antigua');
    await vuelta(moodleQueContesta(ok([[41, 'matriculado']])));
    await q(`UPDATE matriculas_moodle SET hecha_at = NOW() - INTERVAL '8 days' WHERE conversion_id = $1`, [viejas.id]);

    const filas = await mmModel.nuevasEnLosCursos(proyecto.id, [41]);
    expect(filas.map((f) => f.alumno)).toContain('Nora Nueva');
    expect(filas.map((f) => f.alumno)).not.toContain('Vieja Antigua');
    expect(filas.every((f) => Number(f.curso_moodle_id) === 41)).toBe(true);

    const datos = {
      campus: [{
        projectId: proyecto.id, campus: 'Psiko',
        cursos: [{ id: 41, nombre: 'Máster de prueba', alumnos: [{ id: Number(m.moodle_user_id), nombre: 'Nora Nueva' }, { id: 3, nombre: 'Otra' }] }],
      }],
    };
    const con = await micampus.conAlumnosNuevos(datos);
    const c = con.campus[0];
    const nora = c.alumnosNuevos.find((x) => x.alumno === 'Nora Nueva');
    expect(nora).toMatchObject({ cursoId: 41, curso: 'Máster de prueba', inicio: MANANA, alumnoId: Number(m.moodle_user_id) });
    expect(c.alumnosNuevos.some((x) => x.cursoId === 42)).toBe(false); // el 42 no es suyo
    expect(c.cursos[0].alumnos[0].nuevoDesde).toBeTruthy();
    expect(c.cursos[0].alumnos[1].nuevoDesde).toBeUndefined();
  });

  it('si la lectura falla, el campus sale igual, sin alumnos nuevos', async () => {
    const datos = { campus: [{ projectId: 1, campus: 'X', cursos: [{ id: 5, nombre: 'C', alumnos: [{ id: 1 }] }] }] };
    const con = await micampus.conAlumnosNuevos(datos, { leer: async () => { throw new Error('sin tabla'); } });
    expect(con.campus[0].alumnosNuevos).toEqual([]);
    expect(con.campus[0].cursos[0].alumnos[0]).toEqual({ id: 1 });
  });
});
