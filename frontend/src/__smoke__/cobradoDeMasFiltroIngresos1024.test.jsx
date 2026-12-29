// @vitest-environment jsdom
// CRM-ISEIE#1024, gemela de CRM#1433 (frontend/src/test/cobradoDeMasFiltroIngresos1433.test.jsx).
// ISEIE no tiene un setup común de pruebas: el entorno y la limpieza, aquí.
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * CRM-ISEIE#1024/CRM#1433 · «Cobrado de más» en Ingresos: un select para
 * filtrar las ventas con más cobrado que su total, y una pastilla aparte en
 * la columna Estado (antes caía dentro de «pagado»). Mismo patrón que #186
 * («Reparto»): el filtro se manda tal cual al servidor, en las dos rutas que
 * alimentan la lista (`/conversions` sin fechas, `/conversions/filas` con
 * fechas, que es lo normal con el periodo por defecto puesto).
 */

if (typeof window !== 'undefined') {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia ??= () => ({ matches: false, media: '', onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } });
}

const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get, post: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, role: 'admin' } }) }));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({
    activeProject: { id: 1, nombre: 'Campus de prueba' }, activeIssuer: null, activeIssuerId: null,
    projects: [{ id: 1, nombre: 'Campus de prueba' }], switchProject: vi.fn(), switchIssuer: vi.fn(),
  }),
}));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true, veGestoras: false }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { default: IncomePage } = await import('@/modules/accounting/pages/IncomePage');

afterEach(cleanup);

/** Los `params` de la última llamada a esa ruta. */
const ultima = (ruta) => [...get.mock.calls].reverse().find(([u]) => u === ruta)?.[1]?.params || null;

const FILA_COBRADA_DE_MAS = {
  tipo: 'venta', clave_id: 77, fecha: '2026-12-01', fecha_de_la_venta: '2026-12-01',
  lead_id: 9, venta_id: 77, cliente: 'Cliente De Más', producto: 'Curso X',
  total: 500, pagado: 650, factura: null, factura_no_requerida: false, compartida: false,
};

beforeEach(() => {
  get.mockReset();
  get.mockImplementation(async (url) => {
    if (url === '/conversions/filas') return { success: true, data: [FILA_COBRADA_DE_MAS], pagination: { total: 1 } };
    if (url === '/conversions') return { success: true, data: [], pagination: { total: 0 }, totales: null };
    return { success: true, data: [], pagination: { total: 0 } };
  });
});

describe('CRM-ISEIE#1024 · Ingresos: filtro «Cobrado de más»', () => {
  it('con «Todas» no manda el filtro; al elegir «Cobrado de más», sí (en las dos rutas)', async () => {
    render(<MemoryRouter><IncomePage /></MemoryRouter>);
    await waitFor(() => expect(ultima('/conversions/filas')).not.toBeNull());
    expect(ultima('/conversions/filas')).not.toHaveProperty('cobradoDeMas');
    expect(ultima('/conversions')).not.toHaveProperty('cobradoDeMas');

    fireEvent.change(screen.getByLabelText('Estado de cobro:'), { target: { value: 'cobrado_de_mas' } });

    await waitFor(() => expect(ultima('/conversions/filas')).toMatchObject({ cobradoDeMas: 'true' }));
    expect(ultima('/conversions')).toMatchObject({ cobradoDeMas: 'true' });
  });

  it('una venta cobrada de más sale con su propia pastilla, no como «pagado»', async () => {
    render(<MemoryRouter><IncomePage /></MemoryRouter>);
    // La tabla de escritorio y la tarjeta de móvil pintan la misma fila a la vez.
    await screen.findAllByText('Cliente De Más');
    expect(screen.getAllByText('cobrado de más').length).toBeGreaterThan(0);
  });
});
