// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno, los matchers de jest-dom y la
// limpieza entre pruebas se ponen aquí (como en consultas-189).
import '@testing-library/jest-dom/vitest';
import { afterEach as despuesDeCada } from 'vitest';
import { cleanup as limpiar } from '@testing-library/react';

despuesDeCada(limpiar);
if (typeof window !== 'undefined') {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia ??= () => ({ matches: false, media: '', onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } });
}

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1019 (gemela de CRM#1427): en Consultas › Tutores, la última entrada a Moodle
  y las consultas fuera de plazo de cada tutor, marcadas cuando pasan los días del aviso,
  y la tarjeta del aviso de tutores inactivos: el admin la ve sin poder cambiarla; quien
  tiene los ajustes cambia los días (entre 1 y 60) desde la pantalla.
*/

const api = vi.hoisted(() => ({
  panelDeTutores: vi.fn(), avisoInactivos: vi.fn(), guardarAvisoInactivos: vi.fn(),
  toast: vi.fn(),
  user: { role: 'admin' },
}));
vi.mock('@/modules/consultas/api/consultas.api', async (original) => {
  const real = await original();
  return { ...real, consultasApi: api };
});
vi.mock('@/shared/hooks/useToast', () => ({ toast: api.toast }));
// El mapa de permisos del servidor (#423): los de serie de sus roles.
vi.mock('@/contexts/AuthContext', async () => {
  const { resolverPermisos } = await import('../../../backend/src/modules/permissions/resolver.js');
  const mapa = (u) => (u ? resolverPermisos({ role: u.role, roles_extra: u.roles_extra || [], excepciones: {} }).mapa : null);
  return { useAuth: () => ({ user: api.user, permissions: mapa(api.user) }) };
});
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1, nombre: 'Campus de prueba' }, activeIssuerId: null }),
}));

import TutoresConsultasPage from '@/modules/consultas/pages/TutoresConsultasPage';

const diasAtras = (d) => new Date(Date.now() - d * 86400_000).toISOString();
const reales = { alumnos_activos: 4, consultas_abiertas: 2, alumnos_sin_mensajes: 0 };
const tutor = (extra) => ({
  id: 7, nombre: 'Tutora Inventada', email: 't@ejemplo.test', disponible: true, motivo_no_disponible: null,
  campus: ['Campus de prueba'], empresas: null, carga: null, desactualizada: true, ...reales, ...extra,
});
const ajustes = { activo: true, dias_sin_entrar: 7, dias_entre_avisos: 7, correo: false, sinMigracion: false, cambiadoPor: null, cambiadoAt: null };

beforeEach(() => {
  vi.clearAllMocks();
  api.user = { role: 'admin' };
  api.panelDeTutores.mockResolvedValue({ success: true, data: {
    tutores: [
      tutor({ ultimo_acceso_moodle: diasAtras(10), consultas_fuera_de_plazo: 2 }),
      tutor({ id: 8, nombre: 'Tutor Al Día', ultimo_acceso_moodle: diasAtras(1), consultas_fuera_de_plazo: 0 }),
      tutor({ id: 9, nombre: 'Tutor Sin Dato', ultimo_acceso_moodle: null, consultas_fuera_de_plazo: 0 }),
    ],
    campusSinTutor: [], diasPlazoCarga: 7, avisoInactivos: ajustes,
  } });
  api.avisoInactivos.mockResolvedValue({ success: true, data: {
    ajustes, puedeCambiar: false,
    tutores: [{ id: 7, nombre: 'Tutora Inventada', dias_sin_entrar: 10, consultas_fuera_de_plazo: 2, campus: ['Campus de prueba'] }],
  } });
  api.guardarAvisoInactivos.mockImplementation(async (d) => ({ success: true, data: { ...ajustes, ...d, cambiadoPor: 'Super Inventado' } }));
});

const pantalla = () => render(<MemoryRouter><TutoresConsultasPage /></MemoryRouter>);

describe('#1019 · Consultas › Tutores', () => {
  it('enseña la última entrada a Moodle y las consultas fuera de plazo, y marca a quien pasa los días', async () => {
    pantalla();
    expect(await screen.findByText('Tutora Inventada')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Última entrada a Moodle' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Fuera de plazo' })).toBeTruthy();
    expect(screen.getByText('10 días sin entrar')).toBeTruthy();
    expect(screen.queryByText('1 días sin entrar')).toBeNull();
    expect(screen.getByText('Sin dato')).toBeTruthy();
  });

  it('el admin ve la tarjeta del aviso y a quién se avisa, sin poder cambiarla', async () => {
    pantalla();
    expect(await screen.findByRole('heading', { name: 'Aviso de tutores inactivos' })).toBeTruthy();
    expect(api.avisoInactivos).toHaveBeenCalledWith({ projectId: 1, issuerId: null });
    expect(screen.getByText('Encendido')).toBeTruthy();
    expect(screen.getByTestId('tutores-inactivos-ahora').textContent)
      .toBe('Ahora mismo: Tutora Inventada (10 días sin entrar, 2 consultas fuera de plazo).');
    expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull();
  });

  it('quien tiene los ajustes cambia los días desde la pantalla, entre 1 y 60', async () => {
    api.user = { role: 'superadmin' };
    // Primero lo de serie; después de guardar, lo guardado (la tarjeta vuelve a leerlo).
    api.avisoInactivos
      .mockResolvedValueOnce({ success: true, data: { ajustes, puedeCambiar: true, tutores: [] } })
      .mockResolvedValue({ success: true, data: {
        ajustes: { ...ajustes, dias_sin_entrar: 10, correo: true, cambiadoPor: 'Super Inventado' }, puedeCambiar: true, tutores: [],
      } });
    pantalla();
    const dias = await screen.findByLabelText('Días sin entrar en Moodle');
    const guardar = screen.getByRole('button', { name: 'Guardar' });
    expect(guardar).toBeDisabled();

    fireEvent.change(dias, { target: { value: '0' } });
    expect(screen.getByRole('alert').textContent).toContain('entre 1 y 60');
    expect(guardar).toBeDisabled();

    fireEvent.change(dias, { target: { value: '10' } });
    fireEvent.click(screen.getByLabelText('También por correo'));
    fireEvent.click(guardar);
    await waitFor(() => expect(api.guardarAvisoInactivos).toHaveBeenCalledWith({
      activo: true, dias_sin_entrar: 10, dias_entre_avisos: 7, correo: true,
    }));
    expect(await screen.findByText(/Lo cambió Super Inventado/)).toBeTruthy();
  });

  it('la gestora no ve la tarjeta', async () => {
    api.user = { role: 'gestor' };
    pantalla();
    expect(await screen.findByText('Tutora Inventada')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Aviso de tutores inactivos' })).toBeNull();
    expect(api.avisoInactivos).not.toHaveBeenCalled();
  });
});
