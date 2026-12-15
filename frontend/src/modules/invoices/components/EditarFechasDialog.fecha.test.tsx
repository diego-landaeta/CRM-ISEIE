// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

/*
  09/12/2026 · «Cambiar fecha»: solo la fecha, sin pedir el DNI. Si choca con la
  factura anterior de la serie, el diálogo ofrece «Cambiar también la … a esa
  fecha»; si esa no es de quien la cambia, dice cuál y quién la lleva. Y la regla
  de «sin DNI no sale» (descargar y enviar) es la misma que en el servidor.
*/

const patch = vi.fn();
const get = vi.fn();
vi.mock('@/shared/api/client', () => ({
  default: { patch: (...a: unknown[]) => patch(...a), get: (...a: unknown[]) => get(...a) },
}));
const toast = vi.fn();
vi.mock('@/shared/hooks/useToast', () => ({ toast: (...a: unknown[]) => toast(...a) }));

const { default: EditarFechasDialog, listaDeCodigos } = await import('./EditarFechasDialog');
const { faltaNifCliente, AVISO_FALTAN_DATOS_FISCALES } = await import('../api/invoices.api');

const FACTURA = {
  id: 46, codigo: '2026/0346', ano: 2026, numero: 346, fecha_emision: '2026-12-09', fecha_pago: '2026-12-08',
  cliente_nombre: 'Cliente de prueba', cliente_nif: '—', cliente_email: null, total: 100, iva_pct: 0,
  estado: 'pagada' as const, sent_at: null, tipo: 'normal' as const,
};

const conflicto = (arrastraria: unknown[]) => ({
  status: 409,
  data: {
    code: 'FECHA_FUERA_DE_ORDEN', error: 'La factura 2026/0346 no puede llevar fecha 08/12/2026…',
    data: { lado: 'anterior', otra: { codigo: '2026/0345', fecha: '2026-12-09' }, fecha: '2026-12-08', arrastraria },
  },
});

beforeEach(() => {
  patch.mockReset(); get.mockReset(); toast.mockReset();
  get.mockResolvedValue({ success: true, data: { ...FACTURA, margen_fecha: { desde: { codigo: '2026/0345', fecha: '2026-12-09' }, hasta: null } } });
});
afterEach(() => { cleanup(); });

function cambiarA(fecha: string) {
  fireEvent.change(screen.getByLabelText('Fecha de emisión'), { target: { value: fecha } });
}

describe('09/12 · «Cambiar fecha» sin DNI', () => {
  it('una fecha que cabe: solo manda la fecha, nada del cliente', async () => {
    get.mockResolvedValue({ success: true, data: { ...FACTURA, margen_fecha: { desde: { codigo: '2026/0345', fecha: '2026-12-01' }, hasta: null } } });
    patch.mockResolvedValue({ success: true, data: { ...FACTURA, fecha_emision: '2026-12-08' } });
    const onSaved = vi.fn();
    render(<EditarFechasDialog invoice={FACTURA} onClose={vi.fn()} onSaved={onSaved} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    cambiarA('2026-12-08');
    fireEvent.click(screen.getByRole('button', { name: /Guardar fecha/ }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(patch).toHaveBeenCalledWith('/invoices/46/fechas', { fechaEmision: '2026-12-08' });
  });

  it('choca con la anterior: ofrece cambiarla también y lo hace en una sola llamada', async () => {
    patch.mockRejectedValueOnce(conflicto([{ id: 45, codigo: '2026/0345', fecha: '2026-12-09', gestora: null, tuya: true }]));
    patch.mockResolvedValueOnce({ success: true, data: { ...FACTURA, fecha_emision: '2026-12-08', arrastradas: [{ id: 45, codigo: '2026/0345', fechaAntes: '2026-12-09' }] } });
    const onSaved = vi.fn();
    render(<EditarFechasDialog invoice={FACTURA} onClose={vi.fn()} onSaved={onSaved} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    cambiarA('2026-12-08');
    // No la bloquea por adelantado: es la anterior, se puede mover.
    expect(await screen.findByText(/anterior en la serie, es del 09\/12\/2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Guardar fecha/ }));
    const ofrece = await screen.findByRole('button', { name: 'Cambiar también la 2026/0345 a esa fecha' });
    fireEvent.click(ofrece);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(patch).toHaveBeenLastCalledWith('/invoices/46/fechas', { fechaEmision: '2026-12-08', arrastrarAnteriores: true });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/2026\/0345/) }));
  });

  it('la anterior no es suya: dice cuál y quién la lleva, y no ofrece el botón', async () => {
    patch.mockRejectedValueOnce(conflicto([{ id: 45, codigo: '2026/0345', fecha: '2026-12-09', gestora: 'Gestora Ejemplo', tuya: false }]));
    render(<EditarFechasDialog invoice={FACTURA} onClose={vi.fn()} onSaved={vi.fn()} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    cambiarA('2026-12-08');
    fireEvent.click(screen.getByRole('button', { name: /Guardar fecha/ }));
    expect(await screen.findByText(/No puedes cambiar la 2026\/0345/)).toBeTruthy();
    expect(screen.getByText(/la lleva Gestora Ejemplo/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Cambiar también/ })).toBeNull();
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it('por delante de la siguiente: no se puede guardar (el orden no se salta)', async () => {
    get.mockResolvedValue({ success: true, data: { ...FACTURA, margen_fecha: { desde: null, hasta: { codigo: '2026/0347', fecha: '2026-12-09' } } } });
    render(<EditarFechasDialog invoice={FACTURA} onClose={vi.fn()} onSaved={vi.fn()} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    cambiarA('2026-12-10');
    await waitFor(() => expect((screen.getByRole('button', { name: /Guardar fecha/ }) as HTMLButtonElement).disabled).toBe(true));
  });


  it('CRM#1168: errata de mes antes de la anterior — sugiere corregir, no arrastrar', async () => {
    get.mockResolvedValue({ success: true, data: { ...FACTURA, margen_fecha: { desde: { codigo: '2026/0360', fecha: '2026-12-12' }, hasta: { codigo: '2026/0362', fecha: '2026-12-14' } } } });
    render(<EditarFechasDialog invoice={{ ...FACTURA, fecha_emision: '2026-12-13' }} onClose={vi.fn()} onSaved={vi.fn()} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    cambiarA('2026-02-13');
    expect(await screen.findByText('¿Querías poner el 13/12/2026?')).toBeTruthy();
    expect(screen.queryByText(/Pulsa «Guardar fecha»: te diremos qué facturas anteriores/)).toBeNull();
    fireEvent.click(screen.getByTestId('usar-sugerencia'));
    expect((screen.getByLabelText('Fecha de emisión') as HTMLInputElement).value).toBe('2026-12-13');
  });

  it('CRM#1168: antes de la anterior sin sugerencia posible — sigue ofreciendo arrastrar', async () => {
    get.mockResolvedValue({ success: true, data: { ...FACTURA, margen_fecha: { desde: { codigo: '2026/0360', fecha: '2026-12-12' }, hasta: { codigo: '2026/0362', fecha: '2026-12-14' } } } });
    render(<EditarFechasDialog invoice={{ ...FACTURA, fecha_emision: '2026-12-13' }} onClose={vi.fn()} onSaved={vi.fn()} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    cambiarA('2026-02-25');
    expect(await screen.findByText(/anterior en la serie, es del 12\/12\/2026/)).toBeTruthy();
    expect(screen.queryByText(/¿Querías poner el/)).toBeNull();
  });

  it('nombra varias anteriores en castellano', () => {
    expect(listaDeCodigos([{ codigo: '2026/0345' }])).toBe('la 2026/0345');
    expect(listaDeCodigos([{ codigo: 'A' }, { codigo: 'B' }, { codigo: 'C' }])).toBe('la A, la B y la C');
  });
});

describe('09/12 · sin DNI se trabaja; sin DNI no sale', () => {
  it('vacío o «—» falta siempre; uno válido, no', () => {
    expect(faltaNifCliente({ cliente_nif: '—' })).toBe(true);
    expect(faltaNifCliente({ cliente_nif: '' })).toBe(true);
    expect(faltaNifCliente({ cliente_nif: '48392017V', cliente_pais: 'España', created_at: '2026-12-10T10:00:00Z' })).toBe(false);
    // Una nueva con uno de relleno tampoco sale (CRM#1396).
    expect(faltaNifCliente({ cliente_nif: '00000000T', cliente_pais: 'España', created_at: '2026-12-10T10:00:00Z' })).toBe(true);
    expect(AVISO_FALTAN_DATOS_FISCALES).toMatch(/complétalos para descargarla o enviarla/);
  });
});
