// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

/*
  Hallazgo pequeño de la auditoría de botones (QA ronda 1 de CRM#1523, gemela en
  ISEIE): la cuenta de Hoy del menú (`cuentasDelMenu`) la publica la cola al
  cargarse y se quedaba para siempre. Al cerrar sesión, quien entraba después en
  ese navegador veía la cuenta de la persona anterior.

  En ISEIE siempre hay un campus activo y no se cambia desde la sesión: la parte
  del 360 que borraba la cuenta al cambiar de campus o de empresa no aplica.
*/

const { get, post, alFallar } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), alFallar: { fn: null } }));
vi.mock('@/shared/api/client', () => ({
  default: { get, post },
  API_BASE_URL: '/api',
  setAccessToken: vi.fn(),
  setOnAuthFailure: (fn) => { alFallar.fn = fn; },
}));

import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { cuentaPublicada, publicarCuenta } from '@/shared/lib/cuentasDelMenu';

function Botones() {
  const { loading, logout } = useAuth();
  if (loading) return <p>cargando</p>;
  return <button type="button" onClick={() => logout()}>salir</button>;
}

beforeEach(() => {
  localStorage.clear();
  get.mockReset();
  get.mockResolvedValue({ success: true, data: { user: { id: 1, role: 'admin' }, permissions: {}, projects: [{ id: 1, nombre: 'Campus' }] } });
  post.mockReset();
  post.mockResolvedValue({ success: true });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { accessToken: 't', user: { id: 1, role: 'admin' }, projects: [{ id: 1, nombre: 'Campus' }] } }) }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('la cuenta de Hoy del menú no sobrevive a la sesión', () => {
  it('cerrar sesión borra las cuentas del menú', async () => {
    render(<AuthProvider><Botones /></AuthProvider>);
    await screen.findByText('salir');
    publicarCuenta('hoy', 9);
    publicarCuenta('whatsapp', 3);
    fireEvent.click(screen.getByText('salir'));
    await waitFor(() => expect(cuentaPublicada('hoy')).toBeUndefined());
    expect(cuentaPublicada('whatsapp')).toBeUndefined();
  });

  it('el fallo de sesión también las borra', async () => {
    render(<AuthProvider><Botones /></AuthProvider>);
    await screen.findByText('salir');
    publicarCuenta('hoy', 9);
    alFallar.fn();
    expect(cuentaPublicada('hoy')).toBeUndefined();
  });
});
