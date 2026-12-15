// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

/*
  CRM#1420 · Diego, 08/12: «La tutora en Notificaciones: sí, que entre».

  La campana la veía y el servidor le dejaba `/api/notifications`, pero la ruta
  la echaba a «Mi campus» y el menú no le enseñaba la entrada. Lo mismo a la
  redactora y al colaborador, que tienen la misma campana.
*/

const auth = vi.hoisted(() => ({ user: null, permissions: null, isAuthenticated: false, loading: false }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({}) }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({}), useOptionalTheme: () => 'dark' }));
vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { NAV_SECTIONS, entradasDeSeccion } = await import('@/shared/components/layout/Sidebar');
const { crearCan } = await import('@/shared/hooks/usePermission');
const { resolverPermisos } = await import('../../../backend/src/modules/permissions/resolver.js');
const { default: ProtectedRoute } = await import('@/shared/components/layout/ProtectedRoute');
const { ejemplosDeAvisos } = await import('@/modules/notificaciones/pages/NotificacionesPage');

const persona = (role) => ({ id: 1, role, roles_extra: [] });
const mapaDe = (role) => resolverPermisos({ role, roles_extra: [], excepciones: {} }).mapa;
const canDe = (role) => crearCan(persona(role), mapaDe(role));

/** Las direcciones del menú que ve alguien con ese rol. */
function menuDe(role) {
  const user = persona(role);
  const out = [];
  const recorrer = (items) => items.forEach((it) => { if (it.to) out.push(it.to); if (it.children) recorrer(it.children); });
  for (const s of NAV_SECTIONS) recorrer(entradasDeSeccion(s, { user, can: canDe(role), modules: undefined, projectType: 'educacion', soloColab: false }));
  return out;
}

const DONDE_CAE = { tutor: 'Mi campus', tutor_redactor: 'El tablero', colaborador: 'El tablero' };
function abrir(role, ruta) {
  Object.assign(auth, { user: persona(role), permissions: mapaDe(role), isAuthenticated: true });
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <Routes>
        <Route path="/notificaciones" element={<ProtectedRoute><p>Notificaciones</p></ProtectedRoute>} />
        <Route path="/prospectos" element={<ProtectedRoute><p>Prospectos</p></ProtectedRoute>} />
        <Route path="/mis-cursos/campus" element={<p>Mi campus</p>} />
        <Route path="/tareas" element={<p>El tablero</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe('la tutora, la redactora y el colaborador entran en Notificaciones (gemela de CRM#1420)', () => {
  it.each(['tutor', 'tutor_redactor', 'colaborador'])('%s: la ruta le deja entrar', (role) => {
    abrir(role, '/notificaciones');
    expect(screen.getByText('Notificaciones')).toBeTruthy();
  });

  it.each(['tutor', 'tutor_redactor', 'colaborador'])('%s: lo que no es suyo sigue fuera', (role) => {
    abrir(role, '/prospectos');
    expect(screen.queryByText('Prospectos')).toBeNull();
    expect(screen.getByText(DONDE_CAE[role])).toBeTruthy();
  });

  it.each(['tutor', 'tutor_redactor', 'colaborador'])('%s: el menú le enseña «Notificaciones»', (role) => {
    expect(menuDe(role)).toContain('/notificaciones');
  });

  it('a la tutora el menú no le enseña nada más que antes', () => {
    const suyo = menuDe('tutor').filter((r) => r !== '/notificaciones');
    // Nada de Prospectos, Ventas, Finanzas ni Clientes.
    expect(suyo.some((r) => /^\/(prospectos|finanzas|clientes|links-pago)/.test(r))).toBe(false);
  });

  it('a la gestora y a la admin, «Notificaciones» igual que siempre', () => {
    expect(menuDe('gestor')).toContain('/notificaciones');
    expect(menuDe('admin')).toContain('/notificaciones');
  });
});

describe('«Activa las notificaciones» habla de lo que le llega a cada uno (gemela de CRM#1420)', () => {
  it.each([
    ['tutor', /curso|consulta/, /prospecto|pago/],
    ['tutor_redactor', /curso|consulta/, /prospecto|pago/],
    ['colaborador', /tarea/, /prospecto|pago/],
  ])('%s: sus ejemplos, no los de ventas', (role, si, no) => {
    const texto = ejemplosDeAvisos(persona(role));
    expect(texto).toMatch(si);
    expect(texto).not.toMatch(no);
  });

  it('a la gestora y a la admin, los de siempre', () => {
    expect(ejemplosDeAvisos(persona('gestor'))).toMatch(/prospecto/);
    expect(ejemplosDeAvisos({ id: 1, role: 'tutor', roles_extra: ['gestor'] })).toMatch(/prospecto/);
  });
});
