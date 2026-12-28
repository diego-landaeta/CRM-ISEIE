// @vitest-environment jsdom
import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * Facturas: al pasar a «Proformas» mientras carga «Facturas», la respuesta vieja podía
 * llegar la última y dejaba la pestaña con lo de la otra (QA #1443).
 */
const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({
  default: { get, post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
  API_BASE_URL: '/api', APP_BASE_URL: '',
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 6, role: 'admin', lleva_equipo: false }, permissions: { '*': true }, alcanceComercial: null, projects: [{ id: 1, nombre: 'Campus A' }] }),
}));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({
    activeProject: { id: 1, nombre: 'Campus A', sociedad_emisora_id: null }, activeIssuer: null, activeIssuerId: null,
    projects: [{ id: 1, nombre: 'Campus A' }], switchProject: vi.fn(), switchIssuer: vi.fn(),
  }),
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/modules/invoices/components/FacturacionAlDiaCard', () => ({ default: () => null }));
vi.mock('@/modules/invoices/components/AvisoHuecosFacturas', () => ({ default: () => null }));
const { default: InvoicesPage } = await import('@/modules/invoices/pages/InvoicesPage');

const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const fila = (id, tipo, nombre) => ({
  id, tipo, estado: 'emitida', codigo: `C-${id}`, numero: id, serie: 'A', ano: 2026, cliente_nombre: nombre,
  total: 300, fecha_emision: '2026-10-05', project_id: 1, conversion_id: id, moneda: 'EUR', items: [],
});
const lista = (f) => ({ success: true, data: [f], pagination: { total: 1, page: 1, limit: 50, totalPages: 1 } });
afterEach(cleanup);

it('la respuesta vieja no pisa la pestaña elegida después', async () => {
  const facturas = [];
  get.mockImplementation((url) => {
    if (/^\/invoices(\?|$)/.test(url)) {
      if (/tipo=proforma/.test(url)) return Promise.resolve(lista(fila(2, 'proforma', 'Clienta Proforma')));
      return new Promise((r) => { facturas.push(() => r(lista(fila(1, 'normal', 'Cliente Factura')))); });
    }
    if (url.startsWith('/invoices/stats')) return Promise.resolve({ success: true, data: { total: 1 } });
    return Promise.resolve({ success: true, data: [] });
  });
  render(<MemoryRouter><InvoicesPage /></MemoryRouter>);
  await esperar();
  fireEvent.click(screen.getByRole('tab', { name: /Proformas/ }));
  await esperar(); await esperar();
  expect(screen.getByText('Clienta Proforma')).toBeTruthy();
  expect(facturas.length).toBeGreaterThan(0);
  facturas.forEach((llegar) => llegar());
  await esperar(); await esperar();
  expect(screen.queryByText('Cliente Factura')).toBeNull();
  expect(screen.getByText('Clienta Proforma')).toBeTruthy();
});
