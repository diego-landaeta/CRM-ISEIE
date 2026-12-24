import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * Resumen semanal al supervisor de tutores (CRM-ISEIE#877, gemela de CRM#1259).
 *
 * Los lunes, a quien tiene `tutores.supervisar`: lo atrasado de cada tutor de SUS campus
 * (consultas fuera de plazo, entregas sin corregir de más de N días, alumnos sin mensajes y
 * tareas vencidas), con el enlace a su ficha en Supervisión. Con el mismo alcance que la
 * pantalla, sin IBAN ni DNI, con el interruptor del envío apagado de serie y la casilla de
 * «Mis preferencias». La vista previa, en GET /api/tutores/supervision/resumen-semanal.
 *
 * Revisión del 16/12:
 *   · el interruptor del correo, desde Configuración › Módulos y tareas programadas
 *     (PATCH /api/tareas-programadas/modulos/SUPERVISION_RESUMEN_CORREOS_ACTIVOS); el
 *     `.env`, solo de serie;
 *   · de serie solo a quien tiene `tutores.supervisar` por su rol (también a medida) o
 *     por excepción: ni al superadmin por serlo ni a soporte.
 *
 * Revisión del 18/12 (CRM#1576): el interruptor del correo se migró a
 *   Configuración › Avisos del sistema (PUT /api/avisos-sistema), con su
 *   permiso `avisos_sistema.edit`.
 *
 * Con base de verdad (la local de las pruebas), como supervisionTutores.
 *   npx vitest run tests/supervisionResumen877.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { default: tutores } = await import('../src/modules/tutores/index.js');
const { default: users } = await import('../src/modules/users/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const R = await import('../src/modules/tutores/tutor.supervisionResumen.js');
const { noEscribirATutores } = await import('../src/shared/config/frenoTutores.js');
const { _internos: job } = await import('../src/jobs/supervisionResumenScheduler.js');
const { default: avisosSistema } = await import('../src/modules/avisos-sistema/index.js');
const ajustes = await import('../src/modules/avisos-sistema/avisos.ajustes.js');
const { ponerAjustesDePantalla } = await import('../src/modules/avisos-sistema/avisos.config.js');

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const MIGRACION_398 = path.join(AQUI, '..', 'migrations', '398_avisos_sistema_supervision_resumen.sql');

const app = express();
app.use(express.json());
app.use(tutores.prefix, tutores.router);
app.use(users.prefix, users.router);
app.use(avisosSistema.prefix, avisosSistema.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `SRS${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = { users: [], projects: [], issuers: [] };
const AHORA = new Date();
const DIA = 86_400_000;
const hace = (dias) => new Date(AHORA.getTime() - dias * DIA);
let SOPORTE; let A_MEDIDA; let ROL_A_MEDIDA;
let P; let OTRO; let SUPER; let SUPERVISOR; let SUPERVISORA_ADMIN; let ADMIN; let TUTOR; let REDACTORA; let AJENA; let AL_DIA;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });

async function persona(n, role, campus = []) {
  const [u] = await q(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', $3, true) RETURNING id, role, nombre, email`,
    [`${MARCA} ${n}`, `${n.toLowerCase().replace(/[^a-z]/g, '')}@${MARCA.toLowerCase()}.test`, role]);
  u.id = Number(u.id);
  ids.users.push(u.id);
  for (const c of campus) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, c]);
  return u;
}
const darSupervisar = (u) => q(`INSERT INTO user_permission_overrides (user_id, resource, action, allowed) VALUES ($1, 'tutores', 'supervisar', true)`, [u.id]);

beforeAll(async () => {
  const empresa = async (c) => {
    const [i] = await q('INSERT INTO invoice_issuers (razon_social, nif) VALUES ($1, $2) RETURNING id', [`${MARCA} ${c}`, `${MARCA}${c}`]);
    ids.issuers.push(i.id);
    return i.id;
  };
  const proy = async (c, issuer) => {
    const [p] = await q(
      'INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [`${MARCA} Campus ${c}`, `${MARCA.toLowerCase()}-${c}`, `${MARCA}-key-${c}`, issuer]);
    ids.projects.push(Number(p.id));
    return Number(p.id);
  };
  P = await proy('a', await empresa('a'));
  OTRO = await proy('b', await empresa('b'));

  SUPER = await persona('Super', 'superadmin');
  // El supervisor es un tutor más con el permiso como excepción (así se da de verdad).
  SUPERVISOR = await persona('Supervisor', 'tutor', [P]);
  await darSupervisar(SUPERVISOR);
  // Una supervisora que no es tutora: a ella no le afecta el freno de correos a tutores.
  SUPERVISORA_ADMIN = await persona('Supervisora admin', 'admin', [P]);
  await darSupervisar(SUPERVISORA_ADMIN);
  ADMIN = await persona('Admin sin permiso', 'admin', [P]);
  TUTOR = await persona('Tutor atrasado', 'tutor', [P]);
  REDACTORA = await persona('Redactora dos empresas', 'tutor_redactor', [P, OTRO]);
  AJENA = await persona('Ajena', 'tutor', [OTRO]);
  AL_DIA = await persona('Tutora al dia', 'tutor', [P]);
  // Soporte ve todos los campus, pero el permiso no se lo da su rol.
  SOPORTE = await persona('Soporte', 'soporte');
  // Por su rol: un rol a medida que trae «Supervisar tutores».
  [ROL_A_MEDIDA] = await q(`INSERT INTO custom_roles (label, base_role, permissions) VALUES ($1, 'tutor', $2) RETURNING id`,
    [`${MARCA} supervisora`, JSON.stringify({ 'tutores.supervisar': true })]);
  A_MEDIDA = await persona('Supervisora a medida', 'tutor', [P]);
  await q('UPDATE users SET custom_role_id = $2 WHERE id = $1', [A_MEDIDA.id, ROL_A_MEDIDA.id]);

  // Consultas: una de su campus fuera de plazo, una reciente (en plazo) y, de la redactora,
  // una fuera de plazo en el OTRO campus (el supervisor no la ve).
  await q(
    `INSERT INTO consultas (project_id, tutor_id, estado, alumno_nombre, entrada_at)
     VALUES ($1, $2, 'abierta', 'Alumno viejo', $4), ($1, $2, 'abierta', 'Alumno nuevo', $5),
            ($3, $6, 'abierta', 'Alumno del otro', $4), ($3, $7, 'abierta', 'Alumno de la ajena', $4)`,
    [P, TUTOR.id, OTRO, hace(10), hace(0.1), REDACTORA.id, AJENA.id]);

  // Entregas: el aviso abierto de «Entregas sin corregir» del tutor, con una de hace 10 días
  // en su campus, una de ayer (aún no cuenta), una ya corregida desde el CRM y una del otro.
  const clave = (proj, tarea, alumno, d) => `${proj}-${tarea}-${alumno}-${d.getTime()}`;
  await q(
    `INSERT INTO admin_notifications (type, title, metadata, target_user_ids)
     VALUES ('entregas_sin_corregir', $1, $2::jsonb, ARRAY[$3::int])`,
    [`${MARCA} entregas`, JSON.stringify({
      tutor_id: TUTOR.id,
      claves: [clave(P, 11, 21, hace(10)), clave(P, 12, 22, hace(1)), clave(P, 13, 23, hace(9)), clave(OTRO, 14, 24, hace(10))],
      corregidas: [`${P}-13-23`],
    }), TUTOR.id]);
  // Y uno ya retirado: no cuenta.
  await q(
    `INSERT INTO admin_notifications (type, title, metadata, target_user_ids)
     VALUES ('entregas_sin_corregir', $1, $2::jsonb, ARRAY[$3::int])`,
    [`${MARCA} retirado`, JSON.stringify({ tutor_id: TUTOR.id, claves: [clave(P, 15, 25, hace(20))], resuelta_at: hace(1).toISOString() }), TUTOR.id]);

  // Alumnos sin mensajes: uno en su campus (cuenta) y uno con conversación (no cuenta).
  await q(
    `INSERT INTO tutor_alumnos (project_id, tutor_id, alumno_moodle_id, curso_moodle_id, alumno_nombre, con_conversacion)
     VALUES ($1, $2, 901, 1, 'Sin escribir', false), ($1, $2, 902, 1, 'Con chat', true)`, [P, TUTOR.id]);

  // Tareas: una vencida de su campus, una que vence mañana, una vencida ya hecha y, de la
  // redactora, una vencida del otro campus.
  await q(
    `INSERT INTO tasks (title, status, assigned_to, created_by, project_id, due_date, completed_at)
     VALUES ($1, 'por_hacer', $2, $2, $3, $4, NULL), ($5, 'por_hacer', $2, $2, $3, $6, NULL),
            ($7, 'hecha', $2, $2, $3, $4, NOW()), ($8, 'por_hacer', $9, $9, $10, $4, NULL)`,
    [`${MARCA} vencida`, TUTOR.id, P, hace(3), `${MARCA} mañana`, hace(-1), `${MARCA} hecha`, `${MARCA} del otro`, REDACTORA.id, OTRO]);
}, 60000);

afterAll(async () => {
  await q('DELETE FROM tasks WHERE assigned_to = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM tutor_alumnos WHERE tutor_id = ANY($1::int[])', [ids.users]);
  await q("DELETE FROM admin_notifications WHERE title LIKE $1", [`${MARCA}%`]);
  await q('DELETE FROM consultas WHERE tutor_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM avisos_apagados WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM user_permission_overrides WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  if (ROL_A_MEDIDA) await q('DELETE FROM custom_roles WHERE id = $1', [ROL_A_MEDIDA.id]);
  await q('DELETE FROM avisos_sistema WHERE clave = $1', [R.CLAVE_CORREOS_RESUMEN]);
  await ajustes.refrescar();
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', [ids.issuers]);
  await pool.end();
}, 60000);

const fila = (datos, u) => datos.conAtrasos.find((f) => f.id === u.id);

describe('lo atrasado de cada tutor, con el alcance de su Supervisión', () => {
  it('el supervisor ve a los tutores de su campus con lo suyo de ese campus', async () => {
    const d = await R.resumenDe(SUPERVISOR, { ahora: AHORA });
    expect(fila(d, TUTOR)).toMatchObject({
      consultasFueraDePlazo: 1, entregasAtrasadas: 1, alumnosSinMensajes: 1, tareasVencidas: 1, total: 4,
    });
    // La redactora solo tiene atrasos en el OTRO campus: para él está al día.
    expect(fila(d, REDACTORA)).toBeUndefined();
    expect(d.alDia).toEqual(expect.arrayContaining([REDACTORA.nombre, AL_DIA.nombre]));
    // Ni la de otro campus ni él mismo.
    expect(fila(d, AJENA)).toBeUndefined();
    expect(d.alDia).not.toContain(AJENA.nombre);
    expect(fila(d, SUPERVISOR)).toBeUndefined();
    expect(d.alDia).not.toContain(SUPERVISOR.nombre);
  });

  it('el superadmin ve todos los campus: también lo del otro', async () => {
    const d = await R.resumenDe(SUPER, { ahora: AHORA });
    expect(fila(d, REDACTORA)).toMatchObject({ consultasFueraDePlazo: 1, tareasVencidas: 1 });
    expect(fila(d, AJENA)).toMatchObject({ consultasFueraDePlazo: 1 });
    expect(fila(d, TUTOR)).toMatchObject({ entregasAtrasadas: 2, consultasFueraDePlazo: 1 });
  });

  it('sin IBAN, DNI ni correo del tutor; con el enlace a su ficha en Supervisión', async () => {
    const d = await R.resumenDe(SUPERVISOR, { ahora: AHORA });
    const f = fila(d, TUTOR);
    for (const k of Object.keys(f)) expect(k).not.toMatch(/iban|dni|nif|email/i);
    expect(f.enlace).toMatch(new RegExp(`/mis-cursos/campus\\?vista=supervision&tutor=${TUTOR.id}$`));
    const marca = await R.marcaDeSusCampus(d.campus);
    const c = R.cuerpoDelResumen({ persona: SUPERVISOR, datos: d, marca });
    expect(c.asunto).toContain(`[${MARCA} Campus a]`);
    expect(c.htmlContent).toContain(TUTOR.nombre.replace(/ /g, ' '));
    expect(c.htmlContent).toContain(`tutor=${TUTOR.id}`);
    expect(c.htmlContent).not.toContain(TUTOR.email);
    expect(c.textContent).toContain('1 consulta fuera de plazo');
    expect(c.textContent).toContain('1 tarea vencida');
    expect(c.textContent).toMatch(/1 entrega sin corregir hace más de \d+ días/);
  });

  it('si nadie tiene nada atrasado, no hay correo', () => {
    const vacio = { conAtrasos: [], alDia: ['x'], tutores: 1, campus: [1], totales: {}, umbrales: {} };
    expect(R.cuerpoDelResumen({ persona: SUPERVISOR, datos: vacio, marca: { nombres: [] } })).toBeNull();
  });
});

describe('a quién le llega', () => {
  it('a quien tiene el permiso por excepción o por su rol; no al admin sin él ni a los tutores', async () => {
    const lista = (await R.destinatarios()).map((p) => p.id);
    expect(lista).toEqual(expect.arrayContaining([SUPERVISOR.id, SUPERVISORA_ADMIN.id, A_MEDIDA.id]));
    expect(lista).not.toContain(ADMIN.id);
    expect(lista).not.toContain(TUTOR.id);
  });

  it('ni al superadmin por serlo ni a soporte: de serie no les llega', async () => {
    const lista = (await R.destinatarios()).map((p) => p.id);
    expect(lista).not.toContain(SUPER.id);
    expect(lista).not.toContain(SOPORTE.id);
  });

  it('al superadmin con la excepción puesta en su ficha, sí', async () => {
    await darSupervisar(SUPER);
    try {
      expect((await R.destinatarios()).map((p) => p.id)).toContain(SUPER.id);
    } finally {
      await q(`DELETE FROM user_permission_overrides WHERE user_id = $1 AND resource = 'tutores' AND action = 'supervisar'`, [SUPER.id]);
    }
  });

  it('loRecibeDeSerie: el origen manda, no el rol', () => {
    const K = 'tutores.supervisar';
    expect(R.loRecibeDeSerie({ mapa: { [K]: true }, origenes: { [K]: { tipo: 'superadmin' } }, excepciones: {} })).toBe(false);
    expect(R.loRecibeDeSerie({ mapa: { [K]: true }, origenes: { [K]: { tipo: 'superadmin' } }, excepciones: { [K]: true } })).toBe(true);
    expect(R.loRecibeDeSerie({ mapa: { [K]: true }, origenes: { [K]: { tipo: 'excepcion' } }, excepciones: { [K]: true } })).toBe(true);
    expect(R.loRecibeDeSerie({ mapa: { [K]: true }, origenes: { [K]: { tipo: 'ajuste_rol', rol: 'soporte' } }, excepciones: {} })).toBe(true);
    expect(R.loRecibeDeSerie({ mapa: { [K]: true }, origenes: { [K]: { tipo: 'rol_a_medida' } }, excepciones: {} })).toBe(true);
    expect(R.loRecibeDeSerie({ mapa: { [K]: false }, origenes: { [K]: { tipo: 'ninguno' } }, excepciones: {} })).toBe(false);
    expect(R.loRecibeDeSerie(null)).toBe(false);
  });

  it('«No quiero el resumen» en Mis preferencias: sale de la lista, y vuelve al encenderlo', async () => {
    const r = await request.patch('/api/users/mis-avisos').set(como(SUPERVISOR)).send({ aviso: R.AVISO_RESUMEN_SUPERVISION, encendido: false });
    expect(r.status).toBe(200);
    expect((await R.destinatarios()).map((p) => p.id)).not.toContain(SUPERVISOR.id);
    await request.patch('/api/users/mis-avisos').set(como(SUPERVISOR)).send({ aviso: R.AVISO_RESUMEN_SUPERVISION, encendido: true });
    expect((await R.destinatarios()).map((p) => p.id)).toContain(SUPERVISOR.id);
  });

  it('la casilla solo la ve quien supervisa', async () => {
    const suyo = await request.get('/api/users/mis-avisos').set(como(SUPERVISOR));
    expect(suyo.body.data.map((a) => a.aviso)).toContain('resumen_supervision');
    expect(suyo.body.data.find((a) => a.aviso === 'resumen_supervision')).not.toHaveProperty('permiso');
    const otro = await request.get('/api/users/mis-avisos').set(como(TUTOR));
    expect(otro.body.data.map((a) => a.aviso)).not.toContain('resumen_supervision');
  });

  it('el superadmin sin la excepción no tiene la casilla (no le llega); con ella, sí', async () => {
    const sin = await request.get('/api/users/mis-avisos').set(como(SUPER));
    expect(sin.status).toBe(200);
    expect(sin.body.data.map((a) => a.aviso)).not.toContain('resumen_supervision');
    await darSupervisar(SUPER);
    try {
      const con = await request.get('/api/users/mis-avisos').set(como(SUPER));
      expect(con.body.data.map((a) => a.aviso)).toContain('resumen_supervision');
      expect(con.body.data.find((a) => a.aviso === 'resumen_supervision')).not.toHaveProperty('soloSi');
    } finally {
      await q(`DELETE FROM user_permission_overrides WHERE user_id = $1 AND resource = 'tutores' AND action = 'supervisar'`, [SUPER.id]);
    }
  });
});

describe('el envío', () => {
  const nuestros = (enviar) => enviar.mock.calls.map(([c]) => c).filter((c) => [SUPERVISOR.email, SUPERVISORA_ADMIN.email].includes(c.to));

  it('apagado de serie: se arma, no se manda', async () => {
    const enviar = vi.fn(async () => ({ sent: true }));
    const r = await R.enviarResumenes({ ahora: AHORA, enviar, env: {} });
    expect(nuestros(enviar)).toHaveLength(0);
    expect(enviar).not.toHaveBeenCalled();
    expect(r.apagado).toBeGreaterThanOrEqual(1);
  });

  it('encendido: uno por persona, con la marca de su campus y la clave del lunes; el freno de tutores manda', async () => {
    const enviar = vi.fn(async () => ({ sent: true }));
    await R.enviarResumenes({ ahora: AHORA, enviar, env: { SUPERVISION_RESUMEN_CORREOS_ACTIVOS: 'true' } });
    const mios = nuestros(enviar);
    const admin = mios.find((c) => c.to === SUPERVISORA_ADMIN.email);
    expect(admin).toMatchObject({ projectId: P, clave: `supervision-resumen-${SUPERVISORA_ADMIN.id}-${R.lunesDe(AHORA)}` });
    expect(admin.subject).toContain(`[${MARCA} Campus a] Resumen semanal de tutores`);
    // El supervisor es tutor: con el freno de correos a tutores puesto, a él no.
    expect(mios.some((c) => c.to === SUPERVISOR.email)).toBe(!noEscribirATutores());
  });
});

describe('la vista previa', () => {
  it('el supervisor ve su correo y por qué no le saldría hoy', async () => {
    const r = await request.get('/api/tutores/supervision/resumen-semanal').set(como(SUPERVISORA_ADMIN));
    expect(r.status).toBe(200);
    expect(r.body.data.html).toContain(TUTOR.nombre);
    expect(r.body.data.conAtrasos.find((f) => f.id === TUTOR.id)).toMatchObject({ total: 4 });
    expect(r.body.data.envio).toMatchObject({ saldria: false, recibe: true, correosActivos: false, apagadoPorMi: false, hora: R.horaDelResumen() });
    expect(Number.isInteger(r.body.data.envio.hora)).toBe(true);
    expect(r.body.data.envio.motivo).toMatch(/Avisos del sistema/);
  });

  it('el superadmin ve la vista previa, y le dice que no le llega por serlo', async () => {
    const r = await request.get('/api/tutores/supervision/resumen-semanal').set(como(SUPER));
    expect(r.status).toBe(200);
    expect(r.body.data.envio).toMatchObject({ saldria: false, recibe: false });
    expect(r.body.data.envio.motivo).toMatch(/superadmin/);
  });

  it('sin el permiso, 403', async () => {
    const r = await request.get('/api/tutores/supervision/resumen-semanal').set(como(TUTOR));
    expect(r.status).toBe(403);
    const a = await request.get('/api/tutores/supervision/resumen-semanal').set(como(ADMIN));
    expect(a.status).toBe(403);
  });
});

describe('el interruptor del correo, en Avisos del sistema (CRM#1576)', () => {
  const CLAVE = 'SUPERVISION_RESUMEN_CORREOS_ACTIVOS';
  const nuestros = (enviar) => enviar.mock.calls.map(([c]) => c).filter((c) => c.to === SUPERVISORA_ADMIN.email);
  const limpiar = async () => { await q('DELETE FROM avisos_sistema WHERE clave = $1', [CLAVE]); await ajustes.refrescar(); };

  it('está en el catálogo de Avisos del sistema, en Tareas programadas, apagado de serie', () => {
    expect(R.CLAVE_CORREOS_RESUMEN).toBe(CLAVE);
    expect(ajustes.AJUSTES.find((a) => a.clave === CLAVE)).toMatchObject({ grupo: 'tareas', tipo: 'booleano', defecto: 'false' });
  });

  it('la pantalla manda; sin nada en ella, el .env; sin nada, apagado', () => {
    try {
      ponerAjustesDePantalla({});
      expect(R.correosActivos({})).toBe(false);
      expect(R.correosActivos({ [CLAVE]: 'true' })).toBe(true);
      ponerAjustesDePantalla({ [CLAVE]: 'true' });
      expect(R.correosActivos({})).toBe(true);
      ponerAjustesDePantalla({ [CLAVE]: 'false' });
      expect(R.correosActivos({ [CLAVE]: 'true' })).toBe(false);
    } finally {
      ponerAjustesDePantalla({});
    }
  });

  it('encenderlo en Avisos del sistema hace salir el correo sin tocar el .env, y apagarlo lo para', async () => {
    try {
      const on = await request.put('/api/avisos-sistema').set(como(SUPER)).send({ cambios: { [CLAVE]: 'true' } });
      expect(on.status).toBe(200);
      const enviar = vi.fn(async () => ({ sent: true }));
      await R.enviarResumenes({ ahora: AHORA, enviar, env: {} });
      expect(nuestros(enviar)).toHaveLength(1);
      const vista = await request.get('/api/tutores/supervision/resumen-semanal').set(como(SUPERVISORA_ADMIN));
      expect(vista.body.data.envio).toMatchObject({ correosActivos: true, saldria: true });

      const off = await request.put('/api/avisos-sistema').set(como(SUPER)).send({ cambios: { [CLAVE]: 'false' } });
      expect(off.status).toBe(200);
      const enviar2 = vi.fn(async () => ({ sent: true }));
      await R.enviarResumenes({ ahora: AHORA, enviar: enviar2, env: { [CLAVE]: 'true' } });
      expect(nuestros(enviar2)).toHaveLength(0);
    } finally {
      await limpiar();
    }
  });

  it('cambiarlo pide el permiso de Avisos del sistema: un admin sin él, 403', async () => {
    const r = await request.put('/api/avisos-sistema').set(como(ADMIN)).send({ cambios: { [CLAVE]: 'true' } });
    expect(r.status).toBe(403);
    expect(R.correosActivos({})).toBe(false);
  });

  it('el .env con "1" también enciende, como antes de migrar (Diego, 19/12)', () => {
    expect(R.correosActivos({ [CLAVE]: '1' })).toBe(true);
    expect(R.correosActivos({ [CLAVE]: '0' })).toBe(false);
  });
});

describe('la migración trae lo que ya hubiera en la pantalla vieja (Diego, 19/12)', () => {
  const CLAVE = 'SUPERVISION_RESUMEN_CORREOS_ACTIVOS';

  it('con una fila encendida en modulos_ajustes, al pasar la migración otra vez queda en avisos_sistema con su valor', async () => {
    await q('DELETE FROM avisos_sistema WHERE clave = $1', [CLAVE]);
    await q(
      `INSERT INTO modulos_ajustes (clave, encendido) VALUES ($1, true)
       ON CONFLICT (clave) DO UPDATE SET encendido = true`,
      [CLAVE]);
    try {
      await pool.query(fs.readFileSync(MIGRACION_398, 'utf8'));
      const [fila] = await q('SELECT valor FROM avisos_sistema WHERE clave = $1', [CLAVE]);
      expect(fila).toMatchObject({ valor: 'true' });
      expect(await q('SELECT 1 FROM modulos_ajustes WHERE clave = $1', [CLAVE])).toHaveLength(0);
    } finally {
      await q('DELETE FROM avisos_sistema WHERE clave = $1', [CLAVE]);
      await q('DELETE FROM modulos_ajustes WHERE clave = $1', [CLAVE]);
      await ajustes.refrescar();
    }
  });
});

describe('cuándo', () => {
  it('la clave es la del lunes de esa semana, en Madrid', () => {
    expect(R.lunesDe(new Date('2026-12-16T10:00:00Z'))).toBe('2026-12-14');
    expect(R.lunesDe(new Date('2026-12-20T22:30:00Z'))).toBe('2026-12-14'); // domingo 23:30 en Madrid
    expect(R.lunesDe(new Date('2026-12-20T23:30:00Z'))).toBe('2026-12-21'); // lunes 00:30 en Madrid
  });

  it('la tarea no hace nada fuera del lunes ni antes de su hora', async () => {
    job.olvidar();
    expect(await job.vuelta(new Date('2026-12-15T10:00:00Z'))).toBeNull(); // martes
    expect(await job.vuelta(new Date('2026-12-14T05:00:00Z'))).toBeNull(); // lunes, 6:00 en Madrid
  });
});
