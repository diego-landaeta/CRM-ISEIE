// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  #1441 · «Opciones (una por línea)» se comía el salto de línea: el texto se rehacía
  desde las opciones ya limpias y no dejaba empezar la segunda.
*/
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 1, nombre: 'Campus' } }) }));
const CAMPO = { id: 3, project_id: 1, entity: 'lead', field_key: 'turno', label: 'Turno', type: 'select', options: { choices: ['Mañana'] }, required: false, orden: 0 };
const api = vi.hoisted(() => ({ listFields: vi.fn(), createField: vi.fn(), updateField: vi.fn(), deleteField: vi.fn(), reorderFields: vi.fn() }));
vi.mock('@/modules/field-definitions/api/fields.api', () => api);
const { default: FieldDefinitionsPage } = await import('@/modules/field-definitions/pages/FieldDefinitionsPage');

afterEach(cleanup);

describe('Opciones de una lista en Campos personalizados (#1441)', () => {
  it('se puede abrir la segunda línea y se guardan las dos opciones limpias', async () => {
    api.listFields.mockResolvedValue([CAMPO]);
    api.updateField.mockResolvedValue({});
    render(<MemoryRouter><FieldDefinitionsPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar campo' }));
    const cuadro = await screen.findByDisplayValue('Mañana');
    fireEvent.change(cuadro, { target: { value: 'Mañana\n' } });
    expect(cuadro.value).toBe('Mañana\n');
    fireEvent.change(cuadro, { target: { value: 'Mañana\n Tarde ' } });
    fireEvent.click(screen.getByRole('button', { name: /^Guardar/ }));
    await vi.waitFor(() => expect(api.updateField).toHaveBeenCalled());
    expect(JSON.stringify(api.updateField.mock.calls[0])).toContain('"choices":["Mañana","Tarde"]');
  });
});
