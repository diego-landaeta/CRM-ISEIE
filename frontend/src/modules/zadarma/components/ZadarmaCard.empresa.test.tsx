// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor, cleanup } from '@testing-library/react';

/* Zadarma por empresa (Diego, 23/12/2026): un bloque por empresa, también con la
   empresa o con «Todos» elegidos arriba; guardar va a la empresa, no a un campus. */
const get = vi.hoisted(() => vi.fn());
const put = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get, put, post: vi.fn(), delete: vi.fn() }, getAccessToken: () => null }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
const { default: ZadarmaCard } = await import('./ZadarmaCard');

const base = { secret_preview: null, zadarma_secret_preview: null, zona_horaria: 'Europe/Madrid', last_test_status: null, last_test_message: null, last_test_at: null };
const UNO = { ...base, issuer_id: 8, empresa: 'Empresa Uno', has_secret: true, faltan: ['Campus B'], campus: [{ id: 1, nombre: 'Campus A', conectado: true }, { id: 2, nombre: 'Campus B', conectado: false }] };
const DOS = { ...base, issuer_id: 9, empresa: 'Empresa Dos', has_secret: false, faltan: [], campus: [{ id: 4, nombre: 'Campus C', conectado: false }] };

afterEach(cleanup);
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

  it('la extensión se elige de las que hay en Zadarma, y varias personas pueden compartirla', async () => {
    get.mockImplementation(async (url: string) => ({
      success: true,
      data: url === '/zadarma/empresas' ? [UNO]
        : url.endsWith('/centralita') ? [{ extension: '100', nombre: 'Ana', conectada: true }, { extension: '101', nombre: 'Extension 101', conectada: false }]
          : [{ user_id: 1, nombre: 'Ana', role: 'gestor', extension: '100' }, { user_id: 2, nombre: 'Eva', role: 'gestor', extension: null }],
    }));
    put.mockImplementation(async () => ({ success: true, data: [] }));
    render(<ZadarmaCard issuerId={8} />);
    const lista = await screen.findByTestId('zadarma-centralita');
    expect(lista.textContent).toContain('sin asignar · sin conectar');
    const deEva = screen.getByLabelText('Extensión de Eva') as HTMLSelectElement;
    fireEvent.change(deEva, { target: { value: '101' } });
    expect(lista.textContent).not.toContain('compartida');
    fireEvent.change(deEva, { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Poner la misma extensión a quien no tiene'), { target: { value: '100' } });
    expect(deEva.value).toBe('100');
    expect(lista.textContent).toContain('compartida por 2');
    fireEvent.click(screen.getByRole('button', { name: /Guardar extensiones/ }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/zadarma/empresas/8/extensiones', { extensiones: [{ user_id: 2, extension: '100' }] }));
  });

  it('avisa de los campus que faltan y «Guardar» los completa sin mandar claves', async () => {
    render(<ZadarmaCard issuerId={8} />);
    const t = await screen.findByTestId('zadarma-empresa-8');
    expect(within(t).getByTestId('zadarma-faltan').textContent).toContain('Campus B');
    fireEvent.click(within(t).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/zadarma/empresas/8', { zona_horaria: 'Europe/Madrid' }));
    await waitFor(() => expect(within(t).queryByTestId('zadarma-faltan')).toBeNull());
  });

  it('el aviso de saldo: solo viaja lo que se cambia', async () => {
    render(<ZadarmaCard issuerId={8} />);
    const t = await screen.findByTestId('zadarma-empresa-8');
    expect((within(t).getByLabelText('Cuando quede esto o menos (€)') as HTMLInputElement).value).toBe('5');
    fireEvent.change(within(t).getByLabelText('Avisar del saldo bajo a'), { target: { value: 'avisos@ejemplo.test' } });
    fireEvent.click(within(t).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/zadarma/empresas/8', { zona_horaria: 'Europe/Madrid', aviso_saldo_correo: 'avisos@ejemplo.test' }));
  });
});
