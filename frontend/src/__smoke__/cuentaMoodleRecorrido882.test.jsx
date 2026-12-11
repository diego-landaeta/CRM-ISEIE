// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno, los matchers de jest-dom
// y la limpieza se ponen aquí.
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';

/*
  CRM-ISEIE#882 (gemela de CRM#1263) · el «Ver recorrido» de «Cuenta de Moodle por campus»
  en la ficha de Usuarios (Diego, 01/12): para qué sirve enlazar la cuenta de Moodle.

  - Con `users.edit` el bloque trae su botón; sin él, no.
  - Cada paso señala algo que está en el bloque (los anclajes `data-recorrido`).
  - Se abre solo al pulsar, desde dentro de la ficha, y la ficha no lo cierra.
*/

const permisos = vi.hoisted(() => ({ editar: true }));
const red = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }) => children }));
vi.mock('@/shared/api/client', () => ({ APP_BASE_URL: '', default: red }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, role: 'superadmin' }, projects: [{ id: 1, nombre: 'ISEIE' }] }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => (k === 'users.edit' ? permisos.editar : false), role: 'superadmin', roles: ['superadmin'], tieneRol: () => true, isAdmin: true }) }));
vi.mock('@/modules/equipo-comercial/components/EquipoComercial', () => ({ default: () => null }));
vi.mock('@/modules/permissions/api/permissions.api', () => ({
  getCatalogo: vi.fn(async () => ({ roles: [], secciones: [] })),
  getFicha: vi.fn(async () => null),
  guardarExcepciones: vi.fn(), cambiarRolAMedida: vi.fn(), vistaPreviaDeAlta: vi.fn(),
}));

const { EditUserModal } = await import('@/shared/pages/SettingsPage');
const { RECORRIDOS_COBROS } = await import('@/shared/lib/recorridosCobros');

const barbara = { id: 4, nombre: 'Bárbara', email: 'barbara@empresa.com', role: 'admin', projects: [] };
const ficha = () => <EditUserModal user={barbara} projects={[{ id: 1, nombre: 'ISEIE' }]} onClose={vi.fn()} onSaved={vi.fn()} />;
const campus = (extra) => ({
  project_id: 1, campus: 'ISEIE', gestionable: true, estado: 'sin_cuenta', moodle_user_id: null, cuenta: null, aviso: null, error: null,
  admin_sitio_excepcion: false, admin_sitio_excepcion_at: null, admin_sitio_excepcion_por: null, ...extra,
});
const DATOS = { aplica: true, campus: [
  campus({ project_id: 1, estado: 'enlazada', moodle_user_id: 77, cuenta: { id: 77, nombre: 'Bárbara Moodle', usuario: 'barbara.m', email: 'b@m.test', suspendido: false } }),
  campus({ project_id: 2, campus: 'ISECD', estado: 'pendiente' }),
] };
const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => {
  vi.clearAllMocks();
  permisos.editar = true;
  localStorage.clear();
  red.get.mockImplementation(async (url) => (
    url === '/users/4/moodle-campus' ? { success: true, data: DATOS } : { success: true, data: [] }));
});
afterEach(cleanup);

describe('CRM-ISEIE#882 · «Ver recorrido» de la cuenta de Moodle en la ficha', () => {
  it('con users.edit, el botón está en el bloque y los anclajes de sus pasos también', async () => {
    render(ficha());
    await screen.findByTestId('cuenta-moodle-por-campus');
    expect(screen.getByRole('button', { name: 'Ver recorrido: La cuenta de Moodle de una persona' })).toBeInTheDocument();
    expect(document.querySelector('[data-recorrido="ficha-usuario"]')).not.toBeNull();
    for (const p of RECORRIDOS_COBROS['cuenta-moodle'].pasos.filter((x) => x.donde)) {
      expect(document.querySelector(p.donde), p.donde).not.toBeNull();
    }
  });

  it('sin users.edit, ni bloque ni botón', async () => {
    permisos.editar = false;
    render(ficha());
    await esperar();
    expect(screen.queryByRole('button', { name: /Ver recorrido: La cuenta/ })).toBeNull();
  });

  it('no se abre solo; al pulsar cuenta para qué sirve y sigue abierto con la ficha debajo', async () => {
    render(ficha());
    await screen.findByTestId('cuenta-moodle-por-campus');
    await esperar();
    expect(document.getElementById('recorrido-titulo')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Ver recorrido: La cuenta de Moodle de una persona' }));
    expect(document.getElementById('recorrido-titulo')).toHaveTextContent('Para qué sirve');
    await act(async () => { await new Promise((r) => setTimeout(r, 900)); });
    expect(document.getElementById('recorrido-titulo')).not.toBeNull();
  });
});
