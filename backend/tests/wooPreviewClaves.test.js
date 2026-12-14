import { describe, it, expect, vi, afterEach } from 'vitest';

/**
 * QA de la #1409, ronda 8. Ya se pueden guardar las credenciales, y la guía de
 * la pantalla dice que se compruebe la conexión con «Preview primer producto».
 * Con una clave mala la tienda responde 401 y el aviso decía «WC respondió
 * 401»: quien acaba de poner las claves no sabe que eso es que no valen. Y al
 * ser un 502, la pantalla repetía la petición dos veces más.
 */

vi.mock('../src/modules/woocommerce/wc.model.js', () => ({
  getCreds: vi.fn(async () => ({ store_url: 'https://tienda.test', consumer_key: 'ck_x', consumer_secret: 'cs_mala' })),
}));

const { previewWc } = await import('../src/modules/woocommerce/wc.controller.js');

const pedir = async () => {
  const next = vi.fn();
  await previewWc({ query: { projectId: '10' } }, { json: vi.fn() }, next);
  return next.mock.calls[0]?.[0];
};

afterEach(() => vi.unstubAllGlobals());

describe('WooCommerce · «Preview primer producto» con claves que la tienda no acepta', () => {
  for (const status of [401, 403]) {
    it(`con ${status} de la tienda dice que revise las claves, sin 502`, async () => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('{"code":"woocommerce_rest_cannot_view"}', { status, headers: { 'x-wp-total': '0' } })));
      const err = await pedir();
      expect(err.statusCode).toBe(422);
      expect(err.code).toBe('WC_CLAVES_RECHAZADAS');
      expect(err.message).toBe('La tienda no acepta las claves: revisa la clave de cliente y la clave secreta, y que tengan permiso de lectura.');
    });
  }

  it('otros fallos de la tienda siguen siendo 502', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('caída', { status: 500 })));
    const err = await pedir();
    expect(err.statusCode).toBe(502);
  });
});
