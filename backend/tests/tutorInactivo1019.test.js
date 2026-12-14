import {
  describe, it, expect, vi, beforeAll, afterAll,
} from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#1019 (gemela de CRM#1427): aviso a administración cuando un tutor no entra en
 * Moodle o deja consultas fuera de plazo.
 *
 *  1. La vuelta diaria de alumnos apunta la última entrada del tutor a sus cursos con lo
 *     que Moodle ya da (sin llamadas nuevas), y nunca va hacia atrás.
 *  2. Avisa (campana) a administración del campus y a quien supervisa tutores, con su
 *     alcance; nunca al propio tutor ni a la gestora ni al admin de otro campus.
 *  3. Un aviso por tutor y semana; se pone al día sin volver a sonar; se retira solo al
 *     entrar en Moodle o al responder; con los días de la pantalla; apagado, nada.
 *  4. Correo solo si está encendido, a quien no lo ha apagado y respetando el freno de
 *     correos a tutores.
 *  5. La pantalla: verlo con su permiso; cambiarlo solo con el de ajustes (de serie, el
 *     super admin) y con los días validados.
 *
 * Contra la base LOCAL (con la migración 385) y un Moodle de mentira.
 */

vi.mock('../src/modules/tutores/tutor.campus.js', async (importOriginal) => ({
  ...(await importOriginal()),
  conexionDelCampus: vi.fn(async () => ({ url: 'https://campus1019.test', token: 'token-1019' })),
}));

const { default: pool } = await import('../src/shared/config/db.js');
const { default: consultas } = await import('../src/modules/consultas/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { sincronizarAlumnos } = await import('../src/modules/consultas/consultas.alumnos.js');
const {
  revisarTutoresInactivos, AVISO_TUTOR_INACTIVO, ENLACE_PANEL, enlaceSupervision, _olvidar,
} = await import('../src/modules/consultas/consultas.tutorInactivo.js');
const { TIPOS } = await import('../src/modules/notifications/tipos.js');
const { POR_CLAVE } = await import('../src/modules/permissions/catalogo.js');

const app = express();
app.use(express.json());
app.use(consultas.prefix, consultas.router);
app.use(errorHandler);
const request = supertest(app);

const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const MARCA = `INA${Date.now().toString(36)}`;
const AHORA = new Date('2026-12-14T10:00:00Z');
const DIA = 86_400_000;
const hace = (dias) => new Date(AHORA.getTime() - dias * DIA);
const ENV = { CONSULTAS_RECORDATORIO_HORAS: '24', CONSULTAS_AVISO_ADMIN_HORAS: '48' };
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

// ─── Moodle de mentira (solo para la vuelta de alumnos) ────────────────────────
let accesoCurso; let accesoEnLista;
vi.stubGlobal('fetch', vi.fn(async (_url, { body } = {}) => {
  const params = Object.fromEntries(new URLSearchParams(body));
  const f = params.wsfunction;
  let r = {};
  if (f === 'core_enrol_get_users_courses') r = [{ id: 40, fullname: 'Curso 1019', lastaccess: Math.floor(accesoCurso / 1000) }];
  if (f === 'core_message_get_conversations') r = { conversations: [] };
  if (f === 'core_enrol_get_enrolled_users') {
    r = [
      { id: 801, fullname: 'Tutora', roles: [{ shortname: 'editingteacher' }], lastcourseaccess: Math.floor(accesoEnLista / 1000) },
      { id: 1001, fullname: 'Alumno 1', roles: [{ shortname: 'student' }], lastaccess: 0 },
    ];
  }
  return { ok: true, status: 200, json: async () => r };
}));

// ─── La base ───────────────────────────────────────────────────────────────────
const ids = { users: [], projects: [] };
let P; let OTRO;
let SUPER; let ADMIN; let ADMIN_MUDO; let ADMIN_OTRO; let GESTORA; let SUPERVISOR;
let SIN_ENTRAR; let CON_CONSULTAS; let NO_DISPONIBLE; let DATO_VIEJO; let AL_DIA;
let CONSULTA;

async function persona(n, role, campus = [], extra = {}) {
  const [u] = await q(
    `INSERT INTO users (nombre, email, password_hash, role, active, consultas_disponible)
     VALUES ($1, $2, 'x', $3, true, $4) RETURNING id, role`,
    [`${MARCA} ${n}`, `${n.toLowerCase().replace(/[^a-z]/g, '')}@${MARCA.toLowerCase()}.test`, role, extra.disponible !== false]);
  ids.users.push(Number(u.id));
  for (const c of campus) await q('INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true)', [u.id, c]);
  return { id: Number(u.id), role: u.role };
}
async function enCampus(t, project, moodleId, { ultimo = null, leido = null } = {}) {
  await q(
    `INSERT INTO tutor_campus (tutor_id, project_id, estado, moodle_user_id, ultimo_acceso_moodle, ultimo_acceso_leido_at)
     VALUES ($1, $2, 'activa', $3, $4, $5)`, [t.id, project, moodleId, ultimo, leido]);
}
const avisosDe = (t) => q(
  `SELECT id, title, message, link_path, target_user_ids, metadata, read_by_user_ids, created_at FROM admin_notifications
    WHERE type = $1 AND (metadata->>'tutor_id')::int = $2 ORDER BY id`, [AVISO_TUTOR_INACTIVO, t.id]);
const abiertos = async (t) => (await avisosDe(t)).filter((n) => !n.metadata.resuelta_at);
const destinatarios = (avisos) => avisos.flatMap((n) => n.target_user_ids.map(Number)).sort((a, b) => a - b);
const ajustes = (a) => q(
  `INSERT INTO tutores_avisos_ajustes (id, activo, dias_sin_entrar, dias_entre_avisos, correo) VALUES (1, $1, $2, $3, $4)
   ON CONFLICT (id) DO UPDATE SET activo = $1, dias_sin_entrar = $2, dias_entre_avisos = $3, correo = $4`,
  [a.activo ?? true, a.dias_sin_entrar ?? 7, a.dias_entre_avisos ?? 7, a.correo ?? false]);
const vuelta = (ahora = AHORA, enviar = vi.fn(async () => ({ sent: true }))) => revisarTutoresInactivos({ ahora, env: ENV, enviar });

beforeAll(async () => {
  _olvidar();
  const proy = async (c) => {
    const [p] = await q(
      'INSERT INTO projects (nombre, slug, webhook_api_key, active) VALUES ($1, $2, $3, true) RETURNING id',
      [`Campus ${MARCA} ${c}`, `${MARCA.toLowerCase()}-${c}`, `${MARCA}-key-${c}`]);
    ids.projects.push(Number(p.id));
    return Number(p.id);
  };
  P = await proy('a'); OTRO = await proy('b');
  // Para que la vuelta no le cuente nada a nadie de fuera de la prueba.
  await q('DELETE FROM tutores_avisos_ajustes');

  SUPER = await persona('Super', 'superadmin');
  ADMIN = await persona('Admin', 'admin', [P]);
  ADMIN_MUDO = await persona('Admin mudo', 'admin', [P]);
  await q('INSERT INTO avisos_apagados (user_id, aviso) VALUES ($1, $2)', [ADMIN_MUDO.id, AVISO_TUTOR_INACTIVO]);
  ADMIN_OTRO = await persona('Admin otro', 'admin', [OTRO]);
  GESTORA = await persona('Gestora', 'gestor', [P]);
  // El supervisor es un tutor con el permiso como excepción, como en la realidad.
  SUPERVISOR = await persona('Supervisor', 'tutor', [P]);
  await q(`INSERT INTO user_permission_overrides (user_id, resource, action, allowed) VALUES ($1, 'tutores', 'supervisar', true)`, [SUPERVISOR.id]);

  SIN_ENTRAR = await persona('Sin entrar', 'tutor', [P]);
  await enCampus(SIN_ENTRAR, P, 801, { ultimo: hace(10), leido: hace(0.1) });
  CON_CONSULTAS = await persona('Con consultas', 'tutor', [P]);
  await enCampus(CON_CONSULTAS, P, 802, { ultimo: hace(1), leido: hace(0.1) });
  const [c] = await q(
    `INSERT INTO consultas (project_id, tutor_id, estado, alumno_nombre, entrada_at) VALUES ($1, $2, 'abierta', 'Alumno 1019', $3) RETURNING id`,
    [P, CON_CONSULTAS.id, hace(3)]);
  CONSULTA = Number(c.id);
  NO_DISPONIBLE = await persona('No disponible', 'tutor', [P], { disponible: false });
  await enCampus(NO_DISPONIBLE, P, 803, { ultimo: hace(20), leido: hace(0.1) });
  // El campus no contesta desde hace 5 días: su «última entrada» no vale.
  DATO_VIEJO = await persona('Dato viejo', 'tutor', [P]);
  await enCampus(DATO_VIEJO, P, 804, { ultimo: hace(15), leido: hace(5) });
  AL_DIA = await persona('Al dia', 'tutor', [P]);
  await enCampus(AL_DIA, P, 805, { ultimo: hace(2), leido: hace(0.1) });
}, 60_000);

afterAll(async () => {
  await q(`DELETE FROM admin_notifications WHERE type = $1 AND (metadata->>'tutor_id')::int = ANY($2::int[])`, [AVISO_TUTOR_INACTIVO, ids.users]);
  await q('DELETE FROM tutor_avisos_inactividad WHERE tutor_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM tutores_avisos_ajustes');
  await q('DELETE FROM tutor_alumnos WHERE tutor_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM consultas WHERE tutor_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM tutor_campus WHERE tutor_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM avisos_apagados WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM user_permission_overrides WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
});

describe('la última entrada a Moodle (vuelta diaria de alumnos)', () => {
  it('apunta la más reciente de sus cursos sin llamadas nuevas y nunca va hacia atrás', async () => {
    const [antes] = await q('SELECT ultimo_acceso_moodle FROM tutor_campus WHERE tutor_id = $1 AND project_id = $2', [SIN_ENTRAR.id, P]);
    // Moodle: entró al curso hace 12 días, pero en la lista de matriculados sale hace 9.
    accesoCurso = hace(12).getTime(); accesoEnLista = hace(9).getTime();
    const llamadas = globalThis.fetch.mock.calls.length;
    await sincronizarAlumnos(P);
    const funciones = globalThis.fetch.mock.calls.slice(llamadas).map(([, o]) => new URLSearchParams(o.body).get('wsfunction'));
    expect([...new Set(funciones)].sort()).toEqual(['core_enrol_get_enrolled_users', 'core_enrol_get_users_courses', 'core_message_get_conversations']);
    const [r] = await q('SELECT ultimo_acceso_moodle, ultimo_acceso_leido_at FROM tutor_campus WHERE tutor_id = $1 AND project_id = $2', [SIN_ENTRAR.id, P]);
    expect(new Date(r.ultimo_acceso_moodle).getTime()).toBe(Math.floor(hace(9).getTime() / 1000) * 1000);
    expect(new Date(r.ultimo_acceso_leido_at).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(new Date(antes.ultimo_acceso_moodle).getTime()).toBeLessThan(new Date(r.ultimo_acceso_moodle).getTime());

    // Una vuelta con fechas más viejas (Moodle no las baja, pero por si acaso) no la mueve.
    accesoCurso = hace(30).getTime(); accesoEnLista = hace(30).getTime();
    await sincronizarAlumnos(P);
    const [r2] = await q('SELECT ultimo_acceso_moodle FROM tutor_campus WHERE tutor_id = $1 AND project_id = $2', [SIN_ENTRAR.id, P]);
    expect(new Date(r2.ultimo_acceso_moodle).getTime()).toBe(new Date(r.ultimo_acceso_moodle).getTime());
    // Lo deja todo como al principio para lo que sigue (la vuelta ha leído a todos los del campus).
    const deVuelta = [[SIN_ENTRAR, hace(10), hace(0.1)], [CON_CONSULTAS, hace(1), hace(0.1)], [NO_DISPONIBLE, hace(20), hace(0.1)],
      [DATO_VIEJO, hace(15), hace(5)], [AL_DIA, hace(2), hace(0.1)]];
    for (const [t, ultimo, leido] of deVuelta) {
      await q('UPDATE tutor_campus SET ultimo_acceso_moodle = $3, ultimo_acceso_leido_at = $4 WHERE tutor_id = $1 AND project_id = $2',
        [t.id, P, ultimo, leido]);
    }
  });
});

describe('el aviso en la campana', () => {
  it('es un tipo que pide hacer algo y se puede apagar en «Mis preferencias»', () => {
    expect(TIPOS[AVISO_TUTOR_INACTIVO]).toMatchObject({ clase: 'accion', agrupa: false });
    expect(POR_CLAVE['consultas.aviso_inactivos'].roles).toEqual(['admin']);
    expect(POR_CLAVE['consultas.aviso_inactivos_ajustes'].roles).toEqual([]);
  });

  it('avisa del que no entra y del que tiene consultas fuera de plazo, a quien toca', async () => {
    const r = await vuelta();
    expect(r.sinMigracion).toBeUndefined();

    const sinEntrar = await avisosDe(SIN_ENTRAR);
    expect(sinEntrar).toHaveLength(2); // uno con el panel, otro con Supervisión
    expect(sinEntrar[0].title).toBe(`${MARCA} Sin entrar lleva 10 días sin entrar en Moodle`);
    expect(sinEntrar[0].message).toContain(`Campus ${MARCA} a: sin entrar desde el`);
    const porEnlace = Object.fromEntries(sinEntrar.map((n) => [n.link_path, n.target_user_ids.map(Number)]));
    expect(porEnlace[ENLACE_PANEL]).toEqual(expect.arrayContaining([ADMIN.id, ADMIN_MUDO.id, SUPER.id]));
    expect(porEnlace[enlaceSupervision(SIN_ENTRAR.id)]).toEqual([SUPERVISOR.id]);
    const todos = destinatarios(sinEntrar);
    for (const nadie of [SIN_ENTRAR.id, GESTORA.id, ADMIN_OTRO.id]) expect(todos).not.toContain(nadie);

    const consultasFuera = await avisosDe(CON_CONSULTAS);
    expect(consultasFuera).toHaveLength(2);
    expect(consultasFuera[0].title).toBe(`${MARCA} Con consultas tiene 1 consulta fuera de plazo`);

    // Ni el «No disponible», ni el del dato viejo, ni el que está al día.
    for (const t of [NO_DISPONIBLE, DATO_VIEJO, AL_DIA]) expect(await avisosDe(t)).toEqual([]);

    const [estado] = await q('SELECT avisado_at, notificaciones FROM tutor_avisos_inactividad WHERE tutor_id = $1', [SIN_ENTRAR.id]);
    expect(new Date(estado.avisado_at).getTime()).toBe(AHORA.getTime());
    expect(estado.notificaciones.map(Number).sort()).toEqual(sinEntrar.map((n) => Number(n.id)).sort());
  });

  it('no se repite cada día: al día siguiente se pone al día sin volver a sonar', async () => {
    const antes = await avisosDe(SIN_ENTRAR);
    await q('UPDATE admin_notifications SET read_by_user_ids = $2 WHERE id = $1', [antes[0].id, [ADMIN.id]]);
    await vuelta(new Date(AHORA.getTime() + DIA));
    const despues = await avisosDe(SIN_ENTRAR);
    expect(despues.map((n) => n.id)).toEqual(antes.map((n) => n.id));
    expect(despues[0].title).toContain('lleva 11 días sin entrar');
    expect(despues[0].read_by_user_ids.map(Number)).toEqual([ADMIN.id]);
    expect(despues[0].created_at).toEqual(antes[0].created_at);
  });

  it('se retira solo al responder la consulta', async () => {
    await q(`UPDATE consultas SET estado = 'respondida' WHERE id = $1`, [CONSULTA]);
    const r = await vuelta(new Date(AHORA.getTime() + DIA));
    expect(r.retirados).toBeGreaterThanOrEqual(2);
    expect(await abiertos(CON_CONSULTAS)).toEqual([]);
    const retirados = await avisosDe(CON_CONSULTAS);
    expect(retirados.every((n) => n.metadata.resuelta === 'al_dia')).toBe(true);
  });

  it('se retira solo al entrar en Moodle, y si vuelve a dejarlo no se repite hasta pasar los días entre avisos', async () => {
    // Repetir como mucho cada 10 días (desde la pantalla).
    await ajustes({ dias_sin_entrar: 7, dias_entre_avisos: 10 });
    const entra = new Date(AHORA.getTime() + 1.5 * DIA);
    await q('UPDATE tutor_campus SET ultimo_acceso_moodle = $2, ultimo_acceso_leido_at = $2 WHERE tutor_id = $1', [SIN_ENTRAR.id, entra]);
    await vuelta(new Date(AHORA.getTime() + 2 * DIA));
    expect(await abiertos(SIN_ENTRAR)).toEqual([]);
    expect((await avisosDe(SIN_ENTRAR)).every((n) => n.metadata.resuelta === 'al_dia')).toBe(true);

    // No vuelve a entrar: el día 9 lleva 7,5 días, pero se avisó hace 9 (< 10): nada…
    await q('UPDATE tutor_campus SET ultimo_acceso_leido_at = $2 WHERE tutor_id = $1', [SIN_ENTRAR.id, new Date(AHORA.getTime() + 10.5 * DIA)]);
    await vuelta(new Date(AHORA.getTime() + 9 * DIA));
    expect(await abiertos(SIN_ENTRAR)).toEqual([]);
    // …el día 10,5, pasados los 10, sí: uno nuevo.
    await vuelta(new Date(AHORA.getTime() + 10.5 * DIA));
    const nuevos = await abiertos(SIN_ENTRAR);
    expect(nuevos).toHaveLength(2);
    expect(nuevos[0].title).toContain('lleva 9 días sin entrar');
  });

  it('con más días en la pantalla ya no cuenta, y apagado no avisa de nadie', async () => {
    await ajustes({ dias_sin_entrar: 10, dias_entre_avisos: 10 });
    await vuelta(new Date(AHORA.getTime() + 10.5 * DIA));
    expect(await abiertos(SIN_ENTRAR)).toEqual([]);

    await ajustes({ dias_sin_entrar: 3, activo: false });
    const r = await vuelta(new Date(AHORA.getTime() + 20 * DIA));
    expect(r.activo).toBe(false);
    expect(await abiertos(SIN_ENTRAR)).toEqual([]);
    expect(await abiertos(NO_DISPONIBLE)).toEqual([]);
  });
});

describe('el correo', () => {
  it('solo encendido, a quien no lo ha apagado y con el freno de correos a tutores', async () => {
    await q('UPDATE tutor_campus SET ultimo_acceso_leido_at = $2 WHERE tutor_id = $1', [SIN_ENTRAR.id, new Date(AHORA.getTime() + 31 * DIA)]);
    await q('DELETE FROM tutor_avisos_inactividad WHERE tutor_id = $1', [SIN_ENTRAR.id]);
    await ajustes({ activo: true, dias_sin_entrar: 7, correo: false });
    const sinCorreo = vi.fn(async () => ({ sent: true }));
    await vuelta(new Date(AHORA.getTime() + 30 * DIA), sinCorreo);
    expect(sinCorreo).not.toHaveBeenCalled();

    await q('DELETE FROM tutor_avisos_inactividad WHERE tutor_id = $1', [SIN_ENTRAR.id]);
    await ajustes({ activo: true, dias_sin_entrar: 7, correo: true });
    const enviar = vi.fn(async () => ({ sent: true }));
    await vuelta(new Date(AHORA.getTime() + 31 * DIA), enviar);
    const a = enviar.mock.calls.map(([m]) => m.to);
    expect(a).toContain(`admin@${MARCA.toLowerCase()}.test`);
    // Lo apagó en «Mis preferencias».
    expect(a).not.toContain(`adminmudo@${MARCA.toLowerCase()}.test`);
    // El supervisor es tutor y el freno de correos a tutores está puesto (de serie).
    expect(a).not.toContain(`supervisor@${MARCA.toLowerCase()}.test`);
    expect(a).not.toContain(`sinentrar@${MARCA.toLowerCase()}.test`);
    const [m] = enviar.mock.calls.find(([x]) => x.to === `admin@${MARCA.toLowerCase()}.test`);
    expect(m.subject).toBe(`Tutor inactivo: ${MARCA} Sin entrar`);
    expect(m.htmlContent).toContain('sin entrar en Moodle');
  });
});

describe('la pantalla (Consultas › Tutores)', () => {
  it('el admin ve el aviso y a quién se avisa, pero no lo cambia; la gestora no lo ve', async () => {
    // La pantalla mira la hora de verdad: 10 días sin entrar desde hoy, leído hoy.
    await q('UPDATE tutor_campus SET ultimo_acceso_moodle = NOW() - INTERVAL \'10 days\', ultimo_acceso_leido_at = NOW() WHERE tutor_id = $1', [SIN_ENTRAR.id]);
    const r = await request.get('/api/consultas/aviso-inactivos').set(como(ADMIN));
    expect(r.status).toBe(200);
    expect(r.body.data.puedeCambiar).toBe(false);
    expect(r.body.data.ajustes).toMatchObject({ activo: true, dias_sin_entrar: 7, correo: true });
    expect(r.body.data.tutores.map((t) => t.id)).toContain(SIN_ENTRAR.id);

    expect((await request.get('/api/consultas/aviso-inactivos').set(como(GESTORA))).status).toBe(403);
    const cambio = await request.put('/api/consultas/aviso-inactivos').set(como(ADMIN))
      .send({ activo: true, dias_sin_entrar: 5, dias_entre_avisos: 7, correo: false });
    expect(cambio.status).toBe(403);
  });

  it('el super admin lo cambia, con los días entre 1 y 60', async () => {
    const mal = await request.put('/api/consultas/aviso-inactivos').set(como(SUPER))
      .send({ activo: true, dias_sin_entrar: 0, dias_entre_avisos: 7, correo: false });
    expect(mal.status).toBe(400);
    expect(mal.body.error).toContain('al menos 1 día');

    const bien = await request.put('/api/consultas/aviso-inactivos').set(como(SUPER))
      .send({ activo: true, dias_sin_entrar: 10, dias_entre_avisos: 14, correo: false });
    expect(bien.status).toBe(200);
    expect(bien.body.data).toMatchObject({ activo: true, dias_sin_entrar: 10, dias_entre_avisos: 14, correo: false });
    expect(bien.body.data.cambiadoPor).toBe(`${MARCA} Super`);
  });

  it('el panel de tutores trae su última entrada a Moodle y sus consultas fuera de plazo', async () => {
    const r = await request.get(`/api/consultas/tutores-panel?projectId=${P}`).set(como(ADMIN));
    expect(r.status).toBe(200);
    const fila = r.body.data.tutores.find((t) => t.id === SIN_ENTRAR.id);
    expect(fila.ultimo_acceso_moodle).toBeTruthy();
    expect(fila.consultas_fuera_de_plazo).toBe(0);
    expect(r.body.data.avisoInactivos.dias_sin_entrar).toBe(10);
  });
});
