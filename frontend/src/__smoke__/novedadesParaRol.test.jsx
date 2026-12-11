// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * Diego, 09/12: «el PDF de novedades según el rol debe incluir fotos». Quien dirige
 * o administra elige «Para…» y el PDF y la prueba salen como los recibiría ese rol;
 * una gestora no elige: baja el suyo.
 */
const quien = vi.hoisted(() => ({ user: { id: 7, role: 'admin', email: 'a@ejemplo.test' } }));
const api = vi.hoisted(() => ({ bajarPdf: vi.fn(async () => {}), enviarNovedades: vi.fn(async () => ({ correo: 'enviado', a: 'a@ejemplo.test', para: 'Gestoras' })) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: quien.user }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/modules/novedades/api/novedades.api', () => ({
  traerNovedades: vi.fn(async () => ({
    crm: { nombre: 'CRM', color: '#123456' }, actual: '3.1.0',
    versiones: [{ version: '3.1.0', fecha: '2026-12-09', titulo: 'Versión 3.1.0', intro: 'Lo nuevo.', arreglos: [],
      grupos: [{ titulo: 'Cobros', items: [{ titulo: 'Impagos', texto: 'Texto.', roles: ['admin'], ruta: null }] }] }],
  })),
  traerEnvios: vi.fn(async () => []),
  bajarPdf: (...a) => api.bajarPdf(...a),
  enviarNovedades: (...a) => api.enviarNovedades(...a),
}));

const { default: NovedadesPage } = await import('@/modules/novedades/pages/NovedadesPage');
const pagina = () => render(<MemoryRouter><NovedadesPage /></MemoryRouter>);

beforeEach(() => { api.bajarPdf.mockClear(); api.enviarNovedades.mockClear(); });
afterEach(cleanup);

describe('Novedades: PDF y prueba según el rol', () => {
  it('el admin elige «Para: Gestoras» y el PDF sale para ellas', async () => {
    quien.user = { id: 7, role: 'admin', email: 'a@ejemplo.test' };
    pagina();
    const sel = await screen.findByTestId('novedades-para');
    fireEvent.change(sel, { target: { value: 'gestor' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /PDF/ })); });
    expect(api.bajarPdf).toHaveBeenCalledWith('3.1.0', 'CRM', 'gestor');
  });

  it('la prueba sale como la recibiría ese rol', async () => {
    quien.user = { id: 1, role: 'superadmin', email: 's@ejemplo.test' };
    pagina();
    fireEvent.change(await screen.findByTestId('novedades-para'), { target: { value: 'lider_equipo' } });
    fireEvent.change(screen.getByLabelText('Correo para la prueba'), { target: { value: 's@ejemplo.test' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Mandar prueba' })); });
    expect(api.enviarNovedades).toHaveBeenCalledWith('3.1.0', expect.objectContaining({ alcance: 'prueba', para: 'lider_equipo' }));
  });

  it('la gestora no elige: baja el suyo', async () => {
    quien.user = { id: 9, role: 'gestor', email: 'g@ejemplo.test' };
    pagina();
    await screen.findByText('Lo nuevo.');
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: /PDF/ })); });
    expect(screen.queryByTestId('novedades-para')).toBeNull();
    expect(api.bajarPdf).toHaveBeenCalledWith('3.1.0', 'CRM', '');
  });
});
