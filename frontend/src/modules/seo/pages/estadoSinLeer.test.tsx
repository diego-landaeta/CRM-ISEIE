// @vitest-environment jsdom
// Si no se puede leer el estado, la pantalla lo dice: «no tiene … conectado» sería falso.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const gsc = vi.hoisted(() => ({ estado: vi.fn() }));
const ga = vi.hoisted(() => ({ estado: vi.fn() }));
vi.mock('../api/searchConsole.api', async (o) => ({ ...(await o<object>()), searchConsoleApi: gsc }));
vi.mock('@/modules/google-analytics/api/googleAnalytics.api', async (o) => ({ ...(await o<object>()), googleAnalyticsApi: ga }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/hooks/useCampusDeLaPantalla', () => {
  const campus = { id: 3, nombre: 'Campus', fijo: true, opciones: [] };
  return { useCampusDeLaPantalla: () => campus };
});
import SeoPage from './SeoPage';
import GoogleAnalyticsPage from '@/modules/google-analytics/pages/GoogleAnalyticsPage';

describe.each([['Search Console', SeoPage, gsc], ['Google Analytics', GoogleAnalyticsPage, ga]])('%s', (nombre, Pantalla, api) => {
  beforeEach(() => api.estado.mockReset());
  afterEach(cleanup);

  it('si falla la lectura, lo dice, y «Reintentar» vuelve a leer', async () => {
    api.estado.mockRejectedValueOnce(new Error('500')).mockResolvedValue({ activo: false, campus: [] });
    render(<MemoryRouter><Pantalla /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent(`No se han podido leer los datos de ${nombre}`);
    expect(screen.queryByText(/no tiene .* conectado/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/no tiene .* conectado/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
