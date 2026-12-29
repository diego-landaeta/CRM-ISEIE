// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  Diego, 09/12/2026: el número y la fecha de una factura, en un solo guardado.
  En el 360 ya estaba (CRM#1497); en ISEIE faltaba el campo «Número de factura»
  al editar, y aquí lo hacen Bárbara, Raquel y Daniela. Con la fecha que no
  cabe en su número, «Usar la 2026/0349» pone el número del hueco, y al guardar
  van los dos EN LA MISMA petición (28/12/2026): con la fecha aparte, el servidor
  miraba el número nuevo con la fecha vieja y rechazaba un cambio correcto.
*/

const api = vi.hoisted(() => ({
  getOne: vi.fn(), corregir: vi.fn(), updateFechas: vi.fn(),
}));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1, nombre: 'Campus A', sociedad_emisora_id: 7 }, projects: [{ id: 1, nombre: 'Campus A' }], activeIssuerId: null }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'admin' } }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn(() => Promise.resolve({ success: false })) } }));
vi.mock('@/modules/conversions/api/conversions.api', () => ({
  conversionsApi: { byLead: vi.fn().mockResolvedValue({ success: true, data: [] }) },
}));
vi.mock('@/modules/invoices/api/invoices.api', () => ({
  NO_SE_CAMBIA_EMITIDA: 'NO_SE_CAMBIA_EMITIDA',
  invoicesApi: {
    getConfig: vi.fn().mockResolvedValue({ success: true, data: {} }),
    listIssuers: vi.fn().mockResolvedValue({ success: true, data: [{ id: 3, razon_social: 'Campus A SL', nif: 'B12345678', es_default: true }] }),
    listRegimenes: vi.fn().mockResolvedValue({ success: true, data: [{ id: 9, nombre: 'España', aplica_iva: true, iva_pct: 21 }] }),
    resolveRegimen: vi.fn().mockResolvedValue({ success: false }),
    list: vi.fn().mockResolvedValue({ success: true, data: [] }),
    leadFiscalData: vi.fn().mockResolvedValue({ success: false }),
    openPdf: vi.fn().mockResolvedValue(undefined),
    getOne: api.getOne, corregir: api.corregir, updateFechas: api.updateFechas,
  },
}));

import InvoiceCreatePage from '@/modules/invoices/pages/InvoiceCreatePage';

const FACTURA = {
  id: 901, numero: 350, codigo: '2026/0350', ano: 2026, estado: 'emitida', tipo: 'normal', project_id: 1, issuer_id: 3,
  fecha_emision: '2026-12-09', fecha_pago: '2026-12-08',
  cliente_nombre: 'Alumna Ejemplo', cliente_tipo: 'particular', cliente_nif: '48392017V', cliente_direccion: 'Calle Ejemplo 1',
  cliente_ciudad: 'Madrid', cliente_cp: '28001', cliente_pais: 'España', cliente_email: 'alumna@ejemplo.test',
  items: [{ descripcion: 'Curso de ejemplo', cantidad: 1, precio_unitario: 435 }], iva_pct: 21, total: 435, metodo_pago: 'tarjeta_stripe',
  margen_fecha: { desde: { codigo: '2026/0349', fecha: '2026-12-09' }, hasta: null },
  huecos_serie: [{ numero: 349, codigo: '2026/0349', desde: '2026-12-08', hasta: '2026-12-09' }],
};

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Editar factura en ISEIE: número y fecha juntos', () => {
  it('sale «Número de factura» con el que tiene, y «Usar la 2026/0349» lo rellena', async () => {
    api.getOne.mockResolvedValue({ success: true, data: FACTURA });
    render(<MemoryRouter initialEntries={['/accounting/facturas/nueva?editId=901']}><InvoiceCreatePage /></MemoryRouter>);
    const numero = await screen.findByLabelText('Número de factura');
    expect(numero.getAttribute('placeholder')).toBe('350');

    fireEvent.change(screen.getByLabelText('Fecha de emisión'), { target: { value: '2026-12-08' } });
    fireEvent.click(await screen.findByTestId('usar-hueco'));
    expect(numero.value).toBe('349');
    expect(screen.getByText(/Pasa de la 350 a la/).textContent).toContain('349');
    // El margen de la fecha se vuelve a pedir con el número NUEVO.
    await waitFor(() => expect(api.getOne).toHaveBeenCalledWith(901, 349), { timeout: 2000 });
  });

  it('al guardar van los dos en la misma petición, y la fecha no se manda otra vez aparte', async () => {
    api.getOne.mockResolvedValue({ success: true, data: FACTURA });
    api.corregir.mockResolvedValue({ success: true, data: { ...FACTURA, numero: 349, codigo: '2026/0349' } });
    api.updateFechas.mockResolvedValue({ success: true, data: {} });
    render(<MemoryRouter initialEntries={['/accounting/facturas/nueva?editId=901']}><InvoiceCreatePage /></MemoryRouter>);
    await screen.findByLabelText('Número de factura');
    fireEvent.change(screen.getByLabelText('Fecha de emisión'), { target: { value: '2026-12-08' } });
    fireEvent.change(screen.getByLabelText('Número de factura'), { target: { value: '349' } });
    // El margen con el 349 ya admite el 08/12.
    api.getOne.mockResolvedValue({ success: true, data: { ...FACTURA, margen_fecha: { desde: null, hasta: null } } });
    await act(async () => { await new Promise((ok) => setTimeout(ok, 500)); });
    const guardar = screen.getAllByRole('button').find((b) => /Guardar|Corregir/i.test(b.textContent || '') && !b.disabled);
    fireEvent.click(guardar);
    await waitFor(() => expect(api.corregir).toHaveBeenCalled());
    expect(api.corregir.mock.calls[0][1].numero).toBe(349);
    expect(api.corregir.mock.calls[0][1].fechaEmision).toBe('2026-12-08');
    await act(async () => { await new Promise((ok) => setTimeout(ok, 50)); });
    expect(api.updateFechas).not.toHaveBeenCalled();
  });

  it('la fecha de pago sigue yendo por su ruta, sola', async () => {
    api.getOne.mockResolvedValue({ success: true, data: { ...FACTURA, margen_fecha: { desde: null, hasta: null } } });
    api.corregir.mockResolvedValue({ success: true, data: FACTURA });
    api.updateFechas.mockResolvedValue({ success: true, data: {} });
    render(<MemoryRouter initialEntries={['/accounting/facturas/nueva?editId=901']}><InvoiceCreatePage /></MemoryRouter>);
    await screen.findByLabelText('Número de factura');
    fireEvent.change(screen.getByLabelText('Fecha de pago'), { target: { value: '2026-12-07' } });
    fireEvent.click(screen.getAllByRole('button').find((b) => /Guardar|Corregir/i.test(b.textContent || '') && !b.disabled));
    await waitFor(() => expect(api.updateFechas).toHaveBeenCalledWith(901, { fechaPago: '2026-12-07' }));
    expect(api.corregir.mock.calls[0][1].fechaEmision).toBeUndefined();
  });

  it('si no se toca el número, no se manda', async () => {
    api.getOne.mockResolvedValue({ success: true, data: { ...FACTURA, margen_fecha: { desde: null, hasta: null } } });
    api.corregir.mockResolvedValue({ success: true, data: FACTURA });
    render(<MemoryRouter initialEntries={['/accounting/facturas/nueva?editId=901']}><InvoiceCreatePage /></MemoryRouter>);
    await screen.findByLabelText('Número de factura');
    await act(async () => { await new Promise((ok) => setTimeout(ok, 400)); });
    fireEvent.click(screen.getAllByRole('button').find((b) => /Guardar|Corregir/i.test(b.textContent || '') && !b.disabled));
    await waitFor(() => expect(api.corregir).toHaveBeenCalled());
    expect(api.corregir.mock.calls[0][1].numero).toBeUndefined();
  });
});
