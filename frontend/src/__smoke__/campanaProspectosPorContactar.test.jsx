// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * La campana y los prospectos recién llegados.
 *
 *   npx vitest run src/__smoke__/campanaProspectosPorContactar.test.jsx
 *
 * La campana enseña a la administradora los últimos prospectos que han
 * entrado. Los pedía con `status: 'nuevo'`, pero desde la migración 075 un
 * prospecto entra como `por_contactar`: la lista salía vacía para todo lo que
 * llegó después. El servidor de verdad filtra por el estado que se le pide,
 * y eso es lo que imita el de aquí.
 */

const pedido = vi.hoisted(() => ({ leads: [] }));
const sesion = vi.hoisted(() => ({ user: null, activeProject: null }));

// Lo que hay en la base: uno de antes de la 075 y dos de después.
const EN_LA_BASE = [
  { id: 1, nombre: 'Viejo De Antes', email: 'viejo@ejemplo.test', status: 'nuevo', created_at: '2026-01-01T10:00:00Z' },
  { id: 2, nombre: 'Marta Recién Llegada', email: 'marta@ejemplo.test', status: 'por_contactar', created_at: '2026-12-07T10:00:00Z' },
  { id: 3, nombre: 'Luis Recién Llegado', email: 'luis@ejemplo.test', status: 'por_contactar', created_at: '2026-12-07T09:00:00Z' },
];

vi.mock('@/shared/api/client', () => ({
  default: {
    get: async (url, opts) => {
      if (url === '/leads') {
        pedido.leads.push(opts?.params);
        return { success: true, data: EN_LA_BASE.filter((l) => l.status === opts?.params?.status) };
      }
      if (url === '/leads/today') return { success: true, data: {} };
      return { success: true, data: [] };
    },
    patch: async () => ({ success: true }),
  },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => sesion }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }) => children }));

const { default: NotificationsBell } = await import('@/shared/components/layout/NotificationsBell');
const pintar = () => render(<MemoryRouter><NotificationsBell /></MemoryRouter>);

beforeEach(() => {
  pedido.leads = [];
  sesion.user = { id: 1, role: 'admin', nombre: 'Lucía' };
  sesion.activeProject = { id: 15, nombre: 'Campus' };
});
afterEach(cleanup);

describe('la campana · prospectos recién llegados', () => {
  it('los pide con el estado con el que entran hoy: «por_contactar»', async () => {
    pintar();
    await waitFor(() => expect(pedido.leads.length).toBeGreaterThan(0));
    expect(pedido.leads[0]).toMatchObject({ projectId: 15, status: 'por_contactar' });
  });

  // Rediseño (CRM-ISEIE#1030, gemela de CRM#1441): los avisos del proyecto van en la pestaña «Equipo».
  it('y salen en la lista al abrirla, en «Equipo»', async () => {
    pintar();
    await waitFor(() => expect(pedido.leads.length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole('button', { name: /^Notificaciones/ }));
    fireEvent.click(await screen.findByRole('tab', { name: /Equipo/ }));
    expect(await screen.findByText(/Marta Recién Llegada/)).toBeInTheDocument();
    expect(screen.getByText(/Luis Recién Llegado/)).toBeInTheDocument();
  });

  it('la gestora no los pide: es cosa de administración', async () => {
    sesion.user = { id: 9, role: 'gestor', nombre: 'Ana' };
    pintar();
    await new Promise((r) => setTimeout(r, 50));
    expect(pedido.leads).toHaveLength(0);
  });
});
