// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  Lo fijado arriba del menú y las pantallas de cada entrada (Diego, 30/12/2026).
*/
const auth = vi.hoisted(() => ({ user: { id: 7 }, view: { menu_fijado: [] }, refreshUser: vi.fn() }));
const patch = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/shared/api/client', () => ({ default: { patch } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { FilaDelMenu, nombreDeLaEntrada, nombreFijada, resolverFijadas, useMenuFijado } = await import('@/shared/components/layout/MenuFijado');
const { NAV_SECTIONS } = await import('@/shared/components/layout/Sidebar');

const VENTAS = { seccion: { label: 'Comercial' }, item: { label: 'Ventas', children: [] }, paginas: [{ label: 'Ventas', to: '/v' }, { label: 'Conversiones', to: '/v/c' }] };
const LINKS = { seccion: { label: 'Comercial' }, item: { label: 'Links de pago' }, paginas: [{ label: 'Links de pago', to: '/links-pago' }] };

function Menu({ entrada, ...resto }) {
  const { fijadas, alternar } = useMenuFijado();
  return (
    <>
      <output data-testid="fijadas">{fijadas.join(' ')}</output>
      <FilaDelMenu entrada={entrada} pathname="/" fijadas={fijadas} alternar={alternar} {...resto}><a href="/x">{entrada.item.label}</a></FilaDelMenu>
    </>
  );
}
const pintar = (props) => render(<MemoryRouter><Menu {...props} /></MemoryRouter>);

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  patch.mockReset().mockResolvedValue({ success: true });
  auth.refreshUser.mockReset();
  auth.view = { menu_fijado: [] };
});

describe('menú: a la vista y fijado arriba', () => {
  it('Links de pago es una entrada propia de Comercial, detrás de Ventas', () => {
    const comercial = NAV_SECTIONS.find((s) => s.label === 'Comercial').items;
    const nombres = comercial.map((i) => i.label);
    expect(nombres.indexOf('Links de pago')).toBe(nombres.indexOf('Ventas') + 1);
    expect(comercial.find((i) => i.label === 'Links de pago').to).toBe('/links-pago');
  });

  it('la flecha enseña las pantallas de la entrada y lo recuerda', () => {
    const { unmount } = pintar({ entrada: VENTAS });
    expect(screen.queryByRole('link', { name: 'Conversiones' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pantallas de Ventas' }));
    expect(screen.getByRole('link', { name: 'Conversiones' }).getAttribute('href')).toBe('/v/c');
    unmount();
    pintar({ entrada: VENTAS });
    expect(screen.getByRole('link', { name: 'Conversiones' })).toBeTruthy();
  });

  it('con pocas pantallas (tutores redactores) sale abierta de serie', () => {
    pintar({ entrada: VENTAS, abiertaDeSerie: true });
    expect(screen.getByRole('link', { name: 'Conversiones' })).toBeTruthy();
  });

  it('fijar guarda la lista, y lo último fijado va lo primero', async () => {
    auth.view = { menu_fijado: ['/v'] };
    pintar({ entrada: LINKS });
    fireEvent.click(screen.getByRole('button', { name: 'Fijar «Links de pago» arriba' }));
    expect(screen.getByTestId('fijadas').textContent).toBe('/links-pago /v');
    await waitFor(() => expect(auth.refreshUser).toHaveBeenCalled());
    expect(patch).toHaveBeenCalledWith('/users/7/views', { menu_fijado: ['/links-pago', '/v'] });
  });

  it('si no se puede guardar, se queda como estaba', async () => {
    auth.view = { menu_fijado: ['/links-pago'] };
    patch.mockRejectedValue(new Error('x'));
    pintar({ entrada: LINKS });
    fireEvent.click(screen.getByRole('button', { name: 'Quitar «Links de pago» de arriba' }));
    expect(screen.getByTestId('fijadas').textContent).toBe('');
    await waitFor(() => expect(screen.getByTestId('fijadas').textContent).toBe('/links-pago'));
  });

  it('quien solo tiene su factura lee «Mi factura», no «Facturación»', () => {
    const e = { seccion: { label: 'Dinero' }, item: { label: 'Facturación', children: [] }, paginas: [{ label: 'Mi factura', to: '/mi-factura' }] };
    expect(nombreDeLaEntrada(e)).toBe('Mi factura');
    expect(nombreDeLaEntrada(VENTAS)).toBe('Ventas');
  });

  it('solo sale fijado lo que esa persona ve en su menú', () => {
    const r = resolverFijadas(['/links-pago', '/finanzas/nominas', '/v/c'], [VENTAS, LINKS]);
    expect(r.map(nombreFijada)).toEqual(['Links de pago', 'Conversiones']);
  });
});
