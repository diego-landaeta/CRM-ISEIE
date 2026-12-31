// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM#1424 (tanda 9e) · Campos personalizados para quien solo los ve.

  Visto en el navegador (11/12) como gestora: tiene «Ver campos»
  (field_defs.view) pero no «Configurar campos» (field_defs.edit, solo admin y
  soporte). Le salían «Nuevo campo», «Crear primer campo», Subir, Bajar,
  Editar y Eliminar; rellenaba la ventana y al guardar, 403 y «No se pudo
  guardar el campo». Ahora sin el permiso no salen, y se dice quién los crea.
*/

const permisos = vi.hoisted(() => ({ v: new Set() }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => permisos.v.has(k) }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 1115, nombre: 'Campus Capturas' } }) }));
const api = vi.hoisted(() => ({
  listFields: vi.fn(), createField: vi.fn(), updateField: vi.fn(), deleteField: vi.fn(), reorderFields: vi.fn(),
}));
vi.mock('@/modules/field-definitions/api/fields.api', () => api);

const { default: FieldDefinitionsPage } = await import('@/modules/field-definitions/pages/FieldDefinitionsPage');
const espera = () => act(async () => { await new Promise((ok) => setTimeout(ok, 40)); });
const CAMPO = { id: 3, project_id: 1115, entity: 'lead', field_key: 'colegio', label: 'Colegio', type: 'text', options: null, required: false, orden: 0 };
const ACCIONES = ['Nuevo campo', 'Subir', 'Bajar', 'Editar campo', 'Eliminar campo'];

beforeEach(() => { api.listFields.mockReset(); });

afterEach(cleanup);

describe('Campos personalizados según «Configurar campos» (#1424)', () => {
  it('con solo «Ver campos»: la lista, sin crear, mover, editar ni quitar', async () => {
    permisos.v = new Set(['field_defs.view']);
    api.listFields.mockResolvedValue([CAMPO, { ...CAMPO, id: 4, field_key: 'edad', label: 'Edad' }]);
    render(<MemoryRouter><FieldDefinitionsPage /></MemoryRouter>);
    await espera();
    expect(screen.getAllByText('Colegio').length).toBeGreaterThan(0);
    for (const n of ACCIONES) expect(screen.queryByRole('button', { name: n })).toBeNull();
    expect(screen.getByText(/Los crea y los cambia quien administra el CRM/)).toBeTruthy();
  });

  it('con solo «Ver campos» y ninguno: sin «Crear primer campo»', async () => {
    permisos.v = new Set(['field_defs.view']);
    api.listFields.mockResolvedValue([]);
    render(<MemoryRouter><FieldDefinitionsPage /></MemoryRouter>);
    await espera();
    expect(screen.queryByRole('button', { name: /Crear primer campo/ })).toBeNull();
    expect(screen.getByText(/Los crea y los cambia quien administra el CRM/)).toBeTruthy();
  });

  it('con «Configurar campos», todo como siempre', async () => {
    permisos.v = new Set(['field_defs.view', 'field_defs.edit']);
    api.listFields.mockResolvedValue([CAMPO, { ...CAMPO, id: 4, field_key: 'edad', label: 'Edad' }]);
    render(<MemoryRouter><FieldDefinitionsPage /></MemoryRouter>);
    await espera();
    expect(screen.getByRole('button', { name: 'Nuevo campo' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Editar campo' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Eliminar campo' })).toHaveLength(2);
    expect(screen.queryByText(/Los crea y los cambia quien administra el CRM/)).toBeNull();
  });
});
