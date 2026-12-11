// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

/**
 * QA de la #1412, ronda 3: el diálogo decía «Sin reglas configuradas» cuando no
 * había podido cargarlas, que es justo el engaño que arregla esta PR por otro
 * camino. Y si fallaba la lista de gestoras o la de campus, tiraba también las
 * reglas, que sí habían llegado.
 */

const REGLAS = [
  { id: 1, project_id: 15, user_id: 7, product_id: null, product_nombre: null, pct: 10, base_calc: 'cobrado', active: true, user_nombre: 'Ana Gestora', project_nombre: 'Campus' },
];
const h = vi.hoisted(() => ({ reglas: null, get: null }));
vi.mock('@/modules/commissions/api/commissions.api', () => ({
  commissionsApi: { listRules: vi.fn((...a) => h.reglas(...a)), createRule: vi.fn(), updateRule: vi.fn(), deleteRule: vi.fn() },
}));
vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn((...a) => h.get(...a)) } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }) => children }));

const { default: RulesDialog } = await import('@/modules/commissions/components/RulesDialog');
const caido = async () => { throw { status: 500, message: 'Error interno del servidor' }; };

beforeEach(() => {
  h.reglas = async () => ({ success: true, data: REGLAS });
  h.get = async () => ({ success: true, data: [] });
});
afterEach(cleanup);

describe('Reglas de comisión · si no cargan (#1412)', () => {
  it('si fallan las reglas, lo dice y deja reintentar; no dice que no hay', async () => {
    h.reglas = caido;
    render(<RulesDialog onClose={() => {}} />);
    expect(await screen.findByText('No se han podido cargar las reglas')).toBeTruthy();
    expect(screen.queryByText('Sin reglas configuradas')).toBeNull();
    h.reglas = async () => ({ success: true, data: REGLAS });
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Ana Gestora')).toBeTruthy();
    expect(screen.queryByText('No se han podido cargar las reglas')).toBeNull();
  });
  it('si fallan las gestoras o los campus, las reglas salen igual y se avisa de lo que falta', async () => {
    h.get = caido;
    render(<RulesDialog onClose={() => {}} />);
    expect(await screen.findByText('Ana Gestora')).toBeTruthy();
    expect(screen.getByText(/No se han podido cargar las gestoras ni los campus/)).toBeTruthy();
    expect(screen.queryByText('Sin reglas configuradas')).toBeNull();
  });
  it('sin reglas de verdad, sigue diciendo «Sin reglas configuradas»', async () => {
    h.reglas = async () => ({ success: true, data: [] });
    render(<RulesDialog onClose={() => {}} />);
    await waitFor(() => expect(screen.getByText('Sin reglas configuradas')).toBeTruthy());
  });
});
