// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * #1020 (gemela de CRM#1429) · «Mi campus»: las matrículas nuevas de la semana.
 *
 * Lo que la matrícula automática ha metido en sus cursos sale en un bloque al lado (quién,
 * en qué curso y campus, desde cuándo y cuándo empieza), con el recuento en la línea del
 * curso y la marca «Nueva matrícula» en la fila del alumno. Sin nadie nuevo, no hay bloque.
 */

let datos: any;
vi.mock('@/shared/api/client', () => ({
  default: { get: async () => ({ success: true, data: datos }) },
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 7, role: 'tutor' } }) }));
const { default: MiCampusPage } = await import('@/modules/tutores/pages/MiCampusPage');
const { desdeCuando, empieza } = await import('@/modules/tutores/components/AlumnosNuevos');

const hoy = new Date().toISOString();
const conCampus = (campus: any) => ({
  leidoAt: hoy, pendientes: [], sinConectar: [],
  campus: [{ projectId: 2, campus: 'Psiko', url: '#', error: null, dudasSinCurso: [], ...campus }],
});
const alumno = (id: number, nombre: string, extra: any = {}) => ({
  id, nombre, email: null, ultimoAcceso: hoy, mensajeUrl: '#', progreso: null, ...extra,
});
const curso = (extra: any = {}) => ({
  id: 30, nombre: 'Máster en Psicología Infantil', url: '#', error: null, seguimiento: false, avisoProgreso: null,
  alumnos: [], dudas: [], tareas: [], ...extra,
});
const nuevo = (matriculaId: number, nombre: string, extra: any = {}) => ({
  matriculaId, alumno: nombre, alumnoId: 900 + matriculaId, cursoId: 30, curso: 'Máster en Psicología Infantil',
  desde: hoy, inicio: '2026-12-08', ...extra,
});

const pagina = () => render(<MemoryRouter><MiCampusPage /></MemoryRouter>);
beforeEach(() => { datos = null; });
afterEach(() => cleanup());

describe('Mi campus · matrículas nuevas (#1020)', () => {
  it('el bloque dice quién, en qué curso, desde cuándo y cuándo empieza', async () => {
    datos = conCampus({
      cursos: [curso({ alumnos: [alumno(901, 'Lucía Pérez', { nuevoDesde: hoy }), alumno(5, 'Marta Antigua')] })],
      alumnosNuevos: [nuevo(1, 'Lucía Pérez'), nuevo(2, 'Andrés Gómez', { alumnoId: null, inicio: null })],
    });
    pagina();
    const bloque = await screen.findByTestId('alumnos-nuevos');
    const b = within(bloque);
    expect(b.getByRole('heading', { name: 'Matrículas nuevas' })).toBeTruthy();
    expect(b.getByText('2')).toBeTruthy();
    expect(b.getByText('Lucía Pérez')).toBeTruthy();
    expect(b.getByText('Andrés Gómez')).toBeTruthy();
    expect(b.getAllByText('Máster en Psicología Infantil · Psiko')).toHaveLength(2);
    expect(b.getAllByText('Desde hoy')).toHaveLength(2);
    expect(b.getByText(/empieza el 8 dic/)).toBeTruthy();
  });

  it('el curso dice cuántas tiene y la fila del alumno nuevo lleva su marca (solo la suya)', async () => {
    datos = conCampus({
      cursos: [curso({ alumnos: [alumno(901, 'Lucía Pérez', { nuevoDesde: hoy }), alumno(5, 'Marta Antigua')] })],
      alumnosNuevos: [nuevo(1, 'Lucía Pérez')],
    });
    pagina();
    expect((await screen.findByTestId('curso-nuevos')).textContent).toBe('1 matrícula nueva');
    // El curso está cerrado (no tiene nada por hacer): se abre para ver sus alumnos.
    fireEvent.click(screen.getByRole('button', { name: /Máster en Psicología Infantil/ }));
    const marcas = screen.getAllByTestId('alumno-nuevo');
    expect(marcas).toHaveLength(1);
    expect(marcas[0].closest('tr')?.textContent).toContain('Lucía Pérez');
  });

  it('sin nadie nuevo (o un servidor de antes), ni bloque ni marca', async () => {
    datos = conCampus({ cursos: [curso({ alumnos: [alumno(5, 'Marta Antigua')] })] });
    pagina();
    await screen.findByTestId('resumen-mi-campus');
    expect(screen.queryByTestId('alumnos-nuevos')).toBeNull();
    expect(screen.queryByTestId('curso-nuevos')).toBeNull();
  });

  it('con muchos, enseña seis y «Ver las N»', async () => {
    datos = conCampus({
      cursos: [curso()],
      alumnosNuevos: Array.from({ length: 8 }, (_, i) => nuevo(i + 1, `Alumno ${i + 1}`)),
    });
    pagina();
    const b = within(await screen.findByTestId('alumnos-nuevos'));
    expect(b.getAllByRole('listitem')).toHaveLength(6);
    fireEvent.click(b.getByRole('button', { name: 'Ver las 8' }));
    expect(b.getAllByRole('listitem')).toHaveLength(8);
  });

  it('desde cuándo y cuándo empieza, en palabras', () => {
    const ahora = new Date(2026, 11, 7, 12);
    expect(desdeCuando(new Date(2026, 11, 7, 9).toISOString(), ahora)).toBe('Desde hoy');
    expect(desdeCuando(new Date(2026, 11, 6, 9).toISOString(), ahora)).toBe('Desde ayer');
    expect(desdeCuando(new Date(2026, 11, 3, 9).toISOString(), ahora)).toBe('Desde el 3 dic');
    expect(empieza('2026-12-08')).toBe('empieza el 8 dic');
    expect(empieza(null)).toBeNull();
  });
});
