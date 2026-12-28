// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno y la limpieza entre pruebas se ponen aquí.
import { afterEach as despuesDeCada } from 'vitest';
import { cleanup as limpiar } from '@testing-library/react';
despuesDeCada(() => limpiar());
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1008/#1022 · «Ya no trabaja aquí» en la pestaña Disponibilidad:
  el botón pide confirmación, llama al endpoint nuevo, pinta la fila en gris
  y deshabilita el checkbox de Activo/Pausado mientras está marcada.
*/

const h = vi.hoisted(() => ({ user: null, permissions: null, get: null, patch: null, confirmar: null }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user, permissions: h.permissions, projects: [] }) }));
vi.mock('@/shared/api/client', () => ({ default: { get: (...a) => h.get(...a), post: vi.fn(), patch: (...a) => h.patch(...a), delete: vi.fn() } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/useConfirm', () => ({ useConfirm: () => (...a) => h.confirmar(...a) }));
// Marca y Países son de otras pruebas; aquí solo importa la pestaña Disponibilidad.
vi.mock('@/shared/pages/MarcaSection', () => ({ default: () => <p>contenido-marca</p> }));
vi.mock('@/modules/settings/components/PaisesPorCampus', () => ({ default: () => <p>contenido-paises</p> }));

const { resolverPermisos } = await import('../../../backend/src/modules/permissions/resolver.js');
const { default: SettingsPage } = await import('@/shared/pages/SettingsPage');

function como(role) {
  h.user = { id: 7, nombre: 'Prueba', role };
  h.permissions = resolverPermisos({ role, roles_extra: [], excepciones: {} }).mapa;
}
const abrir = () => render(<MemoryRouter><SettingsPage /></MemoryRouter>);

const USUARIOS = [
  { id: 1, nombre: 'Gestora Activa', active: true, is_available: true, unavailable_reason: null, bloque_activo: null, bloques_futuros: 0, ya_no_trabaja_aqui: false, ya_no_trabaja_aqui_desde: null },
  { id: 2, nombre: 'Gestora De Baja', active: true, is_available: false, unavailable_reason: null, bloque_activo: null, bloques_futuros: 0, ya_no_trabaja_aqui: true, ya_no_trabaja_aqui_desde: '2026-12-01' },
];

beforeEach(() => {
  h.patch = vi.fn().mockResolvedValue({ success: true });
  h.get = vi.fn().mockImplementation((url) => {
    if (String(url).startsWith('/users/availability')) return Promise.resolve({ success: true, data: USUARIOS });
    return Promise.resolve({ success: true, data: [] });
  });
  h.confirmar = vi.fn().mockResolvedValue(true);
  como('admin');
});

const irADisponibilidad = async () => {
  abrir();
  fireEvent.click(screen.getByRole('button', { name: 'Disponibilidad' }));
  await screen.findByText('Gestora Activa');
};

describe('Disponibilidad · «Ya no trabaja aquí» (#1008/#1022)', () => {
  it('ya marcada: se ve el texto, el checkbox se deshabilita y el botón ofrece deshacer', async () => {
    await irADisponibilidad();
    expect(screen.getByText(/Ya no trabaja aquí · desde/)).toBeTruthy();
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes[0].disabled).toBe(false);
    expect(checkboxes[1].disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Ya no trabaja aquí' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Marcar como baja' })).toBeTruthy();
  });

  it('marcar pide confirmación y, al confirmar, llama al endpoint nuevo', async () => {
    await irADisponibilidad();
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como baja' }));
    await waitFor(() => expect(h.confirmar).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Ya no trabaja aquí', confirmLabel: 'Marcar', tone: 'destructive',
    })));
    await waitFor(() => expect(h.patch).toHaveBeenCalledWith('/users/1/ya-no-trabaja', { ya_no_trabaja_aqui: true }));
  });

  it('si se cancela la confirmación, no llama al servidor', async () => {
    h.confirmar.mockResolvedValue(false);
    await irADisponibilidad();
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como baja' }));
    await waitFor(() => expect(h.confirmar).toHaveBeenCalled());
    expect(h.patch).not.toHaveBeenCalled();
  });

  it('deshacer la baja pide una confirmación distinta y llama con false', async () => {
    await irADisponibilidad();
    fireEvent.click(screen.getByRole('button', { name: 'Ya no trabaja aquí' }));
    await waitFor(() => expect(h.confirmar).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Deshacer baja', confirmLabel: 'Deshacer', tone: 'default',
    })));
    await waitFor(() => expect(h.patch).toHaveBeenCalledWith('/users/2/ya-no-trabaja', { ya_no_trabaja_aqui: false }));
  });
});