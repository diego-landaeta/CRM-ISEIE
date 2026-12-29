import {
  describe, it, expect, beforeAll, afterAll, afterEach, vi,
} from 'vitest';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * Zadarma por empresa (Diego, 23/12/2026: «tiene que ser por empresa»): la cuenta y
 * las extensiones se ponen una vez y valen en todos sus campus; lo que ya hubiera en
 * un solo campus se aprovecha; nadie toca la empresa de otro. Zadarma, simulada.
 */
const { default: pool } = await import('../src/shared/config/db.js');
const { default: zadarma } = await import('../src/modules/zadarma/index.js');
const { default: integraciones } = await import('../src/modules/integrations/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const app = express();
app.use(express.json());
app.use(zadarma.prefix, zadarma.router);
app.use(integraciones.prefix, integraciones.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `ZE${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const como = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' })}` });
const ids = { users: [], projects: [], issuers: [] };
let E1; let E2; let A; let B; let C; let ADMIN; let ANA; let EVA; let L_B;

const empresa = async (n) => {
  const [e] = await q('INSERT INTO invoice_issuers (razon_social, nif) VALUES ($1, $2) RETURNING id', [`${MARCA} ${n}`, `${MARCA}${n}`.slice(0, 20)]);
  ids.issuers.push(e.id); return e.id;
};
const campus = async (n, issuer) => {
  const [p] = await q('INSERT INTO projects (nombre, slug, webhook_api_key, sociedad_emisora_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [`${MARCA} ${n}`, `${MARCA}-${n}`.toLowerCase(), `${MARCA}-${n}`, issuer]);
  ids.projects.push(p.id); return p.id;
};
const persona = async (n, role, campusIds) => {
  const [u] = await q(`INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role`,
    [`${MARCA} ${n}`, `${n}@${MARCA}.test`.toLowerCase(), role]);
  ids.users.push(u.id);
  for (const p of campusIds) await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, p]);
  return u;
};
const conectados = async () => (await q(`SELECT project_id FROM project_integrations WHERE provider = 'zadarma' AND project_id = ANY($1::int[]) ORDER BY 1`, [ids.projects])).map((r) => r.project_id);
const extensionesDe = async (u) => Object.fromEntries((await q('SELECT project_id, zadarma_extension e FROM user_projects WHERE user_id = $1', [u.id])).map((r) => [r.project_id, r.e]));

beforeAll(async () => {
  E1 = await empresa('UNO'); E2 = await empresa('DOS');
  A = await campus('A', E1); B = await campus('B', E1); C = await campus('C', E2);
  ADMIN = await persona('Admin', 'admin', [A, B]);
  ANA = await persona('Ana', 'gestor', [A, B]);
  EVA = await persona('Eva', 'gestor', [B]);
  [{ id: L_B }] = await q('INSERT INTO leads (project_id, nombre, responsable_id, telefono) VALUES ($1, $2, $3, $4) RETURNING id', [B, `${MARCA} lead`, ANA.id, '+34 600 111 222']);
});
afterEach(() => { vi.unstubAllGlobals(); });
afterAll(async () => {
  await q('DELETE FROM llamadas_pedidas WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM leads WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM project_integrations WHERE project_id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  await q('DELETE FROM invoice_issuers WHERE id = ANY($1::int[])', [ids.issuers]);
});

describe('Zadarma, una cuenta por empresa', () => {
  it('lo puesto en UN campus sirve para toda la empresa sin volver a pegar las claves', async () => {
    const uno = await request.put('/api/integrations').set(como(ADMIN))
      .send({ projectId: A, provider: 'zadarma', active: true, api_key: 'clave-larga-1', api_secret: 'secreto-largo-1' });
    expect(uno.status).toBe(200);
    await q('UPDATE user_projects SET zadarma_extension = $1 WHERE user_id = $2 AND project_id = $3', ['101', ANA.id, A]);
    const antes = (await request.get('/api/zadarma/empresas').set(como(ADMIN))).body.data;
    expect(antes).toHaveLength(1);
    expect(antes[0]).toMatchObject({ issuer_id: E1, has_secret: true, faltan: [`${MARCA} B`] });

    const r = await request.put(`/api/zadarma/empresas/${E1}`).set(como(ADMIN)).send({ zona_horaria: 'Europe/Madrid' });
    expect(r.status).toBe(200);
    expect(r.body.data.faltan).toEqual([]);
    expect(JSON.stringify(r.body)).not.toMatch(/clave-larga-1|secreto-largo-1|_encrypted|_auth_tag/);
    expect(await conectados()).toEqual([A, B]);
    expect(await extensionesDe(ANA)).toEqual({ [A]: '101', [B]: '101' });
  });

  it('y se llama desde el otro campus con esa cuenta y esa extensión', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ status: 'success', from: '101', to: '34600111222', time: 1 }), { status: 200 }));
    vi.stubGlobal('fetch', f);
    const r = await request.post('/api/zadarma/llamar').set(como(ANA)).send({ lead_id: L_B });
    expect(r.status).toBe(200);
    expect(new URL(String(f.mock.calls[0][0])).searchParams.get('from')).toBe('101');
  });

  it('la prueba se hace una vez y vale para todos', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ status: 'success', balance: 5, currency: 'EUR' }), { status: 200 }));
    vi.stubGlobal('fetch', f);
    const r = await request.post(`/api/zadarma/empresas/${E1}/probar`).set(como(ADMIN));
    expect(r.body.data.ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    const st = await q(`SELECT DISTINCT last_test_status s FROM project_integrations WHERE provider = 'zadarma' AND project_id = ANY($1::int[])`, [[A, B]]);
    expect(st).toEqual([{ s: 'success' }]);
  });

  it('enseña las extensiones que hay en Zadarma, con su nombre y si están conectadas; las de otra empresa, 404', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const ruta = new URL(String(url)).pathname;
      const r = ruta.endsWith('/internal/') ? { numbers: [100, 101] }
        : ruta.endsWith('/100/info/') ? { name: 'Leo' }
          : ruta.endsWith('/100/status/') ? { is_online: 'true' }
            : ruta.endsWith('/101/status/') ? { is_online: 'false' } : null;
      return new Response(JSON.stringify(r ? { status: 'success', ...r } : { status: 'error', message: 'no' }), { status: r ? 200 : 400 });
    }));
    const r = await request.get(`/api/zadarma/empresas/${E1}/centralita`).set(como(ADMIN));
    expect(r.body.data).toEqual([
      { extension: '100', nombre: 'Leo', conectada: true },
      { extension: '101', nombre: null, conectada: false },
    ]);
    expect((await request.get(`/api/zadarma/empresas/${E2}/centralita`).set(como(ADMIN))).status).toBe(404);
  });

  it('cada persona sale una vez; su extensión va a sus campus y varias pueden compartirla', async () => {
    const lista = (await request.get(`/api/zadarma/empresas/${E1}/extensiones`).set(como(ADMIN))).body.data;
    expect(lista.filter((p) => p.user_id === ANA.id)).toEqual([expect.objectContaining({ extension: '101', incompleta: false })]);
    const poner = (extensiones) => request.put(`/api/zadarma/empresas/${E1}/extensiones`).set(como(ADMIN)).send({ extensiones });
    expect((await poner([{ user_id: EVA.id, extension: '101' }])).status).toBe(200);
    expect(await extensionesDe(ANA)).toEqual({ [A]: '101', [B]: '101' });
    expect(await extensionesDe(EVA)).toEqual({ [B]: '101' });
    expect((await poner([{ user_id: ANA.id, extension: '102' }, { user_id: EVA.id, extension: '101' }])).status).toBe(200);
    expect(await extensionesDe(ANA)).toEqual({ [A]: '102', [B]: '102' });
    expect(await extensionesDe(EVA)).toEqual({ [B]: '101' });
  });

  it('el aviso de saldo se pone en la tarjeta, no toca las claves y solo se vigila con correo', async () => {
    const { saldosQueSeVigilan } = await import('../src/modules/zadarma/zadarma.empresa.js');
    const mia = async () => (await saldosQueSeVigilan()).filter((c) => c.issuer_id === E1);
    const f = vi.fn(async () => new Response(JSON.stringify({ status: 'success', balance: 4.2, currency: 'EUR' }), { status: 200 }));
    vi.stubGlobal('fetch', f);
    expect(await mia()).toEqual([]);
    const poner = (b) => request.put(`/api/zadarma/empresas/${E1}`).set(como(ADMIN)).send(b);
    expect((await poner({ aviso_saldo_correo: 'esto no es un correo' })).status).toBe(400);
    const r = await poner({ aviso_saldo_correo: 'avisos@ejemplo.test' });
    expect(r.body.data).toMatchObject({ has_secret: true, aviso_saldo_correo: 'avisos@ejemplo.test', aviso_saldo_minimo: 5 });
    expect(await mia()).toEqual([expect.objectContaining({ correo: 'avisos@ejemplo.test', minimo: 5, saldo: 4.2, moneda: 'EUR' })]);
    // Guardar otra cosa no lo borra; vacío, sí.
    await poner({ zona_horaria: 'Europe/Madrid' });
    expect(await mia()).toHaveLength(1);
    await poner({ aviso_saldo_correo: '' });
    expect(await mia()).toEqual([]);
  });

  it('la empresa de otro: 404 y no se guarda nada; una gestora, 403', async () => {
    const r = await request.put(`/api/zadarma/empresas/${E2}`).set(como(ADMIN)).send({ api_key: 'clave-larga-2', api_secret: 'secreto-largo-2' });
    expect(r.status).toBe(404);
    expect(await conectados()).not.toContain(C);
    expect((await request.put(`/api/zadarma/empresas/${E1}`).set(como(ANA)).send({})).status).toBe(403);
  });

  it('una zona que no existe no se guarda; quitar la quita de todos sus campus', async () => {
    expect((await request.put(`/api/zadarma/empresas/${E1}`).set(como(ADMIN)).send({ zona_horaria: 'Europe/Madird' })).status).toBe(400);
    const r = await request.delete(`/api/zadarma/empresas/${E1}`).set(como(ADMIN));
    expect(r.body.data.has_secret).toBe(false);
    expect(await conectados()).toEqual([]);
    expect((await request.put(`/api/zadarma/empresas/${E1}`).set(como(ADMIN)).send({ api_key: 'solo-la-clave' })).status).toBe(400);
  });
});
