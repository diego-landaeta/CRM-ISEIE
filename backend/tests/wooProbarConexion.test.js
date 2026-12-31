import { describe, it, expect, vi, afterEach } from 'vitest';

/**
 * CRM-ISEIE#844 (gemela de CRM#1212), Parte 2: «Probar conexión» con una
 * llamada real y mínima a la tienda (la misma de «Comprobar ahora»,
 * salud.service.js), y el registro de quién tocó la credencial — nunca el
 * valor, solo que se creó/cambió/borró/probó (credentials.registro.js).
 */

const existeCreds = vi.fn(async () => false);
const upsertCreds = vi.fn(async (projectId, data) => ({ project_id: projectId, ...data }));
const deleteCredsMock = vi.fn(async () => {});
const registrarPrueba = vi.fn();
const getCreds = vi.fn(async () => ({ store_url: 'https://tienda.test', consumer_key: 'ck_x', consumer_secret: 'cs_x' }));

vi.mock('../src/modules/woocommerce/wc.model.js', () => ({
  getCreds,
  existeCreds,
  upsertCreds,
  deleteCreds: deleteCredsMock,
  registrarPrueba,
}));

const anotar = vi.fn();
vi.mock('../src/modules/credentials/credentials.registro.js', () => ({
  anotar,
  ACCIONES: { CREAR: 'credencial.crear', CAMBIAR: 'credencial.cambiar', BORRAR: 'credencial.borrar', PROBAR: 'credencial.probar' },
}));

const { testConnection, upsertCreds: upsertCredsCtrl, deleteCreds: deleteCredsCtrl, getCreds: getCredsCtrl } = await import('../src/modules/woocommerce/wc.controller.js');

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('WooCommerce · «Probar conexión» (CRM-ISEIE#844)', () => {
  const pedir = async () => {
    const json = vi.fn();
    const next = vi.fn();
    await testConnection({ query: { projectId: '10' }, ip: '1.2.3.4' }, { json }, next);
    return { json, next };
  };

  it('con la tienda contestando bien, dice que sí y lo anota', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[{"id":1}]', { status: 200 })));
    const { json, next } = await pedir();
    expect(next).not.toHaveBeenCalled();
    const data = json.mock.calls[0][0].data;
    expect(data.ok).toBe(true);
    expect(registrarPrueba).toHaveBeenCalledWith(10, { ok: true, message: expect.any(String) });
    expect(anotar).toHaveBeenCalledWith(expect.anything(), 'credencial.probar', { servicio: 'woocommerce', projectId: 10 });
  });

  it('con claves que la tienda rechaza (401), no revienta: explica el motivo', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    const { json, next } = await pedir();
    expect(next).not.toHaveBeenCalled();
    const data = json.mock.calls[0][0].data;
    expect(data.ok).toBe(false);
    expect(data.message).toMatch(/no acepta las claves/i);
    expect(registrarPrueba).toHaveBeenCalledWith(10, { ok: false, message: expect.any(String) });
  });

  it('sin credenciales guardadas, da un 400 claro (no revienta)', async () => {
    getCreds.mockResolvedValueOnce(null);
    const { next } = await pedir();
    const err = next.mock.calls[0][0];
    expect(err.statusCode).toBe(400);
    expect(err.code).toBe('NO_CREDS');
    expect(registrarPrueba).not.toHaveBeenCalled();
  });
});

describe('WooCommerce · registro al crear/cambiar/borrar credenciales', () => {
  const credsBody = { store_url: 'https://tienda.test', consumer_key: 'ck', consumer_secret: 'cs' };
  const ctx = (overrides = {}) => ({
    body: credsBody, projectId: 10, query: { projectId: '10' }, ip: '1.2.3.4', ...overrides,
  });

  it('si no había credenciales, anota CREAR', async () => {
    existeCreds.mockResolvedValueOnce(false);
    const json = vi.fn();
    await upsertCredsCtrl(ctx(), { json }, vi.fn());
    expect(anotar).toHaveBeenCalledWith(expect.anything(), 'credencial.crear', { servicio: 'woocommerce', projectId: 10 });
  });

  it('si ya había credenciales, anota CAMBIAR', async () => {
    existeCreds.mockResolvedValueOnce(true);
    const json = vi.fn();
    await upsertCredsCtrl(ctx(), { json }, vi.fn());
    expect(anotar).toHaveBeenCalledWith(expect.anything(), 'credencial.cambiar', { servicio: 'woocommerce', projectId: 10 });
  });

  it('al borrar, anota BORRAR', async () => {
    const json = vi.fn();
    await deleteCredsCtrl({ query: { projectId: '10' }, ip: '1.2.3.4' }, { json }, vi.fn());
    expect(anotar).toHaveBeenCalledWith(expect.anything(), 'credencial.borrar', { servicio: 'woocommerce', projectId: 10 });
  });
});

describe('WooCommerce · enmascarar no deja salir el cifrado (revisión, CRM-ISEIE#844)', () => {
  it('quita consumer_secret_encrypted/_iv/_auth_tag y wp_app_password_encrypted/_iv/_auth_tag de la respuesta', async () => {
    getCreds.mockResolvedValueOnce({
      project_id: 10, store_url: 'https://tienda.test', consumer_key: 'ck_x',
      consumer_secret: 'cs_x', consumer_secret_encrypted: 'abc123', consumer_secret_iv: 'iv1', consumer_secret_auth_tag: 'tag1',
      wp_app_password: 'pw_x', wp_app_password_encrypted: 'def456', wp_app_password_iv: 'iv2', wp_app_password_auth_tag: 'tag2',
    });
    const json = vi.fn();
    await getCredsCtrl({ query: { projectId: '10' } }, { json }, vi.fn());
    const data = json.mock.calls[0][0].data;
    expect(data.consumer_secret).toBe('****');
    expect(data.wp_app_password).toBe('****');
    for (const campo of ['consumer_secret_encrypted', 'consumer_secret_iv', 'consumer_secret_auth_tag', 'wp_app_password_encrypted', 'wp_app_password_iv', 'wp_app_password_auth_tag']) {
      expect(data).not.toHaveProperty(campo);
    }
  });
});

