// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * #838 (gemela de CRM#1205) · «PayPal y banco» en el frontal de PRODUCCIÓN, compilado como tal
 * (`SOLO_EN_PRUEBAS` = false). Iba detrás de esa marca y no salía nunca, aunque
 * se encendiera; ahora manda el servidor (`/auth/me` → `funciones.cobros_externos`).
 * Apagado, la pantalla dice dónde se enciende y ya no habla del `.env`.
 */

vi.mock('@/shared/lib/enPruebas', async (original) => ({ ...(await original()), SOLO_EN_PRUEBAS: false }));
const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get, post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
const permisos = vi.hoisted(() => ({ mapa: {} }));
vi.mock('@/shared/hooks/usePermission', async (original) => ({
  ...(await original()),
  default: () => ({ can: (k) => permisos.mapa[k] === true }),
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 }, permissions: null }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 1, nombre: 'Campus' } }) }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({}), useOptionalTheme: () => 'dark' }));

const { NAV_SECTIONS, canSeeItem } = await import('@/shared/components/layout/Sidebar');
const { default: CobrosExternosPage } = await import('@/modules/accounting/pages/CobrosExternosPage');

function buscar(items, ruta) {
  for (const it of items || []) {
    if (it.to === ruta) return it;
    const hijo = buscar(it.children, ruta);
    if (hijo) return hijo;
  }
  return null;
}
const ENTRADA = NAV_SECTIONS.map((s) => buscar(s.items, '/accounting/cobros-externos')).find(Boolean);

afterEach(cleanup);

beforeEach(() => {
  get.mockReset();
  get.mockResolvedValue({ success: true, data: { paypal: false, santander: false } });
  permisos.mapa = { 'cobros_externos.view': true };
});

describe('la entrada del menú en producción', () => {
  it('existe y la enciende el servidor', () => {
    expect(ENTRADA).toBeTruthy();
    expect(ENTRADA.funcion).toBe('cobros_externos');
    expect(ENTRADA.permiso).toBe('cobros_externos.view');
  });
});

describe('apagado, la pantalla dice dónde se enciende', () => {
  it('a quien puede, con el enlace a los módulos', async () => {
    permisos.mapa['tareas_programadas.edit'] = true;
    render(<MemoryRouter><CobrosExternosPage /></MemoryRouter>);
    const enlace = await screen.findByRole('link', { name: /Módulos y tareas programadas/ });
    expect(enlace.getAttribute('href')).toBe('/configuracion/tareas-programadas');
    expect(screen.getByText(/en «Cobros de PayPal»/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\.env/);
  });

  it('a quien no puede, sin enlace y diciendo quién', async () => {
    render(<MemoryRouter><CobrosExternosPage /></MemoryRouter>);
    expect(await screen.findByText(/Un super admin puede encenderlo/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Módulos y tareas programadas/ })).toBeNull();
  });
});
