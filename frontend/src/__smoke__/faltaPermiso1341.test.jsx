// @vitest-environment jsdom
// Gemela de CRM#1341 (MultiCRM). ISEIE no tiene un setup común de pruebas: el
// entorno, los matchers de jest-dom y la limpieza entre pruebas se ponen aquí.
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

/**
 * Gemela de CRM#1341 · Lo que no se puede hacer por permisos: el botón sale apagado y
 * dice por qué, con el nombre del permiso del catálogo, en vez de esconderse.
 *
 *   · la frase es la misma que la del servidor (con uno o varios permisos, y
 *     sin claves si no está en el catálogo);
 *   · el botón apagado no hace la acción: avisa con el porqué (también al tocarlo);
 *   · prospectos: la papelera apagada con el motivo de la fila; ventas: «Editar»
 *     y «Eliminar» apagados con su porqué; «Fusionar duplicado» por permiso, no por rol.
 */

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: api, APP_BASE_URL: '', API_BASE_URL: '/api' }));
const toast = vi.hoisted(() => vi.fn());
vi.mock('@/shared/hooks/useToast', () => ({ toast }));
const permisos = vi.hoisted(() => ({ mapa: {} }));
// La ficha nueva (gemela de CRM#1441): en ISEIE fusiona un admin; a quien no lo es, nada nuevo.
const yo = vi.hoisted(() => ({ user: { id: 1, role: 'admin' } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => yo }));
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ({ can: (k) => permisos.mapa[k] === true, veGestoras: false, role: 'gestor', roles: ['gestor'], tieneRol: () => false, isAdmin: false, llevaEquipo: false }),
}));

const CATALOGO = { secciones: [{ recursos: [
  { acciones: [{ clave: 'leads.delete', nombre: 'Borrar prospectos' }, { clave: 'leads.edit', nombre: 'Editar prospectos' }] },
  { acciones: [{ clave: 'conversions.edit', nombre: 'Editar conversiones' }, { clave: 'conversions.delete', nombre: 'Borrar conversiones' }] },
] }] };
const QUIEN = 'Lo da un admin en Configuración › Usuarios, en tu ficha.';

const { textoFaltaPermiso, usePorQueNo, olvidarNombres } = await import('@/shared/lib/faltaPermiso');
const { default: AccionNoPermitida } = await import('@/shared/components/ui/AccionNoPermitida');
const { default: QuickActions } = await import('@/modules/leads/components/QuickActions');
const { default: ConversionsTab } = await import('@/modules/conversions/components/ConversionsTab');
const { default: FichaColumnaDatos } = await import('@/modules/leads/components/lead-detail/FichaColumnaDatos');

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.get.mockImplementation(async (url) => (url === '/permissions/catalogo' ? { success: true, data: CATALOGO } : { success: true, data: [] }));
  toast.mockReset();
  permisos.mapa = {};
  olvidarNombres();
});

describe('la frase, igual que la del servidor', () => {
  const mapa = { 'leads.delete': 'Borrar prospectos', 'conversions.edit': 'Editar conversiones', 'conversions.delete': 'Borrar conversiones' };
  it('con uno, con varios y sin jerga', () => {
    expect(textoFaltaPermiso('leads.delete', mapa, 'borrar prospectos'))
      .toBe(`Para borrar prospectos hace falta el permiso «Borrar prospectos». ${QUIEN}`);
    expect(textoFaltaPermiso(['conversions.edit', 'conversions.delete'], mapa))
      .toBe(`Para esto hace falta uno de estos permisos: «Editar conversiones» o «Borrar conversiones». ${QUIEN}`);
    expect(textoFaltaPermiso('algo.interno', mapa)).not.toContain('algo.interno');
  });
});

describe('el botón apagado', () => {
  it('no hace nada: al pulsarlo dice por qué, y lo lleva en el título', () => {
    render(<AccionNoPermitida porque="Para esto hace falta X.">Borrar</AccionNoPermitida>);
    const b = screen.getByRole('button', { name: 'Borrar' });
    expect(b.getAttribute('aria-disabled')).toBe('true');
    expect(b.title).toBe('Para esto hace falta X.');
    fireEvent.click(b);
    expect(toast).toHaveBeenCalledWith({ title: 'No puedes hacerlo', description: 'Para esto hace falta X.', variant: 'info' });
  });

  it('usePorQueNo: null con el permiso; sin él, la frase con el nombre del catálogo', async () => {
    permisos.mapa = { 'leads.edit': true };
    function Prueba() {
      const porQueNo = usePorQueNo();
      return <p>{String(porQueNo('leads.edit'))}|{porQueNo('leads.delete', 'borrar prospectos')}</p>;
    }
    render(<Prueba />);
    await waitFor(() => expect(screen.getByText(/Borrar prospectos/)).toBeTruthy());
    expect(screen.getByText(/^null\|Para borrar prospectos hace falta el permiso «Borrar prospectos»/)).toBeTruthy();
  });
});

describe('en las pantallas', () => {
  it('prospectos: sin poder borrar ESTE, la papelera sale apagada con el motivo del servidor', async () => {
    render(<MemoryRouter><QuickActions lead={{ id: 1, nombre: 'Ana', telefono: null, email: 'a@x.test', status: 'nuevo' }}
      motivoNoEliminar="Es de otra gestora. Para borrar los prospectos de otras gestoras hace falta el permiso «Borrar cualquier prospecto»." /></MemoryRouter>);
    fireEvent.click(screen.getByTestId('eliminar-no-permitido'));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/^Es de otra gestora\./) }));
  }, 30000);

  it('ventas: sin «Borrar conversiones», «Eliminar» apagado; sin gestionar la venta, «Editar» también', async () => {
    const venta = { id: 7, producto_contratado: 'Máster', importe_total: 900, importe_pagado: 300, fecha_conversion: '2026-10-01', metodo_pago: 'transferencia', payments_count: 1 };
    api.get.mockImplementation(async (url) => {
      if (url === '/permissions/catalogo') return { success: true, data: CATALOGO };
      if (/conversions/.test(url) && !/installments|payments/.test(url)) return { success: true, data: [venta] };
      return { success: true, data: [] };
    });
    const sinBorrar = textoFaltaPermiso('conversions.delete', { 'conversions.delete': 'Borrar conversiones' }, 'borrar ventas');
    const { unmount } = render(<ConversionsTab lead={{ id: 3, nombre: 'Ana' }} projectId={1} canManage porQueNoBorrar={sinBorrar} />);
    const borrar = await screen.findByTestId('borrar-venta-no-permitido');
    expect(borrar.title).toContain('«Borrar conversiones»');
    expect(screen.getByRole('menuitem', { name: /Editar/ }).getAttribute('aria-disabled')).toBeNull();
    unmount();

    render(<ConversionsTab lead={{ id: 3, nombre: 'Ana' }} projectId={1} canManage={false}
      porQueNo="Es una venta de otra gestora: la gestiona ella o un admin de su campus. Si hay que cambiar algo, pídeselo." />);
    const editar = await screen.findByTestId('editar-venta-no-permitido');
    expect(editar.title).toMatch(/^Es una venta de otra gestora/);
    fireEvent.click(editar);
    expect(toast).toHaveBeenCalled();
  }, 30000);

  it('«Fusionar duplicado» de la ficha: con el permiso, se pulsa; sin «Editar prospectos», apagado y dice cuál', async () => {
    const props = {
      lead: { id: 1, nombre: 'Ana', estado: 'nuevo' },
      resumen: { cargando: false, ventas: [], cuotas: [], campus: null, diplomas: [], recargar: () => {} },
      contacto: null, proceso: null, extras: null, onVerPagos: () => {}, onVerCampus: () => {}, onFusionar: vi.fn(),
    };
    permisos.mapa = { 'leads.edit': true };
    const a = render(<MemoryRouter><FichaColumnaDatos {...props} /></MemoryRouter>);
    fireEvent.click(screen.getAllByRole('button', { name: /Duplicados y fusión/ }).at(-1));
    expect(screen.getByTitle(/Fusionar este prospecto/)).toBeTruthy();
    a.unmount();
    // A quien no es admin y tiene el permiso, aquí nada nuevo (#423), como antes.
    yo.user = { id: 2, role: 'gestor' };
    const b = render(<MemoryRouter><FichaColumnaDatos {...props} /></MemoryRouter>);
    fireEvent.click(screen.getAllByRole('button', { name: /Duplicados y fusión/ }).at(-1));
    expect(screen.queryByTitle(/Fusionar este prospecto/)).toBeNull();
    expect(screen.queryByTestId('fusionar-no-permitido')).toBeNull();
    b.unmount();
    yo.user = { id: 1, role: 'admin' };
    permisos.mapa = {};
    render(<MemoryRouter><FichaColumnaDatos {...props} /></MemoryRouter>);
    fireEvent.click(screen.getAllByRole('button', { name: /Duplicados y fusión/ }).at(-1));
    const apagado = screen.getByTestId('fusionar-no-permitido');
    await waitFor(() => expect(apagado.title).toContain('«Editar prospectos»'));
    fireEvent.click(apagado);
    expect(props.onFusionar).not.toHaveBeenCalled();
  }, 30000);
});
