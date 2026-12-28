import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pool from '../src/shared/config/db.js';
import { apuntarAnuncio, anuncioAlProspecto } from '../src/modules/whatsapp/chat.model.js';

/**
 * CRM#1571, contra la base: el anuncio queda en la conversación (manda el clic
 * más reciente) y pasa al origen del prospecto sin pisar lo que ya había.
 */

const SUF = Date.now();
const INST = `prueba1571-${SUF}`;
let proyecto;
const leads = [];
const convs = [];

const nuevoLead = async (conUtms) => {
  const { rows: [l] } = await pool.query(
    `INSERT INTO leads (project_id, nombre, email) VALUES ($1, 'Prueba ctwa', $2) RETURNING id`,
    [proyecto, `ctwa${leads.length}-${SUF}@test-ctwa1571.com`]);
  leads.push(l.id);
  if (conUtms) await pool.query(`INSERT INTO lead_utms (lead_id, canal_detectado, meta_ad_id) VALUES ($1, 'meta_ads', '999')`, [l.id]);
  return l.id;
};
const nuevaConv = async (leadId = null) => {
  const { rows: [c] } = await pool.query(
    `INSERT INTO wa_conversaciones (instancia, jid, telefono, lead_id, project_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [INST, `34600${convs.length}${String(SUF).slice(-5)}@s.whatsapp.net`, `+34600${convs.length}`, leadId, proyecto]);
  convs.push(c.id);
  return c.id;
};
const conv = async (id) => (await pool.query('SELECT * FROM wa_conversaciones WHERE id = $1', [id])).rows[0];
const origen = async (leadId) => (await pool.query('SELECT * FROM lead_utms WHERE lead_id = $1', [leadId])).rows[0];
const ANUNCIO = { ctwaClid: 'CLIC-NUEVO', anuncioId: '1202', url: 'https://fb.me/x', titulo: 'Anuncio' };

beforeAll(async () => {
  const { rows: [p] } = await pool.query(
    `INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $1, $2) RETURNING id`, [`ctwa1571-${SUF.toString(36)}`, `ctwa1571-${SUF.toString(36)}-key`]);
  proyecto = p.id;
});

afterAll(async () => {
  await pool.query('DELETE FROM wa_conversaciones WHERE id = ANY($1)', [convs]);
  await pool.query('DELETE FROM lead_utms WHERE lead_id = ANY($1)', [leads]);
  await pool.query('DELETE FROM leads WHERE id = ANY($1)', [leads]);
  await pool.query('DELETE FROM projects WHERE id = $1', [proyecto]).catch(() => {});
  await pool.end();
});

describe('el anuncio en la conversación', () => {
  it('manda el clic más reciente; uno más viejo no lo pisa', async () => {
    const id = await nuevaConv();
    await apuntarAnuncio(id, { ...ANUNCIO, ctwaClid: 'CLIC-1' }, new Date('2026-12-10T10:00:00Z'));
    await apuntarAnuncio(id, { ...ANUNCIO, ctwaClid: 'CLIC-2' }, new Date('2026-12-12T10:00:00Z'));
    await apuntarAnuncio(id, { ...ANUNCIO, ctwaClid: 'CLIC-VIEJO' }, new Date('2026-12-01T10:00:00Z'));
    expect((await conv(id)).anuncio_ctwa_clid).toBe('CLIC-2');
  });
  it('un anuncio sin clic no borra el que lo tenía; el que llega después con clic, sí manda', async () => {
    const id = await nuevaConv();
    await apuntarAnuncio(id, { ...ANUNCIO, ctwaClid: 'CLIC-1' }, new Date('2026-12-10T10:00:00Z'));
    await apuntarAnuncio(id, { ...ANUNCIO, ctwaClid: null, anuncioId: '7777' }, new Date('2026-12-12T10:00:00Z'));
    expect(await conv(id)).toMatchObject({ anuncio_ctwa_clid: 'CLIC-1', anuncio_id: '1202' });
    await apuntarAnuncio(id, { ...ANUNCIO, ctwaClid: 'CLIC-3', anuncioId: '8888' }, new Date('2026-12-13T10:00:00Z'));
    expect(await conv(id)).toMatchObject({ anuncio_ctwa_clid: 'CLIC-3', anuncio_id: '8888' });
  });
});

describe('del chat al origen del prospecto', () => {
  it('sin fila de origen: nace como Meta · WhatsApp, con el clic y el anuncio', async () => {
    const lead = await nuevoLead(false);
    const id = await nuevaConv(lead);
    await apuntarAnuncio(id, ANUNCIO);
    expect(await anuncioAlProspecto(id)).toBe(true);
    expect(await origen(lead)).toMatchObject({ canal_detectado: 'meta_whatsapp', ctwa_clid: 'CLIC-NUEVO', meta_ad_id: '1202' });
    // Ya llevado: la segunda vez no hace nada.
    expect(await anuncioAlProspecto(id)).toBe(false);
  });
  it('con origen: pone el clic y NO pisa el anuncio ni el canal que ya tenía', async () => {
    const lead = await nuevoLead(true);
    const id = await nuevaConv(lead);
    await apuntarAnuncio(id, ANUNCIO);
    await anuncioAlProspecto(id);
    expect(await origen(lead)).toMatchObject({ canal_detectado: 'meta_ads', ctwa_clid: 'CLIC-NUEVO', meta_ad_id: '999' });
  });
  it.each([['entró con el anuncio', '1 hour', 'meta_whatsapp'], ['entró hace meses y vuelve', '90 days', 'whatsapp']])(
    'uno de «whatsapp» que %s', async (_, hace, canal) => {
      const lead = await nuevoLead(false);
      await pool.query('UPDATE leads SET created_at = NOW() - $2::interval WHERE id = $1', [lead, hace]);
      await pool.query(`INSERT INTO lead_utms (lead_id, canal_detectado) VALUES ($1, 'whatsapp')`, [lead]);
      const id = await nuevaConv(lead);
      await apuntarAnuncio(id, ANUNCIO);
      expect(await anuncioAlProspecto(id)).toBe(true);
      expect(await origen(lead)).toMatchObject({ canal_detectado: canal, ctwa_clid: 'CLIC-NUEVO' });
    });
  it('un anuncio sin clic también lleva el prospecto a Meta · WhatsApp', async () => {
    const lead = await nuevoLead(false);
    const id = await nuevaConv(lead);
    await apuntarAnuncio(id, { ...ANUNCIO, ctwaClid: null });
    expect(await anuncioAlProspecto(id)).toBe(true);
    expect(await origen(lead)).toMatchObject({ canal_detectado: 'meta_whatsapp', ctwa_clid: null, meta_ad_id: '1202' });
  });
  it('sin prospecto no hace nada', async () => {
    const id = await nuevaConv(null);
    await apuntarAnuncio(id, ANUNCIO);
    expect(await anuncioAlProspecto(id)).toBe(false);
  });
});
