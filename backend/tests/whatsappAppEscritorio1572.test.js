import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';

/**
 * La app de escritorio de WhatsApp (CRM#1572), contra la base de verdad.
 *
 * Lo que se defiende:
 *   · la clave: solo con el aviso aceptado, una viva por persona (generar otra
 *     anula la anterior), y sin «Usar su WhatsApp» no hay clave;
 *   · la entrada de la app: sin clave o con una anulada, 401; si a la persona
 *     se la desactiva, 403 aunque la clave siga viva;
 *   · el lote entra en las tablas de siempre, en la instancia de la persona y
 *     unido al prospecto por el teléfono; repetirlo no duplica nada;
 *   · el CRM pide los archivos que le faltan, la app los sube, y no se pide
 *     dos veces; nunca se cuelga un archivo en un mensaje de otra persona;
 *   · el latido y el fin del envío salen en «mi app» y en la vista del equipo.
 *
 *   npx vitest run tests/whatsappAppEscritorio1572.test.js
 */

const SUBIDAS = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-app-1572-'));
process.env.UPLOADS_DIR = SUBIDAS;

const { default: pool } = await import('../src/shared/config/db.js');
const { default: modulo } = await import('../src/modules/whatsapp-app/index.js');
const { errorHandler } = await import('../src/shared/middleware/errorHandler.js');

const app = express();
app.use('/api/whatsapp-app/app/adjunto', express.raw({ type: () => true, limit: '19mb' }));
app.use(express.json({ limit: '5mb' }));
app.use(modulo.prefix, modulo.router);
app.use(errorHandler);
const request = supertest(app);

const MARCA = `WAPP${Date.now().toString(36)}`;
const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const ids = { users: [], projects: [], leads: [] };
let P; let GESTORA; let OTRA; let TUTOR; let SUPER;
const jwtDe = (u) => jwt.sign({ userId: u.id, role: u.role }, process.env.JWT_SECRET, { expiresIn: '10m' });
const conSesion = (u) => ({ Authorization: `Bearer ${jwtDe(u)}` });
const conClave = (k) => ({ Authorization: `Bearer ${k}` });

async function persona(nombre, role) {
  const [u] = await q(
    `INSERT INTO users (nombre, email, password_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id, role, nombre`,
    [`${MARCA} ${nombre}`, `${nombre.toLowerCase()}@${MARCA.toLowerCase()}.test`, role]);
  ids.users.push(u.id);
  await q('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [u.id, P]);
  return u;
}

// Un número inventado que no choca con nada: 34 + 9 cifras que empiezan por 6.
const TEL = `6${String(Date.now()).slice(-8)}`;
const JID = `34${TEL}@s.whatsapp.net`;
let n = 0;
const texto = (t, { fromMe = false } = {}) => ({
  key: { id: `${MARCA}-T${++n}`, remoteJid: JID, fromMe },
  message: { conversation: t }, pushName: fromMe ? 'Yo' : 'Ana Prueba',
  // Uno por segundo: con la misma hora, el orden de dos mensajes en la base es al azar.
  messageTimestamp: Math.floor(Date.now() / 1000) - 3600 + n,
});
const foto = () => ({
  key: { id: `${MARCA}-F${++n}`, remoteJid: JID, fromMe: false },
  message: { imageMessage: { mimetype: 'image/jpeg', caption: 'el justificante' } },
  pushName: 'Ana Prueba', messageTimestamp: Math.floor(Date.now() / 1000) - 1800,
});

beforeAll(async () => {
  const [p] = await q(`INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id`, [`${MARCA} Campus`, MARCA.toLowerCase(), `k-${MARCA}`]);
  P = p.id; ids.projects.push(P);
  GESTORA = await persona('Gestora', 'gestor');
  OTRA = await persona('Otra', 'gestor');
  TUTOR = await persona('Tutor', 'tutor');
  SUPER = await persona('Super', 'superadmin');
  const [l] = await q(
    `INSERT INTO leads (project_id, nombre, telefono, responsable_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [P, `${MARCA} Ana`, `+34 ${TEL}`, GESTORA.id]);
  ids.leads.push(l.id);
});

afterAll(async () => {
  await q(`DELETE FROM wa_conversaciones WHERE instancia = ANY($1::text[])`, [ids.users.map((id) => `crm-u${id}`)]);
  await q('DELETE FROM wa_consentimientos WHERE user_id = ANY($1::int[])', [ids.users]).catch(() => {});
  await q('DELETE FROM leads WHERE id = ANY($1::int[])', [ids.leads]);
  await q('DELETE FROM user_projects WHERE user_id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM users WHERE id = ANY($1::int[])', [ids.users]);
  await q('DELETE FROM projects WHERE id = ANY($1::int[])', [ids.projects]);
  fs.rmSync(SUBIDAS, { recursive: true, force: true });
  await pool.end();
});

let CLAVE;

describe('la clave de la app', () => {
  it('sin aceptar el aviso no se genera', async () => {
    const r = await request.post('/api/whatsapp-app/clave').set(conSesion(GESTORA)).send({});
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('FALTA_CONSENTIMIENTO');
  });

  it('con el aviso, sale una vez y queda apuntado el consentimiento', async () => {
    const r = await request.post('/api/whatsapp-app/clave').set(conSesion(GESTORA)).send({ enterado: true });
    expect(r.status).toBe(201);
    expect(r.body.data.clave).toMatch(/^wap_[A-Za-z0-9_-]{40,60}$/);
    CLAVE = r.body.data.clave;
    const [c] = await q('SELECT token_hash, prefijo FROM wa_app_claves WHERE user_id = $1 AND revoked_at IS NULL', [GESTORA.id]);
    expect(c.token_hash).not.toContain(CLAVE);
    expect(CLAVE.startsWith(c.prefijo)).toBe(true);
    const cons = await q('SELECT 1 FROM wa_consentimientos WHERE user_id = $1', [GESTORA.id]).catch(() => [{}]);
    expect(cons.length).toBeGreaterThan(0);
  });

  it('generar otra anula la anterior', async () => {
    const vieja = CLAVE;
    const r = await request.post('/api/whatsapp-app/clave').set(conSesion(GESTORA)).send({ enterado: true });
    CLAVE = r.body.data.clave;
    expect((await request.get('/api/whatsapp-app/app/yo').set(conClave(vieja))).status).toBe(401);
    expect((await request.get('/api/whatsapp-app/app/yo').set(conClave(CLAVE))).status).toBe(200);
    const vivas = await q('SELECT 1 FROM wa_app_claves WHERE user_id = $1 AND revoked_at IS NULL', [GESTORA.id]);
    expect(vivas).toHaveLength(1);
  });

  it('un tutor no tiene WhatsApp: no hay clave para él', async () => {
    const r = await request.post('/api/whatsapp-app/clave').set(conSesion(TUTOR)).send({ enterado: true });
    expect(r.status).toBe(403);
  });
});

describe('entrar con el usuario del CRM', () => {
  const PASE = `pase-${MARCA}`;
  const correo = (n) => `${n}@${MARCA.toLowerCase()}.test`;
  const entrar = (email, password) => request.post('/api/whatsapp-app/app/entrar').send({ email, password });

  beforeAll(async () => {
    const hash = await bcrypt.hash(PASE, 4);
    await q('UPDATE users SET password_hash = $1 WHERE id = ANY($2::int[])', [hash, [OTRA.id, TUTOR.id]]);
  });

  it('con su correo y su contraseña, la app queda unida a su perfil', async () => {
    const r = await entrar(correo('Otra').toUpperCase(), PASE);
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ id: OTRA.id, instancia: `crm-u${OTRA.id}` });
    expect(r.body.data).not.toHaveProperty('password_hash');
    const yo = await request.get('/api/whatsapp-app/app/yo').set(conClave(r.body.data.clave));
    expect(yo.body.data.id).toBe(OTRA.id);
  });

  it('contraseña mala o correo que no existe: el mismo 401 y ninguna clave', async () => {
    const [{ n: antes }] = await q('SELECT count(*)::int n FROM wa_app_claves WHERE user_id = $1', [OTRA.id]);
    const mala = await entrar(correo('otra'), 'no-es');
    const nadie = await entrar(correo('nadie'), PASE);
    expect([mala.status, nadie.status]).toEqual([401, 401]);
    expect(mala.body.error).toBe(nadie.body.error);
    const [{ n: despues }] = await q('SELECT count(*)::int n FROM wa_app_claves WHERE user_id = $1', [OTRA.id]);
    expect(despues).toBe(antes);
  });

  it('faltan datos: 400', async () => {
    expect((await entrar('esto-no-es-un-correo', PASE)).status).toBe(400);
    expect((await entrar(correo('otra'), '')).status).toBe(400);
  });

  it('quien no usa WhatsApp o está de baja no entra: 403', async () => {
    expect((await entrar(correo('tutor'), PASE)).status).toBe(403);
    await q('UPDATE users SET active = false WHERE id = $1', [OTRA.id]);
    const r = await entrar(correo('otra'), PASE);
    await q('UPDATE users SET active = true WHERE id = $1', [OTRA.id]);
    expect(r.status).toBe(403);
  });

  it('cerrar la sesión anula su clave', async () => {
    const { body } = await entrar(correo('otra'), PASE);
    expect((await request.post('/api/whatsapp-app/app/salir').set(conClave(body.data.clave))).status).toBe(200);
    expect((await request.get('/api/whatsapp-app/app/yo').set(conClave(body.data.clave))).status).toBe(401);
  });
});

describe('la entrada de la app', () => {
  it('sin clave o con una inventada, 401', async () => {
    expect((await request.get('/api/whatsapp-app/app/yo')).status).toBe(401);
    expect((await request.get('/api/whatsapp-app/app/yo').set(conClave(`wap_${'x'.repeat(43)}`))).status).toBe(401);
  });

  it('dice de quién es y su instancia', async () => {
    const r = await request.get('/api/whatsapp-app/app/yo').set(conClave(CLAVE));
    expect(r.body.data).toMatchObject({ id: GESTORA.id, instancia: `crm-u${GESTORA.id}` });
  });

  it('si se desactiva a la persona, la clave deja de entrar aunque siga viva', async () => {
    await q('UPDATE users SET active = false WHERE id = $1', [GESTORA.id]);
    const r = await request.get('/api/whatsapp-app/app/yo').set(conClave(CLAVE));
    await q('UPDATE users SET active = true WHERE id = $1', [GESTORA.id]);
    expect(r.status).toBe(403);
  });
});

describe('los chats que manda la app', () => {
  let FOTO;

  it('el lote entra en la instancia de la persona, unido al prospecto, y pide la foto', async () => {
    FOTO = foto();
    const r = await request.post('/api/whatsapp-app/app/lote').set(conClave(CLAVE))
      .send({ mensajes: [texto('Hola, quería información'), texto('Claro, te cuento', { fromMe: true }), FOTO] });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ guardados: 3, ignorados: 0 });
    expect(r.body.data.faltanArchivos).toEqual([{ waId: FOTO.key.id, jid: JID }]);
    const [c] = await q('SELECT id, lead_id, instancia FROM wa_conversaciones WHERE instancia = $1 AND jid = $2', [`crm-u${GESTORA.id}`, JID]);
    expect(c.lead_id).toBe(ids.leads[0]);
    const m = await q('SELECT direccion, tipo FROM wa_mensajes WHERE conversacion_id = $1 ORDER BY ts', [c.id]);
    expect(m.map((x) => x.direccion)).toEqual(['entrante', 'saliente', 'entrante']);
    expect(m[2].tipo).toBe('imagen');
  });

  it('mandar el mismo lote otra vez no duplica nada', async () => {
    const [c] = await q('SELECT id FROM wa_conversaciones WHERE instancia = $1 AND jid = $2', [`crm-u${GESTORA.id}`, JID]);
    const antes = (await q('SELECT count(*)::int AS n FROM wa_mensajes WHERE conversacion_id = $1', [c.id]))[0].n;
    await request.post('/api/whatsapp-app/app/lote').set(conClave(CLAVE)).send({ mensajes: [FOTO] });
    const despues = (await q('SELECT count(*)::int AS n FROM wa_mensajes WHERE conversacion_id = $1', [c.id]))[0].n;
    expect(despues).toBe(antes);
  });

  it('la foto se sube y ya no se vuelve a pedir', async () => {
    const r = await request.put(`/api/whatsapp-app/app/adjunto?waId=${encodeURIComponent(FOTO.key.id)}&jid=${encodeURIComponent(JID)}`)
      .set(conClave(CLAVE)).set('Content-Type', 'image/jpeg').send(Buffer.from('jpeg-de-prueba'));
    expect(r.status).toBe(201);
    const [m] = await q('SELECT media_url, media_mime FROM wa_mensajes WHERE id = $1', [r.body.data.mensajeId]);
    expect(m.media_url).toMatch(new RegExp(`^whatsapp/crm-u${GESTORA.id}/.+\\.jpg$`));
    expect(fs.readFileSync(path.join(SUBIDAS, m.media_url), 'utf8')).toBe('jpeg-de-prueba');
    const otra = await request.put(`/api/whatsapp-app/app/adjunto?waId=${encodeURIComponent(FOTO.key.id)}&jid=${encodeURIComponent(JID)}`)
      .set(conClave(CLAVE)).set('Content-Type', 'image/jpeg').send(Buffer.from('otra'));
    expect(otra.status).toBe(200);
    expect(otra.body.data.yaEstaba).toBe(true);
    const lote = await request.post('/api/whatsapp-app/app/lote').set(conClave(CLAVE)).send({ mensajes: [FOTO] });
    expect(lote.body.data.faltanArchivos).toEqual([]);
  });

  it('un documento .json se guarda como archivo, no se lee como JSON', async () => {
    const doc = {
      key: { id: `${MARCA}-D${++n}`, remoteJid: JID, fromMe: false },
      message: { documentMessage: { mimetype: 'application/json', fileName: 'datos.json' } },
      messageTimestamp: Math.floor(Date.now() / 1000) - 60,
    };
    await request.post('/api/whatsapp-app/app/lote').set(conClave(CLAVE)).send({ mensajes: [doc] });
    const r = await request.put(`/api/whatsapp-app/app/adjunto?waId=${encodeURIComponent(doc.key.id)}&jid=${encodeURIComponent(JID)}&nombre=datos.json`)
      .set(conClave(CLAVE)).set('Content-Type', 'application/json').send('{"a":1}');
    expect(r.status).toBe(201);
  });

  it('nunca se cuelga un archivo en un mensaje de otra persona', async () => {
    const rOtra = await request.post('/api/whatsapp-app/clave').set(conSesion(OTRA)).send({ enterado: true });
    const r = await request.put(`/api/whatsapp-app/app/adjunto?waId=${encodeURIComponent(FOTO.key.id)}&jid=${encodeURIComponent(JID)}`)
      .set(conClave(rOtra.body.data.clave)).set('Content-Type', 'image/jpeg').send(Buffer.from('intruso'));
    expect(r.status).toBe(404);
  });

  it('un archivo que no se puede mandar queda marcado y no se vuelve a pedir', async () => {
    const grande = foto();
    const l = await request.post('/api/whatsapp-app/app/lote').set(conClave(CLAVE)).send({ mensajes: [grande] });
    expect(l.body.data.faltanArchivos).toHaveLength(1);
    const r = await request.post('/api/whatsapp-app/app/sin-archivo').set(conClave(CLAVE))
      .send({ waId: grande.key.id, jid: JID, motivo: 'demasiado_grande' });
    expect(r.status).toBe(200);
    const otra = await request.post('/api/whatsapp-app/app/lote').set(conClave(CLAVE)).send({ mensajes: [grande] });
    expect(otra.body.data.faltanArchivos).toEqual([]);
  });

  it('un lote vacío o con más de 500 mensajes, 400', async () => {
    expect((await request.post('/api/whatsapp-app/app/lote').set(conClave(CLAVE)).send({ mensajes: [] })).status).toBe(400);
    const muchos = Array.from({ length: 501 }, () => texto('x'));
    expect((await request.post('/api/whatsapp-app/app/lote').set(conClave(CLAVE)).send({ mensajes: muchos })).status).toBe(400);
  });
});

describe('cómo va la app', () => {
  it('el latido y el fin del envío salen en «mi app»', async () => {
    await request.post('/api/whatsapp-app/app/latido').set(conClave(CLAVE))
      .send({ version: '1.0.0', equipo: 'PC-PRUEBA', vinculada: true, numero: '34600000000' });
    await request.post('/api/whatsapp-app/app/fin-envio').set(conClave(CLAVE)).send({ mensajes: 3, archivos: 1 });
    const r = await request.get('/api/whatsapp-app/mia').set(conSesion(GESTORA));
    expect(r.body.data).toMatchObject({
      version: '1.0.0', equipo: 'PC-PRUEBA', vinculada: true, ultimo_envio_mensajes: 3, ultimo_envio_archivos: 1,
    });
    expect(r.body.data.prefijo).toBe(CLAVE.slice(0, 10));
    expect(r.body.data).not.toHaveProperty('token_hash');
  });

  it('quien supervisa ve las de todas; una gestora no entra', async () => {
    const r = await request.get('/api/whatsapp-app/equipo').set(conSesion(SUPER));
    expect(r.status).toBe(200);
    expect(r.body.data.map((x) => x.user_id)).toEqual(expect.arrayContaining([GESTORA.id, OTRA.id]));
    expect((await request.get('/api/whatsapp-app/equipo').set(conSesion(GESTORA))).status).toBe(403);
  });

  it('anular la clave la deja fuera y marca la app como no vinculada', async () => {
    await request.delete('/api/whatsapp-app/clave').set(conSesion(GESTORA));
    expect((await request.get('/api/whatsapp-app/app/yo').set(conClave(CLAVE))).status).toBe(401);
    const r = await request.get('/api/whatsapp-app/mia').set(conSesion(GESTORA));
    expect(r.body.data).toMatchObject({ prefijo: null, vinculada: false });
  });
});
