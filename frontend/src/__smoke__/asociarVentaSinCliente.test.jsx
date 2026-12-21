// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';

/*
  ASOCIAR A UNA VENTA UNA FACTURA SIN CLIENTE (21/12/2026, abono 1654 de la
  proforma 1645). Antes el diálogo decía «Esta factura no tiene cliente
  vinculado» y «Asociar» se quedaba apagado. Ahora busca al cliente (con el NIF
  de la factura de partida), deja elegir su venta y la asocia.
*/

const get = vi.hoisted(() => vi.fn());
const api = vi.hoisted(() => ({ leadFiscalData: vi.fn(), asociarVenta: vi.fn() }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: { get, post: vi.fn(), patch: vi.fn() } }));
vi.mock('@/modules/invoices/api/invoices.api', () => ({ invoicesApi: api }));

const { default: AsociarVentaDialog, busquedaInicial } = await import('@/modules/invoices/components/AsociarVentaDialog');

const ABONO = {
  id: 1654, tipo: 'rectificativa', estado: 'emitida', codigo: '2026/R-9', numero: 9, serie: 'R', ano: 2026,
  cliente_nombre: 'Cliente de prueba', cliente_nif: 'X0000000T', cliente_email: 'cliente@ejemplo.test',
  total: -300, fecha_emision: '2026-12-01', project_id: 3, conversion_id: null, lead_id: null, moneda: 'EUR', items: [],
};

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('asociar una factura sin cliente', () => {
  it('se busca primero por el NIF; si no hay, el correo; si no, el nombre', () => {
    expect(busquedaInicial(ABONO)).toBe('X0000000T');
    expect(busquedaInicial({ ...ABONO, cliente_nif: '—' })).toBe('cliente@ejemplo.test');
    expect(busquedaInicial({ ...ABONO, cliente_nif: '', cliente_email: null })).toBe('Cliente de prueba');
  });

  it('busca al cliente, deja elegir su venta y la asocia', async () => {
    get.mockResolvedValue({ success: true, data: [{ id: 77, nombre: 'Cliente de prueba', email: 'cliente@ejemplo.test' }] });
    api.leadFiscalData.mockResolvedValue({ success: true, data: { conversiones: [
      { id: 786, producto_contratado: 'Diplomado', importe_total: 300, fecha_conversion: '2026-11-30' },
    ] } });
    api.asociarVenta.mockResolvedValue({ success: true, data: {} });
    const onSaved = vi.fn();
    render(<AsociarVentaDialog invoice={ABONO} onClose={vi.fn()} onSaved={onSaved} />);

    expect(screen.getByText(/no tiene cliente vinculado: búscalo/)).toBeTruthy();
    expect(screen.getByLabelText('Buscar al cliente').value).toBe('X0000000T');
    const asociar = screen.getByRole('button', { name: /Asociar/ });
    expect(asociar.disabled).toBe(true);

    fireEvent.click(await screen.findByRole('button', { name: /Cliente de prueba/ }));
    const url = get.mock.calls[0][0];
    expect(url).toContain('projectId=3');
    expect(url).toContain('search=X0000000T');
    expect(url).toContain('conConversion=true');
    expect(url).toContain('porNif=true');

    await waitFor(() => expect(api.leadFiscalData).toHaveBeenCalledWith(77));
    fireEvent.click(await screen.findByRole('radio'));
    expect(asociar.disabled).toBe(false);
    fireEvent.click(asociar);
    await waitFor(() => expect(api.asociarVenta).toHaveBeenCalledWith(1654, 786));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it('si no encuentra a nadie, lo dice', async () => {
    get.mockResolvedValue({ success: true, data: [] });
    render(<AsociarVentaDialog invoice={ABONO} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(await screen.findByText(/Ningún cliente con ventas coincide/)).toBeTruthy();
  });

  it('con cliente, como siempre: sus ventas sin buscar', async () => {
    api.leadFiscalData.mockResolvedValue({ success: true, data: { conversiones: [] } });
    render(<AsociarVentaDialog invoice={{ ...ABONO, lead_id: 50 }} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(await screen.findByText('El cliente no tiene ventas registradas.')).toBeTruthy();
    expect(screen.queryByLabelText('Buscar al cliente')).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(api.leadFiscalData).toHaveBeenCalledWith(50);
  });
});
