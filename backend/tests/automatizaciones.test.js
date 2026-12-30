import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

// Sin la espera de después del alta, para no hacer lenta la prueba.
process.env.AUTOMATIZACIONES_ESPERA_MS = '0';
// Brevo simulado: se ve qué correo saldría, sin mandar nada.
const sendEmail = vi.fn(async () => ({ sent: true, messageId: '<prueba>' }));
vi.mock('../src/shared/services/brevo.service.js', async (importOriginal) => ({ ...(await importOriginal()), sendEmail }));

const supertest = (await import('supertest')).default;
const jwt = (await import('jsonwebtoken')).default;
const app = (await import('../src/app.js')).default;
const pool = (await import('../src/shared/config/db.js')).default;
const service = await import('../src/modules/automatizaciones/automatizaciones.service.js');

/**
 * La respuesta automática propia (CRM#1714), con base de datos: nace apagada, en
 * ensayo no envía, encendida envía una vez, y no se enciende sin confirmar Make.
 */
const request = supertest(app);
const MARCA = `AUTO_${Date.now().toString(36)}`;
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const one = async (sql, params) => (await q(sql, params))[0];
const ids = {};
const T = {};
const como = (c) => ({ Authorization: `Bearer ${T[c]}` });
const url = (resto = '', campus = ids.project) => `/api/automatizaciones${resto}?projectId=${campus}`;

async function persona(c, role, campus) {
  const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, email`,
    [`${MARCA} ${c}`, `${c}_${MARCA}@test.local`.toLowerCase(), role]);
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, campus]);
  ids[c] = u.id;
  T[c] = jwt.sign({ userId: u.id, email: u.email, role, roles_extra: [], customRoleId: null }, process.env.JWT_SECRET, { expiresIn: '1h' });
}
let n = 0;
const lead = (extra = {}) => {
  n += 1;
  const d = { email: `alumno${n}_${MARCA}@cliente.test`.toLowerCase(), nombre: `Ana ${n}`, pais: null, ...extra };
  return one('INSERT INTO leads (project_id, nombre, email, pais_origen) VALUES ($1, $2, $3, $4) RETURNING id, email', [ids.project, d.nombre, d.email, d.pais]);
};
const regla = async (modo = 'apagada', condiciones = {}) => {
  const r = await request.post(url()).set(como('admin')).send({ nombre: `${MARCA} regla`, template_id: ids.plantilla, condiciones });
  expect(r.status).toBe(201);
  if (modo !== 'apagada') {
    const m = await request.patch(url(`/${r.body.data.id}`)).set(como('admin')).send({ modo, ...(modo === 'encendida' ? { make_apagado: true } : {}) });
    expect(m.status).toBe(200);
  }
  return r.body.data;
};
const filasDe = (leadId) => q('SELECT * FROM automatizaciones_ejecuciones WHERE lead_id = $1 ORDER BY id', [leadId]);

beforeAll(async () => {
  for (const k of ['project', 'otro']) {
    ids[k] = (await one(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`,
      [`${MARCA} ${k}`, `${MARCA}-${k}`.toLowerCase(), `${MARCA}-${k}`])).id;
  }
  await persona('admin', 'admin', ids.project);
  await persona('gestora', 'gestor', ids.project);
  await persona('adminSinPermiso', 'admin', ids.project);
  // De serie solo lo trae el superadmin: a este admin se le da en su ficha.
  await q(`INSERT INTO user_permission_overrides (user_id, resource, action, allowed)
           VALUES ($1, 'automatizaciones', 'view', true), ($1, 'automatizaciones', 'edit', true)`, [ids.admin]);
  ids.plantilla = (await one(
    `INSERT INTO email_templates (project_id, name, subject, body_html) VALUES ($1, 'Bienvenida', 'Hola {{lead.nombre}}', 'Gracias por escribir a {{project.nombre}}') RETURNING id`,
    [ids.project])).id;
});
afterAll(async () => {
  await q('DELETE FROM form_templates WHERE project_id = $1', [ids.project]);
  await q('DELETE FROM leads WHERE project_id = ANY($1::int[])', [[ids.project, ids.otro]]);
  await q('DELETE FROM automatizaciones WHERE project_id = ANY($1::int[])', [[ids.project, ids.otro]]);
  await q('DELETE FROM email_sequences WHERE project_id = $1', [ids.project]);
  await q('DELETE FROM email_templates WHERE project_id = ANY($1::int[])', [[ids.project, ids.otro]]);
  await q('DELETE FROM user_projects WHERE project_id = ANY($1::int[])', [[ids.project, ids.otro]]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [[ids.admin, ids.gestora, ids.adminSinPermiso]]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [[ids.project, ids.otro]]);
});
beforeEach(async () => {
  sendEmail.mockReset();
  sendEmail.mockResolvedValue({ sent: true, messageId: '<prueba>' });
  await q('DELETE FROM automatizaciones WHERE project_id = $1', [ids.project]);
});

describe('la respuesta automática', () => {
  it('nace apagada y apagada no hace nada', async () => {
    const r = await regla();
    expect(r.modo).toBe('apagada');
    const l = await lead();
    expect(await service.ejecutarReglas(l.id)).toEqual([]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('en ensayo apunta el asunto y no envía', async () => {
    await regla('ensayo');
    const l = await lead({ nombre: 'Marta' });
    await service.ejecutarReglas(l.id);
    expect(await filasDe(l.id)).toMatchObject([{ estado: 'ensayo', ensayo: true, asunto: 'Hola Marta' }]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('encendida envía una vez, aunque el aviso se repita', async () => {
    await regla('encendida');
    const l = await lead({ nombre: "O'Connor & Hijos" });
    await Promise.all([service.ejecutarReglas(l.id), service.ejecutarReglas(l.id)]);
    await service.ejecutarReglas(l.id);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: l.email, subject: "Hola O'Connor & Hijos", projectId: ids.project });
    expect(await filasDe(l.id)).toMatchObject([{ estado: 'enviado', intentos: 1 }]);
  });

  it('el mismo formulario por dos caminos: solo se contesta a uno', async () => {
    await regla('encendida');
    const a = await lead({ email: `doble_${MARCA}@cliente.test` });
    const b = await lead({ email: `DOBLE_${MARCA}@cliente.test` });
    await Promise.all([service.ejecutarReglas(a.id), service.ejecutarReglas(b.id)]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect([...(await filasDe(a.id)), ...(await filasDe(b.id))].map((f) => f.estado).sort()).toEqual(['enviado', 'omitido']);
  });

  it('con dos reglas, contesta la más concreta', async () => {
    const general = await regla('encendida');
    const irlanda = await regla('encendida', { paises: ['ie'] });
    const [deIe, deEs] = [await lead({ pais: 'IE' }), await lead({ pais: 'ES' })];
    await service.ejecutarReglas(deIe.id);
    await service.ejecutarReglas(deEs.id);
    expect((await filasDe(deIe.id)).map((f) => f.automatizacion_id)).toEqual([irlanda.id]);
    expect((await filasDe(deEs.id)).map((f) => f.automatizacion_id)).toEqual([general.id]);
  });

  it('si falla, reintenta; a la cuarta queda fallida y se puede reintentar a mano', async () => {
    sendEmail.mockResolvedValue({ sent: false, reason: 'HTTP_500' });
    await regla('encendida');
    const l = await lead();
    await service.ejecutarReglas(l.id);
    let [f] = await filasDe(l.id);
    expect(f).toMatchObject({ estado: 'pendiente', intentos: 1 });
    expect(new Date(f.proximo_intento_at).getTime()).toBeGreaterThan(Date.now());
    for (let i = 0; i < 3; i++) {
      await q('UPDATE automatizaciones_ejecuciones SET proximo_intento_at = NOW() WHERE id = $1', [f.id]);
      await service.enviar(f.id);
    }
    [f] = await filasDe(l.id);
    expect(f).toMatchObject({ estado: 'fallido', intentos: 4 });
    // Siempre con la misma clave: si uno llegó a salir, no sale otro.
    expect(new Set(sendEmail.mock.calls.map(([m]) => m.clave)).size).toBe(1);
    sendEmail.mockResolvedValue({ sent: true });
    const r = await request.post(url(`/ejecuciones/${f.id}/reintentar`)).set(como('admin'));
    expect(r.body.data.estado).toBe('enviado');
  });

  it('un rechazo definitivo no se repite', async () => {
    sendEmail.mockResolvedValue({ sent: false, reason: 'HTTP_400' });
    await regla('encendida');
    const l = await lead();
    await service.ejecutarReglas(l.id);
    expect(await filasDe(l.id)).toMatchObject([{ estado: 'fallido', intentos: 1 }]);
  });

  it('si se apaga con uno en cola, ese ya no sale', async () => {
    sendEmail.mockResolvedValue({ sent: false, reason: 'HTTP_500' });
    const r = await regla('encendida');
    const l = await lead();
    await service.ejecutarReglas(l.id);
    await request.patch(url(`/${r.id}`)).set(como('admin')).send({ modo: 'apagada' });
    await q('UPDATE automatizaciones_ejecuciones SET proximo_intento_at = NOW() WHERE lead_id = $1', [l.id]);
    await service.procesarPendientes();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(await filasDe(l.id)).toMatchObject([{ estado: 'omitido' }]);
  });

  it('sin correo no hay a quién contestar, y queda dicho', async () => {
    await regla('encendida');
    const l = await lead({ email: null });
    await service.ejecutarReglas(l.id);
    expect(await filasDe(l.id)).toMatchObject([{ estado: 'omitido', motivo: 'El prospecto no dejó correo' }]);
  });
});

describe('las altas automáticas la llaman', () => {
  const esperar = async (email) => {
    for (let i = 0; i < 40; i++) {
      const f = await one(`SELECT e.estado FROM automatizaciones_ejecuciones e JOIN leads l ON l.id = e.lead_id WHERE l.email = $1`, [email]);
      if (f) return f.estado;
      await new Promise((s) => setTimeout(s, 100));
    }
    return null;
  };
  it('el formulario de la web', async () => {
    await regla('ensayo');
    const embed = `${MARCA}-web`.toLowerCase();
    await q(`INSERT INTO form_templates (project_id, embed_id, nombre, kind) VALUES ($1, $2, 'Web', 'webhook')`, [ids.project, embed]);
    const email = `web_${MARCA}@cliente.test`.toLowerCase();
    const r = await request.post(`/api/forms/webhook/${embed}`).send({ nombre: 'Eva', email });
    expect(r.body.data.lead_id).toBeTruthy();
    expect(await esperar(email)).toBe('ensayo');
  });
  it('el webhook del campus, que es por donde escribe Make', async () => {
    await regla('ensayo');
    const email = `make_${MARCA}@cliente.test`.toLowerCase();
    const r = await request.post(`/api/leads/webhooks/${MARCA}-project`.toLowerCase()).set('X-API-Key', `${MARCA}-project`).send({ nombre: 'Leo', email });
    expect(r.status).toBeLessThan(300);
    expect(await esperar(email)).toBe('ensayo');
  });
});

describe('la pantalla', () => {
  it('no se enciende sin confirmar que Make no contesta, ni con una secuencia que ya contesta', async () => {
    const r = await regla();
    const sin = await request.patch(url(`/${r.id}`)).set(como('admin')).send({ modo: 'encendida' });
    expect([sin.status, sin.body.code]).toEqual([409, 'CONFIRMAR_MAKE']);
    await q(`INSERT INTO email_sequences (project_id, nombre, trigger_event, steps, active) VALUES ($1, 'Hola', 'lead_created', '[{"delay_hours":0}]', true)`, [ids.project]);
    const con = await request.patch(url(`/${r.id}`)).set(como('admin')).send({ modo: 'encendida', make_apagado: true });
    expect([con.status, con.body.code]).toEqual([409, 'YA_CONTESTA_UNA_SECUENCIA']);
    await q('DELETE FROM email_sequences WHERE project_id = $1', [ids.project]);
  });

  it('la prueba en seco no envía ni apunta nada', async () => {
    const r = await regla('apagada', { paises: ['PT'] });
    const [si, no] = [await lead({ pais: 'PT' }), await lead({ pais: 'ES' })];
    const s = (await request.get(url(`/${r.id}/simular`)).set(como('admin'))).body.data;
    expect(s.filas.find((f) => f.lead_id === si.id).contestaria).toBe(true);
    expect(s.filas.find((f) => f.lead_id === no.id)).toMatchObject({ contestaria: false, motivo: expect.stringMatching(/países/) });
    expect(s.ejemplo.lead_id).toBe(si.id);
    expect(await filasDe(si.id)).toEqual([]);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('no vale la plantilla de otro campus ni la que lleva link de pago', async () => {
    const ajena = await one(`INSERT INTO email_templates (project_id, name, subject, body_html) VALUES ($1, 'x', 'x', 'x') RETURNING id`, [ids.otro]);
    const link = await one(`INSERT INTO email_templates (project_id, name, subject, body_html) VALUES ($1, 'x', 'x', '{{link_pago}}') RETURNING id`, [ids.project]);
    for (const [t, code] of [[ajena, 'PLANTILLA_NO_VALE'], [link, 'PLANTILLA_CON_LINK']]) {
      const r = await request.post(url()).set(como('admin')).send({ nombre: 'x', template_id: t.id });
      expect([r.status, r.body.code]).toEqual([400, code]);
    }
  });

  it('un admin sin el permiso no entra: de serie solo lo trae el superadmin', async () => {
    expect((await request.get(url()).set(como('adminSinPermiso'))).status).toBe(403);
    expect((await request.post(url()).set(como('adminSinPermiso')).send({ nombre: 'x', template_id: ids.plantilla })).status).toBe(403);
  });

  it('una gestora no entra, y un admin no ve las de un campus que no es suyo', async () => {
    expect((await request.get(url()).set(como('gestora'))).status).toBe(403);
    expect((await request.get(url('', ids.otro)).set(como('admin'))).status).toBe(403);
    expect((await request.get(url()).set(como('admin'))).body.data.puede_editar).toBe(true);
  });
});
