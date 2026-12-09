// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor, cleanup } from '@testing-library/react';

/** CRM-ISEIE#1027 (gemela de CRM#1438): «Otros pagadores» en la ficha, la tolerancia de la cuota y lo que le pasa a una cuota cobrada. */

const red = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
const permisos = vi.hoisted(() => ({ mapa: {} as Record<string, boolean> }));
const avisos = vi.hoisted(() => ({ toast: vi.fn() }));

vi.mock('@/shared/hooks/useToast', () => ({ toast: (...a: unknown[]) => avisos.toast(...a) }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/shared/api/client', () => ({
  default: {
    get: (...a: unknown[]) => red.get(...a), post: (...a: unknown[]) => red.post(...a),
    put: (...a: unknown[]) => red.put(...a), delete: (...a: unknown[]) => red.delete(...a),
  },
}));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k: string) => permisos.mapa[k] === true }) }));

import OtrosPagadoresCard from '@/modules/leads/components/OtrosPagadoresCard';
import ToleranciaCuota, { leerTolerancia } from '@/modules/accounting/pages/conciliacion/ToleranciaCuota';
import { incidenciaDe } from '@/modules/conversions/lib/incidenciaCuota';

const SUGERIDO = { id: 77, importe: 120, fecha: '2026-12-02', titular: 'Titular Inventado', correo: null, conversion_id: 5, programa: 'Curso inventado' };

afterEach(() => cleanup());

beforeEach(() => {
  red.get.mockReset(); red.post.mockReset(); red.put.mockReset(); red.delete.mockReset(); avisos.toast.mockReset();
  permisos.mapa = { 'leads.view': true, 'leads.edit': true, 'stripe.apuntar_sugerido': true, 'stripe.edit': true };
});

describe('Otros pagadores en la ficha (CRM#1438)', () => {
  it('lista los pagadores y los pagos que parecen de la ficha', async () => {
    red.get.mockResolvedValue({ success: true, data: { pagadores: [{ id: 1, email: 'familiar@ejemplo.test', nota: 'su madre', creado_por: null }], sugeridos: [SUGERIDO] } });
    render(<OtrosPagadoresCard leadId={9} emailDeLaFicha="alumna@ejemplo.test" />);
    expect(await screen.findByText('familiar@ejemplo.test')).toBeInTheDocument();
    expect(red.get).toHaveBeenCalledWith('/stripe-payments/ficha/9/pagadores');
    expect(screen.getByText(/su madre/)).toBeInTheDocument();
    expect(screen.getByText('Un pago de Stripe parece de esta ficha')).toBeInTheDocument();
    expect(screen.getByText(/A nombre de Titular Inventado/)).toBeInTheDocument();
  });

  it('no deja añadir un correo malo ni el de la ficha', async () => {
    red.get.mockResolvedValue({ success: true, data: { pagadores: [], sugeridos: [] } });
    render(<OtrosPagadoresCard leadId={9} emailDeLaFicha="alumna@ejemplo.test" />);
    const campo = await screen.findByLabelText('Correo del pagador');
    const boton = screen.getByRole('button', { name: 'Añadir' });
    fireEvent.change(campo, { target: { value: 'no-es-correo' } });
    expect(boton).toBeDisabled();
    expect(screen.getByText('Eso no parece un correo.')).toBeInTheDocument();
    fireEvent.change(campo, { target: { value: ' Alumna@Ejemplo.test ' } });
    expect(boton).toBeDisabled();
    expect(screen.getByText(/Ese es el correo de la ficha/)).toBeInTheDocument();
  });

  it('añade un pagador y dice cuántos pagos de antes se han asociado', async () => {
    red.get.mockResolvedValue({ success: true, data: { pagadores: [], sugeridos: [] } });
    red.post.mockResolvedValue({ success: true, data: { pagadores: [{ id: 2, email: 'empresa@ejemplo.test', nota: 'la empresa', creado_por: null }], asociados: 2 } });
    const recargas = vi.fn();
    window.addEventListener('ventas:cambiadas', recargas);
    render(<OtrosPagadoresCard leadId={9} />);
    fireEvent.change(await screen.findByLabelText('Correo del pagador'), { target: { value: 'Empresa@Ejemplo.test' } });
    fireEvent.change(screen.getByLabelText('Quién es'), { target: { value: 'la empresa' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Añadir' })); });
    expect(red.post).toHaveBeenCalledWith('/stripe-payments/ficha/9/pagadores', { email: 'empresa@ejemplo.test', nota: 'la empresa' });
    expect(screen.getByText('empresa@ejemplo.test')).toBeInTheDocument();
    expect(avisos.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('asociado 2 pagos') }));
    expect(recargas).toHaveBeenCalled();
    window.removeEventListener('ventas:cambiadas', recargas);
  });

  it('«Es suyo: apuntarlo» lo apunta y lo quita de la lista', async () => {
    red.get.mockResolvedValue({ success: true, data: { pagadores: [], sugeridos: [SUGERIDO] } });
    red.post.mockResolvedValue({ success: true, data: { sugeridos: [] } });
    render(<OtrosPagadoresCard leadId={9} />);
    const boton = await screen.findByRole('button', { name: /Es suyo: apuntarlo/ });
    await act(async () => { fireEvent.click(boton); });
    expect(red.post).toHaveBeenCalledWith('/stripe-payments/77/apuntar-sugerido', {});
    expect(screen.queryByTestId('pagos-sugeridos')).not.toBeInTheDocument();
  });

  it('«No es suyo» va a su ruta', async () => {
    red.get.mockResolvedValue({ success: true, data: { pagadores: [], sugeridos: [SUGERIDO] } });
    red.post.mockResolvedValue({ success: true, data: { sugeridos: [] } });
    render(<OtrosPagadoresCard leadId={9} />);
    const boton = await screen.findByRole('button', { name: /No es suyo/ });
    await act(async () => { fireEvent.click(boton); });
    expect(red.post).toHaveBeenCalledWith('/stripe-payments/77/no-es-suyo', {});
  });

  it('sin permiso para apuntar, lo ve pero no tiene los botones; sin editar, no hay formulario', async () => {
    permisos.mapa = { 'leads.view': true };
    red.get.mockResolvedValue({ success: true, data: { pagadores: [], sugeridos: [SUGERIDO] } });
    render(<OtrosPagadoresCard leadId={9} />);
    expect(await screen.findByText('Lo apunta quien lleva la venta.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /apuntarlo/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Correo del pagador')).not.toBeInTheDocument();
  });

  it('si el servidor no responde, lo dice y deja reintentar', async () => {
    red.get.mockRejectedValueOnce({ status: 502 });
    render(<OtrosPagadoresCard leadId={9} />);
    expect(await screen.findByText('El servidor no ha respondido.')).toBeInTheDocument();
    red.get.mockResolvedValue({ success: true, data: { pagadores: [], sugeridos: [] } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reintentar' })); });
    expect(await screen.findByText(/Ninguno: solo paga con el correo de la ficha/)).toBeInTheDocument();
  });

  it('sin ver prospectos no pinta nada ni pide nada', () => {
    permisos.mapa = {};
    const { container } = render(<OtrosPagadoresCard leadId={9} />);
    expect(container).toBeEmptyDOMElement();
    expect(red.get).not.toHaveBeenCalled();
  });
});

describe('tolerancia de la cuota (CRM#1438)', () => {
  it('lee la coma, el punto y rechaza lo raro', () => {
    expect(leerTolerancia('2,5')).toBe(2.5);
    expect(leerTolerancia('1.00')).toBe(1);
    expect(leerTolerancia('0')).toBe(0);
    expect(leerTolerancia('51')).toBeNull();
    expect(leerTolerancia('-1')).toBeNull();
    expect(leerTolerancia('1,234')).toBeNull();
    expect(leerTolerancia('mucho')).toBeNull();
  });

  it('se guarda solo si cambia, con el número', async () => {
    red.get.mockResolvedValue({ success: true, data: { margen: 1, cambiadoPor: null, cambiadoAt: null } });
    red.put.mockResolvedValue({ success: true, data: { margen: 3, cambiadoPor: 'Persona Inventada', cambiadoAt: null } });
    render(<ToleranciaCuota />);
    const campo = await screen.findByLabelText('Tolerancia de la cuota');
    expect(campo).toHaveValue('1');
    expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument();
    fireEvent.change(campo, { target: { value: '3' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Guardar' })); });
    expect(red.put).toHaveBeenCalledWith('/stripe-payments/cobros-ajustes', { margen: 3 });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar' })).not.toBeInTheDocument());
  });

  it('sin permiso para cambiarla, solo la enseña', async () => {
    permisos.mapa = {};
    red.get.mockResolvedValue({ success: true, data: { margen: 1.5, cambiadoPor: null, cambiadoAt: null } });
    render(<ToleranciaCuota />);
    expect(await screen.findByText(/Tolerancia de la cuota: 1,50/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});

describe('lo que le pasa a una cuota cobrada (CRM#1438)', () => {
  it('cada incidencia con su texto y su tono', () => {
    expect(incidenciaDe('devuelta')).toEqual({ texto: 'Devuelta', tono: 'bad' });
    expect(incidenciaDe('devuelta_parcial')?.texto).toBe('Devuelta en parte');
    expect(incidenciaDe('en_disputa')).toEqual({ texto: 'En disputa', tono: 'warn' });
    expect(incidenciaDe('disputa_perdida')?.tono).toBe('bad');
    expect(incidenciaDe('disputa_ganada')?.tono).toBe('ok');
    expect(incidenciaDe(null)).toBeNull();
    expect(incidenciaDe('otra_cosa')).toBeNull();
  });
});
