// @vitest-environment jsdom
// La ficha del curso en «Mis cursos»: si no carga, lo dice y no deja la del curso anterior.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Las gráficas miden su caja; jsdom no trae ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const curso = vi.fn();
const vacio = () => Promise.resolve({ success: true, data: [] });
const colaboracion = (id, formacion) => ({ id, product_id: id, formacion, proyecto: 'Campus Lumbre', precio: 100, pct: 10, vigente_desde: '2026-01-01', rige_hoy: true });
vi.mock('@/modules/tutores/api/tutores.api', async (orig) => ({
  ...(await orig()),
  tutoresApi: {
    curso: (...a) => curso(...a),
    colaboraciones: () => Promise.resolve({ success: true, data: [colaboracion(1, 'Curso Uno'), colaboracion(2, 'Curso Dos')] }),
    comisiones: vacio,
    resumenComisiones: vacio,
  },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 7, role: 'tutor', nombre: 'Tutora' } }) }));

const { default: MisCursosPage } = await import('@/modules/tutores/pages/MisCursosPage');
const ficha = (nombre) => ({ success: true, data: { nombre, proyecto: 'Campus Lumbre', precio: 100, objetivos_texto: `Objetivos de ${nombre}` } });
const abrir = async (nombre) => fireEvent.click(await screen.findByRole('button', { name: new RegExp(nombre) }));

beforeEach(() => { curso.mockReset(); });
afterEach(cleanup);

describe('Mis cursos · la ficha del curso', () => {
  it('si se corta la red al cambiar de curso, lo dice y no deja la ficha del anterior', async () => {
    curso.mockImplementation((id) => (id === 1 ? Promise.resolve(ficha('Curso Uno')) : Promise.reject(new TypeError('Failed to fetch'))));
    render(<MemoryRouter><MisCursosPage /></MemoryRouter>);
    await abrir('Curso Uno');
    expect(await screen.findByText('Objetivos de Curso Uno')).toBeTruthy();
    await abrir('Curso Dos');
    expect(await screen.findByText('No se ha podido cargar la ficha de este curso.')).toBeTruthy();
    expect(screen.queryByText('Objetivos de Curso Uno')).toBeNull();
  });

  it('una respuesta que llega tarde no pisa la del curso elegido', async () => {
    let tarde;
    curso.mockImplementation((id) => (id === 1 ? new Promise((r) => { tarde = r; }) : Promise.resolve(ficha('Curso Dos'))));
    render(<MemoryRouter><MisCursosPage /></MemoryRouter>);
    await abrir('Curso Uno');
    await waitFor(() => expect(curso).toHaveBeenCalledWith(1));
    await abrir('Curso Dos');
    expect(await screen.findByText('Objetivos de Curso Dos')).toBeTruthy();
    tarde(ficha('Curso Uno'));
    await new Promise((r) => { setTimeout(r, 20); });
    expect(screen.getByText('Objetivos de Curso Dos')).toBeTruthy();
    expect(screen.queryByText('Objetivos de Curso Uno')).toBeNull();
  });
});
