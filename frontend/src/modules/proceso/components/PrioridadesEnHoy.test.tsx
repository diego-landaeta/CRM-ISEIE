// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const traer = vi.fn();
let puede = true;
vi.mock('../api/agenda.api', () => ({ traerPrioridadesIA: (...a: unknown[]) => traer(...a) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => puede }) }));
const { default: PrioridadesEnHoy } = await import('./PrioridadesEnHoy');

const f = (n: number, gestora = 'Laura Ejemplo') => ({ lead_id: n, lead_nombre: `Persona ${n}`, gestora, ia_nivel: 'alta', ia_motivo: `Motivo ${n}`, ia_que_hacer: null });
const pinta = () => { const onAbrir = vi.fn(); return { onAbrir, ...render(<MemoryRouter><PrioridadesEnHoy projectId={3} onAbrir={onAbrir} /></MemoryRouter>) }; };
beforeEach(() => { traer.mockReset(); puede = true; });
afterEach(cleanup);

describe('Prioridades de la IA en el Dashboard', () => {
  it('enseña las tres primeras, abre su ficha y lleva a la cola', async () => {
    traer.mockResolvedValue([1, 2, 3, 4, 5].map((n) => f(n)));
    const { onAbrir } = pinta();
    fireEvent.click(await screen.findByText('Persona 2'));
    expect(onAbrir).toHaveBeenCalledWith(2);
    expect(screen.queryByText('Persona 4')).toBeNull();
    expect(screen.queryByText('Laura Ejemplo')).toBeNull();
    expect(screen.getByRole('link', { name: /Ver las 5/ }).getAttribute('href')).toBe('/leads/cola');
  });
  it('con varias gestoras dice de quién es cada una', async () => {
    traer.mockResolvedValue([f(1), f(2, 'Nora Modelo')]);
    pinta();
    expect(await screen.findByText('Nora Modelo')).toBeTruthy();
  });
  it('sin orden, si falla o sin permiso, no pinta nada', async () => {
    traer.mockRejectedValue(new Error('x'));
    const { container } = pinta();
    await waitFor(() => expect(traer).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
    cleanup(); traer.mockReset(); puede = false;
    pinta();
    expect(traer).not.toHaveBeenCalled();
  });
});
