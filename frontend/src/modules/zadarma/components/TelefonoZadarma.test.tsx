// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent, waitFor, cleanup } from '@testing-library/react';

/** El teléfono del CRM (Diego, 23/12/2026). El marco de Zadarma, simulado: se le habla y contesta por postMessage. */
const api = vi.hoisted(() => ({ getEstado: vi.fn(), pedirTelefono: vi.fn(), marcar: vi.fn(), getLinea: vi.fn(), seguirLinea: vi.fn(), getHistorial: vi.fn() }));
vi.mock('../api/zadarma.api', () => api);
import TelefonoZadarma, { empresasDe } from './TelefonoZadarma';
import { abrirTelefono } from '../lib/telefono';

const campus = (project_id: number, issuer_id: number, extension: string | null, empresa = `E${issuer_id}`) => ({ project_id, issuer_id, extension, empresa });
const marco = () => screen.getByTitle('Teléfono de Zadarma') as HTMLIFrameElement;
let ordenes: Array<Record<string, unknown>>;
const espiar = () => { vi.spyOn(marco().contentWindow!, 'postMessage').mockImplementation(((d: Record<string, unknown>) => { ordenes.push(d); }) as never); };
const dice = (data: Record<string, unknown>) => act(async () => {
  window.dispatchEvent(new MessageEvent('message', { data, origin: window.location.origin, source: marco().contentWindow }));
});
const conectar = async () => { await waitFor(marco); espiar(); await dice({ telefono: 'cargado' }); await dice({ telefono: 'listo' }); };

beforeEach(() => {
  cleanup(); vi.clearAllMocks(); ordenes = [];
  api.getEstado.mockResolvedValue([campus(1, 8, '100'), campus(2, 8, '100'), campus(4, 9, '101'), campus(5, 7, null)]);
  api.getLinea.mockResolvedValue(null); api.seguirLinea.mockResolvedValue(undefined);
  api.pedirTelefono.mockResolvedValue({ extension: '100', sip: '1-100', clave: 'K' });
  api.marcar.mockImplementation(async (a: { numero?: string }) => ({ numero: a.numero || '+34600112233', extension: '100', lead_id: 9 }));
});

describe('el teléfono del CRM', () => {
  it('una cuenta por empresa, no por campus, y solo donde hay extensión', () => {
    expect(empresasDe([campus(1, 8, '100'), campus(2, 8, '100'), campus(4, 9, '101'), campus(5, 7, null)]).map((e) => [e.projectId, e.extension]))
      .toEqual([[1, '100'], [4, '101']]);
  });

  it('cerrado no conecta con nada', () => {
    render(<TelefonoZadarma />);
    expect(screen.queryByTitle('Teléfono de Zadarma')).toBeNull();
    expect(api.getEstado).not.toHaveBeenCalled();
  });

  it('desde una ficha: conecta con la cuenta de SU empresa, apunta y marca solo', async () => {
    render(<TelefonoZadarma />);
    await act(async () => abrirTelefono({ leadId: 9, projectId: 4, nombre: 'Ana P.' }));
    await conectar();
    expect(api.pedirTelefono).toHaveBeenCalledWith(4);
    await waitFor(() => expect(ordenes.at(-1)).toEqual({ orden: 'marcar', numero: '+34600112233' }));
    expect(api.marcar).toHaveBeenCalledTimes(1);
    expect(api.marcar).toHaveBeenCalledWith({ lead_id: 9 });
    await dice({ telefono: 'estado', que: 'confirmed' });
    expect(screen.getByText('Ana P.')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/Hablando · 00:00/);
    expect((screen.getByLabelText('Cerrar el teléfono') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Silenciar el micrófono'));
    expect(ordenes.at(-1)).toEqual({ orden: 'silenciar', si: true });
    fireEvent.click(screen.getByLabelText('Tecla 5'));
    expect(ordenes.at(-1)).toEqual({ orden: 'tono', tecla: '5' });
    fireEvent.click(screen.getByLabelText('Colgar'));
    expect(ordenes.at(-1)).toEqual({ orden: 'colgar' });
    await dice({ telefono: 'estado', que: 'fin' });
    expect(screen.getByRole('status').textContent).toBe('Listo para llamar');
  });

  it('un número escrito: se llama con «Intro» y, si falta el prefijo, se dice y no se marca', async () => {
    render(<TelefonoZadarma />);
    await act(async () => abrirTelefono());
    await conectar();
    const campo = screen.getByLabelText('Número al que llamar');
    fireEvent.change(campo, { target: { value: '+52 55 1234 5678' } });
    await act(async () => { fireEvent.keyDown(campo, { key: 'Enter' }); });
    expect(api.marcar).toHaveBeenCalledWith({ project_id: 1, numero: '+52 55 1234 5678' });
    expect(ordenes.at(-1)).toMatchObject({ orden: 'marcar' });
    await dice({ telefono: 'estado', que: 'busy' });
    expect(screen.getByText('Comunica.')).toBeTruthy();
    const antes = ordenes.length;
    api.marcar.mockRejectedValueOnce({ data: { error: 'Pon el prefijo del país delante' } });
    await act(async () => { fireEvent.click(screen.getByLabelText('Llamar')); });
    expect(screen.getByRole('alert').textContent).toMatch(/prefijo del país/);
    expect(ordenes).toHaveLength(antes);
  });

  it('una llamada que entra se puede contestar, y sin micrófono se explica', async () => {
    render(<TelefonoZadarma />);
    await act(async () => abrirTelefono());
    await conectar();
    await dice({ telefono: 'estado', que: 'incoming', numero: '34611' });
    fireEvent.click(screen.getByLabelText('Contestar'));
    expect(ordenes.at(-1)).toEqual({ orden: 'contestar' });
    await dice({ telefono: 'estado', que: 'noMicrophone' });
    expect(screen.getByRole('alert').textContent).toMatch(/micrófono/);
  });

  it('no hace caso a mensajes que no vienen de su marco', async () => {
    render(<TelefonoZadarma />);
    await act(async () => abrirTelefono());
    await waitFor(marco);
    await act(async () => { window.dispatchEvent(new MessageEvent('message', { data: { telefono: 'cargado' }, origin: 'https://otro.test', source: marco().contentWindow })); });
    await act(async () => { window.dispatchEvent(new MessageEvent('message', { data: { telefono: 'cargado' }, origin: window.location.origin, source: window })); });
    expect(api.pedirTelefono).not.toHaveBeenCalled();
  });
});

describe('una llamada a la vez (la extensión es de todo el equipo)', () => {
  it('con otra persona llamando, lo dice y no deja marcar; al terminar, avisa y ya se puede', async () => {
    api.getLinea.mockResolvedValue({ nombre: 'Eva R.', segundos: 65 });
    render(<TelefonoZadarma />);
    await act(async () => abrirTelefono());
    await conectar();
    await waitFor(() => expect(screen.getByText(/Hay una llamada en proceso/)).toBeTruthy());
    expect(screen.getByText(/Eva R\./).textContent).toMatch(/01:0[56]/);
    fireEvent.change(screen.getByLabelText('Número al que llamar'), { target: { value: '+34600112233' } });
    expect((screen.getByLabelText('Llamar') as HTMLButtonElement).disabled).toBe(true);
    api.getLinea.mockResolvedValue(null);
    await waitFor(() => expect(screen.getByText(/Línea libre/)).toBeTruthy(), { timeout: 8000 });
    expect((screen.getByLabelText('Llamar') as HTMLButtonElement).disabled).toBe(false);
  }, 12_000);

  it('desde una ficha con la línea ocupada: espera, y al quedar libre se llama con un clic', async () => {
    api.marcar.mockRejectedValueOnce({ data: { error: 'Hay una llamada en proceso', code: 'LINEA_OCUPADA' } });
    api.getLinea.mockResolvedValue({ nombre: 'Eva R.', segundos: 5 });
    render(<TelefonoZadarma />);
    await act(async () => abrirTelefono({ leadId: 9, projectId: 4, nombre: 'Ana P.' }));
    await conectar();
    await waitFor(() => expect(screen.getByText(/Hay una llamada en proceso/)).toBeTruthy());
    expect(ordenes.some((o) => o.orden === 'marcar')).toBe(false);
    api.getLinea.mockResolvedValue(null);
    await waitFor(() => expect(screen.getByText(/Línea libre.*Ana P\./)).toBeTruthy(), { timeout: 8000 });
    await act(async () => { fireEvent.click(screen.getByLabelText('Llamar')); });
    expect(api.marcar).toHaveBeenLastCalledWith({ lead_id: 9 });
    expect(ordenes.at(-1)).toMatchObject({ orden: 'marcar' });
  }, 12_000);

  it('al hablar avisa de que sigue y al colgar suelta la línea', async () => {
    render(<TelefonoZadarma />);
    await act(async () => abrirTelefono({ leadId: 9, projectId: 4 }));
    await conectar();
    await dice({ telefono: 'estado', que: 'confirmed' });
    expect(api.seguirLinea).toHaveBeenLastCalledWith(4, true);
    await dice({ telefono: 'estado', que: 'fin' });
    expect(api.seguirLinea).toHaveBeenLastCalledWith(4, false);
  });
});

it('el historial se mira en el propio teléfono y desde él se vuelve a llamar', async () => {
  api.getHistorial.mockResolvedValue({ ve_mas: false, llamadas: [{ id: 1, lead_id: null, lead_nombre: null, numero: '34600112233', direccion: 'saliente', inicio: new Date().toISOString(), duracion_seg: 5, contestada: true, estado: 'answered', persona: 'Yo' }] });
  render(<TelefonoZadarma />);
  await act(async () => abrirTelefono());
  await conectar();
  fireEvent.click(screen.getByRole('tab', { name: 'Historial' }));
  expect(screen.queryByLabelText('Tecla 5')).toBeNull();
  const otraVez = await screen.findByLabelText('Volver a llamar a +34600112233');
  await act(async () => { fireEvent.click(otraVez); });
  expect(api.getHistorial).toHaveBeenCalledWith({ projectId: 1, issuerId: 8, mias: true });
  expect(api.marcar).toHaveBeenLastCalledWith({ project_id: 1, numero: '+34600112233' });
  expect(ordenes.at(-1)).toMatchObject({ orden: 'marcar' });
  expect(screen.getByLabelText('Colgar')).toBeTruthy();
});
