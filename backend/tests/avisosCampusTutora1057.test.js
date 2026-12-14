import {
  describe, it, expect, beforeAll, afterAll,
} from 'vitest';
import crypto from 'node:crypto';
import { query } from '../src/shared/config/db.js';
import { list } from '../src/modules/notifications/notifications.service.js';
import { encrypt } from '../src/shared/utils/crypto.js';
import { recibirAviso } from '../src/modules/consultas/consultas.avisos.js';
import { notificacionSchema } from '../src/modules/consultas/consultas.validation.js';
import {
  TIPO_CAMPANA, enlaceSeguro, listar, marcarLeidas, asignarLasSuyas,
} from '../src/modules/consultas/consultas.notificacionesCampus.js';
import { metaDe } from '../src/modules/notifications/tipos.js';

/**
 * CRM-ISEIE#1057 (gemela de CRM#1360): las notificaciones del campus de la tutora —entregas,
 * foros, cuestionarios— llegan al CRM por el mismo aviso firmado que los mensajes, contra la
 * base de verdad (la local desechable). Se comprueba que:
 *   · se guarda una y va a la tutora con esa cuenta de Moodle en ese campus;
 *   · la misma notificación otra vez (reintento del plugin) no se duplica ni vuelve a avisar;
 *   · la campana lleva UN aviso por tutora, campus y curso con cuántas hay, no una por cada;
 *   · sin cuenta enlazada se guarda sin asignar, administración la ve y se asigna al enlazar;
 *   · cada tutora ve solo las suyas y solo marca leídas las suyas; al leerlas, la campana se va;
 *   · el enlace «Abrir en Moodle» solo puede ser http(s).
 *
 *   npx vitest run tests/avisosCampusTutora1057.test.js
 */

const marca = `n1057${Date.now()}`;
const ids = { users: [], projects: [] };
const SECRETO = 'secreto-del-plugin-1057';
let hayBase = true;
let porQueNo = null;
let notifId = 900000;

async function usuario(role) {
  const n = ids.users.length;
  const { rows } = await query(
    `INSERT INTO users (nombre, email, password_hash, role, active) VALUES ($1, $2, 'x', $3, true) RETURNING id`,
    [`${role} ${n} ${marca}`, `${role}.${n}.${marca}@test.local`, role]);
  ids.users.push(Number(rows[0].id));
  return Number(rows[0].id);
}

async function campus(nombre) {
  const n = ids.projects.length;
  const { rows } = await query(
    `INSERT INTO projects (nombre, slug, webhook_api_key, active) VALUES ($1, $2, $3, true) RETURNING id`,
    [`${nombre} ${marca}`, `${nombre.toLowerCase()}-${marca}-${n}`, `k-${marca}-${n}`]);
  const id = Number(rows[0].id);
  ids.projects.push(id);
  const enc = encrypt('token-del-campus');
  await query(
    `INSERT INTO project_integrations (project_id, provider, active, encrypted_value, iv, auth_tag, config_public)
     VALUES ($1, 'moodle', true, $2, $3, $4, $5)`,
    [id, enc.encrypted, enc.iv, enc.authTag, JSON.stringify({ url: `https://${marca}-${n}.campus.test`, consultas: true })]);
  const s = encrypt(SECRETO);
  await query(
    `INSERT INTO moodle_plugin_campus (project_id, secreto_cifrado, secreto_iv, secreto_tag, activo) VALUES ($1, $2, $3, $4, true)`,
    [id, s.encrypted, s.iv, s.authTag]);
  return id;
}

async function tutora(projectId, moodleId) {
  const t = await usuario('tutor');
  await query('INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true)', [t, projectId]);
  if (moodleId) {
    await query(`INSERT INTO tutor_campus (tutor_id, project_id, estado, moodle_user_id) VALUES ($1, $2, 'activa', $3)`,
      [t, projectId, moodleId]);
  }
  return t;
}

/** Firma como el plugin (classes/aviso.php): t=<unix>,v1=HMAC-SHA256(secreto, "<t>.<cuerpo>"). */
function firmar(cuerpo) {
  const t = Math.floor(Date.now() / 1000);
  return `t=${t},v1=${crypto.createHmac('sha256', SECRETO).update(`${t}.${cuerpo}`).digest('hex')}`;
}

/** Una notificación como la mandaría el plugin. */
function notificacion({ id = ++notifId, para = 701, curso = 7, cursoNombre = 'Psicología infantil', componente = 'mod_assign', asunto = 'Ana ha enviado la tarea 1', url = 'https://campus.test/mod/assign/view.php?id=3' } = {}) {
  return {
    evento: 'notificacion',
    sitio: 'https://campus.test',
    notificacion: {
      id, componente, tipo: 'assign_notification', asunto, texto: `<p>${asunto}</p>`, url, curso_id: curso,
      fecha: Math.floor(Date.now() / 1000),
    },
    para: { id: para, nombre: 'Laura Tutora', email: 'laura@campus.test' },
    curso: curso ? { id: curso, nombre: cursoNombre } : null,
  };
}

const enviar = (projectId, aviso) => {
  const cuerpo = Buffer.from(JSON.stringify(aviso));
  return recibirAviso(projectId, cuerpo, firmar(cuerpo.toString()));
};

const filas = async (projectId) => (await query(
  'SELECT * FROM moodle_notificaciones WHERE project_id = $1 ORDER BY id', [projectId])).rows;

/** Los avisos de la campana sin leer de esa tutora (lo que pinta el globo). */
const campana = async (userId) => (await list({ userId, role: 'tutor', unreadOnly: true, limit: 1000 }))
  .filter((n) => n.type === TIPO_CAMPANA);

beforeAll(async () => {
  try {
    const { rows: [r] } = await query(`SELECT to_regclass('public.moodle_notificaciones') IS NOT NULL AS hay`);
    if (!r.hay) throw new Error('Falta la migración 386 (moodle_notificaciones).');
  } catch (err) {
    hayBase = false;
    porQueNo = err.message;
  }
});

afterAll(async () => {
  for (const [sql, p] of [
    ['DELETE FROM admin_notifications WHERE type = $1 AND (metadata->>\'project_id\')::int = ANY($2::int[])', [TIPO_CAMPANA, ids.projects]],
    ['DELETE FROM moodle_notificaciones WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM tutor_campus WHERE tutor_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM moodle_plugin_campus WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM project_integrations WHERE project_id = ANY($1::int[])', [ids.projects]],
    ['DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]],
  ]) {
    try { await query(sql, p); } catch { /* sigue limpiando */ }
  }
});

describe('#1057 · lo que manda el plugin', () => {
  it('admite la notificación y rechaza la que no dice de qué módulo es', () => {
    expect(notificacionSchema.safeParse(notificacion()).success).toBe(true);
    const sin = notificacion();
    delete sin.notificacion.componente;
    expect(notificacionSchema.safeParse(sin).success).toBe(false);
    const sinPara = notificacion();
    delete sinPara.para;
    expect(notificacionSchema.safeParse(sinPara).success).toBe(false);
  });

  it('«Abrir en Moodle» solo con un enlace http(s)', () => {
    expect(enlaceSeguro('https://campus.test/mod/forum/discuss.php?d=4')).toBe('https://campus.test/mod/forum/discuss.php?d=4');
    expect(enlaceSeguro('javascript:alert(1)')).toBeNull();
    expect(enlaceSeguro('no es un enlace')).toBeNull();
    expect(enlaceSeguro(null)).toBeNull();
  });

  it('la campana lo cuenta como algo que hacer', () => {
    expect(metaDe(TIPO_CAMPANA)).toMatchObject({ clase: 'accion', etiqueta: 'Avisos del campus' });
  });
});

describe('hay base', () => {
  it('con la migración 386', () => { expect(hayBase, porQueNo || '').toBe(true); });
});

describe('#1057 · llega una notificación de la tutora', () => {
  it('se guarda para la tutora de esa cuenta de Moodle y avisa en la campana', async () => {
    if (!hayBase) return;
    const p = await campus('Guarda');
    const laura = await tutora(p, 701);
    const r = await enviar(p, notificacion({ para: 701 }));
    expect(r.resultado).toBe('notificacion');
    const [f] = await filas(p);
    expect(Number(f.user_id)).toBe(laura);
    expect(f.componente).toBe('mod_assign');
    expect(f.asunto).toBe('Ana ha enviado la tarea 1');
    expect(f.texto).toBe('Ana ha enviado la tarea 1');
    expect(f.curso_nombre).toBe('Psicología infantil');
    const c = await campana(laura);
    expect(c).toHaveLength(1);
    expect(c[0].title).toBe('1 aviso nuevo del campus');
    expect(c[0].message).toContain('Psicología infantil');
    expect(c[0].link_path).toBe('/consultas/avisos');
  });

  it('la misma notificación otra vez no se duplica ni vuelve a avisar', async () => {
    if (!hayBase) return;
    const p = await campus('Repe');
    const laura = await tutora(p, 701);
    const n = notificacion({ para: 701 });
    expect((await enviar(p, n)).resultado).toBe('notificacion');
    // Laura abre la campana: el aviso queda leído.
    const [aviso] = await campana(laura);
    await query('UPDATE admin_notifications SET read_by_user_ids = array_append(read_by_user_ids, $2) WHERE id = $1', [aviso.id, laura]);
    expect(await campana(laura)).toHaveLength(0);
    // El plugin la reintenta: ni otra fila ni la campana vuelve a encenderse.
    expect((await enviar(p, n)).resultado).toBe('repetido');
    expect(await filas(p)).toHaveLength(1);
    expect(await campana(laura)).toHaveLength(0);
  });

  it('un aviso por curso en la campana, con cuántas hay, no uno por notificación', async () => {
    if (!hayBase) return;
    const p = await campus('Agrupa');
    const laura = await tutora(p, 701);
    await enviar(p, notificacion({ para: 701, curso: 7, componente: 'mod_forum', asunto: 'Nuevo mensaje en el foro' }));
    await enviar(p, notificacion({ para: 701, curso: 7, componente: 'mod_quiz', asunto: 'Luis ha enviado el cuestionario' }));
    await enviar(p, notificacion({ para: 701, curso: 7 }));
    await enviar(p, notificacion({ para: 701, curso: 8, cursoNombre: 'Neuropsicología' }));
    expect(await filas(p)).toHaveLength(4);
    const c = await campana(laura);
    expect(c).toHaveLength(2);
    const del7 = c.find((x) => x.metadata.curso_moodle_id === 7);
    expect(del7.title).toBe('3 avisos nuevos del campus');
    expect(del7.metadata.total).toBe(3);
    expect(c.find((x) => x.metadata.curso_moodle_id === 8).title).toBe('1 aviso nuevo del campus');
  });

  it('cada tutora ve solo las suyas y marca leídas solo las suyas; leídas, la campana se va', async () => {
    if (!hayBase) return;
    const p = await campus('Suyas');
    const laura = await tutora(p, 701);
    const carmen = await tutora(p, 702);
    await enviar(p, notificacion({ para: 701 }));
    await enviar(p, notificacion({ para: 701 }));
    await enviar(p, notificacion({ para: 702 }));
    const deLaura = await listar({ userId: laura });
    const deCarmen = await listar({ userId: carmen });
    expect(deLaura.avisos).toHaveLength(2);
    expect(deCarmen.avisos).toHaveLength(1);
    expect(deLaura.avisos.every((a) => a.user_id === laura)).toBe(true);

    // Carmen intenta marcar las de Laura: no toca nada.
    expect(await marcarLeidas(carmen, { ids: deLaura.avisos.map((a) => a.id) })).toBe(0);
    expect((await listar({ userId: laura })).avisos).toHaveLength(2);

    // Laura marca una: la campana baja a 1; marca todas: se retira.
    expect(await marcarLeidas(laura, { ids: [deLaura.avisos[0].id] })).toBe(1);
    expect((await campana(laura))[0].title).toBe('1 aviso nuevo del campus');
    expect(await marcarLeidas(laura, { todas: true })).toBe(1);
    expect(await campana(laura)).toHaveLength(0);
    expect((await listar({ userId: laura })).avisos).toHaveLength(0);
    expect((await listar({ userId: laura, estado: 'todas' })).avisos).toHaveLength(2);
    // La de Carmen sigue sin leer.
    expect(await campana(carmen)).toHaveLength(1);
  });

  it('sin cuenta enlazada se guarda sin asignar; administración la ve y se asigna al enlazar', async () => {
    if (!hayBase) return;
    const p = await campus('SinCuenta');
    const otro = await campus('Otro');
    const r = await enviar(p, notificacion({ para: 799 }));
    expect(r.resultado).toBe('sin_asignar');
    const [f] = await filas(p);
    expect(f.user_id).toBeNull();

    const admin = await listar({ projectIds: [p] });
    expect(admin.sinAsignar).toBe(1);
    expect(admin.avisos).toHaveLength(1);
    expect(admin.avisos[0].tutora).toBeNull();
    // La administración de otro campus no la ve.
    const ajena = await listar({ projectIds: [otro] });
    expect(ajena.avisos).toHaveLength(0);
    expect(ajena.sinAsignar).toBe(0);

    // Se enlaza su cuenta: al abrir su lista ya es suya.
    const nueva = await tutora(p, 799);
    expect(await asignarLasSuyas(nueva)).toBe(1);
    expect((await listar({ userId: nueva })).avisos).toHaveLength(1);
    expect((await listar({ projectIds: [p] })).sinAsignar).toBe(0);
  });

  it('las que esperaban la cuenta pasan a la tutora en cuanto llega otra suya', async () => {
    if (!hayBase) return;
    const p = await campus('Llega');
    await enviar(p, notificacion({ para: 798, curso: 9, cursoNombre: 'Terapia' }));
    const eva = await tutora(p, 798);
    await enviar(p, notificacion({ para: 798, curso: 7 }));
    expect((await filas(p)).every((x) => Number(x.user_id) === eva)).toBe(true);
    // Y su campana cuenta las dos, cada una en su curso.
    expect(await campana(eva)).toHaveLength(2);
  });

  it('una notificación sin la forma del plugin es un 400 (el plugin no la reintenta)', async () => {
    if (!hayBase) return;
    const p = await campus('Mala');
    const mala = notificacion();
    delete mala.para;
    await expect(enviar(p, mala)).rejects.toMatchObject({ statusCode: 400 });
    expect(await filas(p)).toHaveLength(0);
  });
});
