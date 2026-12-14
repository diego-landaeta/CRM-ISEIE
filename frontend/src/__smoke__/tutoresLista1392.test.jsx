// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react';

/*
  Tanda 8 (#1392): la lista de tutores y la ventana de sus datos, iguales en
  los dos CRM. De ISEIE, las etiquetas «falta…» y el banco; del 360, el aviso
  de la ficha que lleva a ponerle el IBAN, la cabecera «Editar tutor» y el pie
  con Cancelar.
*/

vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'superadmin' } }) }));
const CAMPUS = vi.hoisted(() => [{ id: 1, nombre: 'Campus' }]);
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1 }, projects: CAMPUS, activeIssuer: null, activeIssuerId: null }),
}));
vi.mock('@/shared/hooks/useAmbito', () => ({ useProyectosDelAmbito: () => CAMPUS }));
vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn(() => Promise.resolve({ success: true, data: [] })) } }));
vi.mock('@/modules/tutores/components/Entregables', () => ({ default: () => null }));
vi.mock('@/modules/tutores/components/ConsultasDelTutor', () => ({ default: () => null }));
vi.mock('@/modules/users/api/users.api', () => ({ avisoCambioCorreo: vi.fn() }));
vi.mock('@/modules/tutores/api/tutores.api', () => ({
  tutoresApi: {
    listar: vi.fn().mockResolvedValue({ success: true, data: [
      { id: 1, nombre: 'Carmen Completa', email: 'carmen@prueba.local', iban: 'ES00', banco: 'BBVA', dni_nif: '1H', telefono: '600', active: true, es_de_este_proyecto: true, formaciones: 0 },
      { id: 2, nombre: 'Raul Sin Banco', email: 'raul@prueba.local', iban: null, banco: null, dni_nif: '2J', telefono: '601', active: true, es_de_este_proyecto: true, formaciones: 0 },
      { id: 3, nombre: 'Rita Retirada', email: 'rita@prueba.local', iban: null, banco: null, dni_nif: null, telefono: null, active: false, es_de_este_proyecto: true, formaciones: 0 },
    ] }),
    colaboraciones: vi.fn().mockResolvedValue({ success: true, data: [] }),
    ajustes: vi.fn().mockResolvedValue({ success: true, data: { aplica_desde: '2026-08-01', pct_por_defecto: 10 } }),
    guardarPerfil: vi.fn().mockResolvedValue({ success: true, data: {} }),
  },
}));

import TutoresPage from '@/modules/tutores/pages/TutoresPage';
import { tutoresApi } from '@/modules/tutores/api/tutores.api';

const esperar = () => act(async () => { await new Promise((ok) => setTimeout(ok, 0)); });
const abrir = async (retirados = false) => {
  render(<TutoresPage />);
  await esperar();
  if (retirados) { fireEvent.click(screen.getByLabelText(/retirados/)); await esperar(); }
};
const filaDe = (nombre) => screen.getAllByText(nombre)[0].closest('button');
const elegir = async (nombre) => { fireEvent.click(filaDe(nombre)); await esperar(); };

afterEach(cleanup);

describe('Tutores · lista y ventana de datos (#1392)', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('la lista dice con una etiqueta cada cosa que le falta para cobrar', async () => {
    await abrir();
    const raul = filaDe('Raul Sin Banco');
    expect(within(raul).getByText('falta IBAN')).toBeTruthy();
    expect(within(raul).getByText('falta banco')).toBeTruthy();
    expect(within(raul).queryByText('falta DNI')).toBeNull();
    expect(within(filaDe('Carmen Completa')).queryByText(/^falta /)).toBeNull();
    // La frase de antes del 360 ya no está: la etiqueta dice lo mismo.
    expect(screen.queryByText(/sin IBAN · no se le puede pagar/)).toBeNull();
  });

  it('las etiquetas son de los colores del tema, y la del IBAN en rojo', async () => {
    await abrir();
    const raul = filaDe('Raul Sin Banco');
    expect(within(raul).getByText('falta IBAN').className).toMatch(/bg-destructive-soft text-destructive-soft-foreground/);
    expect(within(raul).getByText('falta banco').className).toMatch(/bg-warning-soft text-warning-soft-foreground/);
    expect(raul.innerHTML).not.toMatch(/amber-|red-\d/);
  });

  it('a un retirado no se le pide nada: no se le paga', async () => {
    await abrir(true);
    const rita = filaDe('Rita Retirada');
    expect(within(rita).getByText('retirado')).toBeTruthy();
    expect(within(rita).queryByText(/^falta /)).toBeNull();
  });

  it('en la ficha, a quien no tiene IBAN un aviso le lleva a ponerlo', async () => {
    await abrir();
    await elegir('Raul Sin Banco');
    fireEvent.click(screen.getByRole('button', { name: /Sin IBAN · poner el suyo para poder pagarle/ }));
    await esperar();
    expect(screen.getByRole('heading', { name: 'Editar tutor' })).toBeTruthy();
    expect(screen.getByText(/Sin IBAN no se le puede pagar la comisión/)).toBeTruthy();
  });

  it('la ventana: «Editar tutor», los campos en el mismo orden, con banco, y Cancelar junto a Guardar', async () => {
    await abrir();
    await elegir('Carmen Completa');
    fireEvent.click(screen.getByRole('button', { name: /Editar tutor/ }));
    await esperar();
    const form = screen.getByRole('heading', { name: 'Editar tutor' }).closest('form');
    expect(within(form).getByText('Carmen Completa')).toBeTruthy();
    const etiquetas = [...form.querySelectorAll('label[for]')].map((l) => l.textContent.replace(/\s*\*.*$|\s*\(obligatorio\)/g, '').trim());
    expect(etiquetas.slice(0, 6)).toEqual(['Nombre y apellidos', 'Correo', 'DNI / NIF', 'Teléfono', 'IBAN', 'Banco']);
    expect(screen.getByLabelText('Banco').value).toBe('BBVA');
    expect(within(form).getByRole('button', { name: 'Cancelar' })).toBeTruthy();
    expect(within(form).getByRole('button', { name: 'Guardar' }).className).not.toMatch(/w-full/);
    fireEvent.click(within(form).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('heading', { name: 'Editar tutor' })).toBeNull();
  });

  it('el banco se guarda con lo demás', async () => {
    await abrir();
    await elegir('Raul Sin Banco');
    fireEvent.click(screen.getByRole('button', { name: /Editar tutor/ }));
    await esperar();
    fireEvent.change(screen.getByLabelText('Banco'), { target: { value: 'Santander' } });
    fireEvent.submit(screen.getByLabelText('Banco').closest('form'));
    await esperar();
    expect(tutoresApi.guardarPerfil).toHaveBeenCalledWith(2, expect.objectContaining({ banco: 'Santander' }));
  });
});
