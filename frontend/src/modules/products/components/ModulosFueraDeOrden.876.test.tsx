// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#876 (gemela de CRM#1258) · Productos › Formaciones: el aviso «N formaciones con el orden de los
  módulos fuera de sitio», con la lista por campus, y «Ordenar 1…n» con confirmación.
  Con una formación 0–5 y otra 1–6 el servidor cuenta 1; tras ordenar, el aviso se va.
*/

const get = vi.fn();
const post = vi.fn();
let permisos: Record<string, boolean> = { 'products.ordenar_modulos': true };
vi.mock('@/shared/api/client', () => ({
  default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
}));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k: string) => Boolean(permisos[k]) }) }));

const { default: ModulosFueraDeOrden } = await import('./ModulosFueraDeOrden');

const UNA_FUERA = {
  total: 1,
  modulos: 6,
  campus: [{
    project_id: 3, campus: 'Campus Demo',
    formaciones: [{ id: 41, nombre: 'Diplomado de prueba', activa: true, modulos: 6, fuera: 6, desde: 0, hasta: 5 }],
  }],
};
const NADA = { total: 0, modulos: 0, campus: [] };

beforeEach(() => {
  permisos = { 'products.ordenar_modulos': true };
  get.mockReset();
  post.mockReset();
  get.mockResolvedValue({ success: true, data: UNA_FUERA });
  post.mockResolvedValue({
    success: true,
    data: { formaciones: 1, modulos: 6, campus: [{ project_id: 3, campus: 'Campus Demo', formaciones: 1, modulos: 6 }], quedan: NADA },
  });
});
afterEach(() => cleanup());

const pintar = () => render(<MemoryRouter><ModulosFueraDeOrden /></MemoryRouter>);

describe('ModulosFueraDeOrden', () => {
  it('cuenta las formaciones fuera de sitio y las lista por campus, con enlace a su ficha', async () => {
    pintar();
    expect(await screen.findByRole('heading', { name: '1 formación con el orden de los módulos fuera de sitio' })).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/products/formaciones/orden-modulos');
    expect(screen.getByText('Campus Demo')).toBeInTheDocument();
    const enlace = screen.getByRole('link', { name: /Diplomado de prueba/ });
    expect(enlace).toHaveAttribute('href', '/products/formaciones/41?campus=3');
    expect(enlace).toHaveTextContent('6 módulos: 0–5, deben ir 1–6');
  });

  it('con un solo módulo lo dice en singular, sin «0–0, deben ir 1–1»', async () => {
    get.mockResolvedValue({ success: true, data: { total: 1, modulos: 1, campus: [{ project_id: 3, campus: 'Campus Demo',
      formaciones: [{ id: 42, nombre: 'Taller de prueba', activa: false, modulos: 1, fuera: 1, desde: 0, hasta: 0 }] }] } });
    pintar();
    const enlace = await screen.findByRole('link', { name: /Taller de prueba/ });
    expect(enlace).toHaveTextContent('1 módulo: 0, debe ir 1');
    expect(enlace).toHaveTextContent('desactivada');
  });

  it('«Ordenar 1…n» pide confirmación; cancelar no toca nada', async () => {
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: 'Ordenar 1…n' }));
    const dialogo = screen.getByRole('dialog');
    expect(dialogo).toHaveTextContent('Se renumeran 1…n los módulos de 1 formación (6 módulos fuera de sitio) de tus campus.');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    expect(post).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('al confirmar, ordena, dice cuántas tocó y el aviso desaparece', async () => {
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: 'Ordenar 1…n' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ordenar 1…n' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Ordenadas 1…n: 1 formación (6 módulos renumerados). Queda en el Registro.');
    expect(post).toHaveBeenCalledWith('/products/formaciones/orden-modulos', { confirmar: true });
    expect(screen.queryByRole('heading', { name: /fuera de sitio/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('si falla, lo dice y el aviso sigue', async () => {
    post.mockRejectedValue(new Error('No tienes permiso'));
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: 'Ordenar 1…n' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ordenar 1…n' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No tienes permiso');
    expect(screen.getByRole('heading', { name: /fuera de sitio/ })).toBeInTheDocument();
  });

  it('sin red, lo dice en cristiano (no «Failed to fetch») y el aviso sigue', async () => {
    post.mockRejectedValue(new TypeError('Failed to fetch'));
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: 'Ordenar 1…n' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ordenar 1…n' }));
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('No se pudo ordenar: no hay conexión con el servidor. Vuelve a intentarlo.');
    expect(alerta).not.toHaveTextContent('Failed to fetch');
    expect(screen.getByRole('heading', { name: /fuera de sitio/ })).toBeInTheDocument();
  });

  it('sin nada fuera de sitio no sale nada', async () => {
    get.mockResolvedValue({ success: true, data: NADA });
    const { container } = pintar();
    await vi.waitFor(() => expect(get).toHaveBeenCalled());
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it('sin el permiso ni pregunta ni sale nada', () => {
    permisos = {};
    const { container } = pintar();
    expect(get).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });
});
