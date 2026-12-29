// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno, los matchers de
// jest-dom y la limpieza entre pruebas se ponen aquí (como en sinTutorConPermiso808).
import '@testing-library/jest-dom/vitest';
import { afterEach as despuesDeCada } from 'vitest';
import { cleanup as limpiar } from '@testing-library/react';

despuesDeCada(limpiar);
if (typeof window !== 'undefined') {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia ??= () => ({ matches: false, media: '', onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } });
}

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/*
  «Mi tablero» (/tareas) tras `tasks.view_own` (QA de la tanda I, ISEIE#808,
  gemela de CRM#1160), como ya «Historial de tareas».

  Todo /api/tasks pide en el servidor `tasks.view_own` o `tasks.view_all`, y la
  gestora no trae ninguno. El menú enseña «Mi tablero» con `tasks.view_own`,
  pero la ruta no tenía guarda: al entrar por la dirección la pantalla se
  montaba y sus efectos pedían /tasks, /tasks/teams, /tasks/columns… antes de
  su propio «Tu rol no tiene acceso», y el servidor daba 403. Ahora va dentro
  de ConPermiso con la misma clave del menú; en su lugar AppLayout pinta
  «No tienes acceso» pidiendo ese permiso.
*/

const sesion = vi.hoisted(() => ({ user: null, permissions: null }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => sesion }));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1, nombre: 'Campus' }, activeIssuerId: null, projects: [{ id: 1 }] }),
}));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({}), useOptionalTheme: () => 'dark' }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/VerRecorrido', () => ({ default: () => null }));
const cliente = vi.hoisted(() => ({
  get: vi.fn(async () => ({ success: true, data: [] })),
  post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn(),
}));
vi.mock('@/shared/api/client', () => ({ default: cliente, API_BASE_URL: '/api', APP_BASE_URL: '' }));

const { default: ConPermiso } = await import('@/shared/components/layout/ConPermiso');
const { default: TasksPage } = await import('@/modules/tasks/pages/TasksPage');
const { rutaPermitida, permisoQueFalta } = await import('@/shared/components/layout/Sidebar');
const { crearCan } = await import('@/shared/hooks/usePermission');
const { resolverPermisos } = await import('../../../backend/src/modules/permissions/resolver.js');

const RUTA = '/tareas';
const SIN_TABLERO = /Tu rol no tiene acceso al tablero de tareas/;
const quien = (role) => ({ id: 1, nombre: 'Yo', role, roles_extra: [], active: true });
const mapaDe = (role) => resolverPermisos({ role }).mapa;

// La ruta tal como la declara App.jsx (la primera prueba comprueba que es así).
const abrir = () => render(
  <MemoryRouter initialEntries={[RUTA]}>
    <Routes>
      <Route path="/" element={<p>Inicio</p>} />
      <Route path={RUTA} element={<ConPermiso permiso="tasks.view_own"><TasksPage /></ConPermiso>} />
    </Routes>
  </MemoryRouter>,
);
const esperar = () => act(async () => { await new Promise((ok) => setTimeout(ok, 0)); });
const pedidas = () => cliente.get.mock.calls.map(([u]) => String(u).split('?')[0]);
const deTareas = () => pedidas().filter((u) => u === '/tasks' || u.startsWith('/tasks/'));

beforeEach(() => {
  sesion.user = null;
  sesion.permissions = null;
  cliente.get.mockClear();
});

describe('«Mi tablero» pide tasks.view_own (ISEIE#808)', () => {
  it('App.jsx pone la ruta dentro de ConPermiso con tasks.view_own, la clave del menú', () => {
    const app = readFileSync(resolve(process.cwd(), 'src/App.jsx'), 'utf8');
    expect(app).toMatch(/<Route path="\/tareas" element=\{<ConPermiso permiso="tasks\.view_own"><TasksPage \/><\/ConPermiso>\} \/>/);
    expect(app).not.toMatch(/<Route path="\/tareas" element=\{<TasksPage \/>\} \/>/);
  });

  it('gestora: sin tablero (ni view_own ni view_all), no ve la página ni se pide nada a /tasks', async () => {
    const mapa = mapaDe('gestor');
    expect(mapa['tasks.view_own']).not.toBe(true);
    expect(mapa['tasks.view_all']).not.toBe(true);
    sesion.user = quien('gestor');
    sesion.permissions = mapa;
    abrir();
    await esperar();
    expect(screen.queryByText('Tablero de tareas')).toBeNull();
    expect(deTareas()).toEqual([]);
    // Y lo que pinta AppLayout en su lugar: «No tienes acceso», pidiendo ESE permiso.
    const can = crearCan(quien('gestor'), mapa);
    expect(rutaPermitida(RUTA, can)).toBe(false);
    expect(permisoQueFalta(RUTA, can)).toBe('tasks.view_own');
  });

  it('mientras llegan los permisos (entrar por la dirección) no se monta ni se pide: era el 403 de la QA', async () => {
    sesion.user = quien('gestor');
    sesion.permissions = null;
    abrir();
    await esperar();
    expect(screen.queryByText('Tablero de tareas')).toBeNull();
    expect(deTareas()).toEqual([]);
  });

  it('sin la guarda, la pantalla sola sí pedía /tasks aunque dijera «Tu rol no tiene acceso»: lo que vio la QA', async () => {
    sesion.user = quien('gestor');
    sesion.permissions = mapaDe('gestor');
    render(<MemoryRouter initialEntries={[RUTA]}><TasksPage /></MemoryRouter>);
    await esperar();
    expect(screen.getByText(SIN_TABLERO)).toBeInTheDocument();
    expect(deTareas()).toEqual(expect.arrayContaining(['/tasks', '/tasks/columns']));
  });

  it('quien tiene tablero de serie (admin, colaborador, tutor, tutor redactor) sigue entrando', async () => {
    for (const rol of ['admin', 'colaborador', 'tutor', 'tutor_redactor']) {
      expect(mapaDe(rol)['tasks.view_own']).toBe(true);
      expect(rutaPermitida(RUTA, crearCan(quien(rol), mapaDe(rol)))).toBe(true);
    }
    sesion.user = quien('colaborador');
    sesion.permissions = mapaDe('colaborador');
    abrir();
    expect(await screen.findByText('Tablero de tareas')).toBeInTheDocument();
    expect(screen.queryByText(SIN_TABLERO)).toBeNull();
    expect(deTareas()).toContain('/tasks');
  });

  it('una gestora a la que se le da el tablero también entra', async () => {
    sesion.user = quien('gestor');
    sesion.permissions = { ...mapaDe('gestor'), 'tasks.view_own': true };
    abrir();
    expect(await screen.findByText('Tablero de tareas')).toBeInTheDocument();
    expect(screen.queryByText(SIN_TABLERO)).toBeNull();
    expect(deTareas()).toContain('/tasks');
  });
});
