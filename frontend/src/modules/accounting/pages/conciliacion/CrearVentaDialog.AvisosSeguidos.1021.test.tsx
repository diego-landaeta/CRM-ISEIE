// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1021 (gemela de CRM#1430), revisión de molinangel del 28/12 · En
  CrearVentaDialog (Conciliación), los dos avisos — venta repetida (CRM#898) y
  ficha parecida (#1021/#1430) — pueden salir seguidos, en cualquier orden:
  aceptar uno no puede tirar el forzar del otro (bucle infinito), y un aviso
  tiene que cerrarse antes de que se vea otro error distinto.
*/

const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get, post, put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));

const { default: CrearVentaDialog } = await import('./CrearVentaDialog');

const CARGO = {
  id: 3, project_id: 1, proyecto: 'ISEIE', stripe_id: 'ch_test_3', importe: 150, fecha: '2026-12-10',
  customer_name: 'Marta Nueva', customer_email: null, description: null, lead_id: null, conversion_id: null,
  moneda: 'EUR', cobros: [], ventas: [], ficha: null, seguro: false, sugerencia: 'crear' as const,
};
const OPCIONES = { productos: [{ id: 40, nombre: 'Máster en Psicología', precio: 900 }], vendedoras: [{ id: 6, nombre: 'Laura', role: 'gestor' }] };

const error409Venta = (venta: unknown) => ({ status: 409, data: { code: 'VENTA_YA_EXISTE', error: 'Ya existe esa venta', data: { venta } } });
const error409Ficha = (fichas: unknown[]) => ({ status: 409, data: { code: 'FICHA_PARECIDA_CON_VENTA', error: 'Hay otra ficha parecida', data: { fichas } } });

beforeEach(() => {
  get.mockReset(); post.mockReset();
  get.mockImplementation(async (url: string) => (url.startsWith('/stripe-payments/conciliacion/opciones')
    ? { success: true, data: OPCIONES } : { success: true, data: [] }));
});
afterEach(cleanup);

async function rellenar() {
  render(<MemoryRouter><CrearVentaDialog cargo={CARGO} onClose={vi.fn()} onHecho={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Programa' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Máster en Psicología' }));
  fireEvent.change(screen.getByLabelText('Vendedora'), { target: { value: '6' } });
}

describe('#1021/#1430 · los dos avisos seguidos en Conciliación (molinangel, 28/12)', () => {
  it('venta repetida y después ficha parecida: acepta las dos y la venta sale con los dos forzar juntos', async () => {
    post
      .mockRejectedValueOnce(error409Venta({ id: 50, lead_id: 9, alumno: 'Marta', total: 900, cobrado: 0, pendiente: 900 }))
      .mockRejectedValueOnce(error409Ficha([{ id: 60, nombre: 'Marta N.', tiene_venta: true, tiene_cobro: false, motivo: 'nombre_curso' }]))
      .mockResolvedValueOnce({ data: {} });

    await rellenar();
    fireEvent.click(screen.getByRole('button', { name: 'Crear la venta' }));

    expect(await screen.findByText('Este alumno ya tiene una venta de este programa')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Crear otra venta igualmente/ }));

    expect(await screen.findByText('Ficha parecida con venta o cobro')).toBeTruthy();
    expect(screen.queryByText('Este alumno ya tiene una venta de este programa')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Crear la venta igualmente/ }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    expect(post.mock.calls[2][1]).toMatchObject({ forzar: true, forzar_ficha_parecida: true });
  });

  it('en el orden contrario (ficha parecida y después venta repetida) también acumula los dos forzar', async () => {
    post
      .mockRejectedValueOnce(error409Ficha([{ id: 61, nombre: 'Marta N.', tiene_venta: false, tiene_cobro: true, motivo: 'correo' }]))
      .mockRejectedValueOnce(error409Venta({ id: 51, lead_id: 10, alumno: 'Marta', total: 900, cobrado: 0, pendiente: 900 }))
      .mockResolvedValueOnce({ data: {} });

    await rellenar();
    fireEvent.click(screen.getByRole('button', { name: 'Crear la venta' }));

    expect(await screen.findByText('Ficha parecida con venta o cobro')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Crear la venta igualmente/ }));

    expect(await screen.findByText('Este alumno ya tiene una venta de este programa')).toBeTruthy();
    expect(screen.queryByText('Ficha parecida con venta o cobro')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Crear otra venta igualmente/ }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    expect(post.mock.calls[2][1]).toMatchObject({ forzar: true, forzar_ficha_parecida: true });
  });

  it('otro error después de un aviso: se cierra el aviso para que se vea el mensaje', async () => {
    post
      .mockRejectedValueOnce(error409Venta({ id: 50, lead_id: 9, alumno: 'Marta', total: 900, cobrado: 0, pendiente: 900 }))
      .mockRejectedValueOnce({ status: 500, data: { error: 'Stripe no responde' } });

    await rellenar();
    fireEvent.click(screen.getByRole('button', { name: 'Crear la venta' }));
    expect(await screen.findByText('Este alumno ya tiene una venta de este programa')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Crear otra venta igualmente/ }));
    expect(await screen.findByText(/Stripe no responde/)).toBeTruthy();
    expect(screen.queryByText('Este alumno ya tiene una venta de este programa')).toBeNull();
  });

  it('tras aceptar el aviso y fallar por otro motivo, el botón principal no hereda el forzar de antes (molinangel, 2ª revisión 28/12)', async () => {
    post
      .mockRejectedValueOnce(error409Venta({ id: 50, lead_id: 9, alumno: 'Marta', total: 900, cobrado: 0, pendiente: 900 }))
      .mockRejectedValueOnce({ status: 500, data: { error: 'Stripe no responde' } })
      .mockResolvedValueOnce({ data: {} });

    await rellenar();
    fireEvent.click(screen.getByRole('button', { name: 'Crear la venta' }));
    expect(await screen.findByText('Este alumno ya tiene una venta de este programa')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Crear otra venta igualmente/ }));
    expect(await screen.findByText(/Stripe no responde/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Crear la venta' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    expect(post.mock.calls[2][1]).not.toHaveProperty('forzar');
    expect(post.mock.calls[2][1]).not.toHaveProperty('forzar_ficha_parecida');
  });
});