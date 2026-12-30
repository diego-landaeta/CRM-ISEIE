// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

/* La revisión diaria de los formularios, al pie de Webhooks › Prospectos. */
const h = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn(), toast: vi.fn(), puede: vi.fn() }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: h.puede }) }));
vi.mock('@/shared/api/client', () => ({ default: { get: h.get, post: h.post, put: h.put, delete: h.del } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: h.toast }));

import RevisionDiaria from '@/modules/webhooks/components/RevisionDiaria';
import { fraseDe, generarClave } from '@/modules/webhooks/lib/revision';

const DATOS = { encendida: true, ultima: null, exclusiones: [], cruce: null };
const con = (extra = {}) => ({ success: true, data: { ...DATOS, ...extra } });
const pintar = () => render(<RevisionDiaria projectId={3} formularios={[{ id: 15, nombre: 'Web' }]} />);

afterEach(cleanup);
beforeEach(() => { vi.clearAllMocks(); h.puede.mockReturnValue(true); h.get.mockResolvedValue(con()); });

describe('Revisión diaria de los formularios', () => {
  it('apagada, lo dice', async () => {
    h.get.mockResolvedValue(con({ encendida: false }));
    pintar();
    expect(await screen.findByText(/^Apagada: no revisa ni avisa/)).toBeTruthy();
  });

  it('apagada, quien no puede encenderla no ve nada; encendida, sí', async () => {
    h.puede.mockReturnValue(false);
    h.get.mockResolvedValue(con({ encendida: false }));
    const { container } = pintar();
    await waitFor(() => expect(h.get).toHaveBeenCalled());
    await Promise.resolve();
    expect(container.textContent).toBe('');
    cleanup();
    h.get.mockResolvedValue(con());
    pintar();
    expect(await screen.findByText('Revisión diaria')).toBeTruthy();
  });

  it('una pasada fallida no dice que todo ha entrado bien', async () => {
    h.get.mockResolvedValue(con({ ultima: { dia: '2026-12-30', estado: 'fallida', hallazgos: [], avisado: false, acabada_at: null } }));
    pintar();
    expect(await screen.findByText('La última no se pudo completar')).toBeTruthy();
    expect(screen.queryByText('Todo ha entrado bien.')).toBeNull();
  });

  it('revisar ahora enseña lo que encuentra', async () => {
    h.post.mockResolvedValue({ success: true, data: [{ tipo: 'cruce', formulario: 'Web', cuantas: 2, desde: '2026-12-29T08:00:00Z' }] });
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar ahora' }));
    expect(await screen.findByText(/Web: 2 envíos de la web no están en el CRM/)).toBeTruthy();
    expect(h.post).toHaveBeenCalledWith('/revision-formularios/revisar?projectId=3', {});
  });

  it('excluye una página', async () => {
    h.post.mockResolvedValue(con({ exclusiones: [{ id: 1, tipo: 'pagina', form_template_id: null, valor: '/profesores', formulario: null }] }));
    pintar();
    fireEvent.change(await screen.findByLabelText('Dirección de la página'), { target: { value: 'https://web.test/profesores/' } });
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(h.post).toHaveBeenCalledWith('/revision-formularios/exclusiones?projectId=3', { tipo: 'pagina', valor: 'https://web.test/profesores/' }));
    expect(await screen.findByText('/profesores')).toBeTruthy();
  });

  it('el cruce pide clave la primera vez', async () => {
    h.put.mockResolvedValue(con());
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: 'Poner' }));
    fireEvent.change(screen.getByLabelText('Dirección del complemento en la web'), { target: { value: 'https://web.test/x' } });
    expect(screen.getByRole('button', { name: 'Guardar' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Generar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(h.put).toHaveBeenCalled());
    expect(h.put.mock.calls[0][1]).toMatchObject({ form_template_id: 15, url: 'https://web.test/x', activo: false, clave: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });

  it('las frases y la clave', () => {
    expect(fraseDe({ tipo: 'sin_mirar', que: 'los envíos de la web', motivo: 'no contesta', cuantas: 1, desde: '' })).toBe('No se ha podido mirar los envíos de la web: no contesta');
    expect(generarClave()).not.toBe(generarClave());
  });
});
