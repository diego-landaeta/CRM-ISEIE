// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react';

/*
  Tanda 8 (#1392): las formaciones de la ficha del tutor. La tabla de ocho
  columnas no cabía a 1280 px —había que desplazarla para llegar a «Editar»— y
  en el 360, al editar en la fila, se perdía de vista el nombre del curso.
  Ahora es una lista que cabe, igual en los dos CRM, y se edita en una ventana.
*/

vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'superadmin' } }) }));
const CAMPUS = vi.hoisted(() => [{ id: 1, nombre: 'Campus' }]);
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1 }, projects: CAMPUS, activeIssuer: null, activeIssuerId: null }),
}));
vi.mock('@/shared/hooks/useAmbito', () => ({ useProyectosDelAmbito: () => CAMPUS }));
vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn(() => Promise.resolve({ success: true, data: [] })) } }));
vi.mock('@/modules/tutores/components/Entregables', () => ({ default: () => <span data-testid="entregables" /> }));
vi.mock('@/modules/tutores/components/ConsultasDelTutor', () => ({ default: () => null }));
vi.mock('@/modules/users/api/users.api', () => ({ avisoCambioCorreo: vi.fn() }));
vi.mock('@/modules/tutores/api/tutores.api', () => ({
  tutoresApi: {
    listar: vi.fn().mockResolvedValue({ success: true, data: [
      { id: 1, nombre: 'Carmen Completa', email: 'carmen@prueba.local', iban: 'ES00', banco: 'BBVA', dni_nif: '1H', telefono: '600', active: true, es_de_este_proyecto: true, formaciones: 2 },
    ] }),
    colaboraciones: vi.fn().mockResolvedValue({ success: true, data: [
      { id: 71, tutor_id: 1, product_id: 11, formacion: 'Máster en Psicología Clínica', proyecto: 'Campus Uno', pct: '10.00', vigente_desde: '2026-02-01', vigente_hasta: null, activa: true, rige_hoy: true },
      { id: 72, tutor_id: 1, product_id: 12, formacion: 'Curso de Lectoescritura', proyecto: 'Campus Uno', pct: '7.50', vigente_desde: '2026-03-01', vigente_hasta: '2026-06-30', activa: false, rige_hoy: false },
    ] }),
    ajustes: vi.fn().mockResolvedValue({ success: true, data: { aplica_desde: '2026-08-01', pct_por_defecto: 10 } }),
    editarColaboracion: vi.fn().mockResolvedValue({ success: true, data: {} }),
  },
}));

import TutoresPage from '@/modules/tutores/pages/TutoresPage';
import { tutoresApi } from '@/modules/tutores/api/tutores.api';

const esperar = () => act(async () => { await new Promise((ok) => setTimeout(ok, 0)); });
const abrirFicha = async () => {
  render(<TutoresPage />);
  await esperar();
  fireEvent.click(screen.getAllByText('Carmen Completa')[0].closest('button'));
  await esperar();
  return document.querySelector('[data-recorrido="tutor-formaciones"]');
};

afterEach(cleanup);

describe('Tutores · las formaciones de la ficha (#1392)', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('es una lista que cabe: ni tabla ni desplazamiento a los lados', async () => {
    const zona = await abrirFicha();
    expect(zona.querySelector('table')).toBeNull();
    expect(zona.innerHTML).not.toMatch(/overflow-x-auto/);
    const lista = within(zona).getByRole('list', { name: 'Formaciones de Carmen Completa' });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(2);
  });

  it('cada formación dice su campus, el porcentaje, desde y hasta cuándo, y si rige hoy', async () => {
    const zona = await abrirFicha();
    const [clinica, lecto] = within(zona).getAllByRole('listitem');
    expect(within(clinica).getByText('Máster en Psicología Clínica')).toBeTruthy();
    expect(clinica.textContent).toMatch(/Campus Uno · 10 % · desde 01\/02\/2026 · en adelante/);
    expect(within(clinica).getByText('vigente')).toBeTruthy();
    expect(lecto.textContent).toMatch(/Campus Uno · 7,5 % · desde 01\/03\/2026 · hasta 30\/06\/2026/);
    expect(within(lecto).getByText('desactivada')).toBeTruthy();
    expect(within(clinica).getByTestId('entregables')).toBeTruthy();
  });

  it('las tres acciones van en la propia formación, a la vista', async () => {
    const zona = await abrirFicha();
    const [clinica, lecto] = within(zona).getAllByRole('listitem');
    for (const n of ['Editar', 'Desactivar', 'Quitar']) expect(within(clinica).getByRole('button', { name: n })).toBeTruthy();
    expect(within(lecto).getByRole('button', { name: 'Reactivar' })).toBeTruthy();
  });

  it('«Editar» abre una ventana con el nombre del curso; en la fila no aparecen casillas', async () => {
    const zona = await abrirFicha();
    fireEvent.click(within(within(zona).getAllByRole('listitem')[0]).getByRole('button', { name: 'Editar' }));
    await esperar();
    expect(zona.querySelector('input')).toBeNull();
    const form = screen.getByRole('heading', { name: 'Editar formación' }).closest('form');
    expect(within(form).getByText('Máster en Psicología Clínica')).toBeTruthy();
    expect(within(form).getByLabelText(/^Porcentaje/).value).toBe('10');
    expect(within(form).getByLabelText(/^Desde/).value).toBe('2026-02-01');
    expect(within(form).getByLabelText('Hasta').value).toBe('');
  });

  it('guardar manda el porcentaje y las fechas, y «hasta» vacío es en adelante', async () => {
    const zona = await abrirFicha();
    fireEvent.click(within(within(zona).getAllByRole('listitem')[0]).getByRole('button', { name: 'Editar' }));
    await esperar();
    const form = screen.getByRole('heading', { name: 'Editar formación' }).closest('form');
    fireEvent.change(within(form).getByLabelText(/^Porcentaje/), { target: { value: '12' } });
    fireEvent.submit(form);
    await esperar();
    expect(tutoresApi.editarColaboracion).toHaveBeenCalledWith(71, { pct: 12, desde: '2026-02-01', hasta: null });
    expect(screen.queryByRole('heading', { name: 'Editar formación' })).toBeNull();
  });
});
