import { describe, it, expect, beforeAll } from 'vitest';

/**
 * Prospectos de Meta que se quedaban sin su conjunto de anuncios, contra la base
 * local. Cuatro fugas:
 *
 *   1. El anuncio de clic a WhatsApp (Meta solo dice el anuncio) y el de Make con
 *      el anuncio sin sincronizar: el relleno exigía que no hubiera NADA apuntado.
 *   2. Los que ya tenían la campaña (sincronizada antes que su anuncio nuevo).
 *   3. El webhook con token: perdía `utm_term` y `utm_content`.
 *   4. El mismo envío de un formulario instantáneo entregado dos veces: otro prospecto.
 *
 * Todo cuelga de un campus de prueba con nombre único en cada pasada.
 */

const { query } = await import('../src/shared/config/db.js');
const leadService = await import('../src/modules/leads/lead.service.js');
const { rellenarOrigenMeta, apuntarOrigenMeta } = await import('../src/modules/leads/origen-meta.js');
const { anuncioAlProspecto } = await import('../src/modules/whatsapp/chat.model.js');
const { publicReceive, origenDelToken } = await import('../src/modules/webhook-tokens/token.controller.js');
const validacion = await import('../src/modules/leads/lead.validation.js');

const MARCA = `AMC${Date.now().toString(36)}`;
const m = MARCA.toLowerCase();
const BASE = String(Date.now());
const id = (sufijo) => `${BASE}${sufijo}`;
const C = id('01'); const C2 = id('02'); const S1 = id('11'); const S2 = id('12'); const A1 = id('21'); const A2 = id('22');
const ids = {};
const uno = async (sql, p) => (await query(sql, p)).rows[0];
const origenDe = (leadId) => uno(
  'SELECT meta_campaign_id AS c, meta_adset_id AS s, meta_ad_id AS a, meta_origen_por AS por FROM lead_utms WHERE lead_id = $1', [leadId]);

/** Un prospecto con lo que se le diga en lead_utms, tal como quedó guardado en su día. */
async function prospecto(utms = {}) {
  const { id: leadId } = await uno(
    'INSERT INTO leads (project_id, nombre, email) VALUES ($1, $2, $3) RETURNING id',
    [ids.P, `${MARCA} Persona`, `${Math.random().toString(36).slice(2, 9)}@${m}.test`]);
  const cols = ['lead_id', ...Object.keys(utms)];
  await query(`INSERT INTO lead_utms (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, [leadId, ...Object.values(utms)]);
  return leadId;
}
const sincronizarAnuncio = (ad, conjunto, campana) => query(
  'INSERT INTO meta_ads (ad_id, adset_id, campaign_id, project_id, nombre) VALUES ($1, $2, $3, $4, $5)',
  [ad, conjunto, campana, ids.P, `${MARCA} anuncio`]);

beforeAll(async () => {
  ids.P = (await uno('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
    [`${MARCA} Campus`, `${m}-p`, `${MARCA}-key`])).id;
  for (const [c, n] of [[C, 'una'], [C2, 'otra']]) {
    await query('INSERT INTO meta_campaigns (campaign_id, project_id, ad_account_id, nombre) VALUES ($1, $2, $3, $4)', [c, ids.P, `act_${BASE}`, `${MARCA} ${n}`]);
  }
  for (const [s, c] of [[S1, C], [S2, C2]]) {
    await query('INSERT INTO meta_adsets (adset_id, campaign_id, project_id, nombre) VALUES ($1, $2, $3, $4)', [s, c, ids.P, `${MARCA} conjunto`]);
  }
  await sincronizarAnuncio(A1, S1, C);
}, 60000);

describe('el relleno tras sincronizar', { timeout: 60000 }, () => {
  it('con solo el anuncio (clic a WhatsApp), pone su conjunto y su campaña', async () => {
    const l = await prospecto({ canal_detectado: 'meta_whatsapp', meta_ad_id: A1 });
    await rellenarOrigenMeta(ids.P);
    expect(await origenDe(l)).toEqual({ c: C, s: S1, a: A1, por: 'envio' });
    expect(await rellenarOrigenMeta(ids.P)).toEqual({ anuncios: 0, conjuntos: 0, campanas: 0, formaciones: 0 });
  });

  it('con la campaña puesta y el anuncio en las UTM, completa si es de esa campaña', async () => {
    const l = await prospecto({ utm_campaign: C, utm_content: A1, meta_campaign_id: C, meta_origen_por: 'url' });
    const conjunto = await prospecto({ utm_campaign: C, utm_term: S1, meta_campaign_id: C, meta_origen_por: 'url' });
    await rellenarOrigenMeta(ids.P);
    expect(await origenDe(l)).toEqual({ c: C, s: S1, a: A1, por: 'url' });
    expect(await origenDe(conjunto)).toEqual({ c: C, s: S1, a: null, por: 'url' });
  });

  it('si lo que hay lo contradice, no lo pisa', async () => {
    const otraCampana = await prospecto({ utm_content: A1, meta_campaign_id: C2, meta_origen_por: 'envio' });
    const otroConjunto = await prospecto({ meta_ad_id: A1, meta_adset_id: S2, meta_origen_por: 'envio' });
    await rellenarOrigenMeta(ids.P);
    expect(await origenDe(otraCampana)).toEqual({ c: C2, s: null, a: null, por: 'envio' });
    // El anuncio dice otro conjunto: el que mandó el envío se queda, con SU campaña.
    expect(await origenDe(otroConjunto)).toEqual({ c: C2, s: S2, a: A1, por: 'envio' });
  });
});

describe('al entrar', { timeout: 60000 }, () => {
  it('por WhatsApp: el conjunto va ya, sin esperar a la sincronización', async () => {
    const l = await prospecto({ canal_detectado: 'whatsapp' });
    const conv = await uno(
      `INSERT INTO wa_conversaciones (instancia, jid, telefono, lead_id, project_id, anuncio_ctwa_clid, anuncio_id, anuncio_at)
       VALUES ($1, $2, $3, $4, $5, 'clic', $6, NOW()) RETURNING id`,
      [`${m}-wa`, `34${BASE.slice(-9)}@s.whatsapp.net`, `+34${BASE.slice(-9)}`, l, ids.P, A1]);
    expect(await anuncioAlProspecto(conv.id)).toBe(true);
    expect(await origenDe(l)).toMatchObject({ c: C, s: S1, a: A1 });
  });

  it('por formulario: el anuncio con su nombre se guarda aunque no esté sincronizado, y se completa después', async () => {
    const l = await prospecto({ utm_source: 'webhook' });
    await apuntarOrigenMeta(ids.P, l, { ad_id: A2 });
    expect(await origenDe(l)).toEqual({ c: null, s: null, a: A2, por: 'envio' });
    await sincronizarAnuncio(A2, S2, C2);
    await rellenarOrigenMeta(ids.P);
    expect(await origenDe(l)).toEqual({ c: C2, s: S2, a: A2, por: 'envio' });
  });

  it('por webhook con token: las UTM de la dirección dan conjunto, anuncio y canal', async () => {
    let salida = null;
    let fallo = null;
    const res = { status() { return this; }, json(x) { salida = x; return this; } };
    await publicReceive({
      params: {}, files: [],
      webhookToken: { id: 0, kind: 'leads', project_id: ids.P, token: 'token-de-prueba-0000000000', field_mapping: {} },
      body: {
        nombre: `${MARCA} Token`, email: `token@${m}.test`,
        landing_url: `https://web.test/x/?utm_source=fb&utm_medium=paid&utm_campaign=${C}&utm_term=${S1}&utm_content=${A1}`,
      },
    }, res, (e) => { fallo = e; });
    expect(fallo).toBeNull();
    const leadId = salida.data.lead_id;
    expect(await origenDe(leadId)).toEqual({ c: C, s: S1, a: A1, por: 'url' });
    expect(await uno('SELECT canal_detectado AS canal, utm_term, utm_content FROM lead_utms WHERE lead_id = $1', [leadId]))
      .toEqual({ canal: 'meta_ads', utm_term: S1, utm_content: A1 });
  });

  it('por token sin ninguna pista: ni canal ni UTM inventadas', () => {
    expect(origenDelToken({ nombre: 'x' })).toMatchObject({ canal_detectado: null, utm_source: null, utm_content: null });
  });
});

describe('el mismo envío de Meta, dos veces', { timeout: 60000 }, () => {
  const alta = (extra) => leadService.createFromExternalWebhook(ids.P, { nombre: `${MARCA} Lead Ad`, email: `leadad@${m}.test`, ...extra });

  it('no crea otro prospecto; otro envío de la misma persona, sí', async () => {
    const a = await alta({ meta_lead_id: id('91'), meta_ad_id: A1 });
    const repetido = await alta({ custom_fields: { leadgen_id: id('91') }, meta_ad_id: A1 });
    expect(repetido).toMatchObject({ lead_id: a.lead_id, idempotent_replay: true, duplicado: false });
    const otro = await alta({ meta_lead_id: id('92'), meta_ad_id: A1 });
    expect(otro.lead_id).not.toBe(a.lead_id);
    expect(otro.duplicado).toBe(true);
  });

  it('la validación del webhook ya no se come el número del envío', () => {
    const esquema = validacion.webhookLeadSchema || validacion.webhookSchema;
    expect(esquema.parse({ nombre: 'Ana', email: 'ana@x.test', leadgen_id: 123456789, meta_form_id: '987654321' }))
      .toMatchObject({ leadgen_id: '123456789', meta_form_id: '987654321' });
  });
});
