// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

/** El día de una persona en Monitask (Diego, 23/12/2026): tramos, duración y capturas. */
const api = vi.hoisted(() => ({ detalleDelDia: vi.fn(), captura: vi.fn() }));
vi.mock('../api/monitask.api', () => ({ monitaskApi: api, errorDe: (e: Error) => e.message }));
import DetalleDelDia, { duracion } from './DetalleDelDia';

const T0 = Date.parse('2026-12-22T09:00:00Z');
beforeEach(() => {
  cleanup(); vi.clearAllMocks();
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private cb: (v: Array<{ isIntersecting: boolean }>) => void) {}
    observe() { this.cb([{ isIntersecting: true }]); }
    disconnect() {}
  });
  URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn();
  api.captura.mockResolvedValue(new Blob(['x']));
  api.detalleDelDia.mockResolvedValue({ data: {
    tramos: [{ inicio: '2026-12-22T09:00:00Z', fin: '2026-12-22T10:30:00Z', segundos: 5400, proyecto: 'Web', tarea: null, manual: false }],
    capturas: Array.from({ length: 30 }, (_, i) => T0 + i * 60_000),
  } });
});
const ver = () => render(<DetalleDelDia persona={5} nombre="P" dia="2026-12-22" />);

describe('el día de una persona', () => {
  it('la duración se lee en horas y minutos', () => {
    expect([40, 939, 3600, 5400, 28859].map(duracion)).toEqual(['40 s', '16 min', '1 h 00 min', '1 h 30 min', '8 h 01 min']);
  });
  it('enseña cada tramo en hora de Madrid, y las capturas por tandas', async () => {
    ver();
    await screen.findByText('1 h 30 min');
    expect(screen.getByText('11:30')).toBeTruthy();
    expect(screen.getByText('Capturas (30)')).toBeTruthy();
    await waitFor(() => expect(api.captura).toHaveBeenCalledTimes(24));
    fireEvent.click(screen.getByText('Ver más (6 por ver)'));
    await waitFor(() => expect(api.captura).toHaveBeenCalledTimes(30));
  });
  it('una captura se amplía, se pasa con las flechas y se cierra con Escape', async () => {
    ver();
    fireEvent.click(await screen.findByLabelText('Ampliar la captura de las 10:00'));
    expect(screen.getByRole('dialog').textContent).toMatch(/1 de 30/);
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByRole('dialog').textContent).toMatch(/2 de 30/);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('sin permiso para las capturas, solo los tramos', async () => {
    api.detalleDelDia.mockResolvedValue({ data: { tramos: [], capturas: null } });
    ver();
    await screen.findByText('Sin tramos este día.');
    expect(screen.queryByText(/Capturas/)).toBeNull();
  });
});
