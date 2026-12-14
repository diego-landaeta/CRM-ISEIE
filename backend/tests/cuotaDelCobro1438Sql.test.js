import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { query } from '../src/shared/config/db.js';
import * as pagosModel from '../src/modules/stripe-payments/stripe-payments.model.js';
import { margenDeCuota } from '../src/modules/conversions/saldar-cuotas.js';
import { marcarIncidencia, ponerAlDiaDevoluciones } from '../src/modules/conversions/incidencias-cuota.js';
import { avisarCargosSinAsociar, sugeridosDeLaFicha } from '../src/modules/stripe-payments/aviso-comercial.js';
import { conciliar } from '../src/modules/stripe-payments/conciliacion.model.js';
import { addPayment } from '../src/modules/conversions/conversion.model.js';
import * as ctrl from '../src/modules/stripe-payments/cuota-del-cobro.controller.js';

/**
 * CRM#1438 contra la base de verdad (migración 374). Crea su campus, su
 * gestora, sus fichas, su venta con tres cuotas y sus cargos, y lo borra al
 * terminar. La tolerancia de Cobros se deja como estaba.
 *
 *   npx vitest run tests/cuotaDelCobro1438Sql.test.js
 */

const uno = async (sql, p) => (await query(sql, p)).rows[0];
const marca = `t1438-${Date.now()}`;
const hoy = new Date();
const dia = (n) => new Date(hoy.getTime() + n * 86400000).toISOString().slice(0, 10);
let pid; let gestora; let otraGestora; let alumna; let otra; let venta; let cuotas; let ajusteAntes;

/** Llama a un controlador como lo haría Express; devuelve { status, body } o el error. */
async function llamar(fn, user, { params = {}, body = {} } = {}) {
  let status = 200; let out = null; let error = null;
  const res = { status(n) { status = n; return this; }, json(b) { out = b; return this; } };
  await fn({ user, params, body }, res, (e) => { error = e; });
  return error ? { status: error.statusCode || 500, error } : { status, body: out };
}

async function cargo(stripeId, { amount = 100, email = null, nombre = null, horas = 3, cp = null, refunded = null } = {}) {
  return (await uno(
    `INSERT INTO stripe_payments (project_id, stripe_id, type, status, amount, currency, customer_email, customer_name,
                                  stripe_created_at, conversion_payment_id, refunded, refunded_amount)
     VALUES ($1, $2, 'charge', 'succeeded', $3, 'EUR', $4, $5, NOW() - make_interval(hours => $6), $7, $8, $9) RETURNING id`,
    [pid, `${marca}-${stripeId}`, amount, email, nombre, horas, cp, refunded != null, refunded])).id;
}

beforeAll(async () => {
  pid = (await uno(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
    [`Campus ${marca}`, marca, `${marca}-k`])).id;
  gestora = (await uno(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ('Gestora Inventada', $1, 'x', 'gestor') RETURNING id`,
    [`gestora.${marca}@prueba.test`])).id;
  otraGestora = (await uno(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ('Otra Gestora', $1, 'x', 'gestor') RETURNING id`,
    [`otra.gestora.${marca}@prueba.test`])).id;
  for (const u of [gestora, otraGestora]) {
    await query('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [u, pid]);
  }
  alumna = (await uno(
    `INSERT INTO leads (project_id, nombre, email, responsable_id) VALUES ($1, 'Alumna Inventada', $2, $3) RETURNING id`,
    [pid, `alumna.${marca}@prueba.test`, gestora])).id;
  otra = (await uno(
    `INSERT INTO leads (project_id, nombre, email) VALUES ($1, 'Otra Inventada', $2) RETURNING id`,
    [pid, `otra.${marca}@prueba.test`])).id;
  venta = (await uno(
    `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, vendedora_id)
     VALUES ($1, $2, 'Curso inventado', 300, $3) RETURNING id`, [alumna, pid, gestora])).id;
  cuotas = [];
  for (const [n, v] of [[1, -20], [2, 5], [3, 35]]) {
    cuotas.push((await uno(
      `INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento)
       VALUES ($1, $2, 100, $3) RETURNING id`, [venta, n, dia(v)])).id);
  }
  ajusteAntes = (await query('SELECT margen_cuota FROM cobros_ajustes WHERE id = 1')).rows[0] || null;
});

afterAll(async () => {
  await query('DELETE FROM admin_notifications WHERE metadata->>\'conversion_id\' = $1', [String(venta)]);
  await query('DELETE FROM stripe_payments WHERE project_id = $1', [pid]);
  await query('DELETE FROM invoices WHERE conversion_id = ANY(SELECT id FROM conversions WHERE project_id = $1)', [pid]).catch(() => {});
  await query('DELETE FROM conversion_installments WHERE conversion_id = $1', [venta]);
  await query('DELETE FROM conversion_payments WHERE conversion_id = $1', [venta]);
  await query('DELETE FROM conversions WHERE project_id = $1', [pid]);
  await query('DELETE FROM lead_pagadores WHERE lead_id = ANY($1::int[])', [[alumna, otra]]);
  await query('DELETE FROM leads WHERE project_id = $1', [pid]);
  await query('DELETE FROM user_projects WHERE project_id = $1', [pid]);
  await query('DELETE FROM users WHERE id = ANY($1::int[])', [[gestora, otraGestora]]);
  // El campus NO se borra, se apaga: otras pruebas toman «el primer campus activo» en
  // paralelo (ttclid1246) y borrárselo a media prueba les rompe el alta (FK de project_id).
  await query('UPDATE projects SET active = false WHERE id = $1', [pid]);
  if (ajusteAntes) await query('UPDATE cobros_ajustes SET margen_cuota = $1 WHERE id = 1', [ajusteAntes.margen_cuota]);
  else await query('DELETE FROM cobros_ajustes WHERE id = 1');
});

describe('cada cobro a su cuota, contra la base (CRM#1438)', () => {
  it('la tolerancia: un euro sin ajuste, y la que se guarde en Cobros', async () => {
    await query('DELETE FROM cobros_ajustes WHERE id = 1');
    expect(await margenDeCuota(query)).toBe(1);
    await query('INSERT INTO cobros_ajustes (id, margen_cuota) VALUES (1, 3.5)');
    expect(await margenDeCuota(query)).toBe(3.5);
  });

  it('otro pagador: lleva a su ficha; si paga por dos fichas, no se adivina', async () => {
    const familiar = `familiar.${marca}@prueba.test`;
    await query('INSERT INTO lead_pagadores (lead_id, email, nota) VALUES ($1, $2, $3)', [alumna, familiar, 'su madre']);
    expect((await pagosModel.findLeadByPagador(pid, familiar.toUpperCase()))?.id).toBe(alumna);
    expect((await pagosModel.ventasPorCorreo(pid, familiar, { pagador: true })).map((v) => v.id)).toEqual([venta]);
    expect(await pagosModel.ventasPorCorreo(pid, familiar)).toEqual([]);
    await query('INSERT INTO lead_pagadores (lead_id, email) VALUES ($1, $2)', [otra, familiar]);
    expect(await pagosModel.findLeadByPagador(pid, familiar)).toBeNull();
    await query('DELETE FROM lead_pagadores WHERE lead_id = $1', [otra]);
    // El mismo correo dos veces en la misma ficha, no (ni con otras mayúsculas).
    await expect(query('INSERT INTO lead_pagadores (lead_id, email) VALUES ($1, $2)', [alumna, familiar.toUpperCase()]))
      .rejects.toThrow();
  });

  it('reembolso y disputa quedan en la cuota que saldó el cobro', async () => {
    const cp = (await uno('INSERT INTO conversion_payments (conversion_id, importe, fecha) VALUES ($1, 100, $2) RETURNING id',
      [venta, dia(-20)])).id;
    await query('UPDATE conversion_installments SET fecha_cobro = $1, importe_cobrado = 100, payment_id = $2 WHERE id = $3',
      [dia(-20), cp, cuotas[0]]);
    await marcarIncidencia(cp, 'en_disputa', 'El alumno ha disputado este cobro con su banco');
    expect((await uno('SELECT incidencia FROM conversion_installments WHERE id = $1', [cuotas[0]])).incidencia).toBe('en_disputa');
    await marcarIncidencia(cp, null);
    expect((await uno('SELECT incidencia FROM conversion_installments WHERE id = $1', [cuotas[0]])).incidencia).toBeNull();

    await cargo('devuelto', { cp, refunded: 40, horas: 500 });
    expect(await ponerAlDiaDevoluciones([pid])).toBe(1);
    const c = await uno('SELECT incidencia, incidencia_nota, fecha_cobro FROM conversion_installments WHERE id = $1', [cuotas[0]]);
    expect(c.incidencia).toBe('devuelta_parcial');
    expect(c.incidencia_nota).toBe('Devueltos por Stripe 40,00 € de 100,00 €');
    expect(c.fecha_cobro).not.toBeNull(); // la cuota no se reabre
    expect(await ponerAlDiaDevoluciones([pid])).toBe(0); // ya lo dice: no se repite
  });

  it('aviso a la comercial: la venta con la cuota pendiente del mismo importe, una sola vez', async () => {
    const sinNada = await cargo('sin-correo', { amount: 102, nombre: 'Titular Desconocido' });
    const lejos = await cargo('muy-viejo', { amount: 100, nombre: 'Titular Desconocido', horas: 24 * 40 });
    const avisos = [];
    const n = await avisarCargosSinAsociar([pid], { notificar: async (a) => { avisos.push(a); } });
    expect(n).toBe(1);
    expect(avisos[0].targetUserIds).toEqual([gestora]);
    expect(avisos[0].type).toBe('pago_sin_asociar');
    expect(avisos[0].link_path).toBe(`/leads/${alumna}`);
    expect(avisos[0].title).toContain('102,00');
    const fila = await uno('SELECT aviso_comercial_at, aviso_comercial_conversion_id FROM stripe_payments WHERE id = $1', [sinNada]);
    expect(fila.aviso_comercial_conversion_id).toBe(venta);
    expect((await uno('SELECT aviso_comercial_at FROM stripe_payments WHERE id = $1', [lejos])).aviso_comercial_at).toBeNull();
    // Una vez por cargo.
    expect(await avisarCargosSinAsociar([pid], { notificar: async (a) => { avisos.push(a); } })).toBe(0);
    expect((await sugeridosDeLaFicha(alumna)).map((s) => s.id)).toEqual([sinNada]);
  });

  it('dos ventas con la misma cuota: no se adivina', async () => {
    const venta2 = (await uno(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total) VALUES ($1, $2, 'Otro curso', 80) RETURNING id`,
      [otra, pid])).id;
    await query(`INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento)
                 VALUES ($1, 1, 80, $2)`, [venta2, dia(1)]);
    await query(`INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento)
                 VALUES ($1, 4, 80, $2)`, [venta, dia(1)]);
    const dudoso = await cargo('dudoso', { amount: 80, nombre: 'Nadie Conocido' });
    expect(await avisarCargosSinAsociar([pid], { notificar: async () => {} })).toBe(0);
    expect((await uno('SELECT aviso_comercial_at FROM stripe_payments WHERE id = $1', [dudoso])).aviso_comercial_at).toBeNull();
    // En Conciliación salen las dos, como «por una cuota pendiente».
    const fila = (await conciliar([pid], null)).find((c) => c.id === dudoso);
    expect(fila.ventas.map((v) => v.id).sort()).toEqual([venta, venta2].sort());
    expect(fila.ventas.every((v) => v.por === 'cuota')).toBe(true);
  });

  it('en Conciliación, un cargo de otro pagador casa «por otro pagador de la ficha»', async () => {
    const familiar = `familiar.${marca}@prueba.test`;
    const delFamiliar = await cargo('familiar', { amount: 55, email: familiar });
    const fila = (await conciliar([pid], null)).find((c) => c.id === delFamiliar);
    expect(fila.ventas[0]).toMatchObject({ id: venta, por: 'pagador' });
    expect(fila.ficha?.id).toBe(alumna);
  });

  it('la ficha: la gestora apunta y quita pagadores; otra gestora no entra', async () => {
    const yo = { userId: gestora, role: 'gestor' };
    const ajena = { userId: otraGestora, role: 'gestor' };
    const r = await llamar(ctrl.anadirPagador, yo, { params: { id: alumna }, body: { email: ' Empresa.' + marca + '@Prueba.test ', nota: 'la empresa' } });
    expect(r.status).toBe(201);
    const p = r.body.data.pagadores.find((x) => x.email === `empresa.${marca}@prueba.test`);
    expect(p).toMatchObject({ nota: 'la empresa' });
    expect((await llamar(ctrl.anadirPagador, yo, { params: { id: alumna }, body: { email: `empresa.${marca}@prueba.test` } })).status).toBe(409);
    expect((await llamar(ctrl.anadirPagador, yo, { params: { id: alumna }, body: { email: `alumna.${marca}@prueba.test` } })).error.code).toBe('ES_EL_DE_LA_FICHA');
    expect((await llamar(ctrl.anadirPagador, yo, { params: { id: alumna }, body: { email: 'no-es-un-correo' } })).status).toBe(400);
    expect((await llamar(ctrl.verPagadores, ajena, { params: { id: alumna } })).status).toBe(403);
    expect((await llamar(ctrl.quitarPagador, ajena, { params: { id: alumna, pagadorId: p.id } })).status).toBe(403);
    expect((await llamar(ctrl.quitarPagador, yo, { params: { id: alumna, pagadorId: p.id } })).status).toBe(200);
  });

  it('«no es suyo»: sale de la ficha y no se vuelve a avisar; otra gestora no puede', async () => {
    const yo = { userId: gestora, role: 'gestor' };
    const [s] = await sugeridosDeLaFicha(alumna);
    expect((await llamar(ctrl.noEsSuyo, { userId: otraGestora, role: 'gestor' }, { params: { id: s.id } })).status).toBe(403);
    const r = await llamar(ctrl.noEsSuyo, yo, { params: { id: s.id } });
    expect(r.status).toBe(200);
    expect(r.body.data.sugeridos).toEqual([]);
    // Se vuelve a pasar el aviso: el de este cargo no sale otra vez (el del familiar, sí).
    const avisos = [];
    await avisarCargosSinAsociar([pid], { notificar: async (a) => { avisos.push(a); } });
    expect(avisos.map((a) => a.metadata.stripe_payment_id)).not.toContain(s.id);
    expect(avisos.some((a) => a.title.includes('55,00'))).toBe(true);
    expect((await llamar(ctrl.apuntarSugerido, yo, { params: { id: s.id } })).status).toBe(404);
  });

  it('la cuota que dice Stripe se salda aunque haya otra antes (CRM#309), con la diferencia anotada; sin cuota, la más antigua', async () => {
    // Pendientes: la 2 (vence en 5 días), la 3 y la 4 de 80.
    const r = await addPayment(venta, { importe: 98.5, fecha: dia(0), metodo: 'tarjeta' },
      { allowOverpay: true, allowDuplicate: true, cuotaId: cuotas[2] });
    expect(r.error).toBeFalsy();
    const c3 = await uno('SELECT payment_id, notas FROM conversion_installments WHERE id = $1', [cuotas[2]]);
    expect(c3.payment_id).toBe(r.payment.id);
    expect(c3.notas).toContain('Cobrada con -1,50 € de diferencia');
    expect((await uno('SELECT payment_id FROM conversion_installments WHERE id = $1', [cuotas[1]])).payment_id).toBeNull();
    // Un cobro sin cuota dicha va a la pendiente más antigua: la 2.
    const r2 = await addPayment(venta, { importe: 100, fecha: dia(0), metodo: 'tarjeta' },
      { allowOverpay: true, allowDuplicate: true });
    expect((await uno('SELECT payment_id FROM conversion_installments WHERE id = $1', [cuotas[1]])).payment_id).toBe(r2.payment.id);
  });

  it('apuntarlo con un clic: el cargo queda en su venta y salda la cuota pendiente', async () => {
    const yo = { userId: gestora, role: 'gestor' };
    const delNombre = await cargo('por-nombre', { amount: 80, nombre: 'ALUMNA inventada' });
    await avisarCargosSinAsociar([pid], { notificar: async () => {} });
    expect((await sugeridosDeLaFicha(alumna)).map((x) => x.id)).toContain(delNombre);
    const r = await llamar(ctrl.apuntarSugerido, yo, { params: { id: delNombre } });
    expect(r.status).toBe(200);
    const sp = await uno('SELECT conversion_id, conversion_payment_id FROM stripe_payments WHERE id = $1', [delNombre]);
    expect(sp.conversion_id).toBe(venta);
    expect(sp.conversion_payment_id).toBeTruthy();
    const c4 = await uno('SELECT payment_id FROM conversion_installments WHERE conversion_id = $1 AND numero = 4', [venta]);
    expect(c4.payment_id).toBe(sp.conversion_payment_id);
    expect((await llamar(ctrl.apuntarSugerido, yo, { params: { id: delNombre } })).status).toBe(409);
  });
});
