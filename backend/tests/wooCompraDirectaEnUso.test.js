import { describe, it, expect, vi, beforeEach } from 'vitest';

/*
  CRM-ISEIE#844, revisión de Diego: lineasDelPedido (compra directa) leía
  wc_credentials con un SELECT crudo en vez de pasar por el descifrado de
  wc.model.js — así que tras cifrar, el consumer_secret le llegaba siempre
  vacío y pedirPedido fallaba la autenticación en silencio.
*/

const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
vi.mock('../src/shared/config/db.js', () => ({ getClient: vi.fn(), query }));

const getCreds = vi.fn(async () => null);
vi.mock('../src/modules/woocommerce/wc.model.js', () => ({ getCreds }));

vi.mock('../src/modules/woocommerce/wc.orders.js', () => ({
  guardarPedido: vi.fn(async () => {}),
  mapearPedido: vi.fn((o) => ({ line_items: o.line_items, customer_name: o.customer_name })),
}));

describe('Compra directa · lineasDelPedido usa credenciales descifradas', () => {
  beforeEach(() => { query.mockReset(); query.mockResolvedValue({ rows: [] }); getCreds.mockReset(); });

  it('pedido no guardado: pide a la tienda con el consumer_secret real (no vacío)', async () => {
    const { formacionDelPedido } = await import('../src/modules/stripe-payments/compra-directa.service.js');
    getCreds.mockResolvedValueOnce({
      project_id: 10, store_url: 'https://tienda.test', consumer_key: 'ck_x', consumer_secret: 'cs_real_descifrada', active: true,
    });
    const pedir = vi.fn(async () => ({ id: 99, line_items: [{ product_id: 5, name: 'Curso' }], customer_name: 'Ana' }));

    await formacionDelPedido(10, '99', { pedir });

    expect(getCreds).toHaveBeenCalledWith(10);
    expect(pedir).toHaveBeenCalledWith(expect.objectContaining({ consumer_secret: 'cs_real_descifrada' }), '99');
  });

  it('fila inactiva o sin store_url/consumer_key: no sale a la tienda', async () => {
    const { formacionDelPedido } = await import('../src/modules/stripe-payments/compra-directa.service.js');
    getCreds.mockResolvedValueOnce({ project_id: 10, store_url: '', consumer_key: 'ck_x', consumer_secret: 'x', active: true });
    const pedir = vi.fn();
    const resultado = await formacionDelPedido(10, '99', { pedir });
    expect(pedir).not.toHaveBeenCalled();
    expect(resultado).toBeNull();
  });
});
