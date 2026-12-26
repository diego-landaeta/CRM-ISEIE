// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * Rediseño (CRM-ISEIE#1030, gemela de CRM#1441) · La barra de pestañas de la entrada del menú (Lista, Proceso
 * comercial, Convocatorias…) va en las pantallas de la entrada, no en la ficha de
 * una persona o de una venta: la ficha trae su vuelta y sus propias pestañas.
 */

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 }, permissions: {} }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/components/layout/Sidebar', () => ({
  esSoloColaboraciones: () => false,
  construirNavSections: () => [],
  rutaPermitida: () => true,
  RUTA_HOY: '/dashboard',
  pestanasDeLaRuta: () => ({
    entrada: { label: 'Prospectos' },
    pestanas: [
      { label: 'Lista', to: '/leads' },
      { label: 'Proceso comercial', to: '/leads/proceso' },
    ],
  }),
}));

const { ProveedorPestanasDelMenu, BarraDePestanasDelMenu } = await import('@/shared/components/layout/PestanasDelMenu');

afterEach(cleanup);

function pintar(ruta) {
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <ProveedorPestanasDelMenu><BarraDePestanasDelMenu /></ProveedorPestanasDelMenu>
    </MemoryRouter>,
  );
}

describe('las pestañas del menú y las fichas (gemela de CRM#1441)', () => {
  it('en una pantalla de la entrada, sí', () => {
    pintar('/leads/proceso');
    expect(screen.getByText('Proceso comercial')).toBeInTheDocument();
  });

  it('en la ficha de una persona, no', () => {
    pintar('/leads/9001');
    expect(screen.queryByText('Proceso comercial')).toBeNull();
  });
});
