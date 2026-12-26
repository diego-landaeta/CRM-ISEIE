import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * CRM-ISEIE#914 (gemela de CRM#1301) · «Devolver a la cola de facturación».
 *
 * Diego, 30/11/2026: «que las gestoras puedan eliminarla y que la devuelvan a
 * cola de facturación». Mar emitió la 2026/0325 de CEDIA con los datos fiscales
 * vacíos, sin enviarla, y nadie podía deshacerla: tenía cobro.
 *
 * Una factura mal emitida, SIN ENVIAR, de tipo normal, sin abono y la última de
 * su serie se borra con su motivo; su cobro vuelve a «Pendientes de facturar» y
 * la buena sale con el mismo número. Permiso `facturas.devolver_a_cola` (gestora,
 * líder, admin) y la gestora, solo en las de SUS ventas. Queda en el Registro.
 *
 *   npx vitest run tests/devolverACola914.test.js
 */

const { default: pool } = await import('../src/shared/config/db.js');
const { default: modulo } = await import('../src/modules/invoices/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');
const { olvidarPermisos } = await import('../src/modules/permissions/permissions.service.js');
const { motivoParaNoEliminarPorError, listPagosSinFactura, nextNumero } = await import('../src/modules/invoices/invoices.model.js');
const { cobrosSinFactura } = await import('../src/modules/factura-automatica/factura-automatica.model.js');
const { POR_CLAVE } = await import('../src/modules/permissions/catalogo.js');

const app = express();
app.use(express.json());
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `DC1301${Date.now().toString(36)}`;
const SERIE = `C${Date.now().toString(36).slice(-6)}`;
const ANO = new Date().getFullYear();
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];
const ids = { users: [], projects: [], leads: [], ventas: [] };
let P; let ADMIN; let GESTORA; let OTRA; let SOPORTE;
let V1; let V2;

const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const factura = (id) => one('SELECT * FROM invoices WHERE id = $1', [id]);
const devolver = (id, u, body = { motivo: 'Datos fiscales del cliente vacíos' }) =>
  request.post(`/api/invoices/${id}/devolver-a-cola`).set(como(u)).send(body);
const contador = async () => Number((await one(
  'SELECT ultimo_numero FROM invoice_sequences WHERE project_id = $1 AND ano = $2 AND serie = $3', [P, ANO, SERIE])).ultimo_numero);

const cobro = async (venta, importe = 121) => (await one(
  `INSERT INTO conversion_payments (conversion_id, importe, fecha) VALUES ($1, $2, CURRENT_DATE) RETURNING id`,
  [venta, importe])).id;

async function nueva({ numero, venta, pago, estado = 'emitida', sentAt = null, fechaPago = null }) {
  const r = await one(
    `INSERT INTO invoices (project_id, ano, serie, numero, codigo, tipo, estado, fecha_emision, sent_at, fecha_pago,
                           cliente_nombre, cliente_nif, cliente_direccion, cliente_ciudad, cliente_cp, cliente_pais,
                           items, base_imponible, iva_pct, iva_importe, total, conversion_id, payment_id)
     VALUES ($1, $2, $3, $4, $5, 'normal', $6, CURRENT_DATE, $7, $8, $9, '000000', 'Calle 1', 'Madrid', '28001', 'España',
             '[{"descripcion":"Curso","cantidad":1,"precio_unitario":100}]'::jsonb, 100, 21, 21, 121, $10, $11)
     RETURNING id, codigo`,
    [P, ANO, SERIE, numero, `${SERIE}-${ANO}/${String(numero).padStart(4, '0')}`, estado, sentAt, fechaPago,
     `${MARCA} Cliente`, venta, pago]);
  return r;
}

async function sinPermiso(user, fn) {
  await q(`INSERT INTO user_permission_overrides (user_id, resource, action, allowed) VALUES ($1, 'facturas', 'devolver_a_cola', false)
           ON CONFLICT (user_id, resource, action) DO UPDATE SET allowed = false`, [user.id]);
  olvidarPermisos();
  try { await fn(); } finally {
    await q(`DELETE FROM user_permission_overrides WHERE user_id = $1 AND resource = 'facturas' AND action = 'devolver_a_cola'`, [user.id]);
    olvidarPermisos();
  }
}

// La serie: 1 enviada, 2 sin enviar (no es la última), 3 de la otra gestora y
// 4 la mal emitida, con su cobro: la que vuelve a la cola.
let ENVIADA; let NO_ULTIMA; let DE_OTRA; let LA_MALA; let COBRO_MALA;

beforeAll(async () => {
  P = (await one(
    `INSERT INTO projects (nombre, slug, webhook_api_key, factura_serie_default) VALUES ($1, $2, $3, $4) RETURNING id`,
    [`${MARCA} campus`, `${MARCA.toLowerCase()}-a`, `${MARCA}-k`, SERIE])).id;
  ids.projects.push(P);
  const persona = async (n, role) => {
    const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
      [`${MARCA} ${n}`, `${n}@${MARCA.toLowerCase()}.test`, role]);
    ids.users.push(u.id);
    await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, P]);
    return u;
  };
  ADMIN = await persona('admin', 'admin');
  GESTORA = await persona('gestora', 'gestor');
  OTRA = await persona('otra', 'gestor');
  SOPORTE = await persona('soporte', 'soporte');
  const venta = async (gestora) => {
    const l = await one(`INSERT INTO leads (nombre, project_id, responsable_id) VALUES ($1, $2, $3) RETURNING id`, [`${MARCA} alumno`, P, gestora.id]);
    ids.leads.push(l.id);
    const v = await one(
      `INSERT INTO conversions (lead_id, project_id, producto_contratado, importe_total, importe_pagado, vendedora_id)
       VALUES ($1, $2, 'Curso', 1000, 0, $3) RETURNING id`, [l.id, P, gestora.id]);
    ids.ventas.push(v.id);
    return v.id;
  };
  V1 = await venta(GESTORA);
  V2 = await venta(OTRA);
  await q(`INSERT INTO invoice_sequences (project_id, ano, serie, ultimo_numero) VALUES ($1, $2, $3, 4)`, [P, ANO, SERIE]);

  ENVIADA = await nueva({ numero: 1, venta: V1, pago: await cobro(V1), estado: 'enviada', sentAt: new Date() });
  NO_ULTIMA = await nueva({ numero: 2, venta: V1, pago: await cobro(V1) });
  DE_OTRA = await nueva({ numero: 3, venta: V2, pago: await cobro(V2) });
  COBRO_MALA = await cobro(V1);
  LA_MALA = await nueva({ numero: 4, venta: V1, pago: COBRO_MALA, estado: 'pagada', fechaPago: new Date() });
}, 60000);

afterAll(async () => {
  for (const [sql, v] of [
    ['DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', ids.users],
    ['DELETE FROM user_permission_overrides WHERE user_id = ANY($1::int[])', ids.users],
    ['DELETE FROM invoices WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM invoice_sequences WHERE project_id = ANY($1::int[])', ids.projects],
    ['DELETE FROM conversion_payments WHERE conversion_id = ANY($1::int[])', ids.ventas],
    ['DELETE FROM conversions WHERE id = ANY($1::int[])', ids.ventas],
    ['DELETE FROM leads WHERE id = ANY($1::int[])', ids.leads],
    ['DELETE FROM user_projects WHERE user_id = ANY($1::int[])', ids.users],
    ['DELETE FROM users WHERE id = ANY($1::int[])', ids.users],
    ['DELETE FROM projects WHERE id = ANY($1::int[])', ids.projects],
  ]) {
    try { await q(sql, [v]); } catch { /* sigue limpiando */ }
  }
  await pool.end();
}, 60000);

describe('#1301 · la regla, sola (modo «devolver a la cola»)', () => {
  const emitida = { tipo: 'normal', estado: 'pagada', numero: 5, codigo: 'A/0005', payment_id: 7, fecha_pago: '2026-11-30' };
  const regla = (inv, o = {}) => motivoParaNoEliminarPorError(inv, { ultimoDeLaSerie: 5, devolverACola: true, ...o });

  it('la última, sin enviar y CON cobro: se puede (el cobro es justo el caso)', () => {
    expect(regla(emitida)).toBeNull();
    // El borrado de administración (#1034), con el mismo cobro, sigue diciendo que no.
    expect(motivoParaNoEliminarPorError(emitida, { ultimoDeLaSerie: 5 })).toMatch(/cobro/);
  });

  it('enviada, no la última, con abono, anulada o un abono: no, y pide a administración que la anule', () => {
    expect(regla({ ...emitida, sent_at: '2026-11-30' })).toMatch(/envi.*administración/s);
    expect(regla({ ...emitida, estado: 'enviada' })).toMatch(/envi/);
    expect(regla(emitida, { ultimoDeLaSerie: 6 })).toMatch(/última.*hueco.*administración/s);
    expect(regla(emitida, { tieneAbono: true })).toMatch(/abono/);
    expect(regla({ ...emitida, anulada_at: '2026-11-30' })).toMatch(/abono/);
    expect(regla({ ...emitida, estado: 'cancelada' })).toMatch(/abono/);
    expect(regla({ ...emitida, tipo: 'rectificativa' })).toMatch(/abono/);
  });
  it('un borrador no tiene número que devolver', () => {
    expect(regla({ ...emitida, estado: 'borrador', numero: null })).toMatch(/emitida/);
  });

  // CRM#1324: la proforma toma número de la serie fiscal; sin número sigue sin
  // ser emitida, pero CON número ya cuenta como una, y «devolver a la cola» es
  // solo para facturas de tipo 'normal' — por eso no vuelve, pero por otra razón.
  it('una proforma: sin número, no es emitida; con número, no es una factura normal', () => {
    expect(regla({ ...emitida, tipo: 'proforma', estado: 'borrador', numero: null })).toMatch(/emitida/);
    expect(regla({ ...emitida, tipo: 'proforma' })).toMatch(/normal/);
  });
});

describe('#1301 · el permiso en el catálogo', () => {
  it('lo traen la gestora, la líder de equipo y el admin (y el superadmin, siempre); soporte no', () => {
    const p = POR_CLAVE['facturas.devolver_a_cola'];
    expect(p).toBeTruthy();
    expect(p.roles).toEqual(expect.arrayContaining(['admin', 'gestor', 'lider_equipo']));
    expect(p.roles).not.toContain('soporte');
  });
});

describe('#1301 · la lista dice cuál se puede devolver', () => {
  it('a la gestora: la última de la serie y si es de sus ventas', async () => {
    const r = await request.get('/api/invoices').query({ projectId: P }).set(como(GESTORA));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const por = Object.fromEntries(r.body.data.map((f) => [f.id, f]));
    expect(por[LA_MALA.id]).toMatchObject({ es_ultima_de_serie: true, en_mi_alcance: true, tiene_abono: false });
    expect(por[NO_ULTIMA.id]).toMatchObject({ es_ultima_de_serie: false, en_mi_alcance: true });
    // La ve (con «Anular y abonar» se ven todas las del campus), pero no es suya.
    if (por[DE_OTRA.id]) expect(por[DE_OTRA.id].en_mi_alcance).toBe(false);
  });

  it('al admin, todas en su alcance', async () => {
    const r = await request.get('/api/invoices').query({ projectId: P }).set(como(ADMIN));
    expect(r.status).toBe(200);
    expect(r.body.data.every((f) => f.en_mi_alcance === true)).toBe(true);
  });
});

describe('#1301 · POST /:id/devolver-a-cola', () => {
  it('sin el permiso: 403 (soporte de serie, y la gestora a la que se lo quitan)', async () => {
    expect((await devolver(LA_MALA.id, SOPORTE)).status).toBe(403);
    await sinPermiso(GESTORA, async () => {
      expect((await devolver(LA_MALA.id, GESTORA)).status).toBe(403);
    });
    expect(await factura(LA_MALA.id)).toBeTruthy();
  });

  it('sin motivo: 400 y sigue ahí', async () => {
    for (const body of [{}, { motivo: '' }, { motivo: '  a ' }]) {
      const r = await devolver(LA_MALA.id, GESTORA, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
    }
    expect(await factura(LA_MALA.id)).toBeTruthy();
  });

  it('una enviada no se puede: 409 NO_SE_PUEDE_DEVOLVER', async () => {
    const r = await devolver(ENVIADA.id, GESTORA);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('NO_SE_PUEDE_DEVOLVER');
    expect(r.body.error).toMatch(/envió.*administración/s);
    expect(await factura(ENVIADA.id)).toBeTruthy();
  });

  it('una que no es la última de su serie no se puede: 409, no deja huecos', async () => {
    const r = await devolver(NO_ULTIMA.id, GESTORA);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('NO_SE_PUEDE_DEVOLVER');
    expect(r.body.error).toMatch(/última.*administración/s);
    expect(await factura(NO_ULTIMA.id)).toBeTruthy();
    expect(await contador()).toBe(4);
  });

  it('una gestora no puede con la factura de otra: 403', async () => {
    const r = await devolver(DE_OTRA.id, GESTORA);
    expect(r.status).toBe(403);
    expect(r.body.error).toMatch(/tus ventas/);
    const r2 = await devolver(LA_MALA.id, OTRA);
    expect(r2.status).toBe(403);
    expect(await factura(DE_OTRA.id)).toBeTruthy();
    expect(await factura(LA_MALA.id)).toBeTruthy();
  });

  it('la mal emitida, sin enviar, con cobro y la última: vuelve a la cola, el número se reutiliza y queda en el Registro', async () => {
    // Antes: el cobro tiene su factura, no está en la cola.
    expect((await cobrosSinFactura(V1)).map((c) => c.id)).not.toContain(COBRO_MALA);

    const r = await devolver(LA_MALA.id, GESTORA, { motivo: 'NIF del cliente a 000000' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ id: LA_MALA.id, codigo: LA_MALA.codigo, numero: 4, payment_id: COBRO_MALA, conversion_id: V1 });
    expect(await factura(LA_MALA.id)).toBeFalsy();

    // La venta y el cobro siguen ahí; el cobro, en «Pendientes de facturar».
    expect(await one('SELECT id FROM conversions WHERE id = $1', [V1])).toBeTruthy();
    expect(await one('SELECT id FROM conversion_payments WHERE id = $1', [COBRO_MALA])).toBeTruthy();
    expect((await cobrosSinFactura(V1)).map((c) => c.id)).toContain(COBRO_MALA);
    expect((await listPagosSinFactura(P)).map((c) => c.payment_id)).toContain(COBRO_MALA);

    // El contador baja a la 3 y la siguiente factura de la serie vuelve a ser la 4.
    expect(await contador()).toBe(3);
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      expect(await nextNumero(c, P, null, ANO, SERIE)).toBe(4);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }

    const apunte = await one(
      `SELECT * FROM user_activity_log WHERE user_id = $1 AND action = 'factura.devolver_a_cola' ORDER BY id DESC LIMIT 1`, [GESTORA.id]);
    expect(apunte.details).toMatchObject({
      invoice_id: LA_MALA.id, codigo: LA_MALA.codigo, numero: 4, serie: SERIE, project_id: P,
      motivo: 'NIF del cliente a 000000', payment_id: COBRO_MALA, conversion_id: V1,
    });
    expect(Number(apunte.details.total)).toBe(121);
    expect(apunte.details.cobro).toMatchObject({ id: COBRO_MALA });
  });

  it('una que no existe: 404', async () => {
    const r = await devolver(999999999, ADMIN);
    expect(r.status).toBe(404);
  });
});
