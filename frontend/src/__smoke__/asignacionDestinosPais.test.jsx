// @vitest-environment jsdom
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * Asignación de leads · «Destinos por país» (migración 357; Diego, 30/11/2026).
 *
 * ie.iseie.com y fr.iseie.com siguen en el mismo campus; cada país tiene su
 * escenario de Make para contestar en su idioma. Desde la tarjeta de la
 * configuración: ver los destinos, añadir uno, probarlo y quitarlo; y en el
 * registro, a qué país fue cada decisión.
 */

const { get, post, put, del } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() }));

const PROYECTOS = [{ id: 10, nombre: 'ISEIE', sociedad_emisora_id: 3, sociedad_nombre: 'ISEIE SL' }];
const CONFIG = {
  id: 1, nombre: 'ISEIE · formularios', activo: true, ambito: 'campus', issuer_id: null, project_id: 10, empresa: null, proyecto: 'ISEIE', ventana_min: 15,
  escenario1: { tipo: 'mailhook', cola: 'aaa' }, escenario2: { tipo: 'webhook', cola: 'bbb' }, clave_cola: 'ccc',
  paises: [{ pais: 'IE', tipo: 'webhook', cola: 'irlanda1' }],
  paises_campus: [{ prefijo: 'ie', pais: 'IE' }],
  sedes: [{ sede: 'ISEIE Francia', pais: 'FR' }, { sede: 'ISEIE Irlanda', pais: 'IE' }],
  created_at: '2026-11-30T10:00:00Z', updated_at: '2026-11-30T10:00:00Z', ultima_decision_at: null, fallidos_30_dias: 0,
};
const DECISION = {
  id: 7, project_id: 10, proyecto: 'ISEIE', uid: 'u7', prueba: false, escenario: 2, pais_destino: 'IE', responsable_id: 5, responsable: 'Ana',
  lead_id: 99, motivo: { texto: 'Ana · Va al destino de IE' }, cliente: 'Mary', cliente_email: 'mary@x.ie', estado: 'enviado', destino_tipo: 'webhook',
  intentos: 1, http_status: 200, error: null, enviado_at: '2026-11-30T10:00:01Z', created_at: '2026-11-30T10:00:00Z',
};

vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 10, nombre: 'ISEIE' } }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'superadmin' }, projects: PROYECTOS }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/api/client', () => ({ default: { get, post, put, patch: vi.fn(), delete: del }, API_BASE_URL: '/api' }));

import AsignacionLeadsPage from '@/modules/asignacion/pages/AsignacionLeadsPage';

const pintar = () => render(<MemoryRouter initialEntries={['/conexion/asignacion-leads']}><AsignacionLeadsPage /></MemoryRouter>);

beforeEach(() => {
  get.mockReset(); post.mockReset(); put.mockReset(); del.mockReset();
  get.mockImplementation((url) => Promise.resolve({ success: true, data: url === '/asignacion' ? [CONFIG] : [DECISION] }));
  post.mockResolvedValue({ success: true, data: { estado: 'enviado' } });
  put.mockResolvedValue({ success: true, data: CONFIG });
  del.mockResolvedValue({ success: true, data: { ...CONFIG, paises: [] } });
});
afterEach(cleanup);

describe('«Destinos por país» en la tarjeta', () => {
  it('enseña el de Irlanda con su cola, y en el registro la decisión que fue allí', async () => {
    pintar();
    expect(await screen.findByText('Destinos por país')).toBeTruthy();
    expect(screen.getByText(/Webhook …irlanda1/)).toBeTruthy();
    expect(await screen.findByText('Destino IE')).toBeTruthy();
  });

  it('«Probar» manda la prueba de ese país', async () => {
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: /^Probar$/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asignacion/1/prueba', { pais: 'IE' }));
  });

  it('«Añadir país» propone el que falta (FR) y guarda su destino', async () => {
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: /Añadir país/ }));
    const codigo = screen.getByLabelText(/País \(código de dos letras\)/);
    expect(codigo.value).toBe('FR');
    fireEvent.change(screen.getByLabelText(/URL del webhook/), { target: { value: 'https://hook.eu2.make.com/francia' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar destino' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/asignacion/1/paises/FR', { tipo: 'webhook', valor: 'https://hook.eu2.make.com/francia' }));
  });

  it('avisa si ninguna web del campus da ese país', async () => {
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: /Añadir país/ }));
    fireEvent.change(screen.getByLabelText(/País \(código de dos letras\)/), { target: { value: 'de' } });
    expect(screen.getByText(/Ni las webs ni las sedes de este campus dan DE/)).toBeTruthy();
  });

  it('las sedes: se ven, se añade una (se manda la lista entera) y se quita', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
    pintar();
    expect(await screen.findByText('Sedes del formulario → país')).toBeTruthy();
    expect(screen.getByText(/«ISEIE Irlanda» →/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Añadir sede/ }));
    fireEvent.change(screen.getByLabelText(/Sede \(tal como sale/), { target: { value: 'ISEIE Portugal' } });
    fireEvent.change(screen.getByLabelText(/País \(código de dos letras\)/), { target: { value: 'pt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar sede' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/asignacion/1/sedes', { sedes: [...CONFIG.sedes, { sede: 'ISEIE Portugal', pais: 'PT' }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar la sede ISEIE Francia' }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/asignacion/1/sedes', { sedes: [{ sede: 'ISEIE Irlanda', pais: 'IE' }] }));
    confirmar.mockRestore();
  });

  it('«Quitar» pide confirmación y lo quita', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(true);
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: /Quitar el destino de/ }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/asignacion/1/paises/IE'));
    confirmar.mockRestore();
  });
});
