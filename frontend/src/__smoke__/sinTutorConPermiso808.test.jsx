// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno, los matchers de
// jest-dom y la limpieza entre pruebas se ponen aquí (como en preguntarConPermiso580).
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
  «Sin tutor» tras `tutores.gestionar` (QA de ISEIE#808, gemela de CRM#1160).

  El menú solo enseña /tutores/sin-tutor con `tutores.gestionar`, y el servidor
  pide lo mismo en GET /api/tutores/formaciones-sin-tutor. Pero la ruta no tenía
  guarda: al entrar por la dirección, mientras llegaban los permisos, la
  pantalla se montaba y hacía la llamada, y el servidor daba 403 (las diez
  rondas de la QA lo encontraron). Ahora va dentro de ConPermiso, como
  /informes/preguntar: sin el permiso no se monta ni se pide nada, y AppLayout
  pinta «No tienes acceso» con el permiso que falta.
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
const { default: FormacionesSinTutorPage } = await import('@/modules/tutores/pages/FormacionesSinTutorPage');
const { rutaPermitida, permisoQueFalta } = await import('@/shared/components/layout/Sidebar');
const { crearCan } = await import('@/shared/hooks/usePermission');
const { resolverPermisos } = await import('../../../backend/src/modules/permissions/resolver.js');

const RUTA = '/tutores/sin-tutor';
const API = '/tutores/formaciones-sin-tutor';
const quien = (role) => ({ id: 1, role, roles_extra: [], active: true });
const mapaDe = (role) => resolverPermisos({ role }).mapa;

// La ruta tal como la declara App.jsx (la primera prueba comprueba que es así).
const abrir = () => render(
  <MemoryRouter initialEntries={[RUTA]}>
    <Routes>
      <Route path="/" element={<p>Inicio</p>} />
      <Route path={RUTA} element={<ConPermiso permiso="tutores.gestionar"><FormacionesSinTutorPage /></ConPermiso>} />
    </Routes>
  </MemoryRouter>,
);
const esperar = () => act(async () => { await new Promise((ok) => setTimeout(ok, 0)); });
const pedidas = () => cliente.get.mock.calls.map(([u]) => String(u).split('?')[0]);

beforeEach(() => {
  sesion.user = null;
  sesion.permissions = null;
  cliente.get.mockClear();
});

describe('«Sin tutor» pide tutores.gestionar (ISEIE#808)', () => {
  it('las otras dos de Tutores (lista y Comisiones) también esperan al permiso: misma carrera al entrar por la dirección', () => {
    const app = readFileSync(resolve(process.cwd(), 'src/App.jsx'), 'utf8');
    expect(app).toMatch(/<Route path="\/tutores" element=\{<ConPermiso permiso="tutores\.gestionar"><TutoresPage \/><\/ConPermiso>\} \/>/);
    expect(app).toMatch(/<Route path="\/tutores\/comisiones" element=\{<ConPermiso permiso="tutores\.gestionar"><ComisionesTutoresPage \/><\/ConPermiso>\} \/>/);
  });

  it('App.jsx pone la ruta dentro de ConPermiso con tutores.gestionar', () => {
    const app = readFileSync(resolve(process.cwd(), 'src/App.jsx'), 'utf8');
    expect(app).toMatch(/<Route path="\/tutores\/sin-tutor" element=\{<ConPermiso permiso="tutores\.gestionar"><FormacionesSinTutorPage \/><\/ConPermiso>\} \/>/);
  });

  it('gestora sin el permiso: no ve la página ni se pide la API', async () => {
    const mapa = mapaDe('gestor');
    expect(mapa['tutores.gestionar']).not.toBe(true);
    sesion.user = quien('gestor');
    sesion.permissions = mapa;
    abrir();
    await esperar();
    expect(screen.queryByText('Formaciones sin tutor')).toBeNull();
    expect(pedidas()).not.toContain(API);
    // Y lo que pinta AppLayout en su lugar: «No tienes acceso», pidiendo ESE permiso.
    const can = crearCan(quien('gestor'), mapa);
    expect(rutaPermitida(RUTA, can)).toBe(false);
    expect(permisoQueFalta(RUTA, can)).toBe('tutores.gestionar');
  });

  it('mientras llegan los permisos (entrar por la dirección) no se monta ni se pide: era el 403 de la QA', async () => {
    sesion.user = quien('gestor');
    sesion.permissions = null;
    abrir();
    await esperar();
    expect(screen.queryByText('Formaciones sin tutor')).toBeNull();
    expect(pedidas()).not.toContain(API);
  });

  it('sin la guarda, la pantalla sola sí pedía la API: lo que vio la QA', async () => {
    sesion.user = quien('gestor');
    sesion.permissions = null;
    render(<MemoryRouter initialEntries={[RUTA]}><FormacionesSinTutorPage /></MemoryRouter>);
    await esperar();
    expect(pedidas()).toContain(API);
  });

  it('con el permiso (admin) se abre y pide sus formaciones', async () => {
    expect(mapaDe('admin')['tutores.gestionar']).toBe(true);
    sesion.user = quien('admin');
    sesion.permissions = mapaDe('admin');
    abrir();
    expect(await screen.findByText('Formaciones sin tutor')).toBeInTheDocument();
    expect(pedidas()).toContain(API);
    expect(rutaPermitida(RUTA, crearCan(quien('admin'), mapaDe('admin')))).toBe(true);
  });

  it('una gestora a la que se le da el permiso también entra', async () => {
    sesion.user = quien('gestor');
    sesion.permissions = { ...mapaDe('gestor'), 'tutores.gestionar': true };
    abrir();
    expect(await screen.findByText('Formaciones sin tutor')).toBeInTheDocument();
    expect(pedidas()).toContain(API);
  });
});
