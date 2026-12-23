// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';

/* Zadarma por empresa (Diego, 23/12/2026): un bloque por empresa, también con la
   empresa o con «Todos» elegidos arriba; guardar va a la empresa, no a un campus. */
const get = vi.hoisted(() => vi.fn());
const put = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get, put, post: vi.fn(), delete: vi.fn() }, getAccessToken: () => null }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
const { default: ZadarmaCard } = await import('./ZadarmaCard');

const base = { secret_preview: null, zadarma_secret_preview: null, zona_horaria: 'Europe/Madrid', last_test_status: null, last_test_message: null, last_test_at: null };
const UNO = { ...base, issuer_id: 8, empresa: 'Empresa Uno', has_secret: true, faltan: ['Campus B'], campus: [{ id: 1, nombre: 'Campus A', conectado: true }, { id: 2, nombre: 'Campus B', conectado: false }] };
const DOS = { ...base, issuer_id: 9, empresa: 'Empresa Dos', has_secret: false, faltan: [], campus: [{ id: 4, nombre: 'Campus C', conectado: false }] };

beforeEach(() => {
  get.mockReset(); put.mockReset();
  get.mockImplementation(async (url: string) => ({ success: true, data: url === '/zadarma/empresas' ? [UNO, DOS] : [] }));
  put.mockImplementation(async () => ({ success: true, data: { ...UNO, faltan: [] } }));
});

describe('ZadarmaCard por empresa', () => {
  it('con «Todos», todas; con una empresa, la suya; con un campus, la de ese campus', async () => {
    const { rerender } = render(<ZadarmaCard />);
    expect(await screen.findByTestId('zadarma-empresa-8')).toBeTruthy();
    expect(screen.getByTestId('zadarma-empresa-9')).toBeTruthy();
    rerender(<ZadarmaCard issuerId={8} />);
    expect(screen.queryByTestId('zadarma-empresa-9')).toBeNull();
    rerender(<ZadarmaCard projectId={4} />);
    expect(screen.queryByTestId('zadarma-empresa-8')).toBeNull();
    expect(screen.getByTestId('zadarma-empresa-9')).toBeTruthy();
  });

  it('avisa de los campus que faltan y «Guardar» los completa sin mandar claves', async () => {
    render(<ZadarmaCard issuerId={8} />);
    const t = await screen.findByTestId('zadarma-empresa-8');
    expect(within(t).getByTestId('zadarma-faltan').textContent).toContain('Campus B');
    fireEvent.click(within(t).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/zadarma/empresas/8', { zona_horaria: 'Europe/Madrid' }));
    await waitFor(() => expect(within(t).queryByTestId('zadarma-faltan')).toBeNull());
  });
});
