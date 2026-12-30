import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { query } from '../src/shared/config/db.js';
import { MoodleError } from '../src/shared/services/moodle.client.js';
import { hoyEnMadrid } from '../src/shared/utils/diaDeMadrid.js';
import { vuelta, suspenderAhora } from '../src/modules/impagos/impagos.service.js';
import { sumarDias } from '../src/modules/impagos/impagos.reglas.js';
import * as model from '../src/modules/impagos/impagos.model.js';
import * as ctrl from '../src/modules/impagos/impagos.controller.js';

/**
 * CRM#1439 contra la base de verdad (migraciones 374 y 375), con un Moodle de
 * mentira. Crea su campus, sus gestoras, sus alumnos y sus ventas, y lo borra al
 * terminar (el campus se apaga, no se borra: ver ttclid1246).
 *
 *   npx vitest run tests/impagoSuspension1028Sql.test.js
 */

const uno = async (sql, p) => (await query(sql, p)).rows[0];
const marca = `t1028-${Date.now()}`;
const HOY = hoyEnMadrid();
const dia = (n) => sumarDias(HOY, n);
let pid; let gestora; let otraGestora;
const leads = [];

/** Un Moodle de mentira: las cuentas por correo y lo que se le pide. */
function moodleFalso(cuentas = {}, reactivar = {}) {
  const llamadas = [];
  return {
    llamadas,
    conexionDelCampus: async () => ({ url: 'https://campus.prueba.test', token: 'x' }),
    cuentaDelAlumno: async (_c, { correo }) => cuentas[correo] ?? null,
    cuantosCursos: async () => 3,
    suspender: async (_c, id, si) => { llamadas.push([id, si]); return si ? 'suspendida' : (reactivar[id] || 'reactivada'); },
  };
}

function captura() {
  const avisos = []; const correos = [];
  return {
    avisos, correos,
    notificar: async (a) => { avisos.push(a); return { id: avisos.length }; },
    enviar: async (e) => { correos.push(e); return { sent: true }; },
  };
}

/** Un alumno con su venta (de hace 60 días) y sus cuotas: [[numero, díasDesdeHoy, cobrada?]]. */
async function alumno(nombre, cuotas, { responsable = gestora, venta = -60 } = {}) {
  const email = `${nombre.toLowerCase().replace(/\s+/g, '.')}.${marca}@prueba.test`;
  const leadId = (await uno(
    'INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [pid, nombre, email, responsable])).id;
  leads.push(leadId);
  const conv = (await uno(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, vendedora_id, fecha_conversion)
     VALUES ($1, $2, 'Curso inventado', 300, $3, $4::date) RETURNING id`, [leadId, pid, responsable, dia(venta)])).id;
  const ids = [];
  for (const [n, d, cobrada] of cuotas) {
    ids.push((await uno(
      `INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento, fecha_cobro, importe_cobrado)
       VALUES ($1, $2, 100, $3, $4, $5) RETURNING id`, [conv, n, dia(d), cobrada ? dia(d) : null, cobrada ? 100 : null])).id);
  }
  return { leadId, conv, cuotas: ids, email };
}

async function ajustes(campos) {
  await query(
    `INSERT INTO impago_ajustes (project_id, modo, dias_gracia, desde, correo_facturacion, tope_diario)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (project_id) DO UPDATE SET modo = EXCLUDED.modo, dias_gracia = EXCLUDED.dias_gracia,
       desde = EXCLUDED.desde, correo_facturacion = EXCLUDED.correo_facturacion, tope_diario = EXCLUDED.tope_diario`,
    [pid, campos.modo ?? 'suspender', campos.dias ?? 2, campos.desde === undefined ? dia(-30) : campos.desde,
      campos.correo === undefined ? `facturacion.${marca}@prueba.test` : campos.correo, campos.tope ?? 20]);
}

async function llamar(fn, user, { params = {}, body = {}, q = {} } = {}) {
  let status = 200; let out = null; let error = null;
  const res = { status(n) { status = n; return this; }, json(b) { out = b; return this; } };
  await fn({ user, params, body, query: q }, res, (e) => { error = e; });
  return error ? { status: error.statusCode || 500, error } : { status, body: out };
}

beforeAll(async () => {
  pid = (await uno(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`Campus ${marca}`, marca, `${marca}-k`])).id;
  gestora = (await uno(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ('Gestora Inventada', $1, 'x', 'gestor') RETURNING id`,
    [`gestora.${marca}@prueba.test`])).id;
  otraGestora = (await uno(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ('Otra Gestora', $1, 'x', 'gestor') RETURNING id`,
    [`otra.${marca}@prueba.test`])).id;
  for (const u of [gestora, otraGestora]) {
    await query('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [u, pid]);
  }
});

beforeEach(async () => {
  // Cada prueba empieza con el campus sin alumnos.
  await query('DELETE FROM impago_eventos WHERE project_id = $1', [pid]);
  await query('DELETE FROM impago_suspensiones WHERE project_id = $1', [pid]);
  await query('DELETE FROM stripe_payments WHERE project_id = $1', [pid]);
  await query('DELETE FROM conversion_installments WHERE conversion_id IN (SELECT id FROM conversions WHERE project_id = $1)', [pid]);
  await query('DELETE FROM conversions WHERE project_id = $1', [pid]);
  await query('DELETE FROM lead_pagadores WHERE lead_id IN (SELECT id FROM leads WHERE project_id = $1)', [pid]);
  await query('DELETE FROM leads WHERE project_id = $1', [pid]);
  await query('DELETE FROM impago_ajustes WHERE project_id = $1', [pid]);
});

afterAll(async () => {
  await query('DELETE FROM impago_eventos WHERE project_id = $1', [pid]);
  await query('DELETE FROM impago_suspensiones WHERE project_id = $1', [pid]);
  await query('DELETE FROM impago_ajustes WHERE project_id = $1', [pid]);
  await query('DELETE FROM stripe_payments WHERE project_id = $1', [pid]);
  await query('DELETE FROM conversion_installments WHERE conversion_id IN (SELECT id FROM conversions WHERE project_id = $1)', [pid]);
  await query('DELETE FROM conversions WHERE project_id = $1', [pid]);
  await query('DELETE FROM leads WHERE project_id = $1', [pid]);
  await query('DELETE FROM user_projects WHERE project_id = $1', [pid]);
  await query('DELETE FROM users WHERE id = ANY($1::int[])', [[gestora, otraGestora]]);
  await query('UPDATE projects SET active = false WHERE id = $1', [pid]);
});

describe('impago: aviso, suspensión y reactivación, contra la base (#1028, gemela de CRM#1439)', () => {
  it('apagado de serie: sin fila de ajustes, la vuelta no toca nada', async () => {
    await alumno('Alumna Apagada', [[1, -5]]);
    const m = moodleFalso(); const c = captura();
    const r = await vuelta({ projectIds: [pid], moodleImpl: m, ...c });
    expect(r.campus).toBe(0);
    expect(m.llamadas).toEqual([]);
    expect(c.avisos).toEqual([]);
  });

  it('el día que vence: aviso a la comercial una sola vez, con lo que ya debía', async () => {
    await ajustes({});
    const a = await alumno('Alumna Hoy', [[1, -40, true], [2, 0]]);
    const c = captura();
    await vuelta({ projectIds: [pid], moodleImpl: moodleFalso(), ...c });
    const vence = c.avisos.filter((x) => x.type === 'cuota_vence_hoy');
    expect(vence).toHaveLength(1);
    expect(vence[0].targetUserIds).toEqual([gestora]);
    expect(vence[0].message).toContain('cuota 2 de 2');
    expect(vence[0].link_path).toBe(`/leads/${a.leadId}`);
    expect(c.correos.some((e) => e.to[0].email === `gestora.${marca}@prueba.test`)).toBe(true);
    const otra = captura();
    await vuelta({ projectIds: [pid], moodleImpl: moodleFalso(), ...otra });
    expect(otra.avisos.filter((x) => x.type === 'cuota_vence_hoy')).toHaveLength(0);
  });

  it('a los 2 días: suspende la cuenta, guarda la suspensión, avisa y escribe al alumno con el correo de facturación', async () => {
    await ajustes({});
    const a = await alumno('Alumna Suspendida', [[1, -2]]);
    const m = moodleFalso({ [a.email]: { id: 501, suspendido: false } }); const c = captura();
    const r = await vuelta({ projectIds: [pid], moodleImpl: m, ...c });
    expect(r.suspendidas).toBe(1);
    expect(m.llamadas).toEqual([[501, true]]);
    const s = await uno('SELECT estado, moodle_user_id, cursos, installment_id FROM impago_suspensiones WHERE lead_id = $1', [a.leadId]);
    expect(s).toMatchObject({ estado: 'activa', moodle_user_id: 501, cursos: 3, installment_id: a.cuotas[0] });
    const aviso = c.avisos.find((x) => x.type === 'alumno_suspendido_impago');
    expect(aviso.message).toContain('se queda sin acceso a todos');
    const alAlumno = c.correos.find((e) => e.to[0].email === a.email);
    expect(alAlumno.replyTo.email).toBe(`facturacion.${marca}@prueba.test`);
    expect(alAlumno.htmlContent).toContain('no hemos podido realizar correctamente el cobro');
    // La siguiente vuelta no la repite.
    const m2 = moodleFalso({ [a.email]: { id: 501, suspendido: true } });
    await vuelta({ projectIds: [pid], moodleImpl: m2, ...captura() });
    expect(m2.llamadas).toEqual([]);
  });

  it('al pagar: se reactiva sola y se avisa', async () => {
    await ajustes({});
    const a = await alumno('Alumna Paga', [[1, -3]]);
    await vuelta({ projectIds: [pid], moodleImpl: moodleFalso({ [a.email]: { id: 502, suspendido: false } }), ...captura() });
    await query('UPDATE conversion_installments SET fecha_cobro = $2, importe_cobrado = 100 WHERE id = $1', [a.cuotas[0], HOY]);
    const m = moodleFalso(); const c = captura();
    const r = await vuelta({ projectIds: [pid], moodleImpl: m, ...c });
    expect(r.reactivadas).toBe(1);
    expect(m.llamadas).toEqual([[502, false]]);
    expect((await uno('SELECT estado FROM impago_suspensiones WHERE lead_id = $1', [a.leadId])).estado).toBe('reactivada');
    expect(c.avisos.some((x) => x.type === 'alumno_reactivado')).toBe(true);
    expect(c.correos.find((e) => e.to[0].email === a.email).subject).toContain('vuelve a estar activo');
  });

  it('si una persona tocó la suspensión en Moodle, no la reactiva: solo avisa', async () => {
    await ajustes({});
    const a = await alumno('Alumno A Mano', [[1, -3]]);
    await vuelta({ projectIds: [pid], moodleImpl: moodleFalso({ [a.email]: { id: 503, suspendido: false } }), ...captura() });
    await query('UPDATE conversion_installments SET fecha_cobro = $2, importe_cobrado = 100 WHERE id = $1', [a.cuotas[0], HOY]);
    const c = captura();
    await vuelta({ projectIds: [pid], moodleImpl: moodleFalso({}, { 503: 'motivo_distinto' }), ...c });
    expect((await uno('SELECT estado FROM impago_suspensiones WHERE lead_id = $1', [a.leadId])).estado).toBe('a_mano');
    expect(c.avisos.some((x) => x.type === 'impago_reactivar_a_mano')).toBe(true);
    expect(c.correos.some((e) => e.to[0].email === a.email)).toBe(false);
  });

  it('avisa en lugar de suspender: cobro sin asociar de un otro pagador, fecha anterior a la venta, sin cuenta, ya suspendida', async () => {
    await ajustes({});
    const cobro = await alumno('Alumno Cobro', [[1, -3]]);
    const pagador = `familia.${marca}@prueba.test`;
    await query('INSERT INTO lead_pagadores (lead_id, email) VALUES ($1, $2)', [cobro.leadId, pagador]);
    await query(
      `INSERT INTO stripe_payments (project_id, stripe_id, type, status, amount, currency, customer_email, stripe_created_at)
       VALUES ($1, $2, 'charge', 'succeeded', 100, 'EUR', $3, NOW() - INTERVAL '1 day')`, [pid, `${marca}-ch1`, pagador]);
    const antes = await alumno('Alumno Antes', [[1, -3]], { venta: -1 });
    const sinCuenta = await alumno('Alumno Sin Cuenta', [[1, -3]]);
    const yaSusp = await alumno('Alumno Ya Suspendido', [[1, -3]]);
    const m = moodleFalso({ [antes.email]: { id: 1 }, [yaSusp.email]: { id: 504, suspendido: true } }); const c = captura();
    const r = await vuelta({ projectIds: [pid], moodleImpl: m, ...c });
    expect(r.suspendidas).toBe(0);
    expect(r.sinSuspender).toBe(4);
    expect(m.llamadas).toEqual([]);
    const motivo = async (x) => (await uno('SELECT impago_omitida_motivo AS m FROM conversion_installments WHERE id = $1', [x.cuotas[0]])).m;
    expect(await motivo(cobro)).toMatch(/cobro de Stripe sin asociar/);
    expect(await motivo(antes)).toMatch(/anterior a la venta/);
    expect(await motivo(sinCuenta)).toMatch(/no tiene cuenta/);
    // La ya suspendida se apunta (sin tocar Moodle) para avisar cuando pague.
    const apuntada = await uno("SELECT nota, moodle_user_id FROM impago_suspensiones WHERE lead_id = $1 AND estado = 'activa'", [yaSusp.leadId]);
    expect(apuntada.nota).toMatch(/Ya estaba suspendida/);
    expect(Number(apuntada.moodle_user_id)).toBe(504);
    // Una vez por cuota.
    const otra = captura();
    await vuelta({ projectIds: [pid], moodleImpl: m, ...otra });
    expect(otra.avisos.filter((x) => x.type === 'impago_sin_suspender')).toHaveLength(0);
  });

  it('cada aviso va también a administración, y dice quién lo lleva', async () => {
    await ajustes({});
    const a = await alumno('Alumna Admin', [[1, -3]]); const c = captura();
    await vuelta({ projectIds: [pid], moodleImpl: moodleFalso({ [a.email]: { id: 601 } }), ...c });
    const admin = c.correos.filter((e) => e.to[0].email === `facturacion.${marca}@prueba.test` && /Alumna Admin/.test(e.subject));
    expect(admin).toHaveLength(1);
    expect(admin[0].tags).toContain('administracion');
    expect(admin[0].textContent).toMatch(/Lo lleva/);
  });

  it('una ya suspendida que paga: si el motivo no es el del CRM, avisa para reactivarla a mano', async () => {
    await ajustes({});
    const a = await alumno('Alumno De Make', [[1, -3]]);
    const m = moodleFalso({ [a.email]: { id: 602, suspendido: true } }, { 602: 'motivo_distinto' });
    await vuelta({ projectIds: [pid], moodleImpl: m, ...captura() });
    await query('UPDATE conversion_installments SET fecha_cobro = CURRENT_DATE, importe_cobrado = 100 WHERE id = $1', [a.cuotas[0]]);
    const c = captura();
    await vuelta({ projectIds: [pid], moodleImpl: m, ...c });
    expect(c.avisos.filter((x) => x.type === 'impago_reactivar_a_mano')).toHaveLength(1);
  });

  it('«Suspender ahora»: también lo vencido antes de encender el campus, y la vuelta no lo reactiva', async () => {
    await ajustes({ desde: dia(-1) });
    const a = await alumno('Alumna Antigua', [[1, -40], [2, -10]]);
    const m = moodleFalso({ [a.email]: { id: 603 } }); const c = captura();
    const cuota = await model.cuotaConFicha(a.cuotas[1]);
    expect((await suspenderAhora(cuota, null, { moodleImpl: m, ...c })).estado).toBe('suspendida');
    expect(m.llamadas).toEqual([[603, true]]);
    await vuelta({ projectIds: [pid], moodleImpl: m, ...captura() });
    expect(m.llamadas).toEqual([[603, true]]);
    expect((await suspenderAhora(cuota, null, { moodleImpl: m, ...captura() })).estado).toBe('no');
    // Al pagar todo lo vencido, se reactiva.
    await query('UPDATE conversion_installments SET fecha_cobro = CURRENT_DATE, importe_cobrado = 100 WHERE conversion_id = $1', [a.conv]);
    await vuelta({ projectIds: [pid], moodleImpl: m, ...captura() });
    expect(m.llamadas).toEqual([[603, true], [603, false]]);
  });

  it('«Suspender ahora» en un campus sin ajustes de impagos: también se reactiva al pagar', async () => {
    await query('DELETE FROM impago_ajustes WHERE project_id = $1', [pid]);
    const a = await alumno('Alumna Sin Ajustes', [[1, -5]]);
    const m = moodleFalso({ [a.email]: { id: 604 } });
    expect((await suspenderAhora(await model.cuotaConFicha(a.cuotas[0]), null, { moodleImpl: m, ...captura() })).estado).toBe('suspendida');
    await query('UPDATE conversion_installments SET fecha_cobro = CURRENT_DATE, importe_cobrado = 100 WHERE id = $1', [a.cuotas[0]]);
    await vuelta({ projectIds: [pid], moodleImpl: m, ...captura() });
    expect(m.llamadas).toEqual([[604, true], [604, false]]);
  });

  it('«Suspender ahora» no suspende en los días de margen ni en un campus sin Moodle', async () => {
    await ajustes({});
    const pronto = await alumno('Alumna Margen', [[1, -1]]);
    expect((await suspenderAhora(await model.cuotaConFicha(pronto.cuotas[0]), null, { moodleImpl: moodleFalso(), ...captura() })).motivo).toMatch(/margen/);
    const a = await alumno('Alumno Sin Moodle', [[1, -5]]);
    const m = { ...moodleFalso(), conexionDelCampus: async () => null }; const c = captura();
    const r = await suspenderAhora(await model.cuotaConFicha(a.cuotas[0]), null, { moodleImpl: m, ...c });
    expect(r).toMatchObject({ estado: 'no' });
    expect(r.motivo).toMatch(/quitarle el acceso a mano/);
    expect(c.correos.some((e) => e.tags.includes('administracion'))).toBe(true);
  });

  it('lo que vencía antes de encender la suspensión no se suspende', async () => {
    await ajustes({ desde: dia(-1) });
    const a = await alumno('Alumno Viejo', [[1, -10]]);
    const m = moodleFalso({ [a.email]: { id: 505, suspendido: false } });
    const r = await vuelta({ projectIds: [pid], moodleImpl: m, ...captura() });
    expect(r.suspendidas).toBe(0);
    expect(m.llamadas).toEqual([]);
  });

  it('modo «avisos»: dice qué suspendería, sin tocar Moodle', async () => {
    await ajustes({ modo: 'avisos', desde: null });
    const a = await alumno('Alumno Prueba', [[1, -2]]);
    const m = moodleFalso({ [a.email]: { id: 506, suspendido: false } }); const c = captura();
    await vuelta({ projectIds: [pid], moodleImpl: m, ...c });
    expect(m.llamadas).toEqual([]);
    expect(c.avisos.find((x) => x.type === 'impago_sin_suspender').title).toContain('Se suspendería');
    expect((await uno('SELECT tipo FROM impago_eventos WHERE lead_id = $1', [a.leadId])).tipo).toBe('se_suspenderia');
  });

  it('el tope diario: pasado el tope, lo mira una persona', async () => {
    await ajustes({ tope: 1 });
    const a = await alumno('Alumno Uno', [[1, -2]]);
    const b = await alumno('Alumno Dos', [[1, -2]]);
    const m = moodleFalso({ [a.email]: { id: 507 }, [b.email]: { id: 508 } });
    const r = await vuelta({ projectIds: [pid], moodleImpl: m, ...captura() });
    expect(r.suspendidas).toBe(1);
    expect(r.sinSuspender).toBe(1);
  });

  it('el acuerdo aplaza la suspensión; solo con fecha futura y en una venta suya', async () => {
    await ajustes({});
    const a = await alumno('Alumna Acuerdo', [[1, -3]]);
    const yo = { userId: gestora, role: 'gestor' };
    expect((await llamar(ctrl.acordar, yo, { params: { id: a.cuotas[0] }, body: { fecha: HOY } })).status).toBe(400);
    expect((await llamar(ctrl.acordar, { userId: otraGestora, role: 'gestor' }, { params: { id: a.cuotas[0] }, body: { fecha: dia(5) } })).status).toBe(403);
    const ok = await llamar(ctrl.acordar, yo, { params: { id: a.cuotas[0] }, body: { fecha: dia(5), nota: 'Paga el viernes' } });
    expect(ok.status).toBe(200);
    expect(ok.body.data.cuotas[0]).toMatchObject({ acuerdo_fecha: dia(5), acuerdo_nota: 'Paga el viernes', acuerdo_por: 'Gestora Inventada' });
    const m = moodleFalso({ [a.email]: { id: 509 } });
    await vuelta({ projectIds: [pid], moodleImpl: m, ...captura() });
    expect(m.llamadas).toEqual([]);
    expect((await uno('SELECT tipo FROM impago_eventos WHERE lead_id = $1 ORDER BY id LIMIT 1', [a.leadId])).tipo).toBe('acuerdo');
  });

  it('los ajustes: «desde» al pasar a suspender, se mantiene, y se borra al apagar; correo inválido, 400', async () => {
    const yo = { userId: gestora, role: 'superadmin' };
    const guardar = (body) => llamar(ctrl.guardarAjustes, yo, { params: { projectId: pid }, body });
    const r0 = await guardar({ modo: 'suspender', diasGracia: 3, correoFacturacion: '' });
    if (r0.error) throw r0.error;
    expect(r0.body.data).toMatchObject({ modo: 'suspender', dias_gracia: 3, desde: HOY });
    await query('UPDATE impago_ajustes SET desde = $2 WHERE project_id = $1', [pid, dia(-10)]);
    expect((await guardar({ modo: 'suspender', diasGracia: 2 })).body.data.desde).toBe(dia(-10));
    expect((await guardar({ modo: 'apagado', diasGracia: 2 })).body.data.desde).toBeNull();
    expect((await guardar({ modo: 'avisos', diasGracia: 2, correoFacturacion: 'no-es-correo' })).status).toBe(400);
  });

  it('la vista: vence hoy, se suspende mañana y suspendidos; una gestora solo ve lo suyo', async () => {
    await ajustes({});
    await alumno('Alumna Vence', [[1, 0]]);
    await alumno('Alumna Manana', [[1, -1]]);
    await alumno('Alumno Ajeno', [[1, 0]], { responsable: otraGestora });
    const r = await model.resumen([pid], HOY, [gestora]);
    expect(r.vencenHoy.map((x) => x.alumno)).toEqual(['Alumna Vence']);
    expect(r.mananaSuspende.map((x) => x.alumno)).toEqual(['Alumna Manana']);
    expect((await model.resumen([pid], HOY, null)).vencenHoy).toHaveLength(2);
  });

  it('lo que se arregla solo se vuelve a mirar al día siguiente, sin repetir el aviso (revisión)', async () => {
    await ajustes({});
    const a = await alumno('Alumno Sin Plugin', [[1, -5]]);
    const sinPlugin = { ...moodleFalso({ [a.email]: { id: 71, suspendido: false } }),
      suspender: async () => { throw new MoodleError('no existe', 'SIN_FUNCION'); } };
    const c = captura();
    await vuelta({ projectIds: [pid], moodleImpl: sinPlugin, ...c });
    await vuelta({ projectIds: [pid], moodleImpl: sinPlugin, ...c });
    // Una vez, aunque la vuelta sea cada hora.
    expect(c.avisos.filter((x) => x.type === 'impago_sin_suspender')).toHaveLength(1);
    const fila = await uno('SELECT impago_omitida_reintentar AS r, impago_omitida_motivo AS m FROM conversion_installments WHERE id = $1', [a.cuotas[0]]);
    expect(fila.r).toBe(true);
    expect(fila.m).toMatch(/1\.18\.1/);
    // Al día siguiente, con el plugin ya instalado, se suspende sin pulsar nada.
    const m = moodleFalso({ [a.email]: { id: 71, suspendido: false } });
    await vuelta({ projectIds: [pid], moodleImpl: m, hoy: dia(1), ...c });
    expect(m.llamadas).toEqual([[71, true]]);
    expect((await model.suspensionesActivas(pid)).map((x) => x.lead_id)).toEqual([a.leadId]);
  });

  it('lo que decide una persona (ya suspendida a mano) no se reintenta', async () => {
    await ajustes({});
    const a = await alumno('Alumna Ya Suspendida', [[1, -5]]);
    const c = captura();
    const m = moodleFalso({ [a.email]: { id: 72, suspendido: true } });
    await vuelta({ projectIds: [pid], moodleImpl: m, ...c });
    await vuelta({ projectIds: [pid], moodleImpl: m, hoy: dia(1), ...c });
    expect(m.llamadas).toEqual([]);
    expect(c.avisos.filter((x) => x.type === 'impago_sin_suspender')).toHaveLength(1);
    expect((await uno('SELECT impago_omitida_reintentar AS r FROM conversion_installments WHERE id = $1', [a.cuotas[0]])).r).toBe(false);
  });

  it('con el campus apagado después, el suspendido se reactiva al pagar, y la deuda de antes de «desde» no cuenta (revisión)', async () => {
    await ajustes({ desde: dia(-10) });
    // Una cuota vieja sin pagar de antes de encender y la que le suspende.
    const a = await alumno('Alumno Apagado Luego', [[1, -40], [2, -5]]);
    const m = moodleFalso({ [a.email]: { id: 73, suspendido: false } });
    await vuelta({ projectIds: [pid], moodleImpl: m, ...captura() });
    expect(m.llamadas).toEqual([[73, true]]);
    // Se apaga el campus (su «desde» se borra) y paga la cuota 2.
    await ajustes({ modo: 'apagado', desde: null });
    await query('UPDATE conversion_installments SET fecha_cobro = $2::date, importe_cobrado = 100 WHERE id = $1', [a.cuotas[1], HOY]);
    const c = captura();
    const r = await vuelta({ projectIds: [pid], moodleImpl: m, ...c });
    expect(r.reactivadas).toBe(1);
    expect(m.llamadas).toEqual([[73, true], [73, false]]);
    // Apagado: ni avisos del día ni suspensiones nuevas.
    expect(c.avisos.map((x) => x.type)).toEqual(['alumno_reactivado']);
  });
});
