import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import supertest from 'supertest';
import app from '../src/app.js';
import pool from '../src/shared/config/db.js';
import { guardarOrigenDeLaPagina } from '../src/modules/widget/widget.pulsaciones.js';
import { navegadorDelAlta, limpiarIp } from '../src/modules/leads/canal.js';
import { createManualLead } from '../src/modules/leads/lead.service.js';

/**
 * CRM#1571, paso 1 (capturar), contra la base. Lo que la API de conversiones de
 * Meta usa para saber que una venta viene de su anuncio:
 *   · el `fbc` de los que entran por el botón de WhatsApp desde un anuncio
 *     (el `fbclid` iba en la página y se perdía);
 *   · la IP y el navegador que manda Elementor dentro del envío;
 *   · y la migración que rellena lo que ya hay.
 *
 *   cd backend && npx vitest run tests/capturaClics1571.test.js
 */

const request = supertest(app);
const DOMINIO = 'test-captura1571.com';
const SUFIJO = Date.now();
let proyecto;
let clave;
let n = 0;
const email = () => `c${(n += 1)}-${SUFIJO}@${DOMINIO}`;
const FBCLID = 'IwAR0abcDEF_ghi-1571xyz';
const UA = 'Mozilla/5.0 (prueba 1571)';

const alta = (datos) => request.post(`/api/leads/webhooks/${proyecto.slug}`).set('X-API-Key', clave).send({ nombre: 'Prueba 1571', ...datos });
const origen = async (correo) => (await pool.query(
  `SELECT lu.* FROM lead_utms lu JOIN leads l ON l.id = lu.lead_id WHERE l.email = $1`, [correo])).rows[0];

beforeAll(async () => {
  // La base de ISEIE (y la de la CI) no trae datos de ejemplo: un campus PROPIO,
  // como en ttclid1246, que no se borra al acabar (otras pruebas en paralelo).
  const slug = `captura1571-${Date.now().toString(36)}`;
  const { rows: [p] } = await pool.query(
    'INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $1, $2) RETURNING id, slug, webhook_api_key',
    [slug, `${slug}-key`]);
  proyecto = p;
  clave = p.webhook_api_key;
});

afterAll(async () => {
  const ids = `(SELECT id FROM leads WHERE email LIKE '%@${DOMINIO}')`;
  for (const t of ['lead_utms', 'lead_interactions', 'lead_reminders', 'lead_status_history']) {
    await pool.query(`DELETE FROM ${t} WHERE lead_id IN ${ids}`).catch(() => {});
  }
  await pool.query(`DELETE FROM leads WHERE email LIKE '%@${DOMINIO}'`).catch(() => {});
  await pool.end();
});

describe('limpiarIp y navegadorDelAlta', () => {
  it('IP v4 y v6 válidas; lo demás, null', () => {
    expect(limpiarIp(' 83.45.120.7 ')).toBe('83.45.120.7');
    expect(limpiarIp('2a02:9130:84a3::1')).toBe('2a02:9130:84a3::1');
    for (const malo of ['999.1.1.1', 'hola', '', null, 'x'.repeat(60), '1.2.3']) expect(limpiarIp(malo)).toBeNull();
  });
  it('el campo con nombre manda; si no, los de Elementor', () => {
    expect(navegadorDelAlta({ client_ip: '1.2.3.4', custom_fields: { 'Remote IP': '5.6.7.8' } }).client_ip).toBe('1.2.3.4');
    expect(navegadorDelAlta({ custom_fields: { 'Remote IP': '5.6.7.8', 'User Agent': UA } })).toEqual({ client_ip: '5.6.7.8', user_agent: UA });
    expect(navegadorDelAlta({})).toEqual({ client_ip: null, user_agent: null });
  });
});

describe('el webhook guarda la IP, el navegador y el _fbp', () => {
  it('de los campos de Elementor que llegan en custom_fields', async () => {
    const correo = email();
    const res = await alta({ email: correo, custom_fields: { 'Remote IP': '83.45.120.7', 'User Agent': UA, form_name: 'Prueba' } });
    expect(res.status).toBe(201);
    expect(await origen(correo)).toMatchObject({ client_ip: '83.45.120.7', user_agent: UA });
  });
  it('como campos sueltos, con el _fbp validado', async () => {
    const correo = email();
    await alta({ email: correo, client_ip: '2a02:9130:84a3::1', user_agent: UA, fbp: 'fb.1.1765000000000.123456789' });
    expect(await origen(correo)).toMatchObject({ client_ip: '2a02:9130:84a3::1', fbp: 'fb.1.1765000000000.123456789' });
  });
  it('una IP rota o un _fbp que no es de Meta no tumban el alta: se quedan sin guardar', async () => {
    const correo = email();
    const res = await alta({ email: correo, client_ip: 'no-es-ip', fbp: '<script>' });
    expect(res.status).toBe(201);
    expect(await origen(correo)).toMatchObject({ client_ip: null, fbp: null });
  });
});

describe('el botón de WhatsApp guarda el fbclid de la página como fbc', () => {
  it('con la hora de la pulsación, y de un anuncio pagado pasa a «Meta · WhatsApp»', async () => {
    const correo = email();
    await alta({ email: correo, telefono: '+34600157101', canal: 'whatsapp' });
    const { lead_id: id } = await origen(correo);
    const cuando = new Date('2026-12-15T10:00:00Z');
    const pagina = `https://web.test/curso/?utm_source=fb&utm_medium=paid&fbclid=${FBCLID}`;
    expect(await guardarOrigenDeLaPagina(id, pagina, { cuando })).toBe(true);
    expect(await origen(correo)).toMatchObject({ fbc: `fb.1.${cuando.getTime()}.${FBCLID}`, canal_detectado: 'meta_whatsapp', utm_source: 'fb' });
  });
  it('un enlace de Instagram sin pagar sigue siendo WhatsApp', async () => {
    const correo = email();
    await alta({ email: correo, telefono: '+34600157109', canal: 'whatsapp' });
    const { lead_id: id } = await origen(correo);
    await guardarOrigenDeLaPagina(id, `https://web.test/curso/?utm_source=ig&utm_medium=social&fbclid=${FBCLID}`);
    expect(await origen(correo)).toMatchObject({ canal_detectado: 'whatsapp', utm_source: 'ig' });
  });
  it('no pisa un fbc que ya estaba', async () => {
    const correo = email();
    await alta({ email: correo, telefono: '+34600157102', canal: 'whatsapp', landing_url: `https://web.test/a/?fbclid=PRIMERO1571abc` });
    const { lead_id: id, fbc } = await origen(correo);
    expect(fbc).toMatch(/\.PRIMERO1571abc$/);
    await guardarOrigenDeLaPagina(id, `https://web.test/b/?fbclid=${FBCLID}`);
    expect((await origen(correo)).fbc).toBe(fbc);
  });
});

describe('la migración rellena lo que ya había', () => {
  it('fbc con la hora del alta, IP y navegador de Elementor; nada que no esté vacío', async () => {
    const [mig] = ['386', '396'].map((m) => { try { return readFileSync(new URL(`../migrations/${m}_captura_clics_meta.sql`, import.meta.url), 'utf8'); } catch { return null; } }).filter(Boolean);
    expect(mig).toBeTruthy();
    const a = email(); const b = email();
    await alta({ email: a, telefono: '+34600157103', canal: 'whatsapp' });
    await alta({ email: b, telefono: '+34600157104', canal: 'whatsapp', client_ip: '9.9.9.9' });
    const { lead_id: ia } = await origen(a);
    const { lead_id: ib } = await origen(b);
    // Como estaban antes del arreglo: la página con fbclid, el fbc vacío y Elementor en custom_fields.
    await pool.query(`UPDATE lead_utms SET landing_url = $2, fbc = NULL, client_ip = NULL, user_agent = NULL WHERE lead_id = $1`,
      [ia, `https://web.test/c/?utm_source=fb&fbclid=${FBCLID}&utm_id=1`]);
    await pool.query(`UPDATE leads SET custom_fields = $2 WHERE id = ANY($1)`, [[ia, ib], JSON.stringify({ 'Remote IP': '83.45.120.7', 'User Agent': UA })]);
    const { rows: [l] } = await pool.query('SELECT created_at FROM leads WHERE id = $1', [ia]);
    await pool.query(mig);
    expect(await origen(a)).toMatchObject({ fbc: `fb.1.${new Date(l.created_at).getTime()}.${FBCLID}`, client_ip: '83.45.120.7', user_agent: UA, canal_detectado: 'whatsapp' });
    // La IP que ya tenía no se toca.
    expect((await origen(b)).client_ip).toBe('9.9.9.9');
    // Y dos veces seguidas no cambia nada.
    const antes = await origen(a);
    await pool.query(mig);
    expect(await origen(a)).toEqual(antes);
  });
});

describe('el alta a mano cruza la última pulsación del botón', () => {
  // Con «Meta · WhatsApp» no se cruzaba, y la pulsación se la llevaba la siguiente alta.
  it.each([['whatsapp', '+34600157131'], ['meta_whatsapp', '+34600157132']])('con el canal «%s»', async (canal, telefono) => {
    const { rows: [gestora] } = await pool.query(
      `INSERT INTO users (nombre, email, role, password_hash) VALUES ('Gestora 1571', $1, 'gestor', 'x') RETURNING id`, [email()]);
    await pool.query('INSERT INTO user_projects (user_id, project_id) VALUES ($1, $2)', [gestora.id, proyecto.id]);
    const { rows: [pulsacion] } = await pool.query(
      `INSERT INTO widget_pulsaciones (project_id, user_id, pagina) VALUES ($1, $2, 'https://web.test/curso/?utm_source=fb&utm_medium=paid') RETURNING id`,
      [proyecto.id, gestora.id]);
    try {
      const { lead_id: leadId } = await createManualLead(
        { project_id: proyecto.id, nombre: 'Alta 1571', email: email(), telefono, canal },
        { creatorUser: { userId: gestora.id, role: 'gestor' } });
      const { rows: [p] } = await pool.query('SELECT lead_id FROM widget_pulsaciones WHERE id = $1', [pulsacion.id]);
      expect(p.lead_id).toBe(leadId);
      const { rows: [lu] } = await pool.query('SELECT canal_detectado::text AS canal, utm_source FROM lead_utms WHERE lead_id = $1', [leadId]);
      expect(lu).toEqual({ canal: 'meta_whatsapp', utm_source: 'fb' });
    } finally {
      await pool.query('DELETE FROM widget_pulsaciones WHERE id = $1', [pulsacion.id]);
      await pool.query('UPDATE leads SET responsable_id = NULL WHERE responsable_id = $1', [gestora.id]);
      await pool.query('DELETE FROM user_projects WHERE user_id = $1', [gestora.id]);
      await pool.query('DELETE FROM users WHERE id = $1', [gestora.id]).catch(() => {});
    }
  });
});
