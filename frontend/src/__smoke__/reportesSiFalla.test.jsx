// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/* Si su resumen no carga, Reportes enseñaba 0 prospectos y 0 €, como si fuera verdad. Ahora lo dice y deja reintentar. */
const { get, ambito } = vi.hoisted(() => ({ get: vi.fn(), ambito: { current: null } }));
vi.mock('@/shared/api/client', () => ({ default: { get: (...a) => get(...a), post: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, role: 'admin' }, permissions: { '*': true }, ...ambito.current }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ambito.current }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true, tieneRol: () => true }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
const panel = () => ({ default: () => null });
vi.mock('@/modules/reports/components/ActividadPorComercial', () => ({ default: () => null, TarjetaActividad: () => null }));
vi.mock('@/modules/apostillas/components/CifrasApostillas', () => panel());
vi.mock('@/modules/reports/components/TasaDeCierre', () => panel());
vi.mock('@/shared/components/ReportsDownloadSection', () => panel());
vi.mock('@/shared/components/AsesorasPanel', () => panel());
vi.mock('@/modules/reports/components/DondePonerElDinero', () => panel());
vi.mock('@/modules/zadarma/components/LlamadasZadarma', () => panel());
vi.mock('@/modules/reports/components/PaisesDeEntrada', () => panel());
vi.mock('@/modules/reports/components/InformeMensual', () => panel());
vi.mock('@/shared/components/RankingsPanel', () => panel());
vi.mock('@/shared/components/PanelSeguimiento', () => panel());
vi.mock('@/modules/feedback/components/FeedbackEnReportes', () => ({ default: () => null, feedbackEnCsv: () => [] }));
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const { default: ReportsPage } = await import('@/shared/pages/ReportsPage');
const BIEN = { kpis: { prospectos: { value: 7 }, ventas: { value: 1 }, ingresos: { value: 300 }, tasa: { value: 14 } }, serie: [], rango: { grano: 'day' } };
const campus = (id, nombre) => ({ activeProject: { id, nombre }, projects: [{ id, nombre }], isAllProjects: false, activeIssuer: null, activeIssuerId: null });
const pantalla = () => <MemoryRouter><ReportsPage /></MemoryRouter>;
let resumen;

beforeEach(() => {
  ambito.current = campus(1, 'Campus Uno');
  resumen = async () => ({ success: true, data: BIEN });
  get.mockImplementation(async (url) => (String(url).startsWith('/informes/panel') ? resumen() : { success: true, data: [] }));
});
afterEach(cleanup);

describe('Reportes, si su resumen no carga', () => {
  it.each([
    ['falla la petición', async () => { throw new Error('Se cortó la red'); }],
    ['el servidor dice que no', async () => ({ success: false, error: 'Se cortó la red' })],
  ])('%s: lo dice, sin cifras inventadas, y «Reintentar» lo arregla', async (_n, mal) => {
    resumen = mal;
    render(pantalla());
    expect(await screen.findByRole('alert')).toHaveTextContent('No se ha podido cargar el resumen');
    expect(screen.getByRole('alert')).toHaveTextContent('Se cortó la red');
    expect(screen.queryAllByText('Tasa conv.')).toHaveLength(0);
    resumen = async () => ({ success: true, data: BIEN });
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findAllByText('Tasa conv.')).not.toHaveLength(0);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('al cambiar de campus y fallar, no deja las cifras del anterior', async () => {
    const { rerender } = render(pantalla());
    await screen.findAllByText('Tasa conv.');
    resumen = async () => { throw new Error('Se cortó la red'); };
    ambito.current = campus(2, 'Campus Dos');
    rerender(pantalla());
    await screen.findByRole('alert');
    await waitFor(() => expect(screen.queryAllByText('Tasa conv.')).toHaveLength(0));
  });
});
