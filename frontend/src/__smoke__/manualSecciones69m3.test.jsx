// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  #69 (gemela de CRM#1605), tanda Manual-3: el Manual explica Diplomas y Certificaciones, que no
  tenían sección (el viejo «Certificados» es el generador de PDF). Las dos van en
  «Campus y tutores», salen con su título y el buscador las encuentra por lo que
  buscaría alguien que no sabe cómo se llama la pantalla.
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
  { id: 'diplomas', titulo: 'Diplomas' },
  { id: 'certificaciones', titulo: 'Certificaciones' },
];

const pintar = () => render(<MemoryRouter initialEntries={['/manual']}><ManualPage /></MemoryRouter>);
const buscador = () => screen.getByRole('searchbox', { name: 'Buscar en el manual' });
const resultados = () => screen.queryByRole('list', { name: 'Resultados del manual' });
const nombres = () => within(resultados()).getAllByRole('button').map((b) => b.textContent.replace(/^\d+/, ''));
const texto = (container, id) => container.querySelector(`#${id}`).parentElement.textContent;

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });
afterEach(cleanup);

describe('las secciones del Manual-3 (#1584)', () => {
  it.each(NUEVAS)('$titulo sale con su título, como sección', ({ id, titulo }) => {
    const { container } = pintar();
    const cabecera = container.querySelector(`header#${id}`);
    expect(cabecera).not.toBeNull();
    expect(within(cabecera).getByRole('heading', { level: 2 })).toHaveTextContent(titulo);
  });

  it('el índice las pone al final de «Campus y tutores»', () => {
    const { container } = pintar();
    const indice = container.querySelector('aside[data-recorrido="manual-indice"]');
    const grupo = within(indice).getByText('Campus y tutores').parentElement;
    expect(within(grupo).getAllByRole('button').map((b) => b.textContent.replace(/^\d+/, '')))
      .toEqual(['Tutores', 'Consultas de alumnos', 'Mi campus', 'Diplomas', 'Certificaciones']);
  });

  it('Diplomas explica las seis pestañas por su nombre en pantalla', () => {
    const { container } = pintar();
    const t = texto(container, 'diplomas');
    for (const p of ['Pendientes', 'Terminaron sin pedir', 'Emitidos', 'Rechazados', 'Revocados', 'Revertidos']) expect(t).toContain(p);
  });

  it('Diplomas dice que nada sale al alumno hasta pulsar «Enviar» y que sin DNI no se emite', () => {
    const { container } = pintar();
    const t = texto(container, 'diplomas');
    expect(t).toContain('El correo sale solo cuando pulsas «Enviar»');
    expect(t).toContain('Sin DNI no se emite');
  });

  it('Certificaciones dice que Certifex no emite nada sin el visto bueno y explica las consultas', () => {
    const { container } = pintar();
    const t = texto(container, 'certificaciones');
    expect(t).toContain('Certifex no emite nada');
    expect(t).toContain('Consultas de la web');
    expect(t).toContain('nota interna');
  });

  it.each([
    ['revocar', 'Diplomas'],
    ['expediente', 'Diplomas'],
    ['visto bueno', 'Certificaciones'],
    ['inscribir campus', 'Certificaciones'],
  ])('el buscador lleva «%s» a %s', (consulta, seccion) => {
    pintar();
    fireEvent.change(buscador(), { target: { value: consulta } });
    expect(nombres()).toContain(seccion);
  });
});
