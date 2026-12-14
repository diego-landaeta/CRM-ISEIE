// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

// En ISEIE no hay limpieza global entre pruebas: cada fichero la pide.
afterEach(cleanup);

/**
 * #1276 · Configuración › Módulos y tareas programadas: cada tarea con su
 * encendido, su ritmo y su hora, de dónde sale cada cosa y cómo le fue.
 */

const api = vi.hoisted(() => ({ listar: vi.fn(), cambiar: vi.fn() }));
const permisos = vi.hoisted(() => ({ v: { 'tareas_programadas.view': true, 'tareas_programadas.edit': true } }));
vi.mock('@/modules/tareas-programadas/api/tareasProgramadas.api', () => ({ tareasProgramadasApi: api }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => !!permisos.v[k] }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { default: TareasProgramadasPage } = await import('@/modules/tareas-programadas/pages/TareasProgramadasPage');

const tarea = (extra) => ({
  nombre: 'resumen_diario', titulo: 'Resumen del día y plan de mañana', frase: null,
  apagada: { valor: false, origen: 'defecto', variable: 'RESUMEN_DISABLED' },
  cada: { minutos: 30, origen: 'servidor', variable: 'RESUMEN_TICK_MS' },
  horas: [{ variable: 'RESUMEN_HORA', etiqueta: 'Hora del resumen del día', defecto: 19, valor: 20, origen: 'pantalla' }],
  estado: 'bien', corriendo: false,
  ultima: { cuando: new Date().toISOString(), ok: true, mensaje: null, duracionMs: 30 },
  cambiadoPor: 'Diego', cambiadoAt: new Date().toISOString(),
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  permisos.v = { 'tareas_programadas.view': true, 'tareas_programadas.edit': true };
  api.listar.mockResolvedValue({ success: true, data: { tareas: [
    tarea(),
    tarea({
      nombre: 'correo_entrante', titulo: 'Correo entrante', horas: [],
      apagada: { valor: true, origen: 'servidor', variable: 'CORREO_ENTRANTE_DISABLED' },
      cada: { minutos: 5, origen: 'defecto', variable: 'CORREO_ENTRANTE_TICK_MS' },
      ultima: { cuando: new Date().toISOString(), ok: false, mensaje: 'Hostinger no contesta', duracionMs: 10 },
      cambiadoPor: null, cambiadoAt: null,
    }),
  ] } });
  api.cambiar.mockImplementation(async (nombre, cambios) => ({ success: true, data: { tarea: {}, cambiados: Object.keys(cambios) } }));
});

describe('Módulos y tareas programadas (#1276)', () => {
  it('cada tarea dice si está encendida, de dónde sale y cómo le fue', async () => {
    render(<TareasProgramadasPage />);
    await screen.findByText('Resumen del día y plan de mañana');
    expect(screen.getByText(/2 tareas · 1 apagadas/)).toBeTruthy();
    expect(screen.getAllByText('fijado en el servidor').length).toBeGreaterThan(0);
    expect(screen.getAllByText('del CRM').length).toBeGreaterThan(0);
    expect(screen.getByText(/Última vuelta .*, bien/)).toBeTruthy();
    // La apagada no enseña su último fallo como si siguiera fallando.
    expect(screen.getAllByText('Apagada').length).toBeGreaterThan(0);
    expect(screen.getByText(/Cambiada en el CRM por Diego/)).toBeTruthy();
  });

  it('el interruptor apaga y enciende al momento', async () => {
    render(<TareasProgramadasPage />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Resumen del día y plan de mañana: encendida' }));
    await waitFor(() => expect(api.cambiar).toHaveBeenCalledWith('resumen_diario', { apagada: true }));
    fireEvent.click(screen.getByRole('switch', { name: 'Correo entrante: encendida' }));
    await waitFor(() => expect(api.cambiar).toHaveBeenCalledWith('correo_entrante', { apagada: false }));
  });

  it('el ritmo y la hora se guardan juntos, solo lo que cambió', async () => {
    render(<TareasProgramadasPage />);
    fireEvent.change(await screen.findByLabelText('Resumen del día y plan de mañana: cada cuántos minutos'), { target: { value: '15' } });
    fireEvent.change(screen.getByLabelText('Resumen del día y plan de mañana: Hora del resumen del día'), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.cambiar).toHaveBeenCalledWith('resumen_diario', { cada_minutos: 15, horas: { RESUMEN_HORA: 18 } }));
  });

  it('lo puesto en el CRM se devuelve al servidor con null', async () => {
    render(<TareasProgramadasPage />);
    await screen.findByText('Resumen del día y plan de mañana');
    fireEvent.click(screen.getAllByTitle('Que vuelva a mandar el servidor')[0]);
    await waitFor(() => expect(api.cambiar).toHaveBeenCalledWith('resumen_diario', { horas: { RESUMEN_HORA: null } }));
  });

  it('sin «Cambiar», todo se ve pero nada se toca', async () => {
    permisos.v = { 'tareas_programadas.view': true };
    render(<TareasProgramadasPage />);
    const sw = await screen.findByRole('switch', { name: 'Resumen del día y plan de mañana: encendida' });
    expect(sw.hasAttribute('disabled')).toBe(true);
    expect(screen.queryByTitle('Que vuelva a mandar el servidor')).toBeNull();
  });

  // QA de CRM-ISEIE#1000.
  it('un ritmo fuera de rango se avisa en la fila y no se envía', async () => {
    render(<TareasProgramadasPage />);
    const cada = await screen.findByLabelText('Resumen del día y plan de mañana: cada cuántos minutos');
    fireEvent.change(cada, { target: { value: '0' } });
    expect(screen.getByRole('alert').textContent).toMatch(/entre 1 y 10080 minutos/);
    expect(screen.getByRole('button', { name: 'Guardar' }).hasAttribute('disabled')).toBe(true);
    fireEvent.keyDown(cada, { key: 'Enter' });
    fireEvent.change(screen.getByLabelText('Resumen del día y plan de mañana: Hora del resumen del día'), { target: { value: '24' } });
    expect(api.cambiar).not.toHaveBeenCalled();
  });

  it('Intro en «Cada» guarda', async () => {
    render(<TareasProgramadasPage />);
    const cada = await screen.findByLabelText('Resumen del día y plan de mañana: cada cuántos minutos');
    fireEvent.change(cada, { target: { value: '45' } });
    fireEvent.keyDown(cada, { key: 'Enter' });
    await waitFor(() => expect(api.cambiar).toHaveBeenCalledWith('resumen_diario', { cada_minutos: 45 }));
  });

  it('la búsqueda no mira los acentos y dice cuando no encuentra nada', async () => {
    render(<TareasProgramadasPage />);
    await screen.findByText('Resumen del día y plan de mañana');
    expect(screen.getByRole('heading', { name: 'Tareas programadas' })).toBeTruthy();
    const busca = screen.getByLabelText('Buscar una tarea');
    fireEvent.change(busca, { target: { value: 'DIA' } });
    expect(screen.getByText('Resumen del día y plan de mañana')).toBeTruthy();
    expect(screen.queryByText('Correo entrante')).toBeNull();
    fireEvent.change(busca, { target: { value: 'zzz' } });
    expect(screen.getByText('Ninguna tarea con «zzz».')).toBeTruthy();
  });

  it('sin «Ver», ni la pide', () => {
    permisos.v = {};
    render(<TareasProgramadasPage />);
    expect(screen.getByText(/Esta pantalla es del super admin/)).toBeTruthy();
    expect(api.listar).not.toHaveBeenCalled();
  });
});
