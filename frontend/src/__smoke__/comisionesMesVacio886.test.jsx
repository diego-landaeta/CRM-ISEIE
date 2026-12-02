// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno y la limpieza entre pruebas se ponen aquí.
import { afterEach as despuesDeCada } from 'vitest';
import { cleanup as limpiar } from '@testing-library/react';
despuesDeCada(() => limpiar());
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#886 (gemela de CRM#1269) · Comisiones de tutores: el mes actual suele salir vacío y no se sabía
  adónde ir. Con el mes vacío, la pantalla dice cuál es el último mes con
  comisiones y lleva a él con un botón; con datos, no pregunta nada más.
*/

const h = vi.hoisted(() => ({ user: null, permissions: null, get: null, tutores: {}, pedidos: [] }));
h.get = vi.fn();
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user, permissions: h.permissions }) }));
const CAMPUS = vi.hoisted(() => [{ id: 1, nombre: 'Psiko' }]);
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1, nombre: 'Psiko' }, projects: CAMPUS, activeIssuer: null, activeIssuerId: null }),
}));
vi.mock('@/shared/hooks/useAmbito', () => ({ useProyectosDelAmbito: () => CAMPUS, useIdsDelAmbito: () => [1] }));
vi.mock('@/shared/api/client', () => ({ default: { get: (...a) => h.get(...a), post: vi.fn(), patch: vi.fn() }, API_BASE_URL: '/crm/api' }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/modules/tutores/api/tutores.api', () => ({
  tutoresApi: new Proxy({}, { get: (_t, k) => h.tutores[k] || (async () => ({ success: true, data: [] })) }),
}));
vi.mock('@/modules/tutores/components/Entregables', () => ({ default: () => null }));
vi.mock('@/modules/tutores/components/LoQueFactura', () => ({ default: () => null }));


const { resolverPermisos } = await import('../../../backend/src/modules/permissions/resolver.js');
const { default: ComisionesTutoresPage } = await import('@/modules/tutores/pages/ComisionesTutoresPage');

const FILA = { tutor_id: 3, tutor: 'Tutora Prueba', lineas: 1, base: '500', pendiente: '50', pagada: '0', revertida: '0', ultima_liquidacion: null, tutor_email: 't@prueba.local', tutor_iban: null };

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { id: 5, role: 'admin', roles_extra: [] };
  h.permissions = resolverPermisos({ role: 'admin', roles_extra: [], excepciones: {} }).mapa;
  h.get.mockResolvedValue({ success: true, data: [] });
  h.pedidos = [];
  // Con mes: solo lo de ese mes. Sin mes: todos los meses (así lo da el servidor).
  h.tutores = {
    resumenComisiones: async (q) => {
      h.pedidos.push(q.periodo ?? null);
      const todos = [{ ...FILA, periodo: '2026-09' }, { ...FILA, periodo: '2026-10' }];
      return { success: true, data: q.periodo ? todos.filter((f) => f.periodo === q.periodo) : todos };
    },
  };
});

describe('Comisiones de tutores con el mes vacío (#886)', () => {
  it('dice cuál es el último mes con comisiones y lleva a él', async () => {
    render(<MemoryRouter><ComisionesTutoresPage /></MemoryRouter>);
    const boton = await screen.findByRole('button', { name: 'Ver octubre de 2026' });
    expect(screen.getByText(/La última es de octubre de 2026/)).toBeTruthy();
    fireEvent.click(boton);
    expect(await screen.findByText('Tutora Prueba')).toBeTruthy();
    expect(h.pedidos).toContain('2026-10');
  });

  it('con comisiones en el mes, no pregunta por los demás meses', async () => {
    h.tutores.resumenComisiones = async (q) => { h.pedidos.push(q.periodo ?? null); return { success: true, data: [{ ...FILA, periodo: q.periodo }] }; };
    render(<MemoryRouter><ComisionesTutoresPage /></MemoryRouter>);
    await screen.findByText('Tutora Prueba');
    await waitFor(() => expect(h.pedidos.length).toBeGreaterThan(0));
    expect(h.pedidos).not.toContain(null);
    expect(screen.queryByRole('button', { name: /^Ver [a-z]+ de \d{4}$/ })).toBeNull();
  });
});
