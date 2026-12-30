// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

afterEach(cleanup);

/**
 * #423 · Los botones que reflejan un permiso del servidor también obedecen al
 * mapa. Regla estricta (Hugo, 21/10): el botón sale si salía antes Y la persona
 * tiene el permiso. Nadie ve nada nuevo; quitarle el permiso lo esconde.
 *
 * Con la ficha del prospecto: «Reasignar» (`leads.assign`) y «Fusionar»
 * (`leads.edit`), que antes miraban solo si era admin.
 */
const auth = vi.hoisted(() => ({ user: null, permissions: null }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));

vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn(async () => ({ success: true, data: [] })) } }));

const { MemoryRouter } = await import('react-router-dom');
const { default: FichaCabecera } = await import('@/modules/leads/components/lead-detail/FichaCabecera');
const { default: FichaColumnaDatos } = await import('@/modules/leads/components/lead-detail/FichaColumnaDatos');

// La ficha nueva (rediseño, gemela de CRM#1441): «Reasignar» va en el «⋮» de la cabecera (y en
// «asignado a…»), y «Fusionar duplicado», en la sección «Duplicados y fusión».
const lead = { id: 1, nombre: 'Ana', estado: 'nuevo', responsable_nombre: 'Laura' };
const resumen = { cargando: false, ventas: [], cuotas: [], campus: null, diplomas: [], recargar: () => {} };
const nada = () => {};
const pintar = (isAdmin) => {
  const r = render(
  <MemoryRouter>
    <FichaCabecera lead={lead} isAdmin={isAdmin} onEstadoCambiado={nada} onConvertir={nada} onNota={nada}
      onRecordatorio={nada} onCorreo={nada} onReasignar={nada} onFusionar={nada} />
    <FichaColumnaDatos lead={lead} resumen={resumen} contacto={null} proceso={null} extras={null}
      onVerPagos={nada} onVerCampus={nada} onFusionar={nada} />
  </MemoryRouter>,
  );
  // «Duplicados y fusión» sale plegada, como en la propuesta: se abre para mirar dentro.
  fireEvent.click(screen.getByRole('button', { name: /Duplicados y fusión/ }));
  return r;
};
const reasignar = () => screen.queryByRole('menuitem', { name: 'Reasignar' });

describe('botones por permiso (#423)', () => {
  beforeEach(() => { auth.user = { id: 3, role: 'admin' }; });

  it('el admin, con sus permisos de serie, los ve como siempre', () => {
    // De serie el admin también ve la lista del equipo (`users.view`), que es lo que
    // pide ahora «Reasignar» (también la líder de equipo, 25/11/2026).
    auth.permissions = { 'leads.assign': true, 'leads.edit': true, 'users.view': true };
    pintar(true);
    expect(reasignar()).toBeTruthy();
    expect(screen.getByTitle(/Fusionar este prospecto/)).toBeTruthy();
  });

  it('al admin al que se le quita «Asignar prospectos» ya no le sale «Reasignar»', () => {
    auth.permissions = { 'leads.assign': false, 'leads.edit': true };
    pintar(true);
    expect(reasignar()).toBeNull();
    expect(screen.getByTitle(/Fusionar este prospecto/)).toBeTruthy();
  });

  it('a quien no es admin no le aparece aunque tenga el permiso: nada nuevo en pantalla', () => {
    // En ISEIE la gestora no fusionaba desde la ficha (solo el admin): sigue igual.
    auth.user = { id: 4, role: 'gestor' };
    auth.permissions = { 'leads.assign': true, 'leads.edit': true };
    pintar(false);
    expect(reasignar()).toBeNull();
    expect(screen.queryByTitle(/Fusionar este prospecto/)).toBeNull();
  });

  it('sin «Editar prospectos», nadie fusiona', () => {
    auth.permissions = { 'leads.assign': true };
    pintar(true);
    expect(screen.queryByTitle(/Fusionar este prospecto/)).toBeNull();
  });
});
