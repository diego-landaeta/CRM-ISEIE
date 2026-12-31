import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';

/**
 * Pausar y activar campañas desde el CRM, contra la base local y con Meta y Google
 * SIMULADOS: `fetch` está sustituido y cualquier dirección que no sea la esperada
 * hace fallar la prueba. Aquí no se toca ninguna campaña de verdad.
 */
const { query } = await import('../src/shared/config/db.js');
const { packToken } = await import('../src/modules/meta-ads/meta-ads.service.js');
const service = await import('../src/modules/campanas-control/campanas-control.service.js');
const { ajustesSchema, cambioSchema } = await import('../src/modules/campanas-control/campanas-control.controller.js');

const MARCA = `CTRL${Date.now().toString(36)}`;
const BASE = String(Date.now());
const C = `${BASE}01`;
const CUENTA = `act_${BASE}`;
const ids = {};
const uno = async (sql, p) => (await query(sql, p)).rows[0];
const ultimo = () => uno('SELECT accion, resultado, error, motivo FROM campana_control_cambios WHERE project_id = $1 ORDER BY id DESC LIMIT 1', [ids.P]);
const enElCrm = async () => (await uno('SELECT status FROM meta_campaigns WHERE campaign_id = $1', [C])).status;

/** Un Meta de mentira: su estado, y cómo contesta al cambio. */
let meta;
const respuesta = (cuerpo) => ({ ok: !cuerpo.error, status: cuerpo.error ? 400 : 200, headers: new Headers(), json: async () => cuerpo });
function fingirMeta() {
  meta = { estado: 'ACTIVE', cuenta: BASE, escrituras: [], alEscribir: null, alLeer: null };
  vi.stubGlobal('fetch', vi.fn(async (url, { method = 'GET', headers = {}, body } = {}) => {
    expect(String(url)).toMatch(new RegExp(`^https://graph\\.facebook\\.com/v19\\.0/${C}(\\?|$)`));
    expect(String(url)).not.toContain('token');
    expect(headers.Authorization).toBe('Bearer token-de-mentira-para-pruebas');
    if (method === 'GET') {
      if (meta.alLeer) return meta.alLeer();
      return respuesta({ id: C, status: meta.estado, account_id: meta.cuenta });
    }
    meta.escrituras.push(JSON.parse(body));
    if (meta.alEscribir) return meta.alEscribir(JSON.parse(body));
    meta.estado = JSON.parse(body).status;
    return respuesta({ success: true });
  }));
}
const cambiar = (extra = {}) => service.cambiarEstado({
  projectId: ids.P, plataforma: 'meta', campaignId: C, accion: 'pausar', estadoVisto: 'activa', userId: null, ...extra,
});

beforeAll(async () => {
  for (const k of ['P', 'OTRO']) {
    ids[k] = (await uno('INSERT INTO projects (nombre, slug, webhook_api_key) VALUES ($1, $2, $3) RETURNING id',
      [`${MARCA} ${k}`, `${MARCA.toLowerCase()}-${k.toLowerCase()}`, `${MARCA}-${k}`])).id;
  }
  await query('INSERT INTO meta_ad_accounts (project_id, ad_account_id, access_token_enc) VALUES ($1, $2, $3)', [ids.P, CUENTA, packToken('token-de-mentira-para-pruebas')]);
  await query("INSERT INTO meta_campaigns (campaign_id, project_id, ad_account_id, nombre, status, effective_status) VALUES ($1, $2, $3, $4, 'ACTIVE', 'ACTIVE')", [C, ids.P, CUENTA, `${MARCA} campaña`]);
});
beforeEach(fingirMeta);
afterEach(() => vi.unstubAllGlobals());

describe('apagado de serie', () => {
  it('sin encenderlo no habla con Meta', async () => {
    expect((await service.ver(ids.P)).activo.meta).toBe(false);
    await expect(cambiar()).rejects.toMatchObject({ statusCode: 409, code: 'CONTROL_APAGADO' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('se enciende por campus y por plataforma', async () => {
    await service.guardarAjuste(ids.P, 'meta', true, null);
    const { activo } = await service.ver(ids.P);
    expect(activo.meta).toBe(true);
    expect(Object.entries(activo).filter(([p]) => p !== 'meta').every(([, v]) => v === false)).toBe(true);
    expect((await service.ver(ids.OTRO)).activo.meta).toBe(false);
  });
});

describe('encendido', () => {
  it('pausa, lo comprueba en Meta y lo refleja', async () => {
    expect(await cambiar({ motivo: 'sin plazas' })).toMatchObject({ cambiada: true, estado: 'pausada' });
    expect(meta.escrituras).toEqual([{ status: 'PAUSED' }]); // solo el estado
    expect(await enElCrm()).toBe('PAUSED');
    expect(await ultimo()).toEqual({ accion: 'pausar', resultado: 'hecho', error: null, motivo: 'sin plazas' });
  });
  it('y la vuelve a activar', async () => {
    meta.estado = 'PAUSED';
    expect(await cambiar({ accion: 'activar', estadoVisto: 'pausada' })).toMatchObject({ cambiada: true, estado: 'activa' });
    expect(meta.escrituras).toEqual([{ status: 'ACTIVE' }]);
  });
  it('si ya estaba así, no escribe', async () => {
    meta.estado = 'PAUSED';
    expect(await cambiar()).toMatchObject({ cambiada: false, estado: 'pausada' });
    expect(meta.escrituras).toEqual([]);
    expect((await ultimo()).resultado).toBe('sin_cambio');
  });
  it('si no está como la veía quien pulsa, no escribe', async () => {
    await expect(cambiar({ accion: 'activar', estadoVisto: 'activa', campaignId: C })).resolves.toMatchObject({ cambiada: false });
    meta.estado = 'PAUSED';
    await expect(cambiar({ accion: 'activar', estadoVisto: 'activa' })).rejects.toMatchObject({ code: 'ESTADO_DISTINTO' });
    expect(meta.escrituras).toEqual([]);
  });
  it('archivada, o de otra cuenta: no escribe', async () => {
    meta.estado = 'ARCHIVED';
    await expect(cambiar()).rejects.toMatchObject({ code: 'CAMPANA_NO_CAMBIABLE' });
    meta.estado = 'ACTIVE'; meta.cuenta = '999';
    await expect(cambiar()).rejects.toMatchObject({ code: 'CAMPANA_DE_OTRA_CUENTA' });
    expect(meta.escrituras).toEqual([]);
  });
  it('un token que solo lee: lo dice, y consta que no se hizo', async () => {
    meta.alEscribir = () => respuesta({ error: { code: 200, message: 'Requires ads_management permission' } });
    await expect(cambiar()).rejects.toMatchObject({ code: 'META_SIN_PERMISO' });
    expect((await ultimo()).resultado).toBe('error');
  });
  it('no contesta pero entró: manda lo que dice Meta después', async () => {
    meta.alEscribir = (b) => { meta.estado = b.status; throw new Error('timeout'); };
    expect(await cambiar()).toMatchObject({ cambiada: true, estado: 'pausada' });
  });
  it('se envió y no se puede comprobar: «sin confirmar», nunca «no se hizo»', async () => {
    meta.alEscribir = (b) => { meta.estado = b.status; meta.alLeer = () => respuesta({ error: { code: 2, message: 'temporal' } }); return respuesta({ success: true }); };
    await expect(cambiar()).rejects.toMatchObject({ code: 'SIN_CONFIRMAR' });
    expect((await ultimo()).resultado).toBe('sin_confirmar');
  });
  it('dos a la vez sobre la misma campaña: solo entra una', async () => {
    const r = await Promise.allSettled([cambiar(), cambiar()]);
    expect(meta.escrituras).toHaveLength(1);
    const fallos = r.filter((x) => x.status === 'rejected');
    expect(fallos.every((f) => f.reason.code === 'CAMBIO_EN_CURSO')).toBe(true);
  });
  it('una campaña de otro campus no se encuentra', async () => {
    await service.guardarAjuste(ids.OTRO, 'meta', true, null);
    await expect(cambiar({ projectId: ids.OTRO })).rejects.toMatchObject({ statusCode: 404 });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('lo que se admite', () => {
  it('solo pausar o activar una campaña; nada de presupuesto ni borrar', () => {
    const bien = { plataforma: 'meta', campaign_id: C, accion: 'pausar', estado_visto: 'activa' };
    expect(cambioSchema.safeParse(bien).success).toBe(true);
    expect(cambioSchema.safeParse({ ...bien, accion: 'borrar' }).success).toBe(false);
    expect(cambioSchema.safeParse({ ...bien, daily_budget: 100 }).success).toBe(false);
    expect(cambioSchema.safeParse({ ...bien, campaign_id: `${C}/ads` }).success).toBe(false);
    expect(ajustesSchema.safeParse({ plataforma: 'tiktok', activo: true }).success).toBe(false);
  });
});
