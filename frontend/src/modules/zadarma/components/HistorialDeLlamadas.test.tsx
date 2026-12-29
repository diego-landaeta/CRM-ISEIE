// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';

/** El historial del teléfono (Diego, 23/12/2026). */
const api = vi.hoisted(() => ({ getHistorial: vi.fn() }));
vi.mock('../api/zadarma.api', () => api);
import HistorialDeLlamadas from './HistorialDeLlamadas';

const una = (o = {}) => ({ id: 1, lead_id: null, lead_nombre: null, numero: '34600112233', direccion: 'saliente', inicio: new Date().toISOString(), duracion_seg: 82, contestada: true, estado: 'answered', persona: 'Eva R.', ...o });
const cuenta = { projectId: 4, issuerId: 9 };
beforeEach(() => { cleanup(); vi.clearAllMocks(); });

describe('el historial de llamadas', () => {
  it('dice a quién, cuándo, cuánto y cómo acabó, y deja volver a llamar', async () => {
    api.getHistorial.mockResolvedValue({ ve_mas: false, llamadas: [
      una(), una({ id: 2, lead_id: 9, lead_nombre: 'Ana P.', contestada: false, estado: 'busy', duracion_seg: 0 }),
      una({ id: 3, direccion: 'entrante', contestada: false, estado: 'cancel', numero: '(oculto)' }),
    ] });
    const llamar = vi.fn();
    render(<HistorialDeLlamadas cuenta={cuenta} bloqueado={false} onLlamar={llamar} />);
    expect(await screen.findByText(/^Hoy, .* · 1 min 22 s$/)).toBeTruthy();
    expect(screen.getByText(/Comunicaba/)).toBeTruthy();
    expect(screen.getByText(/Perdida/)).toBeTruthy();
    expect(api.getHistorial).toHaveBeenCalledWith({ projectId: 4, issuerId: 9, mias: true });
    fireEvent.click(screen.getByLabelText('Volver a llamar a +34600112233'));
    expect(llamar).toHaveBeenLastCalledWith({ projectId: 4, numero: '+34600112233' });
    fireEvent.click(screen.getByLabelText('Volver a llamar a Ana P.'));
    expect(llamar).toHaveBeenLastCalledWith({ projectId: 4, leadId: 9, nombre: 'Ana P.' });
    // Un número oculto no se puede volver a llamar, y una gestora no ve «De todos».
    expect(screen.getAllByLabelText(/Volver a llamar/)).toHaveLength(2);
    expect(screen.queryByText('De todos')).toBeNull();
  });
  it('quien ve más puede mirar las de todos, con quién llamó', async () => {
    api.getHistorial.mockResolvedValue({ ve_mas: true, llamadas: [una(), una({ id: 2, persona: null })] });
    render(<HistorialDeLlamadas cuenta={cuenta} bloqueado onLlamar={vi.fn()} />);
    fireEvent.click(await screen.findByText('De todos'));
    await waitFor(() => expect(api.getHistorial).toHaveBeenLastCalledWith({ projectId: 4, issuerId: 9, mias: false }));
    expect(await screen.findByText('Eva R.')).toBeTruthy();
    expect(screen.getByText('Sin asignar')).toBeTruthy();
    expect((screen.getAllByLabelText(/Volver a llamar/)[0] as HTMLButtonElement).disabled).toBe(true);
  });
  it('si falla, lo dice', async () => {
    api.getHistorial.mockRejectedValue(new Error('red'));
    render(<HistorialDeLlamadas cuenta={cuenta} bloqueado={false} onLlamar={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/historial/);
  });
});
