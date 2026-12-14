// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, waitFor, cleanup } from '@testing-library/react';

/*
  CRM#1420 · «Qué avisos quiero», plegado por secciones.

   npx vitest run src/__smoke__/queAvisosQuiero1420.test.tsx

  Eran 65 interruptores seguidos: la página de Notificaciones medía 5.500 px y
  el «Estado de la integración» quedaba a seis pantallas de la lista. Ahora las
  dos secciones —Para hacer, Para saber— llegan plegadas y cada una dice cuántos
  tipos tiene y cuántos están apagados, que es lo que hay que saber sin abrirla.
*/

const api = vi.hoisted(() => ({ leer: vi.fn(), guardar: vi.fn() }));
const avisos = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: avisos.toast }));
vi.mock('@/modules/notificaciones/api/avisos.api', () => ({
  leerPreferencias: api.leer, guardarPreferencias: api.guardar,
}));

const { default: QueAvisosQuiero } = await import('@/modules/notificaciones/components/QueAvisosQuiero');

const TIPOS = [
  { tipo: 'lead_asignado', etiqueta: 'Prospecto asignado', descripcion: 'Cuando el reparto te adjudica una ficha', clase: 'accion' },
  { tipo: 'lead_reminder', etiqueta: 'Recordatorio', descripcion: 'Un recordatorio que pusiste ha vencido', clase: 'accion' },
  { tipo: 'catalogo_revision', etiqueta: 'Revisión diaria', descripcion: 'El repaso diario', clase: 'aviso' },
];

afterEach(() => cleanup());
beforeEach(() => {
  vi.clearAllMocks();
  api.leer.mockResolvedValue({ tipos: TIPOS, apagados: ['catalogo_revision'], guardable: true, aviso: null });
  api.guardar.mockResolvedValue({ ok: true });
});

const seccion = (nombre: RegExp) => screen.findByRole('button', { name: nombre });

describe('«Qué avisos quiero» · plegado (#1420)', () => {
  it('llega plegado: ningún interruptor a la vista', async () => {
    render(<QueAvisosQuiero />);
    expect(await seccion(/Para hacer/)).toHaveAttribute('aria-expanded', 'false');
    expect(await seccion(/Para saber/)).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
  });

  it('cada sección dice cuántos tipos tiene y cuántos están apagados', async () => {
    render(<QueAvisosQuiero />);
    expect(await seccion(/Para hacer/)).toHaveTextContent('2 tipos · todos encendidos');
    expect(await seccion(/Para saber/)).toHaveTextContent('1 tipo · 1 apagado');
  });

  it('al abrir una sección salen sus interruptores, y solo los suyos', async () => {
    render(<QueAvisosQuiero />);
    const hacer = await seccion(/Para hacer/);
    fireEvent.click(hacer);
    expect(hacer).toHaveAttribute('aria-expanded', 'true');
    const lista = screen.getByRole('list', { name: 'Para hacer' });
    expect(within(lista).getAllByRole('switch')).toHaveLength(2);
    expect(screen.queryByRole('switch', { name: /Revisión diaria/ })).toBeNull();
    fireEvent.click(hacer);
    expect(screen.queryAllByRole('switch')).toHaveLength(0);
  });

  it('dentro de su sección la fila no repite «Hacer» ni «Saber»', async () => {
    render(<QueAvisosQuiero />);
    fireEvent.click(await seccion(/Para hacer/));
    const lista = screen.getByRole('list', { name: 'Para hacer' });
    expect(within(lista).queryByText('Hacer')).toBeNull();
    fireEvent.click(await seccion(/Para saber/));
    expect(within(screen.getByRole('list', { name: 'Para saber' })).queryByText('Saber')).toBeNull();
  });

  it('apagar uno cambia el resumen de su sección y saca «Guardar»', async () => {
    render(<QueAvisosQuiero />);
    const hacer = await seccion(/Para hacer/);
    expect(screen.queryByRole('button', { name: /Guardar/ })).toBeNull();
    fireEvent.click(hacer);
    fireEvent.click(screen.getByRole('switch', { name: 'Apagar Recordatorio' }));
    expect(hacer).toHaveTextContent('2 tipos · 1 apagado');
    expect(screen.getByRole('button', { name: /Guardar/ })).toBeInTheDocument();
  });

  it('«Guardar» sigue a la vista con la sección plegada, y manda la lista entera', async () => {
    render(<QueAvisosQuiero />);
    const hacer = await seccion(/Para hacer/);
    fireEvent.click(hacer);
    fireEvent.click(screen.getByRole('switch', { name: 'Apagar Recordatorio' }));
    fireEvent.click(hacer);
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    await waitFor(() => expect(api.guardar).toHaveBeenCalledTimes(1));
    expect([...api.guardar.mock.calls[0][0]].sort()).toEqual(['catalogo_revision', 'lead_reminder']);
    await waitFor(() => expect(screen.queryByRole('button', { name: /Guardar/ })).toBeNull());
  });

  // «Error interno del servidor» es lo que contesta el servidor de verdad; con
  // la expresión de antes solo se tapaba «Error interno» a secas.
  it.each(['Error interno', 'Error interno del servidor', 'Request failed with status code 500'])(
    'si el servidor falla al guardar (%s), no lo enseña: dice que los cambios siguen ahí', async (error) => {
    api.guardar.mockResolvedValue({ ok: false, error });
    render(<QueAvisosQuiero />);
    fireEvent.click(await seccion(/^Para hacer/));
    fireEvent.click(screen.getAllByRole('switch')[0]);
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    await waitFor(() => expect(avisos.toast).toHaveBeenCalled());
    const aviso = avisos.toast.mock.calls[0][0];
    expect(aviso.title).toBe('No se ha guardado');
    expect(aviso.description).not.toMatch(/Error interno|status code/);
    expect(aviso.description).toMatch(/Tus cambios siguen aquí/);
    expect(screen.getByText('Tienes cambios sin guardar.')).toBeInTheDocument();
  });

  it('si el servidor da un motivo, se enseña tal cual', async () => {
    api.guardar.mockResolvedValue({ ok: false, error: 'Ese tipo de aviso ya no existe.' });
    render(<QueAvisosQuiero />);
    fireEvent.click(await seccion(/^Para hacer/));
    fireEvent.click(screen.getAllByRole('switch')[0]);
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    await waitFor(() => expect(avisos.toast).toHaveBeenCalled());
    expect(avisos.toast.mock.calls[0][0].description).toMatch(/Ese tipo de aviso ya no existe\./);
  });

  it('si no se puede guardar, lo dice arriba aunque esté todo plegado', async () => {
    api.leer.mockResolvedValue({ tipos: TIPOS, apagados: [], guardable: false, aviso: 'Falta aplicar la migración 132.' });
    render(<QueAvisosQuiero />);
    expect(await screen.findByText('Falta aplicar la migración 132.')).toBeInTheDocument();
  });
});
