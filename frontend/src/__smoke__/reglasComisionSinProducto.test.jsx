// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

/**
 * Una regla de comisión sin producto vale para todas las ventas de la gestora:
 * el diálogo lo dice, en vez de dejar el hueco del producto vacío.
 */

vi.mock('@/modules/commissions/api/commissions.api', () => ({
  commissionsApi: {
    listRules: vi.fn(async () => ({ success: true, data: [
      { id: 1, project_id: 15, user_id: 7, product_id: null, product_nombre: null, pct: 10, base_calc: 'cobrado', active: true, user_nombre: 'Ana Gestora', project_nombre: 'Campus' },
      { id: 2, project_id: 15, user_id: 8, product_id: 3, product_nombre: 'Máster en Psicología', pct: 8, base_calc: 'vendido', active: true, user_nombre: 'Bea Gestora', project_nombre: 'Campus' },
    ] })),
    createRule: vi.fn(), updateRule: vi.fn(), deleteRule: vi.fn(),
  },
}));
vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn(async () => ({ success: true, data: [] })) } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }) => children }));

const { default: RulesDialog } = await import('@/modules/commissions/components/RulesDialog');

afterEach(cleanup);

describe('Reglas de comisión · regla general', () => {
  it('la regla sin producto dice «Todas las ventas»; la de un producto, su nombre', async () => {
    render(<RulesDialog onClose={() => {}} />);
    const ana = (await screen.findByText('Ana Gestora')).parentElement;
    expect(ana.textContent).toMatch(/Ana Gestora→Todas las ventas/);
    expect(screen.getByText('Bea Gestora').parentElement.textContent).toMatch(/Máster en Psicología/);
  });
});

// QA de la #1412, ronda 5: con un nombre larguísimo sin espacios, a 375 px la fila
// se salía de la pantalla y la lista entera se desplazaba a lo ancho.
describe('Reglas de comisión · nombres largos', () => {
  it('la gestora y el producto de cada regla parten de línea', async () => {
    render(<RulesDialog onClose={() => {}} />);
    const ana = await screen.findByText('Ana Gestora');
    expect(ana.className).toMatch(/\[overflow-wrap:anywhere\]/);
    expect(screen.getByText('Todas las ventas').className).toMatch(/\[overflow-wrap:anywhere\]/);
    expect(screen.getByText('Máster en Psicología').className).toMatch(/\[overflow-wrap:anywhere\]/);
  });
});
