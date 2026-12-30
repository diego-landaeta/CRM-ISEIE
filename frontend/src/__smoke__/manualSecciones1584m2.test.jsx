// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  #1584, tanda Manual-2: el Manual explica Tareas, Tutores, Consultas de alumnos
  y Mi campus, que no tenían sección. Cada una sale con su título, en el índice
  (Tareas en Operación; las otras tres en un grupo nuevo, «Campus y tutores») y
  el buscador la encuentra por lo que buscaría alguien que no sabe cómo se llama
  la pantalla.
*/

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 1, role: 'admin' }, permissions: { '*': true }, refreshUser: vi.fn() }),
}));
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ({ can: () => true, tieneRol: () => true }),
}));

// ISEIE no trae IntersectionObserver en el entorno de pruebas (el 360 lo pone en su setup).
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const { default: ManualPage } = await import('@/modules/manual/pages/ManualPage');

const NUEVAS = [
  { id: 'tareas', titulo: 'Tareas' },
  { id: 'tutores', titulo: 'Tutores' },
  { id: 'consultas', titulo: 'Consultas de alumnos' },
  { id: 'mi-campus', titulo: 'Mi campus' },
];

const pintar = () => render(<MemoryRouter initialEntries={['/manual']}><ManualPage /></MemoryRouter>);
const buscador = () => screen.getByRole('searchbox', { name: 'Buscar en el manual' });
const resultados = () => screen.queryByRole('list', { name: 'Resultados del manual' });
const nombres = () => within(resultados()).getAllByRole('button').map((b) => b.textContent.replace(/^\d+/, ''));

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });
afterEach(cleanup);

describe('las secciones del Manual-2 (#1584)', () => {
  it.each(NUEVAS)('$titulo sale con su título, como sección', ({ id, titulo }) => {
    const { container } = pintar();
    const cabecera = container.querySelector(`header#${id}`);
    expect(cabecera).not.toBeNull();
    expect(within(cabecera).getByRole('heading', { level: 2 })).toHaveTextContent(titulo);
  });

  it('el índice tiene Tareas en Operación y un grupo «Campus y tutores» con las otras tres', () => {
    const { container } = pintar();
    const indice = container.querySelector('aside[data-recorrido="manual-indice"]');
    const grupo = within(indice).getByText('Campus y tutores').parentElement;
    expect(within(grupo).getAllByRole('button').map((b) => b.textContent.replace(/^\d+/, '')).slice(0, 3)).toEqual(['Tutores', 'Consultas de alumnos', 'Mi campus']);
    const operacion = within(indice).getByText('Operación').parentElement;
    expect(within(operacion).getByRole('button', { name: /Tareas/ })).toBeInTheDocument();
  });

  it('explica quién cierra una tarea y que archivar no borra', () => {
    const { container } = pintar();
    const texto = container.querySelector('#tareas').parentElement.textContent;
    expect(texto).toContain('la cierra el supervisor con «Aprobar»');
    expect(texto).toContain('Archivar no borra');
  });

  it.each([
    ['corregir', 'Mi campus'],
    ['comision', 'Tutores'],
    ['duda alumno', 'Consultas de alumnos'],
    ['supervisor', 'Tareas'],
    ['métricas', 'Consultas de alumnos'],
  ])('buscar «%s» encuentra %s', (texto, seccion) => {
    pintar();
    fireEvent.change(buscador(), { target: { value: texto } });
    expect(nombres()).toContain(seccion);
  });
});
