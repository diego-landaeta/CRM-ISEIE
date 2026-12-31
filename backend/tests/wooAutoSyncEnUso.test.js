import { describe, it, expect, vi } from 'vitest';

/*
  CRM-ISEIE#844, revisión de Diego: el scheduler de auto-sync leía
  wc_credentials con un SELECT crudo en vez de pasar por el descifrado de
  wc.model.js — así que tras cifrar, el consumer_secret le llegaba siempre
  vacío.
*/

const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
vi.mock('../src/shared/config/db.js', () => ({ getClient: vi.fn(), query }));
vi.mock('../src/jobs/latido.js', () => ({ vigilar: vi.fn() }));

const listaParaAutoSync = vi.fn(async () => []);
const startRun = vi.fn(async () => ({ id: 1 }));
const finishRun = vi.fn();
vi.mock('../src/modules/woocommerce/wc.model.js', () => ({ listaParaAutoSync, startRun, finishRun }));

const runFullImport = vi.fn(async () => {});
vi.mock('../src/modules/woocommerce/wc.controller.js', () => ({ runFullImport }));

vi.mock('../src/modules/woocommerce/wc.orders.js', () => ({ sincronizarPedidos: vi.fn(async () => {}) }));

describe('WooCommerce · auto-sync usa credenciales ya descifradas', () => {
  it('pide la lista a wc.model.listaParaAutoSync, no un SELECT crudo a wc_credentials', async () => {
    const { tick } = await import('../src/jobs/wooCommerceSyncScheduler.js');
    listaParaAutoSync.mockResolvedValueOnce([
      { project_id: 1, consumer_secret: 'cs_real', sync_interval_minutes: 30, sync_anchor_hour: null },
    ]);
    await tick();
    expect(listaParaAutoSync).toHaveBeenCalled();
    expect(query.mock.calls.some(([sql]) => /SELECT \* FROM wc_credentials WHERE active = true AND auto_sync_enabled = true/.test(sql))).toBe(false);
    expect(runFullImport).toHaveBeenCalledWith(expect.objectContaining({ consumer_secret: 'cs_real' }), 1, 1);
  });
});
