import {
  describe, it, expect, vi, beforeAll, afterAll,
} from 'vitest';

/**
 * Un solo aviso de plazo por tutora y campus (CRM#1254 / CRM-ISEIE#872).
 *
 *  1. Con 3 consultas cerca del plazo hay UN aviso al tutor, con «3» y la lista; otra vuelta
 *     no crea otro; si entra una más, el mismo aviso pasa a 4 y vuelve a salir sin leer.
 *  2. Al responder una, el MISMO aviso pasa a 2 (sin crear otro); al responder todas, se retira.
 *  3. Administración: un aviso por campus con todas las fuera de plazo, con el mismo ciclo;
 *     dos campus, dos avisos; dos tutores del mismo campus, dos avisos al tutor y uno a admin.
 *  4. El correo va agrupado: uno por tutora y campus (y uno por persona de administración).
 *  5. Reasignar una consulta pone al día los dos tutores en la vuelta siguiente.
 *  6. Los avisos de uno en uno de antes se retiran cuando el agrupado ya cuenta su consulta.
 *
 * Contra la base LOCAL.
 */

const { query } = await import('../src/shared/config/db.js');
const { list, unreadCount } = await import('../src/modules/notifications/notifications.service.js');
const model = await import('../src/modules/consultas/consultas.model.js');
const { revisarPlazos } = await import('../src/modules/consultas/consultas.plazos.js');
const { NO_ESCRIBIR_A_TUTORES } = await import('../src/shared/config/frenoTutores.js');

const { PLAZO_HORAS } = model;
const marca = `t1254${Date.now()}`;
const ids = { users: [], projects: [], consultas: [], avisos: [] };
let hayBase = true;
let porQueNo = null;
let n = 0;

const ENV_CORREO = { CONSULTAS_AVISO_ADMIN_CORREO: '1' };
const correoSimulado = () => vi.fn(async () => ({ sent: true }));

async function crearUsuario(role) {
  n += 1;
  const { rows } = await query(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', $3, true) RETURNING id`,
    [`${role} ${n} ${marca}`, `${role}.${n}.${marca}@test.local`, role]);
  ids.users.push(rows[0].id);
  return Number(rows[0].id);
}

async function crearCampus() {
  n += 1;
  const { rows } = await query(
    `INSERT INTO projects (nombre, slug, webhook_api_key, active) VALUES ($1, $2, $3, true) RETURNING id`,
    [`Campus ${marca} ${n}`, `c1254-${marca}-${n}`, `k-${marca}-${n}`]);
  ids.projects.push(rows[0].id);
  return Number(rows[0].id);
}

async function tutorDe(projectId) {
  const t = await crearUsuario('tutor');
  await query('INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true)', [t, projectId]);
  await query(`INSERT INTO tutor_campus (tutor_id, project_id, estado, moodle_user_id) VALUES ($1, $2, 'activa', $3)`, [t, projectId, 7000 + n]);
  return t;
}

async function adminDe(projectId) {
  const a = await crearUsuario('admin');
  await query('INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true)', [a, projectId]);
  return a;
}

/** Una consulta abierta que espera desde hace `horas`. */
async function consulta(projectId, tutorId, horas) {
  n += 1;
  const { rows } = await query(
    `INSERT INTO consultas (project_id, alumno_moodle_id, alumno_nombre, tutor_id, estado, conversacion_externa_id,
                            entrada_at, espera_desde)
     VALUES ($1, $2, $3, $4, 'abierta', $5, NOW() - make_interval(secs => $6::float8 * 3600),
             NOW() - make_interval(secs => $6::float8 * 3600))
     RETURNING id, alumno_moodle_id, conversacion_externa_id`,
    [projectId, 9000 + n, `Alumno${n}`, tutorId, 50000 + n, horas]);
  ids.consultas.push(rows[0].id);
  return { id: Number(rows[0].id), alumno: Number(rows[0].alumno_moodle_id), conversacion: Number(rows[0].conversacion_externa_id), nombre: `Alumno${n}` };
}

const pasada = (p, t) => consulta(p, t, PLAZO_HORAS + 2);

/** Los avisos agrupados de ese tipo de ese campus (y tutor), con su estado. */
async function avisosDe(type, projectId, tutorId = null) {
  const { rows } = await query(
    `SELECT id, title, message, link_path, target_user_ids, read_by_user_ids, metadata,
            (metadata ? 'resuelta_at') AS retirado, metadata->>'resuelta' AS motivo
       FROM admin_notifications
      WHERE type = $1 AND (metadata->>'project_id')::int = $2 AND ($3::int IS NULL OR (metadata->>'tutor_id')::int = $3)
      ORDER BY id`, [type, projectId, tutorId]);
  return rows.map((r) => ({ ...r, id: Number(r.id) }));
}
const abiertos = async (...a) => (await avisosDe(...a)).filter((x) => !x.retirado);

beforeAll(async () => {
  try {
    const t = await query(`SELECT COUNT(*)::int AS b FROM information_schema.columns
      WHERE table_name = 'consultas' AND column_name = 'aviso_fuera_plazo_at'`);
    if (t.rows[0].b !== 1) throw new Error('Faltan las migraciones de consultas.');
  } catch (err) {
    hayBase = false;
    porQueNo = err.message;
  }
});

afterAll(async () => {
  for (const [sql, p] of [
    [`DELETE FROM admin_notifications WHERE (metadata->>'project_id')::int = ANY($1::int[])`, [ids.projects]],
    ['DELETE FROM admin_notifications WHERE id = ANY($1::int[])', [ids.avisos]],
    ['DELETE FROM consulta_eventos WHERE consulta_id = ANY($1::int[])', [ids.consultas]],
    ['DELETE FROM consulta_mensajes WHERE consulta_id = ANY($1::int[])', [ids.consultas]],
    ['DELETE FROM consultas WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM tutor_campus WHERE tutor_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]],
  ]) {
    try { await query(sql, p); } catch { /* sigue limpiando */ }
  }
});

describe('hay base', () => {
  it('contra la que probar', () => { expect(hayBase, porQueNo || '').toBe(true); });
});

describe('#1254 · un aviso por tutora con todas sus consultas cerca del plazo', () => {
  it('con 3 consultas, un aviso y uno solo; al responder una, el mismo con 2; al responder todas, se retira', async () => {
    if (!hayBase) return;
    const p = await crearCampus();
    const t = await tutorDe(p);
    await adminDe(p);
    const [a, b, c] = [await pasada(p, t), await pasada(p, t), await pasada(p, t)];

    const r = await revisarPlazos({ projectIds: [p], enviar: correoSimulado() });
    expect(r).toMatchObject({ recordatorios: 3, errores: 0 });
    const avisos = await abiertos('consulta_cerca_del_plazo', p, t);
    expect(avisos).toHaveLength(1);
    expect(avisos[0].title).toBe('Tienes 3 consultas cerca del plazo');
    expect(avisos[0].metadata.consulta_ids.map(Number).sort()).toEqual([a.id, b.id, c.id].sort());
    expect(avisos[0].metadata.total).toBe(3);
    expect(avisos[0].message).toContain(a.nombre);
    expect(avisos[0].target_user_ids.map(Number)).toEqual([t]);
    expect((await unreadCount(t, 'tutor')).total).toBe(1);
    const enCampana = (await list({ userId: t, role: 'tutor' })).filter((x) => x.type === 'consulta_cerca_del_plazo');
    expect(enCampana).toHaveLength(1);

    // Otra vuelta no crea otro.
    await revisarPlazos({ projectIds: [p], enviar: correoSimulado() });
    expect(await avisosDe('consulta_cerca_del_plazo', p, t)).toHaveLength(1);
    const id = avisos[0].id;

    // Responde una: el mismo aviso, ahora con 2.
    await model.guardarRespuestaDelCrm(a.id, t, 'Listo');
    let ahora = await avisosDe('consulta_cerca_del_plazo', p, t);
    expect(ahora).toHaveLength(1);
    expect(ahora[0].id).toBe(id);
    expect(ahora[0].retirado).toBe(false);
    expect(ahora[0].title).toBe('Tienes 2 consultas cerca del plazo');
    expect(ahora[0].message).not.toContain(a.nombre);
    expect((await unreadCount(t, 'tutor')).total).toBe(1);

    // Responde otra: pasa a 1 (y enlaza a esa consulta).
    await model.guardarRespuestaDelCrm(b.id, t, 'Listo también');
    ahora = await avisosDe('consulta_cerca_del_plazo', p, t);
    expect(ahora).toHaveLength(1);
    expect(ahora[0].title).toBe('Tienes 1 consulta cerca del plazo');
    expect(ahora[0].link_path).toBe(`/consultas/${c.id}`);

    // Responde la última: se retira, con el motivo, y la campana queda a 0.
    await model.guardarRespuestaDelCrm(c.id, t, 'Y la última');
    ahora = await avisosDe('consulta_cerca_del_plazo', p, t);
    expect(ahora).toHaveLength(1);
    expect(ahora[0].retirado).toBe(true);
    expect(ahora[0].motivo).toBe('respondida');
    expect((await unreadCount(t, 'tutor')).total).toBe(0);

    // Y la vuelta siguiente no lo resucita.
    await revisarPlazos({ projectIds: [p], enviar: correoSimulado() });
    expect(await abiertos('consulta_cerca_del_plazo', p, t)).toHaveLength(0);
  });

  it('si entra otra consulta, el mismo aviso pasa a 4 y vuelve a salir sin leer', async () => {
    if (!hayBase) return;
    const p = await crearCampus();
    const t = await tutorDe(p);
    await pasada(p, t); await pasada(p, t); await pasada(p, t);
    await revisarPlazos({ projectIds: [p], enviar: correoSimulado() });
    const [antes] = await abiertos('consulta_cerca_del_plazo', p, t);
    // La tutora lo lee.
    await query('UPDATE admin_notifications SET read_by_user_ids = ARRAY[$2::int] WHERE id = $1', [antes.id, t]);
    expect((await unreadCount(t, 'tutor')).total).toBe(0);

    await pasada(p, t);
    await revisarPlazos({ projectIds: [p], enviar: correoSimulado() });
    const despues = await abiertos('consulta_cerca_del_plazo', p, t);
    expect(despues).toHaveLength(1);
    expect(despues[0].id).toBe(antes.id);
    expect(despues[0].title).toBe('Tienes 4 consultas cerca del plazo');
    expect((await unreadCount(t, 'tutor')).total).toBe(1);
  });

  it('cada tutora tiene el suyo; otro campus, otro aviso', async () => {
    if (!hayBase) return;
    const p = await crearCampus();
    const otro = await crearCampus();
    const t1 = await tutorDe(p);
    const t2 = await tutorDe(p);
    const t3 = await tutorDe(otro);
    await pasada(p, t1); await pasada(p, t1);
    await pasada(p, t2);
    await pasada(otro, t3);
    await revisarPlazos({ projectIds: [p, otro], enviar: correoSimulado() });
    expect((await abiertos('consulta_cerca_del_plazo', p, t1))[0].title).toBe('Tienes 2 consultas cerca del plazo');
    expect((await abiertos('consulta_cerca_del_plazo', p, t2))[0].title).toBe('Tienes 1 consulta cerca del plazo');
    expect((await abiertos('consulta_cerca_del_plazo', otro, t3))).toHaveLength(1);
  });

  it('el correo va agrupado: uno por tutora con las tres, y no se repite', async () => {
    if (!hayBase) return;
    const p = await crearCampus();
    const t = await tutorDe(p);
    const cs = [await pasada(p, t), await pasada(p, t), await pasada(p, t)];
    const enviar = correoSimulado();
    await revisarPlazos({ projectIds: [p], enviar });
    if (NO_ESCRIBIR_A_TUTORES) {
      expect(enviar).not.toHaveBeenCalled();
    } else {
      expect(enviar).toHaveBeenCalledTimes(1);
      const [e] = enviar.mock.calls[0];
      expect(e.subject).toContain('3 consultas se acercan al plazo');
      for (const c of cs) expect(e.htmlContent).toContain(c.nombre);
    }
    enviar.mockClear();
    await revisarPlazos({ projectIds: [p], enviar });
    expect(enviar).not.toHaveBeenCalled();
  });

  it('reasignar una consulta: en la vuelta siguiente, cada tutora con las suyas', async () => {
    if (!hayBase) return;
    const p = await crearCampus();
    const t = await tutorDe(p);
    const otro = await tutorDe(p);
    const [a, b] = [await pasada(p, t), await pasada(p, t)];
    await revisarPlazos({ projectIds: [p], enviar: correoSimulado() });
    await model.reasignar(b.id, otro, null);
    await revisarPlazos({ projectIds: [p], enviar: correoSimulado() });
    expect((await abiertos('consulta_cerca_del_plazo', p, t))[0].title).toBe('Tienes 1 consulta cerca del plazo');
    expect((await abiertos('consulta_cerca_del_plazo', p, t))[0].metadata.consulta_ids.map(Number)).toEqual([a.id]);
    expect((await abiertos('consulta_cerca_del_plazo', p, otro))[0].title).toBe('Tienes 1 consulta cerca del plazo');
  });

  it('los avisos de uno en uno de antes se retiran cuando el agrupado ya cuenta su consulta', async () => {
    if (!hayBase) return;
    const p = await crearCampus();
    const t = await tutorDe(p);
    const c = await pasada(p, t);
    // Antes de la #1254: un aviso con consulta_id.
    const { rows } = await query(
      `INSERT INTO admin_notifications (type, title, target_user_ids, metadata)
       VALUES ('consulta_cerca_del_plazo', 'Un alumno espera respuesta', $1, $2) RETURNING id`,
      [[t], { consulta_id: c.id, project_id: p }]);
    ids.avisos.push(rows[0].id);
    await query('UPDATE consultas SET recordatorio_plazo_at = NOW() WHERE id = $1', [c.id]);
    await revisarPlazos({ projectIds: [p], enviar: correoSimulado() });
    const viejo = await query(`SELECT metadata->>'resuelta' AS m FROM admin_notifications WHERE id = $1`, [rows[0].id]);
    expect(viejo.rows[0].m).toBe('agrupado');
    expect(await abiertos('consulta_cerca_del_plazo', p, t)).toHaveLength(1);
    expect((await unreadCount(t, 'tutor')).total).toBe(1);
  });
});

describe('#1254 · administración: un aviso por campus', () => {
  it('con 3 fuera de plazo, un aviso con «3»; al responder una, 2; al responder todas, se retira', async () => {
    if (!hayBase) return;
    const p = await crearCampus();
    const otro = await crearCampus();
    const t1 = await tutorDe(p);
    const t2 = await tutorDe(p);
    const a = await adminDe(p);
    const ajeno = await adminDe(otro);
    const una = await consulta(p, t1, PLAZO_HORAS + 2);
    const dos = await consulta(p, t2, PLAZO_HORAS + 3);
    const tres = await consulta(p, null, PLAZO_HORAS + 4);

    const r = await revisarPlazos({ projectIds: [p], enviar: correoSimulado() });
    expect(r.fueraDePlazo).toBe(3);
    const avisos = await abiertos('consulta_fuera_de_plazo', p);
    expect(avisos).toHaveLength(1);
    expect(avisos[0].title).toBe('Hay 3 consultas fuera de plazo');
    expect(avisos[0].metadata.total).toBe(3);
    expect(avisos[0].message).toContain('sin tutor');
    expect(avisos[0].target_user_ids.map(Number)).toContain(a);
    expect(avisos[0].target_user_ids.map(Number)).not.toContain(ajeno);
    expect(avisos[0].target_user_ids.map(Number)).not.toContain(t1);
    const id = avisos[0].id;

    await revisarPlazos({ projectIds: [p], enviar: correoSimulado() });
    expect(await avisosDe('consulta_fuera_de_plazo', p)).toHaveLength(1);

    await model.guardarRespuestaDelCrm(una.id, t1, 'Hecho');
    let ahora = await avisosDe('consulta_fuera_de_plazo', p);
    expect(ahora).toHaveLength(1);
    expect(ahora[0].id).toBe(id);
    expect(ahora[0].title).toBe('Hay 2 consultas fuera de plazo');

    await model.guardarRespuestaDelCrm(dos.id, t2, 'Hecho');
    await model.cerrar(tres.id, a);
    ahora = await avisosDe('consulta_fuera_de_plazo', p);
    expect(ahora).toHaveLength(1);
    expect(ahora[0].retirado).toBe(true);
    // Solo los avisos de ESTE campus: contar todos los de administracion de la base
    // depende de lo que dejen otras pruebas (en la CI daba 14).
    expect(await abiertos('consulta_fuera_de_plazo', p)).toHaveLength(0);
  });

  it('el correo a administración va agrupado: uno por persona con todas las pendientes', async () => {
    if (!hayBase) return;
    const p = await crearCampus();
    const t = await tutorDe(p);
    const a = await adminDe(p);
    const cs = [await consulta(p, t, PLAZO_HORAS + 2), await consulta(p, t, PLAZO_HORAS + 3), await consulta(p, null, PLAZO_HORAS + 4)];
    const enviar = correoSimulado();
    await revisarPlazos({ projectIds: [p], enviar, env: ENV_CORREO });
    const aAdmin = enviar.mock.calls.map(([e]) => e).filter((e) => e.tags.includes('administracion'));
    const { rows } = await query('SELECT email FROM users WHERE id = $1', [a]);
    const suyos = aAdmin.filter((e) => e.to === rows[0].email);
    expect(suyos).toHaveLength(1);
    expect(suyos[0].subject).toContain('3 consultas fuera de plazo');
    for (const c of cs) expect(suyos[0].htmlContent).toContain(c.nombre);
    // Cada destinatario, un solo correo del campus.
    const porPersona = aAdmin.map((e) => e.to);
    expect(new Set(porPersona).size).toBe(porPersona.length);

    enviar.mockClear();
    await revisarPlazos({ projectIds: [p], enviar, env: ENV_CORREO });
    expect(enviar.mock.calls.filter(([e]) => e.tags.includes('administracion'))).toHaveLength(0);
  });
});
