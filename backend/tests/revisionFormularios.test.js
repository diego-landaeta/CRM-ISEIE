import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

process.env.ENCRYPTION_KEY ||= 'a'.repeat(64);
process.env.REVISION_FORMULARIOS_EMAIL = 'avisos@empresa.test';
const sendEmail = vi.fn(async () => ({ sent: true }));
vi.mock('../src/shared/services/brevo.service.js', async (original) => ({ ...(await original()), sendEmail }));
vi.mock('../src/modules/webhooks-salientes/webhooks-salientes.red.js', async (original) => ({ ...(await original()), comprobarDestino: vi.fn(async () => {}) }));

// La pasada mira todos los campus: aquí, solo el de esta prueba, que la base es compartida.
const campus = vi.hoisted(() => ({ id: null }));
vi.mock('../src/modules/revision-formularios/revision-formularios.model.js', async (original) => {
  const real = await original();
  return {
    ...real,
    formularios: (p) => real.formularios(p ?? campus.id),
    dobles: (p, desde) => real.dobles(p ?? campus.id, desde),
    cruces: (p) => real.cruces(p ?? campus.id),
  };
});

const supertest = (await import('supertest')).default;
const jwt = (await import('jsonwebtoken')).default;
const app = (await import('../src/app.js')).default;
const pool = (await import('../src/shared/config/db.js')).default;
const { ponerModulos } = await import('../src/shared/config/modulosPantalla.js');
const service = await import('../src/modules/revision-formularios/revision-formularios.service.js');
const forms = await import('../src/modules/forms/form.model.js');
const { firmarRespuesta, huellaDe } = await import('../src/modules/revision-formularios/revision-formularios.cruce.js');

/** La revisión diaria de los formularios de las webs, con base de datos. */
const request = supertest(app);
const MARCA = `REVF${Date.now().toString(36)}`;
const CLAVE = 'c'.repeat(64);
const q = (sql, params) => pool.query(sql, params).then((r) => r.rows);
const one = async (sql, params) => (await q(sql, params))[0];
const ids = {};
const T = {};
const url = (resto = '', campus = ids.project) => `/api/revision-formularios${resto}?projectId=${campus}`;
const como = (c) => ({ Authorization: `Bearer ${T[c]}` });
const correo = (n) => `${n}_${MARCA}@cliente.test`.toLowerCase();

const evento = (status, email, horas, extra = {}) => q(
  `INSERT INTO form_template_events (form_template_id, source, payload, status, error_message, created_at)
   VALUES ($1, 'webhook', $2, $3, 'x', NOW() - make_interval(mins => $4))`,
  [ids.form, JSON.stringify({ ...(email ? { email } : {}), ...extra }), status, Math.round(horas * 60)]);
const lead = (email, horas) => q(
  `INSERT INTO leads (project_id, nombre, email, created_at) VALUES ($1, 'Ana', $2, NOW() - make_interval(mins => $3))`, [ids.project, email, Math.round(horas * 60)]);
const mirar = async () => {
  const r = await request.post(url('/revisar')).set(como('admin')).send({});
  expect(r.status).toBe(200);
  return r.body.data;
};
const deTipo = async (tipo) => (await mirar()).find((h) => h.tipo === tipo);
/** Una pasada como si fuera otro día, solo con lo de esta prueba. */
const pasada = (dias) => service.pasadaDelDia(new Date(Date.now() + dias * 86_400_000));

beforeAll(async () => {
  for (const k of ['project', 'otro']) {
    ids[k] = (await one('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
      [`${MARCA} ${k}`, `${MARCA}-${k}`.toLowerCase(), `${MARCA}-${k}`])).id;
  }
  campus.id = ids.project;
  for (const [c, role] of [['admin', 'admin'], ['gestora', 'gestor']]) {
    const u = await one(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, email`, [`${MARCA} ${c}`, correo(c), role]);
    await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, ids.project]);
    ids[c] = u.id;
    T[c] = jwt.sign({ userId: u.id, email: u.email, role, roles_extra: [], customRoleId: null }, process.env.JWT_SECRET, { expiresIn: '1h' });
  }
});
beforeEach(async () => {
  sendEmail.mockClear();
  sendEmail.mockResolvedValue({ sent: true });
  vi.unstubAllGlobals();
  ponerModulos([{ clave: 'REVISION_FORMULARIOS_ACTIVA', encendido: true }]);
  await q('DELETE FROM form_templates WHERE project_id = ANY($1::int[])', [[ids.project, ids.otro]]);
  await q('DELETE FROM leads WHERE project_id = $1', [ids.project]);
  await q('DELETE FROM revision_formularios_exclusiones WHERE project_id = $1', [ids.project]);
  await q('DELETE FROM revision_formularios_pasadas');
  await q('DELETE FROM revision_formularios_avisados');
  const f = await forms.create({ project_id: ids.project, nombre: 'Web', kind: 'webhook' });
  ids.form = f.id;
  await q('UPDATE form_templates SET awaiting_sample = false WHERE id = $1', [ids.form]);
});
afterAll(async () => {
  ponerModulos([]);
  vi.unstubAllGlobals();
  await q('DELETE FROM form_templates WHERE project_id = ANY($1::int[])', [[ids.project, ids.otro]]);
  await q('DELETE FROM leads WHERE project_id = $1', [ids.project]);
  await q('DELETE FROM revision_formularios_pasadas');
  await q('DELETE FROM revision_formularios_avisados');
  await q('DELETE FROM user_projects WHERE project_id = $1', [ids.project]);
  await q('DELETE FROM user_activity_log WHERE user_id = ANY($1::int[])', [[ids.admin, ids.gestora]]).catch(() => {});
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [[ids.admin, ids.gestora]]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [[ids.project, ids.otro]]);
  await pool.end();
});

describe('qué encuentra', () => {
  it('un día sin envíos no es un fallo', async () => {
    expect(await mirar()).toEqual([]);
  });

  it('errores, sin los que entraron después ni los de hace un momento', async () => {
    await evento('error', correo('perdido'), 5);
    await evento('error', correo('reintento'), 5);
    await evento('success', correo('reintento'), 4);
    await evento('error', correo('amano'), 5);
    await lead(correo('amano'), 3);
    await evento('error', null, 6);
    await evento('error', correo('reciente'), 0.1);
    const h = await deTipo('errores');
    expect(h).toMatchObject({ cuantas: 2, formulario: 'Web' });
    expect(JSON.stringify(h)).not.toContain('cliente.test');
  });

  it('las exclusiones por página y por formulario entero', async () => {
    await evento('error', correo('profe'), 5, { page_url: 'https://web.test/profesores/' });
    expect(await deTipo('errores')).toBeTruthy();
    const r = await request.post(url('/exclusiones')).set(como('admin')).send({ tipo: 'pagina', valor: 'https://web.test/profesores' });
    expect(r.body.data.exclusiones).toHaveLength(1);
    expect(await mirar()).toEqual([]);
    await evento('error', correo('alumna'), 5, { page_url: 'https://web.test/curso' });
    expect(await deTipo('errores')).toMatchObject({ cuantas: 1 });
    await request.post(url('/exclusiones')).set(como('admin')).send({ tipo: 'formulario', form_template_id: ids.form });
    expect(await mirar()).toEqual([]);
    expect((await request.delete(url(`/exclusiones/${r.body.data.exclusiones[0].id}`)).set(como('admin'))).body.data.exclusiones).toHaveLength(1);
  });

  it('modo escucha más de 24 h, aunque se edite o se vuelva a pulsar; y la muestra que se comió', async () => {
    await forms.setListenMode(ids.form, true);
    expect(await mirar()).toEqual([]);
    await q(`UPDATE form_templates SET awaiting_since = NOW() - INTERVAL '30 hours' WHERE id = $1`, [ids.form]);
    await forms.setListenMode(ids.form, true);
    await forms.update(ids.form, { nombre: 'Web' });
    expect(await deTipo('escucha')).toBeTruthy();
    await evento('sample_captured', correo('muestra'), 2);
    await forms.saveSample(ids.form, {});
    const h = await mirar();
    expect(h.map((x) => x.tipo)).toEqual(['muestra']);
  });

  it('dobles: el mismo correo en 15 minutos, no en una hora', async () => {
    await lead(correo('lento'), 9); await lead(correo('lento'), 8);
    expect(await mirar()).toEqual([]);
    await lead(correo('doble'), 5); await lead(correo('doble').toUpperCase(), 4.9);
    expect(await deTipo('dobles')).toMatchObject({ cuantas: 1 });
  });
});

describe('el cruce con la web', () => {
  const web = (correos) => vi.stubGlobal('fetch', vi.fn(async (_u, o) => {
    const d = { version: 1, recuento: correos.length, sin_correo: 0, huellas: correos.map((c) => huellaDe(CLAVE, c)) };
    return new Response(JSON.stringify({ ...d, firma: firmarRespuesta(CLAVE, { ...d, nonce: o.headers['X-Crm-Nonce'] }) }), { status: 200 });
  }));
  const poner = (extra = {}) => request.put(url('/cruce')).set(como('admin'))
    .send({ form_template_id: ids.form, url: 'https://web.test/x', formularios_web: [], activo: true, clave: CLAVE, ...extra });

  it('dice cuántos no han entrado; la clave va cifrada y no vuelve', async () => {
    const r = await poner();
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain(CLAVE);
    expect((await one('SELECT clave_cifrada FROM revision_formularios_cruces WHERE project_id = $1', [ids.project])).clave_cifrada).not.toContain(CLAVE);
    expect((await poner({ clave: undefined })).status).toBe(200);
    await lead(correo('entro'), 5);
    web([correo('entro')]);
    expect(await mirar()).toEqual([]);
    web([correo('entro'), correo('nunca')]);
    expect(await deTipo('cruce')).toMatchObject({ cuantas: 1, en_la_web: 2 });
  });

  it('sin poder mirar la web, lo dice, y sigue con lo demás', async () => {
    await poner();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    await evento('error', correo('perdido'), 5);
    expect((await mirar()).map((h) => h.tipo).sort()).toEqual(['errores', 'sin_mirar']);
  });

  it('sin clave, con http o con un formulario de otro campus, no se guarda', async () => {
    expect((await poner({ clave: undefined })).body.code).toBe('FALTA_CLAVE');
    expect((await poner({ url: 'http://web.test/x' })).status).toBe(400);
    const ajeno = await forms.create({ project_id: ids.otro, nombre: 'Ajeno', kind: 'webhook' });
    expect((await poner({ form_template_id: ajeno.id })).status).toBe(404);
  });
});

describe('la pasada diaria', () => {
  it('apagada no hace nada', async () => {
    ponerModulos([]);
    expect(await pasada(0)).toBeNull();
    expect(await q('SELECT 1 FROM revision_formularios_pasadas')).toHaveLength(0);
  });

  it('una al día, y no repite el aviso hasta que hay algo nuevo', async () => {
    await evento('error', correo('uno'), 5);
    expect(await pasada(0)).toMatchObject({ avisado: true });
    expect(await pasada(0)).toBeNull();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(sendEmail.mock.calls[0][0])).not.toContain(correo('uno'));
    expect(await pasada(1)).toMatchObject({ avisado: false });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    await evento('error', correo('dos'), 4);
    expect(await pasada(2)).toMatchObject({ avisado: true });
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('si el correo no sale, queda fallida, y la siguiente lo vuelve a intentar y lo cuenta', async () => {
    await evento('error', correo('uno'), 5);
    sendEmail.mockResolvedValue({ sent: false, reason: 'HTTP_500' });
    await expect(pasada(0)).rejects.toThrow(/no salió/);
    expect((await one('SELECT estado FROM revision_formularios_pasadas')).estado).toBe('fallida');
    sendEmail.mockResolvedValue({ sent: true });
    expect(await pasada(1)).toMatchObject({ avisado: true });
    expect(sendEmail.mock.calls.at(-1)[0].textContent).toMatch(/la revisión no se completó el/);
  });
});

describe('quién puede', () => {
  it('con forms.edit y solo de su campus', async () => {
    expect((await request.get(url()).set(como('gestora'))).status).toBe(403);
    expect((await request.get(url('', ids.otro)).set(como('admin'))).status).toBe(403);
    const r = await request.get(url()).set(como('admin'));
    expect(r.body.data).toMatchObject({ encendida: true, exclusiones: [], cruce: null });
  });
});
