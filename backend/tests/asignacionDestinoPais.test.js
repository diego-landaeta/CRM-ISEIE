import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';

// Brevo simulado: se ve qué correo habría salido a cada mailhook, sin mandar nada.
const sendEmail = vi.fn(async () => ({ sent: true, messageId: '<prueba-asignacion-pais>' }));
vi.mock('../src/shared/services/brevo.service.js', async (importOriginal) => ({
  ...(await importOriginal()),
  sendEmail,
}));

const supertest = (await import('supertest')).default;
const jwt = (await import('jsonwebtoken')).default;
const app = (await import('../src/app.js')).default;
const pool = (await import('../src/shared/config/db.js')).default;
const service = await import('../src/modules/asignacion/asignacion.service.js');

/**
 * Asignación de leads: un destino propio por país de entrada (migración 357;
 * Diego, 30/11/2026).
 *
 *   ie.iseie.com (inglés) y fr.iseie.com (francés) siguen en el mismo campus y
 *   con las mismas gestoras; cada país tiene su escenario de Make para contestar
 *   en su idioma. Un prospecto que entra con un país que tiene destino propio va
 *   a ESE destino, con lo mismo que el escenario 2 (formulario + gestora). Sin
 *   país, o con un país sin destino, todo igual que antes.
 *
 *   cd backend && npx vitest run tests/asignacionDestinoPais.test.js
 */

const request = supertest(app);
const MARCA = `ASIGPAIS_${Date.now().toString(36)}`;
const m = MARCA.toLowerCase();
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const one = async (sql, params) => (await q(sql, params))[0];
const U = {};
const T = {};
const ids = { issuer: null, project: null, config: null };
let clave;
let leadDeTrabajo;
const MAIL1 = `escenario1_${m}@hook.eu2.make.com`;
const MAIL2 = `escenario2_${m}@hook.eu2.make.com`;
const MAIL_IE = `irlanda_${m}@hook.eu2.make.com`;
const MAIL_IE_NUEVO = `irlanda2_${m}@hook.eu2.make.com`;

async function persona(c, role, campus = []) {
  const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, email, nombre`,
    [`${MARCA} ${c}`, `${c.toLowerCase()}_${m}@test.local`, role]);
  for (const p of campus) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, p]);
  U[c] = u;
  T[c] = jwt.sign({ userId: u.id, email: u.email, role, roles_extra: [], customRoleId: null }, process.env.JWT_SECRET, { expiresIn: '1h' });
}
const como = (c) => ({ Authorization: `Bearer ${T[c]}` });
// Cada alta con SU teléfono (14/12): con el mismo para todas, desde la segunda todas eran
// duplicados por teléfono, y un duplicado va a la gestora de su ficha (no a la activa).
const telefonoDe = (uid) => `+346${String([...String(uid)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9999999, 7)).padStart(8, '0')}`;
const entrar = (uid, landing, extra = {}) => request.post('/api/asignacion/entrada').set('Authorization', `Bearer ${clave}`)
  .send({
    uid: `${MARCA}-${uid}`, nombre: `${MARCA} cliente ${uid}`, email: `${uid}_${m}@cliente.test`, telefono: telefonoDe(uid),
    ...(landing ? { landing_url: landing } : {}), ...extra,
  });
/** El correo del formulario tal cual lo manda la entrada de Make: acaba con «Enviado desde <sede>». */
const correoDe = (sede) => ({ asunto: 'Nuevo formulario', texto: `Nombre: Mary\nCurso: Clinical Psychology\n\nEnviado desde ${sede}` });
const esperar = () => new Promise((s) => setTimeout(s, 400));
/** El próximo correo a `dir` falla (Brevo caído); los demás salen como siempre. */
function fallaUnaVez(dir) {
  let fallado = false;
  sendEmail.mockImplementation(async (a) => {
    if (!fallado && a.to?.[0]?.email === dir) { fallado = true; return { sent: false, error: 'Brevo caído' }; }
    return { sent: true, messageId: '<prueba-asignacion-pais>' };
  });
}
const correosA = (dir) => sendEmail.mock.calls.map(([a]) => a).filter((x) => x.to?.[0]?.email === dir);
const decision = (uid) => one('SELECT * FROM asignacion_decisiones WHERE project_id = $1 AND uid = $2', [ids.project, `${MARCA}-${uid}`]);
const sinActividad = () => q('DELETE FROM lead_interactions WHERE lead_id = $1', [leadDeTrabajo]);
const llamada = (c) => q('INSERT INTO lead_interactions (lead_id, tipo, nota, created_by) VALUES ($1, $2, $3, $4)', [leadDeTrabajo, 'llamada', 'contestó', U[c].id]);

beforeAll(async () => {
  const s = await one('INSERT INTO invoice_issuers (razon_social, nif) VALUES ($1, $2) RETURNING id', [`${MARCA} EMPRESA`, `${MARCA}-E`]);
  ids.issuer = s.id;
  // El campus con sus webs por país (#221): ie. → IE, fr. → FR.
  const p = await one(
    `INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [`${MARCA} campus`, `${m}-campus`, `${MARCA}-campus`, s.id]);
  ids.project = p.id;
  await q(`UPDATE projects SET paises_por_subdominio = '{"ie":"IE","fr":"FR"}'::jsonb WHERE id = $1`, [ids.project]);
  await persona('admin', 'admin', [ids.project]);
  for (const g of ['ana', 'bea']) await persona(g, 'gestor', [ids.project]);
  leadDeTrabajo = (await one('INSERT INTO leads (project_id, nombre, email) VALUES ($1, $2, $3) RETURNING id',
    [ids.project, `${MARCA} lead de trabajo`, `trabajo_${m}@x.test`])).id;

  const r = await request.post('/api/asignacion').set(como('admin')).send({
    nombre: `${MARCA} config`, ambito: 'campus', project_id: ids.project, ventana_min: 15,
    escenario1: { tipo: 'mailhook', valor: MAIL1 }, escenario2: { tipo: 'mailhook', valor: MAIL2 },
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  clave = r.body.data.clave;
  ids.config = r.body.data.id;
});

afterAll(async () => {
  const us = Object.values(U).map((u) => u.id);
  await q('DELETE FROM asignacion_decisiones WHERE project_id = $1', [ids.project]);
  await q('DELETE FROM asignacion_destinos WHERE project_id = $1', [ids.project]);
  await q('DELETE FROM actividad_crm WHERE user_id = ANY($1::int[])', [us]);
  await q('DELETE FROM leads WHERE project_id = $1', [ids.project]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [us]);
  await q('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [us]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [us]);
  await q('DELETE FROM projects WHERE id = $1', [ids.project]);
  await q('DELETE FROM invoice_issuers WHERE id = $1', [ids.issuer]);
  await pool.end();
}, 60000);

describe('la configuración: «Destinos por país»', () => {
  it('el admin pone el de IE; se ve solo su cola, y los países del campus para elegir', async () => {
    const r = await request.put(`/api/asignacion/${ids.config}/paises/ie`).set(como('admin')).send({ tipo: 'mailhook', valor: MAIL_IE });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.paises).toEqual([{ pais: 'IE', tipo: 'mailhook', cola: MAIL_IE.slice(-8) }]);
    expect(r.body.data.paises_campus).toEqual(expect.arrayContaining([{ prefijo: 'ie', pais: 'IE' }, { prefijo: 'fr', pais: 'FR' }]));
    expect(JSON.stringify(r.body.data)).not.toContain(MAIL_IE);
    const lista = await request.get('/api/asignacion').set(como('admin'));
    expect(lista.body.data.find((c) => c.id === ids.config).paises).toHaveLength(1);
  });
  it('con la misma validación que los otros destinos; y una gestora no entra', async () => {
    expect((await request.put(`/api/asignacion/${ids.config}/paises/IRL`).set(como('admin')).send({ tipo: 'mailhook', valor: MAIL_IE })).status).toBe(400);
    const malo = await request.put(`/api/asignacion/${ids.config}/paises/FR`).set(como('admin')).send({ tipo: 'mailhook', valor: 'no-es-un-correo' });
    expect(malo.status).toBe(400);
    expect(malo.body.error).toMatch(/mailhook/);
    expect((await request.put(`/api/asignacion/${ids.config}/paises/FR`).set(como('admin')).send({ tipo: 'webhook', valor: 'http://sin-https.test/x' })).status).toBe(400);
    expect((await request.put(`/api/asignacion/${ids.config}/paises/FR`).set(como('ana')).send({ tipo: 'mailhook', valor: MAIL_IE })).status).toBe(403);
  });
  it('«Probar» el de IE: le llega con la gestora de ejemplo', async () => {
    sendEmail.mockClear();
    const r = await request.post(`/api/asignacion/${ids.config}/prueba`).set(como('admin')).send({ pais: 'IE' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.estado).toBe('enviado');
    const [correo] = correosA(MAIL_IE);
    expect(correo.textContent).toContain('GESTORA ASIGNADA: Gestora de prueba');
    expect(correo.tags).toContain('pais-IE');
    expect(correosA(MAIL2)).toHaveLength(0);
    expect((await request.post(`/api/asignacion/${ids.config}/prueba`).set(como('admin')).send({ pais: 'FR' })).status).toBe(404);
  });
});

describe('a dónde va cada formulario', () => {
  it('un IE con una gestora activa: el CRM crea el lead con ella y va al destino de IE (no al 2)', async () => {
    await sinActividad();
    await llamada('ana');
    sendEmail.mockClear();
    const r = await entrar('ie-activa', 'https://ie.iseie.com/courses/clinical-psychology');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ escenario: 2, pais_destino: 'IE', gestora: { id: U.ana.id } });
    expect(r.body.data.lead_id).toBeTruthy();
    await esperar();
    const [correo] = correosA(MAIL_IE);
    expect(correo, 'el correo al destino de IE').toBeTruthy();
    expect(correo.textContent).toContain(`GESTORA ASIGNADA: ${U.ana.nombre}`);
    expect(correosA(MAIL2)).toHaveLength(0);
    expect(correosA(MAIL1)).toHaveLength(0);
    const dec = await decision('ie-activa');
    expect(dec).toMatchObject({ pais_destino: 'IE', destino_tipo: 'mailhook', estado: 'enviado', responsable_id: U.ana.id });
    const lead = await one('SELECT responsable_id, pais_origen FROM leads WHERE id = $1', [r.body.data.lead_id]);
    expect(lead).toMatchObject({ responsable_id: U.ana.id, pais_origen: 'IE' });
  });

  it('un IE sin nadie activa: no va al escenario 1; el lead lo reparte el turno y va al destino de IE con esa gestora', async () => {
    await sinActividad();
    sendEmail.mockClear();
    const r = await entrar('ie-nadie', 'https://ie.iseie.com/courses/x');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ escenario: 2, pais_destino: 'IE' });
    expect([U.ana.id, U.bea.id]).toContain(r.body.data.gestora?.id);
    expect(r.body.data.motivo).toMatch(/destino de IE con la gestora del turno/);
    await esperar();
    expect(correosA(MAIL1)).toHaveLength(0);
    expect(correosA(MAIL_IE)).toHaveLength(1);
    const lead = await one('SELECT responsable_id FROM leads WHERE id = $1', [r.body.data.lead_id]);
    expect(lead.responsable_id).toBe(r.body.data.gestora.id);
    expect((await decision('ie-nadie')).responsable_id).toBe(r.body.data.gestora.id);
  });

  it('sin país (dominio raíz o sin dirección): igual que siempre, escenario 1 sin nadie activa y 2 con alguien', async () => {
    await sinActividad();
    sendEmail.mockClear();
    const a = await entrar('raiz-nadie', 'https://iseie.com/cursos/x');
    expect(a.body.data).toMatchObject({ escenario: 1, pais_destino: null, gestora: null, lead_id: null });
    await llamada('bea');
    const b = await entrar('sin-url-activa');
    expect(b.body.data).toMatchObject({ escenario: 2, pais_destino: null, gestora: { id: U.bea.id } });
    await esperar();
    expect(correosA(MAIL1)).toHaveLength(1);
    expect(correosA(MAIL2)).toHaveLength(1);
    expect(correosA(MAIL_IE)).toHaveLength(0);
    expect((await decision('raiz-nadie')).pais_destino).toBeNull();
  });

  it('un país sin destino propio (FR): igual que siempre', async () => {
    await sinActividad();
    sendEmail.mockClear();
    const r = await entrar('fr-nadie', 'https://fr.iseie.com/cours/x');
    expect(r.body.data).toMatchObject({ escenario: 1, pais_destino: null, gestora: null });
    await esperar();
    expect(correosA(MAIL1)).toHaveLength(1);
    expect(correosA(MAIL_IE)).toHaveLength(0);
  });

  it('el registro de decisiones dice a qué país fue', async () => {
    const r = await request.get(`/api/asignacion/decisiones?project_id=${ids.project}`).set(como('admin'));
    expect(r.status).toBe(200);
    const fila = r.body.data.find((d) => d.uid === `${MARCA}-ie-activa`);
    expect(fila.pais_destino).toBe('IE');
    expect(r.body.data.find((d) => d.uid === `${MARCA}-fr-nadie`).pais_destino).toBeNull();
  });

  it('el cuerpo es el del escenario 2, con `pais_destino`', () => {
    const p = service.construirPayload(
      { escenario: 2, pais_destino: 'IE', uid: 'u1', prueba: false, lead_id: 7, datos: { nombre: 'Mary', email: 'mary@x.ie', pais: 'Irlanda' } },
      { id: 10, nombre: 'ISEIE', slug: 'iseie' },
      { id: 3, nombre: 'Ana', email: 'ana@x.com', whatsapp: '34600111222' },
    );
    expect(p).toMatchObject({
      evento: 'lead.asignacion', escenario: 2, pais_destino: 'IE', lead_id: 7,
      gestora: { id: 3, nombre: 'Ana', email: 'ana@x.com', whatsapp: '34600111222' },
      responsable_id: 3, responsable_email: 'ana@x.com', responsable_nombre: 'Ana', responsable_whatsapp: '34600111222',
      nombre: 'Mary', email: 'mary@x.ie', pais: 'Irlanda',
    });
    expect(service.construirPayload({ escenario: 2, uid: 'u2', datos: {} }, null, null)).not.toHaveProperty('pais_destino');
  });
});

describe('el país por la sede del correo (358: la entrada de Make no trae la web)', () => {
  it('lee la sede de la última línea «Enviado desde …», del texto o del html', () => {
    expect(service.sedeDelCorreo({ texto: 'a\nEnviado desde ISEIE Irlanda\n' })).toBe('ISEIE Irlanda');
    expect(service.sedeDelCorreo({ html: '<p>x</p><p>Enviado desde <b>ISEIE Francia</b></p>' })).toBe('ISEIE Francia');
    expect(service.sedeDelCorreo({ texto: 'sin pie' })).toBeNull();
    expect(service.paisDeSede('iseie  IRLANDA', { 'ISEIE Irlanda': 'IE' })).toBe('IE');
    expect(service.paisDeSede('ISEIE México', { 'ISEIE Irlanda': 'IE' })).toBeNull();
  });

  it('la tabla sede → país se pone desde la pantalla (validada) y se ve en la configuración', async () => {
    const r = await request.put(`/api/asignacion/${ids.config}/sedes`).set(como('admin'))
      .send({ sedes: [{ sede: 'ISEIE Irlanda', pais: 'ie' }, { sede: 'ISEIE Francia', pais: 'FR' }] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.sedes).toEqual([{ sede: 'ISEIE Francia', pais: 'FR' }, { sede: 'ISEIE Irlanda', pais: 'IE' }]);
    expect((await one('SELECT paises_por_sede FROM projects WHERE id = $1', [ids.project])).paises_por_sede).toEqual({ 'ISEIE Irlanda': 'IE', 'ISEIE Francia': 'FR' });
    expect((await request.put(`/api/asignacion/${ids.config}/sedes`).set(como('admin')).send({ sedes: [{ sede: 'ISEIE Irlanda', pais: 'IRL' }] })).status).toBe(400);
    expect((await request.put(`/api/asignacion/${ids.config}/sedes`).set(como('admin'))
      .send({ sedes: [{ sede: 'ISEIE Irlanda', pais: 'IE' }, { sede: 'iseie irlanda', pais: 'FR' }] })).status).toBe(400);
    expect((await request.put(`/api/asignacion/${ids.config}/sedes`).set(como('ana')).send({ sedes: [] })).status).toBe(403);
  });

  it('sin landing_url y «Enviado desde ISEIE Irlanda»: IE, su destino y el país en el prospecto', async () => {
    await sinActividad();
    await llamada('ana');
    sendEmail.mockClear();
    const r = await entrar('sede-irlanda', null, { original: correoDe('ISEIE Irlanda') });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ escenario: 2, pais_destino: 'IE', gestora: { id: U.ana.id } });
    await esperar();
    expect(correosA(MAIL_IE)).toHaveLength(1);
    expect(correosA(MAIL2)).toHaveLength(0);
    const lead = await one('SELECT pais_origen FROM leads WHERE id = $1', [r.body.data.lead_id]);
    expect(lead.pais_origen).toBe('IE');
    expect((await decision('sede-irlanda')).motivo.pais_entrada).toEqual({ pais: 'IE', fuente: 'sede', sede: 'ISEIE Irlanda' });
  });

  it('la web manda sobre la sede: con ie. en la dirección y una sede de otro país, IE', async () => {
    await sinActividad();
    await llamada('ana');
    sendEmail.mockClear();
    const r = await entrar('web-manda', 'https://ie.iseie.com/courses/a', { original: correoDe('ISEIE Francia') });
    expect(r.body.data.pais_destino).toBe('IE');
    // Que su envío salga aquí y no se cuele en la prueba siguiente (CI de la #908).
    await esperar();
    expect(correosA(MAIL_IE)).toHaveLength(1);
  });

  it('una sede sin país (ISEIE México): como hoy, y el prospecto sin país', async () => {
    await sinActividad();
    sendEmail.mockClear();
    const a = await entrar('sede-mexico-nadie', null, { original: correoDe('ISEIE México') });
    expect(a.body.data).toMatchObject({ escenario: 1, pais_destino: null, gestora: null, lead_id: null });
    await llamada('bea');
    const b = await entrar('sede-mexico-activa', null, { original: correoDe('ISEIE México') });
    expect(b.body.data).toMatchObject({ escenario: 2, pais_destino: null, gestora: { id: U.bea.id } });
    await esperar();
    expect(correosA(MAIL1)).toHaveLength(1);
    expect(correosA(MAIL2)).toHaveLength(1);
    expect(correosA(MAIL_IE)).toHaveLength(0);
    expect((await one('SELECT pais_origen FROM leads WHERE id = $1', [b.body.data.lead_id])).pais_origen).toBeNull();
  });

  it('Francia con sede pero sin destino propio: va al escenario de siempre, aunque el prospecto ya queda FR', async () => {
    await sinActividad();
    await llamada('bea');
    sendEmail.mockClear();
    const r = await entrar('sede-francia', null, { original: correoDe('ISEIE Francia') });
    expect(r.body.data).toMatchObject({ escenario: 2, pais_destino: null, gestora: { id: U.bea.id } });
    expect((await one('SELECT pais_origen FROM leads WHERE id = $1', [r.body.data.lead_id])).pais_origen).toBe('FR');
    // Su correo al escenario 2 sale en segundo plano: que salga aquí. Si no, en la CI
    // (más lenta) llega después del mockClear de la prueba siguiente y cuenta allí
    // como un correo a MAIL2 que no debía salir (L319). Como en `web-manda` (#908).
    await esperar();
    expect(correosA(MAIL2)).toHaveLength(1);
  });
});

describe('los reintentos', () => {
  it('si el destino de IE falla, se reintenta y vuelve a ir al de IE (al que haya en ese momento)', async () => {
    await sinActividad();
    await llamada('ana');
    sendEmail.mockClear();
    fallaUnaVez(MAIL_IE);
    const r = await entrar('ie-reintento', 'https://ie.iseie.com/courses/y');
    expect(r.body.data.pais_destino).toBe('IE');
    await esperar();
    let dec = await decision('ie-reintento');
    expect(dec).toMatchObject({ estado: 'pendiente', intentos: 1, error: 'Brevo caído' });
    expect(new Date(dec.proximo_intento_at).getTime()).toBeGreaterThan(Date.now());

    // Entre medias cambian la dirección de IE: el reintento ya va a la nueva.
    expect((await request.put(`/api/asignacion/${ids.config}/paises/IE`).set(como('admin')).send({ tipo: 'mailhook', valor: MAIL_IE_NUEVO })).status).toBe(200);
    await q(`UPDATE asignacion_decisiones SET proximo_intento_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [dec.id]);
    await service.procesarEnvio(dec.id);
    dec = await decision('ie-reintento');
    expect(dec).toMatchObject({ estado: 'enviado', intentos: 2, pais_destino: 'IE' });
    expect(correosA(MAIL_IE_NUEVO)).toHaveLength(1);
    expect(correosA(MAIL2)).toHaveLength(0);
  });

  it('si quitan el destino de IE: el reintento falla con el motivo, y los IE nuevos vuelven al 1 o al 2', async () => {
    await sinActividad();
    await llamada('ana');
    sendEmail.mockClear();
    fallaUnaVez(MAIL_IE_NUEVO);
    await entrar('ie-quitado', 'https://ie.iseie.com/courses/z');
    await esperar();
    let dec = await decision('ie-quitado');
    expect(dec.estado).toBe('pendiente');

    const quitar = await request.delete(`/api/asignacion/${ids.config}/paises/IE`).set(como('admin'));
    expect(quitar.status, JSON.stringify(quitar.body)).toBe(200);
    expect(quitar.body.data.paises).toEqual([]);
    expect((await request.delete(`/api/asignacion/${ids.config}/paises/IE`).set(como('admin'))).status).toBe(404);

    await q(`UPDATE asignacion_decisiones SET proximo_intento_at = NOW() - INTERVAL '1 second' WHERE id = $1`, [dec.id]);
    await service.procesarEnvio(dec.id);
    dec = await decision('ie-quitado');
    expect(dec.estado).toBe('fallido');
    expect(dec.error).toMatch(/Ya no hay destino para IE/);

    const nuevo = await entrar('ie-sin-destino', 'https://ie.iseie.com/courses/w');
    expect(nuevo.body.data).toMatchObject({ escenario: 2, pais_destino: null, gestora: { id: U.ana.id } });
    await esperar();
    expect(correosA(MAIL2)).toHaveLength(1);
  });
});
