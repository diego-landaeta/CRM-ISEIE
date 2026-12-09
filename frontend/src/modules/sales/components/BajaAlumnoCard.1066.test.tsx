// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1066 / CRM-ISEIE#1066 (Diego, 07/12/2026): el panel de disputa y «No pagará más».
  - Con una disputa abierta se ve el panel (importe, motivo, plazo, decisión, enlace).
  - «No pagará más» solo sale si algo cobra solo, pide confirmarlo y manda `dejar_de_cobrar`.
  - Sin marcarla, la baja va como siempre (sin `dejar_de_cobrar`).
  - Si algo no se pudo parar, lo dice en rojo.
*/

const get = vi.fn();
const put = vi.fn();
const toast = vi.fn();
vi.mock('@/shared/api/client', () => ({
  default: { get: (...a: unknown[]) => get(...a), put: (...a: unknown[]) => put(...a), delete: vi.fn() },
}));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: (...a: unknown[]) => toast(...a) }));

const { default: BajaAlumnoCard } = await import('./BajaAlumnoCard');

const MOTIVOS = [{ clave: 'impago', texto: 'Impago' }, { clave: 'otro', texto: 'Otro' }];
const AVISOS = { cuotas_pendientes: 3, importe_cuotas_pendientes: 300, pendiente: 300, cobro_automatico: true, suscripcion_activa: true };
const base = { disponible: true, baja: null, historial: [], avisos: AVISOS, motivos: MOTIVOS, disputas: [] };
const DISPUTA = {
  id: 1, cargo: 'ch_x', disputa: 'dp_x', estado: 'needs_response', motivo: 'fraudulent', importe: 120, moneda: 'EUR',
  responder_antes_de: '2026-12-20T23:59:00Z', decision: null, cargo_el: '2026-12-01T10:00:00Z',
};
const conBaja = {
  ...base,
  baja: { fecha: '2026-12-07', motivo: 'impago', motivo_texto: 'Impago', nota: null, por: 'Admin', at: '2026-12-07T10:00:00Z' },
};

const pintar = (props = {}) => render(<MemoryRouter><BajaAlumnoCard conversionId={9} {...props} /></MemoryRouter>);
async function rellenar() {
  fireEvent.click(await screen.findByRole('button', { name: 'Dar de baja al alumno' }));
  fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'impago' } });
}

beforeEach(() => { get.mockReset(); put.mockReset(); toast.mockReset(); });
afterEach(() => cleanup());

describe('BajaAlumnoCard · CRM#1455', () => {
  it('enseña la disputa abierta con su importe, motivo, plazo y el enlace a Disputas', async () => {
    get.mockResolvedValue({ success: true, data: { ...base, disputas: [DISPUTA] } });
    pintar();
    expect(await screen.findByText('Tiene una disputa abierta en Stripe')).toBeInTheDocument();
    expect(screen.getByText(/120,00/)).toBeInTheDocument();
    expect(screen.getByText(/Fraude/)).toBeInTheDocument();
    expect(screen.getByText(/Necesita respuesta/)).toBeInTheDocument();
    expect(screen.getByText(/Responder antes del/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver en Disputas' })).toHaveAttribute('href', '/accounting/disputas');
  });

  it('desde la ficha del cliente dice de qué compra es', async () => {
    get.mockResolvedValue({ success: true, data: base });
    pintar({ producto: 'Máster de prueba' });
    expect(await screen.findByText('Máster de prueba')).toBeInTheDocument();
  });

  it('sin disputas no hay panel', async () => {
    get.mockResolvedValue({ success: true, data: base });
    pintar();
    await screen.findByRole('button', { name: 'Dar de baja al alumno' });
    expect(screen.queryByText(/disputa abierta/)).not.toBeInTheDocument();
  });

  it('«No pagará más» pide confirmarlo y manda dejar_de_cobrar', async () => {
    get.mockResolvedValue({ success: true, data: base });
    put.mockResolvedValue({ success: true, data: { ...conBaja, cobros_parados: { cobro_automatico: 'apagado', suscripcion: 'cancelada', errores: [], texto: 'No pagará más: cobro automático apagado y suscripción de Stripe cancelada.' } } });
    const onCambio = vi.fn();
    pintar({ onCambio });
    await rellenar();
    const casilla = screen.getByLabelText(/No pagará más/);
    expect(screen.getByText(/Apaga el cobro automático de las cuotas y cancela la suscripción en Stripe\./)).toBeInTheDocument();
    fireEvent.click(casilla);
    fireEvent.click(screen.getByRole('button', { name: 'Dar de baja y dejar de cobrar' }));
    expect(put).not.toHaveBeenCalled();
    expect(screen.getByText(/¿Seguro\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sí, dejar de cobrar' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/conversions/9/baja',
      expect.objectContaining({ motivo: 'impago', dejar_de_cobrar: true })));
    await waitFor(() => expect(onCambio).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('suscripción de Stripe cancelada') }));
  });

  it('desde la confirmación, «Cancelar» vuelve al formulario sin mandar nada', async () => {
    get.mockResolvedValue({ success: true, data: base });
    pintar();
    await rellenar();
    fireEvent.click(screen.getByLabelText(/No pagará más/));
    fireEvent.click(screen.getByRole('button', { name: 'Dar de baja y dejar de cobrar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByText(/¿Seguro\?/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Motivo')).toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
  });

  it('sin marcarla, la baja va como siempre', async () => {
    get.mockResolvedValue({ success: true, data: base });
    put.mockResolvedValue({ success: true, data: conBaja });
    pintar();
    await rellenar();
    fireEvent.click(screen.getByRole('button', { name: 'Dar de baja' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][1]).not.toHaveProperty('dejar_de_cobrar');
  });

  it('si nada cobra solo, no ofrece la casilla', async () => {
    get.mockResolvedValue({ success: true, data: { ...base, avisos: { ...AVISOS, cobro_automatico: false, suscripcion_activa: false } } });
    pintar();
    await rellenar();
    expect(screen.queryByLabelText(/No pagará más/)).not.toBeInTheDocument();
  });

  it('si Stripe falla, lo dice en rojo', async () => {
    get.mockResolvedValue({ success: true, data: base });
    put.mockResolvedValue({ success: true, data: { ...conBaja, cobros_parados: { cobro_automatico: 'apagado', suscripcion: 'error', errores: ['Cancélala a mano en Stripe.'], texto: 'No pagará más: cobro automático apagado. Cancélala a mano en Stripe.' } } });
    pintar();
    await rellenar();
    fireEvent.click(screen.getByLabelText(/No pagará más/));
    fireEvent.click(screen.getByRole('button', { name: 'Dar de baja y dejar de cobrar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sí, dejar de cobrar' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: expect.stringContaining('a mano') })));
  });
});
