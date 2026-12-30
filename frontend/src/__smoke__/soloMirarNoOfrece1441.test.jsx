// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  A quien solo mira no se le ofrecen acciones que el servidor le va a negar:
  crear, editar, pagar y eliminar salen con su permiso.
*/
const { permisos, api, ambito } = vi.hoisted(() => ({
  permisos: new Set(), api: { get: vi.fn() },
  ambito: { activeProject: { id: 1, nombre: 'Campus de prueba' }, activeIssuerId: null, projects: [{ id: 1, nombre: 'Campus de prueba' }], switchProject: () => {} },
}));
vi.mock('@/shared/api/client', () => ({ default: { get: (...a) => api.get(...a), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 41, role: 'soporte' } }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ambito }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => permisos.has(k) }) }));

const { default: ExpensesPage } = await import('@/modules/expenses/pages/ExpensesPage');
const { default: AccountsPayablePage } = await import('@/modules/accounts-payable/pages/AccountsPayablePage');
const { default: PayrollPage } = await import('@/modules/payroll/pages/PayrollPage');

const DATOS = {
  '/expenses/resumen': { success: true, data: { total: 90, num: 1, sin_campus: { total: 0, num: 0 }, por_categoria: [] } },
  '/expenses': { success: true, data: [{ id: 3, concepto: 'Cartulinas', categoria: 'otros', importe: 90, fecha: '2026-12-01', project_id: 1 }], pagination: { total: 1, page: 1, totalPages: 1 } },
  '/accounts-payable/stats': { success: true, data: {} },
  '/accounts-payable': { success: true, data: [{ id: 4, proveedor: 'Papelería Nube', concepto: 'Cartulinas', categoria: 'otros', importe_total: 90, importe_pagado: 0, estado: 'pendiente', proyecto_nombre: 'Campus de prueba' }] },
  '/payroll/plans': { success: true, data: [{ id: 5, user_id: 7, user_nombre: 'Irene Vidal', user_email: 'irene@prueba.test', modo_horas: 15 }] },
  '/users': { success: true, data: [{ id: 7, nombre: 'Irene Vidal' }, { id: 8, nombre: 'Pablo Serra' }] },
};
// «Añadir plan» elige entre las personas: sin poder verlas, Nóminas no las pide.
const TODOS = ['users.view', ...['create', 'edit', 'delete'].flatMap((a) => ['expenses', 'accounts_payable', 'payroll'].map((r) => `${r}.${a}`))];
// «Añadir plan» es un desplegable; lo demás, botones.
const accion = (name) => [name instanceof RegExp ? 'combobox' : 'button', { name }];
const pinta = (Pagina) => render(<MemoryRouter><Pagina /></MemoryRouter>);

beforeEach(() => {
  permisos.clear();
  api.get.mockImplementation((u) => {
    const ruta = String(u).split('?')[0];
    const k = Object.keys(DATOS).sort((a, b) => b.length - a.length).find((x) => ruta.startsWith(x));
    return Promise.resolve(k ? DATOS[k] : { success: true, data: [] });
  });
});
afterEach(cleanup);

describe.each([
  ['Egresos', ExpensesPage, 'Cartulinas', ['Nuevo egreso', 'Editar egreso', 'Eliminar egreso']],
  ['Cuentas por pagar', AccountsPayablePage, 'Papelería Nube', ['Nueva factura', 'Registrar pago', 'Eliminar factura']],
  ['Nóminas', PayrollPage, 'Irene Vidal', ['Editar', 'Eliminar', /Añadir plan/]],
])('%s', (_n, Pagina, dato, acciones) => {
  it('solo mirando, los datos sin las acciones', async () => {
    pinta(Pagina);
    expect((await screen.findAllByText(dato)).length).toBeGreaterThan(0);
    for (const name of acciones) expect(screen.queryAllByRole(...accion(name))).toHaveLength(0);
  });

  it('con sus permisos, salen todas', async () => {
    TODOS.forEach((p) => permisos.add(p));
    pinta(Pagina);
    await screen.findAllByText(dato);
    for (const name of acciones) expect((await screen.findAllByRole(...accion(name))).length).toBeGreaterThan(0);
  });
});
