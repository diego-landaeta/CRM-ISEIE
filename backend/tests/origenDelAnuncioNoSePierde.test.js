import { describe, it, expect, beforeAll } from 'vitest';
import { query } from '../src/shared/config/db.js';
import { direccionConRastro } from '../src/modules/leads/canal.js';
import { completarOrigen } from '../src/modules/leads/origen-meta.js';
import { origenDelEnvio } from '../src/modules/make/make.campos-habituales.js';
import { handleIncoming } from '../src/modules/make/make.service.js';
import { completarDesdeEnviosGuardados } from '../src/modules/make/make.origen-guardado.js';
import { origenDelFormulario } from '../src/modules/forms/form.controller.js';
import { origenDelToken } from '../src/modules/webhook-tokens/token.controller.js';

/**
 * Prospectos «de Meta» sin campaña, conjunto ni anuncio: el dato llegaba y se tiraba.
 * Contra la base local; aquí no se llama a ninguna plataforma.
 */
const M = `oan${Date.now().toString(36)}`;
const [CAMP, CONJ, ANUN] = ['120200000000000001', '120200000000000002', '120200000000000003'];
const uno = async (sql, p) => (await query(sql, p)).rows[0];
let pid; let hook; let n = 0;
const correo = () => { n += 1; return `${M}.${n}@prueba.test`; };
const origen = (id) => uno('SELECT canal_detectado::text AS canal, utm_source, utm_term, fbc, meta_campaign_id AS camp, meta_adset_id AS conj, meta_ad_id AS anun FROM lead_utms WHERE lead_id = $1', [id]);
const make = async (payload, overrides = {}) => (await handleIncoming({ slug: hook.slug, secret: hook.secret, payload, overrides })).lead_id;
const META = { camp: CAMP, conj: CONJ, anun: ANUN };

beforeAll(async () => {
  pid = (await uno('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $1, $1) RETURNING id', [M])).id;
  // El mapeo típico hecho a mano: los datos de la persona y nada más.
  hook = await uno(`INSERT INTO make_webhooks (project_id, slug, label, secret, mode, field_mapping) VALUES ($1, $2, $2, 'secreto-inventado', 'active', '{"nombre":"full_name","email":"email"}') RETURNING slug, secret`, [pid, M]);
});

describe('Make con un mapeo que no tiene los datos del anuncio', () => {
  it('formulario instantáneo: guarda la campaña, el conjunto y el anuncio que venían', async () => {
    const id = await make({ full_name: 'Alumno', email: correo(), ad_id: ANUN, adset_id: CONJ, campaign_id: CAMP }, { canal: 'meta_ads' });
    expect(await origen(id)).toMatchObject({ canal: 'meta_ads', ...META });
  });
  it('formulario web: las UTM sueltas, a cualquier nivel', async () => {
    const id = await make({ full_name: 'Alumno', email: correo(), fields: { utm_source: { value: 'fb' }, utm_term: { value: CONJ } } });
    expect(await origen(id)).toMatchObject({ canal: 'meta_ads', utm_source: 'fb', utm_term: CONJ });
  });
  it('lo mapeado a mano manda, y una plantilla sin sustituir no cuenta', () => {
    expect(origenDelEnvio({ utm_term: '{{adset.id}}', source: 'Mi web', form_id: 'abc' })).toEqual({});
    expect(origenDelEnvio({ leadgen_id: '555555555', form_id: '444444444' })).toMatchObject({ meta_lead_id: '555555555', meta_form_id: '444444444' });
  });
});

describe('cambió de página antes de pedir información', () => {
  const pagina = 'https://web.prueba.test/contacto';
  const entrada = `https://web.prueba.test/master?utm_source=fb&utm_term=${CONJ}&fbclid=abc`;
  it('el origen sale de la página anterior, si es de la misma web', () => {
    expect(direccionConRastro(pagina, entrada)).toBe(entrada);
    expect(direccionConRastro(pagina, 'https://otra.test/?utm_source=fb')).toBe(pagina);
    expect(direccionConRastro(`${pagina}?utm_source=google`, entrada)).toBe(`${pagina}?utm_source=google`);
    expect(direccionConRastro(null, null)).toBeNull();
  });
  it('en el formulario, en el token y en Make', async () => {
    expect(origenDelFormulario({ referrer: entrada }, pagina)).toMatchObject({ canal: 'meta_ads', utm_term: CONJ });
    expect(origenDelToken({ landing_url: pagina, referrer: entrada })).toMatchObject({ canal_detectado: 'meta_ads', utm_term: CONJ, landing_url: pagina });
    const id = await make({ full_name: 'Alumno', email: correo(), page_url: pagina, referrer: entrada });
    expect(await origen(id)).toMatchObject({ canal: 'meta_ads', utm_term: CONJ, fbc: expect.stringMatching(/abc$/) });
  });
});

describe('completar lo que ya entró', () => {
  async function prospecto(canal = 'meta_ads') {
    const { id } = await uno('INSERT INTO leads (project_id, nombre, email) VALUES ($1, $2, $3) RETURNING id', [pid, M, correo()]);
    await query('INSERT INTO lead_utms (lead_id, canal_detectado) VALUES ($1, $2)', [id, canal]);
    return id;
  }
  it('de los envíos de Make guardados, una vez', async () => {
    const id = await prospecto();
    const vacio = await prospecto();
    const h = await uno('SELECT id FROM make_webhooks WHERE slug = $1', [hook.slug]);
    for (const [lead, payload] of [[id, { email: 'x', ad_id: ANUN, adset_id: CONJ, campaign_id: CAMP }], [vacio, { email: 'x' }]]) {
      await query("INSERT INTO make_webhook_deliveries (webhook_id, result, lead_id, payload) VALUES ($1, 'accepted', $2, $3)", [h.id, lead, JSON.stringify(payload)]);
    }
    expect(await completarDesdeEnviosGuardados(pid)).toBe(1);
    expect(await origen(id)).toMatchObject(META);
    expect(await origen(vacio)).toMatchObject({ camp: null, conj: null, anun: null });
    expect(await completarDesdeEnviosGuardados(pid)).toBe(0);
  });
  it('no pisa lo que ya había ni un canal decidido', async () => {
    const id = await prospecto('google_ads');
    await query("UPDATE lead_utms SET utm_source = 'google', meta_ad_id = '999999999' WHERE lead_id = $1", [id]);
    await completarOrigen(pid, id, { utm_source: 'fb', ad_id: ANUN, adset_id: CONJ, campaign_id: CAMP });
    expect(await origen(id)).toMatchObject({ canal: 'google_ads', utm_source: 'google', anun: '999999999', conj: null, camp: null });
  });
  it('sin nada que aportar, no toca', async () => {
    const id = await prospecto('directo');
    expect(await completarOrigen(pid, id, { email: 'x' })).toBe(false);
    expect((await origen(id)).canal).toBe('directo');
  });
});
