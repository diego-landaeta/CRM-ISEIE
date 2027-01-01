import {
  describe, it, expect, beforeAll, afterAll, afterEach, vi,
} from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/*
  CRM-ISEIE#840 (gemela de CRM#1207) · Los ajustes de Moodle de cada campus que seguían en
  el `.env` (matrícula automática, plazos y avisos), desde Integraciones › Moodle › «Ajustes
  del campus». Lo que defiende:

    · Pantalla → `.env` → el de siempre, campus a campus. Lo de un campus no cambia otro.
    · Sin nada en la pantalla, todo como antes (mismos valores que con el `.env`).
    · La matrícula automática se enciende en UN campus sin `.env`: solo ese campus programa.
    · Un plazo de consultas cambiado en la pantalla: el «fuera de plazo» sale con el nuevo.
    · Vale sin reiniciar (la memoria se pone al día al guardar).
    · Sin el permiso `integrations.moodle_ajustes`, 403; con datos fuera de rango, 400.
    · Cada cambio queda en el Registro, con el antes y el después.

  Lo de las reglas va sin base; lo demás, contra la base LOCAL desechable (sin Moodle ni correo).
*/

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });
const latido = vi.hoisted(() => ({ vigilar: vi.fn() }));
vi.mock('../src/jobs/latido.js', () => latido);

const aj = await import('../src/shared/config/moodleAjustesCampus.js');
const cfgMatricula = await import('../src/modules/matricula-moodle/matricula-moodle.config.js');
const { ajustesDePlazo, correoAAdministracion, umbralesDeAviso, revisarPlazos } = await import('../src/modules/consultas/consultas.plazos.js');
const { contarFueraDePlazo, horasDelResumen } = await import('../src/modules/tutores/tutor.supervisionResumen.js');
const { plazosDelCampus } = await import('../src/modules/cursos-pendientes/cursos-pendientes.venta.js');
const { plazoDias } = await import('../src/modules/cursos-pendientes/cursos-pendientes.subidas.js');
const { correosActivos } = await import('../src/modules/cursos-pendientes/cursos-pendientes.correos.js');
const { diasSinAccesoMaximos } = await import('../src/modules/leads/avance-moodle.js');
const { contarAjustesMoodle } = await import('../src/modules/registro/registro.model.js');

const ENV = [
  'MATRICULA_MOODLE_ACTIVA', 'MATRICULA_MOODLE_CAMPUS', 'MATRICULA_MOODLE_HORA', 'MATRICULA_MOODLE_CORREO_EXISTENTES',
  'CONSULTAS_PLAZO_HORAS', 'CONSULTAS_RECORDATORIO_HORAS', 'CONSULTAS_AVISO_ADMIN_HORAS', 'CONSULTAS_AVISO_ADMIN_CORREO',
  'CURSOS_PENDIENTES_PLAZO_DIAS', 'CURSOS_PENDIENTES_CORREOS_ACTIVOS', 'CONTROL_SUBIDAS_PLAZO_DIAS', 'AVANCE_MOODLE_DIAS_SIN_ACCESO',
];
const guardadas = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const limpiarEnv = () => {
  for (const k of ENV) {
    if (guardadas[k] === undefined) delete process.env[k];
    else process.env[k] = guardadas[k];
  }
};
afterEach(() => { aj.ponerAjustesCampus([]); limpiarEnv(); });

const fila = (project_id, clave, valor) => ({ project_id, clave, valor });

// ─── 1. Las reglas, sin base ────────────────────────────────────────────────────
describe('#840 · pantalla → .env → el de siempre, campus a campus', () => {
  it('sin nada en la pantalla, lo del .env; y sin .env, el de siempre', () => {
    const env = { CONSULTAS_PLAZO_HORAS: '36', CONTROL_SUBIDAS_PLAZO_DIAS: '5' };
    expect(aj.ajusteDelCampus('CONSULTAS_PLAZO_HORAS', 3, env)).toBe(36);
    expect(aj.origenDelAjuste('CONSULTAS_PLAZO_HORAS', 3, env)).toBe('servidor');
    expect(aj.ajusteDelCampus('CONSULTAS_PLAZO_HORAS', 3, {})).toBe(24);
    expect(aj.origenDelAjuste('CONSULTAS_PLAZO_HORAS', 3, {})).toBe('serie');
    expect(plazoDias(3, env)).toBe(5);
    expect(plazoDias(3, {})).toBe(7);
    expect(diasSinAccesoMaximos({}, 3)).toBe(14);
    expect(plazosDelCampus(3, {})).toEqual({ curso: 30, diplomado: 45, master: 60 });
    expect(plazosDelCampus(3, { CURSOS_PENDIENTES_PLAZO_DIAS: 'master=90' })).toEqual({ curso: 30, diplomado: 45, master: 90 });
  });

  it('lo de la pantalla manda en SU campus y no toca los demás', () => {
    aj.ponerAjustesCampus([
      fila(3, 'CONSULTAS_PLAZO_HORAS', '48'),
      fila(3, 'CONTROL_SUBIDAS_PLAZO_DIAS', '10'),
      fila(3, 'AVANCE_MOODLE_DIAS_SIN_ACCESO', '30'),
      fila(3, 'CURSOS_PENDIENTES_PLAZO_DIAS', 'curso=20,diplomado=40,master=80'),
      fila(3, 'CURSOS_PENDIENTES_CORREOS_ACTIVOS', 'true'),
    ]);
    const env = { CONSULTAS_PLAZO_HORAS: '36' };
    expect(aj.ajusteDelCampus('CONSULTAS_PLAZO_HORAS', 3, env)).toBe(48);
    expect(aj.origenDelAjuste('CONSULTAS_PLAZO_HORAS', 3, env)).toBe('pantalla');
    expect(aj.ajusteDelCampus('CONSULTAS_PLAZO_HORAS', 4, env)).toBe(36);
    expect(aj.ajusteDelCampus('CONSULTAS_PLAZO_HORAS', null, env)).toBe(36);
    expect(plazoDias(3, {})).toBe(10);
    expect(plazoDias(4, {})).toBe(7);
    expect(diasSinAccesoMaximos({}, 3)).toBe(30);
    expect(diasSinAccesoMaximos({}, 4)).toBe(14);
    expect(plazosDelCampus(3, {})).toEqual({ curso: 20, diplomado: 40, master: 80 });
    expect(correosActivos(3, {})).toBe(true);
    expect(correosActivos(4, {})).toBe(false);
  });

  it('una fila que ya no se entiende no manda: vale el .env', () => {
    aj.ponerAjustesCampus([fila(3, 'CONTROL_SUBIDAS_PLAZO_DIAS', '9999'), fila(3, 'NO_EXISTE', '1')]);
    expect(plazoDias(3, { CONTROL_SUBIDAS_PLAZO_DIAS: '5' })).toBe(5);
  });
});

describe('#840 · matrícula automática por campus', () => {
  it('sin pantalla y con el .env apagado: apagada en todos (ni una consulta de más)', () => {
    expect(cfgMatricula.activa({})).toBe(false);
    expect(cfgMatricula.activaEnCampus(3, {})).toBe(false);
  });

  it('encendida en UN campus de la pantalla, sin .env: solo ese', () => {
    aj.ponerAjustesCampus([fila(3, 'MATRICULA_MOODLE_ACTIVA', 'true')]);
    expect(cfgMatricula.activa({})).toBe(true);
    expect(cfgMatricula.activaEnCampus(3, {})).toBe(true);
    expect(cfgMatricula.activaEnCampus(4, {})).toBe(false);
    expect(cfgMatricula.campusEnPantalla()).toEqual({ encendidos: [3], apagados: [] });
  });

  it('con el .env encendido y su lista, la pantalla apaga un campus y el resto sigue con el .env', () => {
    const env = { MATRICULA_MOODLE_ACTIVA: '1', MATRICULA_MOODLE_CAMPUS: '3,iseie' };
    aj.ponerAjustesCampus([fila(3, 'MATRICULA_MOODLE_ACTIVA', 'false')]);
    expect(cfgMatricula.activaEnCampus({ id: 3, slug: 'x' }, env)).toBe(false);
    expect(cfgMatricula.activaEnCampus({ id: 9, slug: 'iseie' }, env)).toBe(true);
    expect(cfgMatricula.activaEnCampus({ id: 10, slug: 'otro' }, env)).toBe(false);
    expect(aj.origenDelAjuste('MATRICULA_MOODLE_ACTIVA', { id: 9, slug: 'iseie' }, env)).toBe('servidor');
  });

  it('la hora y el correo a quien ya tenía cuenta, por campus', () => {
    aj.ponerAjustesCampus([fila(3, 'MATRICULA_MOODLE_HORA', '6'), fila(3, 'MATRICULA_MOODLE_CORREO_EXISTENTES', 'true')]);
    expect(cfgMatricula.horaDelCampus(3, {})).toBe(6);
    expect(cfgMatricula.horaDelCampus(4, { MATRICULA_MOODLE_HORA: '10' })).toBe(10);
    expect(cfgMatricula.horaDelCampus(4, {})).toBe(8);
    expect(cfgMatricula.horasEnPantalla()).toEqual([[3, 6]]);
    expect(cfgMatricula.correoExistentes(3, {})).toBe(true);
    expect(cfgMatricula.correoExistentes(4, {})).toBe(false);
    expect(cfgMatricula.correoExistentes(4, { MATRICULA_MOODLE_CORREO_EXISTENTES: '1' })).toBe(true);
  });
});

describe('#840 · plazos y avisos de consultas por campus', () => {
  it('los umbrales salen del plazo de cada campus; administración nunca antes que el recordatorio', () => {
    aj.ponerAjustesCampus([
      fila(3, 'CONSULTAS_PLAZO_HORAS', '48'),
      fila(5, 'CONSULTAS_RECORDATORIO_HORAS', '30'), fila(5, 'CONSULTAS_AVISO_ADMIN_HORAS', '10'),
      fila(5, 'CONSULTAS_AVISO_ADMIN_CORREO', 'true'),
    ]);
    expect(ajustesDePlazo(3, {})).toEqual({ plazo: 48, recordatorio: 36, administracion: 48, correo: false });
    expect(ajustesDePlazo(4, {})).toEqual({ plazo: 24, recordatorio: 18, administracion: 24, correo: false });
    expect(ajustesDePlazo(5, {})).toEqual({ plazo: 24, recordatorio: 30, administracion: 30, correo: true });
    // Como antes, sin campus: el .env que se pase.
    expect(umbralesDeAviso({ CONSULTAS_RECORDATORIO_HORAS: '12', CONSULTAS_AVISO_ADMIN_HORAS: '40' })).toEqual({ recordatorio: 12, administracion: 40 });
    expect(correoAAdministracion({ CONSULTAS_AVISO_ADMIN_CORREO: '1' })).toBe(true);
    expect(correoAAdministracion({ CONSULTAS_AVISO_ADMIN_CORREO: 'true' })).toBe(false); // solo «1», como siempre
    expect(correoAAdministracion({}, 5)).toBe(true);
  });

  it('el resumen semanal de supervisión cuenta cada consulta con el plazo de su campus', () => {
    const filas = [
      { tutor_id: 1, project_id: 3, horas: 30 }, { tutor_id: 1, project_id: 4, horas: 30 },
      { tutor_id: 2, project_id: 3, horas: 48 }, { tutor_id: 2, project_id: 4, horas: 23.9 },
    ];
    // Sin nada en la pantalla, como antes: 24 h para todos.
    expect(contarFueraDePlazo(filas, {})).toEqual(new Map([[1, 2], [2, 1]]));
    expect(horasDelResumen(null, {})).toBe(24);
    aj.ponerAjustesCampus([fila(3, 'CONSULTAS_PLAZO_HORAS', '48')]);
    expect(contarFueraDePlazo(filas, {})).toEqual(new Map([[1, 1], [2, 1]]));
    expect(horasDelResumen([3], {})).toBe(48);
    expect(horasDelResumen([4], {})).toBe(24);
    expect(horasDelResumen([3, 4], {})).toBeNull();
    expect(horasDelResumen(null, {})).toBeNull();
  });

  it('el Registro lo cuenta en cristiano', () => {
    expect(contarAjustesMoodle({
      campus: 'ISEIE',
      cambios: [
        { clave: 'CONSULTAS_PLAZO_HORAS', titulo: 'Plazo para responder una consulta', antes: null, despues: 48 },
        { clave: 'MATRICULA_MOODLE_ACTIVA', titulo: 'Matrícula automática', antes: false, despues: true },
      ],
    })).toBe('Cambió los ajustes de Moodle de ISEIE: Plazo para responder una consulta de serie → 48; Matrícula automática no → sí');
  });
});

// ─── 2. Contra la base ──────────────────────────────────────────────────────────
const { query } = await import('../src/shared/config/db.js');
const conversionModel = await import('../src/modules/conversions/conversion.model.js');
const matriculaModel = await import('../src/modules/matricula-moodle/matricula-moodle.model.js');
const { default: rutas } = await import('../src/modules/integrations/integrations.routes.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const MARCA = `a840${Date.now().toString(36)}`;
const ids = { users: [], projects: [], consultas: [], leads: [] };
const e = {};
let hayBase = true;
let n = 0;

async function crearCampus(nombre) {
  n += 1;
  const { rows } = await query(
    `INSERT INTO projects (nombre, slug, webhook_api_key, active) VALUES ($1, $2, $3, true) RETURNING id`,
    [`${nombre} ${MARCA}`, `${nombre.toLowerCase()}-${MARCA}-${n}`, `k-${MARCA}-${n}`]);
  ids.projects.push(Number(rows[0].id));
  return Number(rows[0].id);
}

async function crearUsuario(role, campus = []) {
  n += 1;
  const { rows } = await query(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', $3, true) RETURNING id`,
    [`${role} ${n} ${MARCA}`, `${role}.${n}.${MARCA}@test.local`, role]);
  const id = Number(rows[0].id);
  ids.users.push(id);
  for (const p of campus) await query('INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true)', [id, p]);
  return id;
}

const token = (id, role) => ({ Authorization: `Bearer ${jwt.sign({ userId: id, role }, process.env.JWT_SECRET)}` });

beforeAll(async () => {
  try {
    await query('SELECT 1 FROM moodle_ajustes_campus LIMIT 1');
  } catch {
    hayBase = false;
    return;
  }
  e.a = await crearCampus('CampusA');
  e.b = await crearCampus('CampusB');
  e.superId = await crearUsuario('superadmin');
  e.soporteId = await crearUsuario('soporte', [e.a, e.b]);
  e.adminA = await crearUsuario('admin', [e.a]);
  e.adminB = await crearUsuario('admin', [e.b]);
  e.SUPER = token(e.superId, 'superadmin');
  e.SOPORTE = token(e.soporteId, 'soporte');
});

afterAll(async () => {
  aj.ponerAjustesCampus([]);
  limpiarEnv();
  if (!hayBase) return;
  for (const [sql, p] of [
    ['DELETE FROM moodle_ajustes_campus WHERE project_id = ANY($1::int[])', [ids.projects]],
    [`DELETE FROM user_activity_log WHERE action = 'integracion.moodle.ajustes' AND (details->>'project_id')::int = ANY($1::int[])`, [ids.projects]],
    ['DELETE FROM admin_notifications WHERE (metadata->>\'project_id\')::int = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM consulta_eventos WHERE consulta_id = ANY($1::int[])', [ids.consultas]],
    ['DELETE FROM consultas WHERE id = ANY($1::int[])', [ids.consultas]],
    ['DELETE FROM matriculas_moodle WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM conversion_payments WHERE conversion_id IN (SELECT id FROM conversions WHERE project_id = ANY($1::int[]))', [ids.projects]],
    ['DELETE FROM conversions WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM leads WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]],
  ]) {
    try { await query(sql, p); } catch { /* sigue limpiando */ }
  }
});

const app = express();
app.use(express.json());
app.use('/api/integrations', rutas);
app.use(errorHandler);
const ver = (pid, quien) => supertest(app).get(`/api/integrations/moodle/ajustes?projectId=${pid}`).set(quien);
const guardar = (pid, cambios, quien) => supertest(app).put('/api/integrations/moodle/ajustes').set(quien).send({ projectId: pid, cambios });

describe('#840 · Integraciones › Moodle › «Ajustes del campus»', () => {
  it('ve cada ajuste con su valor, de dónde sale y el estado de la matrícula', async () => {
    if (!hayBase) return;
    const r = await ver(e.a, e.SUPER);
    expect(r.status).toBe(200);
    const plazo = r.body.data.ajustes.find((x) => x.clave === 'CONSULTAS_PLAZO_HORAS');
    expect(plazo).toMatchObject({ grupo: 'consultas', tipo: 'horas', min: 1, max: 720, en_pantalla: null });
    expect(['servidor', 'serie']).toContain(plazo.origen);
    expect(r.body.data.ajustes.map((x) => x.clave)).toEqual(aj.CLAVES_AJUSTES);
    expect(r.body.data.matricula).toMatchObject({ ultima: null, programadas: 0 });
  });

  it('guarda, vale ya sin reiniciar, no toca otro campus y queda en el Registro', async () => {
    if (!hayBase) return;
    const r = await guardar(e.a, { CONSULTAS_PLAZO_HORAS: 48, MATRICULA_MOODLE_ACTIVA: true }, e.SUPER);
    expect(r.status).toBe(200);
    expect(r.body.cambios).toBe(2);
    const plazo = r.body.data.ajustes.find((x) => x.clave === 'CONSULTAS_PLAZO_HORAS');
    expect(plazo).toMatchObject({ valor: 48, origen: 'pantalla', en_pantalla: 48 });
    expect(plazo.cambiado_por).toMatch(/superadmin/);
    // En memoria ya, sin esperar al minuto.
    expect(aj.ajusteDelCampus('CONSULTAS_PLAZO_HORAS', e.a, {})).toBe(48);
    expect(aj.ajusteDelCampus('CONSULTAS_PLAZO_HORAS', e.b, {})).toBe(24);
    const { rows } = await query(
      `SELECT details FROM user_activity_log WHERE action = 'integracion.moodle.ajustes' AND (details->>'project_id')::int = $1`, [e.a]);
    expect(rows).toHaveLength(1);
    expect(rows[0].details.cambios.map((c) => [c.clave, c.antes, c.despues])).toEqual(
      expect.arrayContaining([['CONSULTAS_PLAZO_HORAS', null, 48], ['MATRICULA_MOODLE_ACTIVA', null, true]]));
    // Lo mismo otra vez: nada que anotar.
    const otra = await guardar(e.a, { CONSULTAS_PLAZO_HORAS: 48 }, e.SUPER);
    expect(otra.body.cambios).toBe(0);
  });

  it('null vuelve al valor de serie (borra la fila)', async () => {
    if (!hayBase) return;
    await guardar(e.b, { CONTROL_SUBIDAS_PLAZO_DIAS: 12 }, e.SUPER);
    expect(plazoDias(e.b, {})).toBe(12);
    const r = await guardar(e.b, { CONTROL_SUBIDAS_PLAZO_DIAS: null }, e.SUPER);
    expect(r.status).toBe(200);
    expect(plazoDias(e.b, {})).toBe(7);
    const { rows } = await query('SELECT 1 FROM moodle_ajustes_campus WHERE project_id = $1', [e.b]);
    expect(rows).toHaveLength(0);
  });

  it('fuera de rango, de otro tipo o un ajuste desconocido: 400 y no se guarda nada', async () => {
    if (!hayBase) return;
    for (const cambios of [
      { CONSULTAS_PLAZO_HORAS: 0 }, { MATRICULA_MOODLE_HORA: 24 }, { MATRICULA_MOODLE_ACTIVA: 'sí' },
      { CURSOS_PENDIENTES_PLAZO_DIAS: { curso: 30, diplomado: 45 } }, { MOODLE_TOKEN: 'x' }, {},
    ]) {
      const r = await guardar(e.b, cambios, e.SUPER);
      expect(r.status, JSON.stringify(cambios)).toBe(400);
    }
    const { rows } = await query('SELECT 1 FROM moodle_ajustes_campus WHERE project_id = $1', [e.b]);
    expect(rows).toHaveLength(0);
  });

  it('sin el permiso: 403 (soporte ve Integraciones pero no cambia estos ajustes)', async () => {
    if (!hayBase) return;
    expect((await ver(e.a, e.SOPORTE)).status).toBe(200);
    const r = await guardar(e.a, { CONSULTAS_PLAZO_HORAS: 12 }, e.SOPORTE);
    expect(r.status).toBe(403);
    expect(aj.ajusteDelCampus('CONSULTAS_PLAZO_HORAS', e.a, {})).toBe(48);
  });

  it('un admin cambia los de su campus, pero no los de otro', async () => {
    if (!hayBase) return;
    const suyo = await guardar(e.b, { AVANCE_MOODLE_DIAS_SIN_ACCESO: 21 }, token(e.adminB, 'admin'));
    expect(suyo.status).toBe(200);
    const ajeno = await guardar(e.a, { AVANCE_MOODLE_DIAS_SIN_ACCESO: 21 }, token(e.adminB, 'admin'));
    expect(ajeno.status).toBe(403);
  });
});

describe('#840 · la matrícula automática, encendida en un solo campus y sin .env', () => {
  it('el pago programa la matrícula en ese campus y en el otro no', async () => {
    if (!hayBase) return;
    delete process.env.MATRICULA_MOODLE_ACTIVA;
    delete process.env.MATRICULA_MOODLE_CAMPUS;
    await aj.refrescarAjustesCampus();
    // CampusA la tiene encendida en la pantalla (prueba de arriba); CampusB no.
    expect(cfgMatricula.activa()).toBe(true);
    const venta = async (campus) => {
      const { rows: [lead] } = await query('INSERT INTO leads (nombre, email, project_id) VALUES ($1, $2, $3) RETURNING id',
        [`${MARCA} alumna`, `alumna.${campus}.${MARCA}@example.com`, campus]);
      const v = await conversionModel.create({
        lead_id: lead.id, project_id: campus, producto_contratado: `${MARCA} libre`, producto_contratado_id: null,
        importe_total: 900, importe_pagado: 0, metodo_pago: 'transferencia',
        fecha_conversion: new Date().toISOString().slice(0, 10), iva_incluido: true,
      });
      await conversionModel.addPayment(v.id, { importe: 300, metodo: 'transferencia' }, { allowDuplicate: true });
      return v;
    };
    const enA = await venta(e.a);
    const enB = await venta(e.b);
    const de = async (v) => (await query('SELECT estado FROM matriculas_moodle WHERE conversion_id = $1', [v.id])).rows;
    expect(await de(enA)).toEqual([{ estado: 'programada' }]);
    expect(await de(enB)).toEqual([]);
    // Y la pantalla lo cuenta.
    const r = await ver(e.a, e.SUPER);
    expect(r.body.data.matricula.programadas).toBe(1);
  });

  it('la hora de cada campus entra en el SQL (un CASE solo con los que la tienen en la pantalla)', async () => {
    if (!hayBase) return;
    aj.ponerAjustesCampus([fila(e.a, 'MATRICULA_MOODLE_HORA', '6')]);
    const sql = matriculaModel.MOMENTO_SQL('c.fecha_inicio', 'NOW()', 'c.project_id');
    expect(sql).toContain(`(CASE c.project_id WHEN ${e.a} THEN 6 ELSE 8 END)`);
    aj.ponerAjustesCampus([]);
    expect(matriculaModel.MOMENTO_SQL('c.fecha_inicio', 'NOW()', 'c.project_id')).toContain('make_time(8, 0, 0)');
    await aj.refrescarAjustesCampus();
  });
});

describe('#840 · el «fuera de plazo» sale con el plazo del campus', () => {
  it('con 48 h en la pantalla, una consulta de 30 h no está fuera de plazo; en el campus de 24 h, sí', async () => {
    if (!hayBase) return;
    await aj.refrescarAjustesCampus();
    expect(aj.ajusteDelCampus('CONSULTAS_PLAZO_HORAS', e.a)).toBe(48);
    const consulta = async (projectId, horas) => {
      n += 1;
      const { rows } = await query(
        `INSERT INTO consultas (project_id, alumno_moodle_id, alumno_nombre, tutor_id, estado, entrada_at, espera_desde)
         VALUES ($1, $2, $3, NULL, 'abierta', NOW() - make_interval(secs => $4::float8 * 3600), NOW() - make_interval(secs => $4::float8 * 3600))
         RETURNING id`, [projectId, 84000 + n, `Alumno ${n}`, horas]);
      ids.consultas.push(Number(rows[0].id));
      return Number(rows[0].id);
    };
    const enA = await consulta(e.a, 30);
    const enB = await consulta(e.b, 30);
    const r = await revisarPlazos({ projectIds: [e.a, e.b], enviar: vi.fn(async () => ({ sent: true })), env: {} });
    expect(r.fueraDePlazo).toBe(1);
    const fuera = async (id) => (await query(
      `SELECT 1 FROM consulta_eventos WHERE consulta_id = $1 AND tipo = 'fuera_de_plazo'`, [id])).rows.length;
    expect(await fuera(enB)).toBe(1);
    expect(await fuera(enA)).toBe(0);
    // El aviso dice el plazo de su campus.
    const { rows: [aviso] } = await query(
      `SELECT message FROM admin_notifications WHERE type = 'consulta_fuera_de_plazo' AND (metadata->>'project_id')::int = $1`, [e.b]);
    expect(aviso.message).toMatch(/Plazo 24 h/);
  });
});
