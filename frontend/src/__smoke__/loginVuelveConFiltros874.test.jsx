// @vitest-environment jsdom
// Gemela de MultiCRM (frontend/src/test/loginVuelveConFiltros1256.test.jsx).
// ISEIE no tiene un setup común de pruebas: el entorno, los matchers de
// jest-dom y la limpieza entre pruebas se ponen aquí.
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
afterEach(cleanup);
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';

/**
 * CRM#1256, gemela de CRM-ISEIE#874 · Quien abre un enlace con filtros sin
 * sesión entra por el login y tiene que volver a la dirección ENTERA (ruta,
 * `?…` y `#…`), no solo al `pathname`. Y solo a direcciones del propio CRM:
 * nada de otro dominio, `//host` ni `javascript:`.
 */

const sesion = vi.hoisted(() => ({ autenticado: false, oyentes: new Set(), login: vi.fn() }));
vi.mock('@/contexts/AuthContext', async () => {
  const React = await import('react');
  return {
    useAuth: () => {
      const [, forzar] = React.useReducer((n) => n + 1, 0);
      React.useEffect(() => { sesion.oyentes.add(forzar); return () => sesion.oyentes.delete(forzar); }, []);
      return {
        isAuthenticated: sesion.autenticado, loading: false, user: { id: 1, role: 'admin', roles: ['admin'] },
        login: async (...a) => { await sesion.login(...a); sesion.autenticado = true; },
      };
    },
  };
});

const { direccionDeVuelta, volverDelLogin } = await import('@/shared/lib/volverA');
const { default: client, setOnAuthFailure } = await import('@/shared/api/client');
const { default: ProtectedRoute } = await import('@/shared/components/layout/ProtectedRoute');
const { default: LoginPage } = await import('@/shared/pages/LoginPage');

const ENLACE = '/ventas?gestora=3&desde=2026-01-01#tabla';

function Aqui() {
  const l = useLocation();
  return <div data-testid="aqui">{`${l.pathname}${l.search}${l.hash}`}</div>;
}

function montar(inicial) {
  return render(
    <MemoryRouter initialEntries={[inicial]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/ventas" element={<ProtectedRoute><Aqui /></ProtectedRoute>} />
        <Route path="*" element={<Aqui />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function entrar() {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.com' } });
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'clave' } });
  fireEvent.click(screen.getByRole('button', { name: /iniciar sesión/i }));
}

beforeEach(() => {
  sesion.autenticado = false;
  sesion.oyentes.clear();
  sesion.login.mockReset().mockResolvedValue(undefined);
  setOnAuthFailure(null);
  vi.unstubAllGlobals();
});

describe('direccionDeVuelta', () => {
  it('conserva ruta, búsqueda y ancla, venga como location o como cadena', () => {
    expect(direccionDeVuelta({ pathname: '/ventas', search: '?a=1&b=2', hash: '#x' })).toBe('/ventas?a=1&b=2#x');
    expect(direccionDeVuelta('/ventas?a=1#x')).toBe('/ventas?a=1#x');
    expect(direccionDeVuelta({ pathname: '/ventas' })).toBe('/ventas');
  });

  it.each([
    'https://evil.com/x',
    'http://evil.com',
    '//evil.com',
    '//evil.com/ventas?a=1',
    '/' + String.fromCharCode(92) + 'evil.com',
    '/\t/evil.com',
    'javascript:alert(1)',
    ' javascript:alert(1)',
    'ventas',
    '',
    '/login',
    '/login?volver=/ventas',
  ])('no deja ir a %j: vuelve al inicio', (malo) => {
    expect(direccionDeVuelta(malo, '/inicio')).toBe('/inicio');
    expect(direccionDeVuelta({ pathname: malo }, '/inicio')).toBe('/inicio');
  });

  it('sin dirección, el inicio', () => {
    expect(direccionDeVuelta(null, '/inicio')).toBe('/inicio');
    expect(direccionDeVuelta(undefined, '/inicio')).toBe('/inicio');
  });

  it('volverDelLogin: el estado manda; si no, ?volver=; y ?volver= externo se ignora', () => {
    expect(volverDelLogin({ from: { pathname: '/ventas', search: '?a=1' } }, '?volver=/otra', '/')).toBe('/ventas?a=1');
    expect(volverDelLogin(null, `?volver=${encodeURIComponent('/ventas?a=1#x')}`, '/')).toBe('/ventas?a=1#x');
    expect(volverDelLogin(null, `?volver=${encodeURIComponent('https://evil.com')}`, '/')).toBe('/');
    expect(volverDelLogin(null, `?volver=${encodeURIComponent('//evil.com')}`, '/')).toBe('/');
    expect(volverDelLogin({ from: { pathname: '//evil.com' } }, '', '/')).toBe('/');
  });
});

describe('el login vuelve a la dirección completa', () => {
  it('sin sesión, abrir un enlace con filtros y entrar lleva a los mismos filtros', async () => {
    montar(ENLACE);
    await screen.findByLabelText('Email');
    await entrar();
    await waitFor(() => expect(screen.getByTestId('aqui').textContent).toBe(ENLACE));
  });

  it('con ?volver= en el login (recarga), vuelve a la dirección con ?… y #…', async () => {
    montar(`/login?volver=${encodeURIComponent(ENLACE)}`);
    await entrar();
    await waitFor(() => expect(screen.getByTestId('aqui').textContent).toBe(ENLACE));
  });

  it.each(['https://evil.com/robo', '//evil.com', 'javascript:alert(1)'])(
    '?volver=%s se ignora y va al inicio',
    async (malo) => {
      montar(`/login?volver=${encodeURIComponent(malo)}`);
      await entrar();
      await waitFor(() => expect(screen.getByTestId('aqui').textContent).toBe('/dashboard'));
    },
  );

  it('si caduca la sesión desde el interceptor (401 y refresh que falla), el login devuelve a la dirección completa', async () => {
    sesion.autenticado = true;
    // El mismo callback que registra AuthContext: cierra la sesión en el estado.
    setOnAuthFailure(() => { sesion.autenticado = false; sesion.oyentes.forEach((f) => f()); });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } })));

    montar(ENLACE);
    await screen.findByTestId('aqui');
    await act(async () => { await client.get('/ventas').catch(() => {}); });

    await screen.findByLabelText('Email');
    await entrar();
    await waitFor(() => expect(screen.getByTestId('aqui').textContent).toBe(ENLACE));
  });
});
