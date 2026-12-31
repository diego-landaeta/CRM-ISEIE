// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';

// CRM-ISEIE#1141 · QA ronda 5 (gemela de CRM#1441): el rayo de los atajos flotaba
// fijo abajo a la derecha. En el PC tapaba lo que hubiera en esa esquina y en el
// móvil quedaba entero detrás de la barra de abajo, sin poder pulsarse. Lo que
// defiende esta prueba:
//   · en el PC, el rayo está en el pie del menú lateral, junto a la rueda y la
//     ayuda, no es `fixed`, y abre la misma lista hacia arriba y sin salirse de la
//     pantalla; plegado el menú, sigue ahí;
//   · en el móvil, «Atajos» es una fila del «Más», que acaba encima de la barra.

// Los atajos del campus activo (CRM-ISEIE#1293): vacío, los cuatro de serie.
const campus = vi.hoisted(() => ({ shortcuts: [] }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    activeProject: { id: 1, nombre: 'Campus', shortcuts: campus.shortcuts },
    user: { id: 3, nombre: 'Gestora Prueba', email: 'gestora@ejemplo.test', role: 'gestor' },
    permissions: { '*': true },
    logout: vi.fn(),
  }),
}));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
  useOptionalTheme: () => 'light',
}));
vi.mock('@/shared/api/client', () => ({
  default: { get: vi.fn().mockResolvedValue({ success: true, data: [] }), post: vi.fn() },
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/layout/NotificationsBell', () => ({ default: () => null }));

import Sidebar from '@/shared/components/layout/Sidebar';
import BarraInferior from '@/shared/components/layout/BarraInferior';

const NOMBRES = ['Buscar (Ctrl K)', 'Nuevo prospecto', 'Nueva venta', 'Nueva matrícula'];

const matchMediaOriginal = window.matchMedia;
function pantalla(esPC) {
  window.matchMedia = (q) => ({
    matches: esPC && /min-width: 1024px/.test(q), media: q, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; },
  });
}

function Donde() { return <p data-testid="ruta">{useLocation().pathname}</p>; }

beforeEach(() => { localStorage.clear(); campus.shortcuts = []; });
afterEach(() => { cleanup(); window.matchMedia = matchMediaOriginal; });

describe('en el PC, el rayo va en el pie del menú lateral', () => {
  const montar = (props = {}) => render(
    <MemoryRouter initialEntries={['/']}>
      <Sidebar {...props} />
      <Routes><Route path="*" element={<Donde />} /></Routes>
    </MemoryRouter>,
  );

  it('junto a la rueda y la ayuda, mismo tamaño, y no es fixed', () => {
    pantalla(true);
    montar({ onToggleCollapsed: () => {} });
    const rayo = screen.getByRole('button', { name: 'Atajos' });
    expect(rayo).toHaveAttribute('title', 'Atajos');
    expect(rayo.className).not.toMatch(/\bfixed\b/);
    // Mismo tamaño que la ayuda de al lado (24 px, como en el 360).
    const tam = (el) => (el.className.match(/\b[hw]-\d+\b/g) || []).sort().join(' ');
    expect(tam(rayo)).toBe(tam(screen.getByRole('button', { name: 'Ayuda: el manual del CRM' })));
    expect(tam(rayo)).toBe('h-6 w-6');
    const pie = rayo.closest('.border-t');
    expect(pie).not.toBeNull();
    expect(pie.className).toMatch(/\bmt-auto\b/);
    expect(within(pie).getByRole('button', { name: 'Ajustes' })).toBeInTheDocument();
    expect(within(pie).getByRole('button', { name: 'Ayuda: el manual del CRM' })).toBeInTheDocument();
    expect(rayo.closest('aside')).toHaveAttribute('aria-label', 'Menu principal');
  });

  it('abre la misma lista, hacia arriba y dentro de la pantalla, y navega', () => {
    pantalla(true);
    montar({ onToggleCollapsed: () => {} });
    fireEvent.click(screen.getByRole('button', { name: 'Atajos' }));
    const lista = screen.getByRole('menu', { name: 'Atajos' });
    expect(within(lista).getAllByRole('menuitem').map((b) => b.textContent)).toEqual(NOMBRES);
    expect(lista.style.position).toBe('fixed');
    expect(lista.style.bottom).not.toBe('');
    const left = parseFloat(lista.style.left);
    expect(left).toBeGreaterThanOrEqual(8);
    expect(left + 224).toBeLessThanOrEqual(window.innerWidth - 8);
    fireEvent.click(within(lista).getByRole('menuitem', { name: 'Nueva venta' }));
    expect(screen.getByTestId('ruta')).toHaveTextContent('/ventas');
    expect(screen.queryByRole('menu', { name: 'Atajos' })).toBeNull();
  });

  it('«Buscar» abre el buscador (Ctrl K), como antes', () => {
    pantalla(true);
    const teclas = vi.fn((e) => `${e.ctrlKey ? 'Ctrl+' : ''}${e.key}`);
    window.addEventListener('keydown', teclas);
    montar({ onToggleCollapsed: () => {} });
    fireEvent.click(screen.getByRole('button', { name: 'Atajos' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Buscar (Ctrl K)' }));
    window.removeEventListener('keydown', teclas);
    expect(teclas.mock.results.map((r) => r.value)).toContain('Ctrl+k');
  });

  it('con el menú plegado, el rayo sigue ahí', () => {
    pantalla(true);
    montar({ collapsed: true, onToggleCollapsed: () => {} });
    const rayo = screen.getByRole('button', { name: 'Atajos' });
    expect(rayo.className).not.toMatch(/\bfixed\b/);
    fireEvent.click(rayo);
    expect(screen.getByRole('menu', { name: 'Atajos' })).toBeInTheDocument();
  });

  it('el layout ya no monta un rayo flotante', () => {
    const layout = fs.readFileSync(path.resolve(__dirname, '../shared/components/layout/AppLayout.jsx'), 'utf8');
    expect(layout).not.toMatch(/<ShortcutsFAB|<BotonAtajos/);
  });
});

describe('en el móvil, «Atajos» va en el «Más», encima de la barra de abajo', () => {
  it('la fila está en el «Más» (que acaba donde empieza la barra) y despliega los atajos', () => {
    pantalla(false);
    const cerrar = vi.fn();
    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar movil onNavigate={cerrar} />
        <BarraInferior masAbierto />
        <Routes><Route path="*" element={<Donde />} /></Routes>
      </MemoryRouter>,
    );
    const mas = document.getElementById('menu-mas');
    // El «Más» acaba a la altura de la barra (64 px + la zona segura), no debajo.
    expect(mas.className).toMatch(/bottom-\[calc\(4rem\+env\(safe-area-inset-bottom\)\)\]/);
    const barra = screen.getByRole('navigation', { name: 'Navegación inferior' });
    expect(barra.className).toMatch(/pb-\[env\(safe-area-inset-bottom\)\]/);
    const fila = within(mas).getByRole('button', { name: 'Atajos' });
    expect(fila).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(fila);
    const grupo = within(mas).getByRole('group', { name: 'Atajos' });
    expect(within(grupo).getAllByRole('button').map((b) => b.textContent)).toEqual(NOMBRES);
    fireEvent.click(within(grupo).getByRole('button', { name: 'Nuevo prospecto' }));
    expect(screen.getByTestId('ruta')).toHaveTextContent('/leads');
    expect(cerrar).toHaveBeenCalled();
    // Y no hay otro rayo por la pantalla (el del pie del PC no se pinta en el móvil).
    expect(screen.queryByRole('button', { name: 'Abrir atajos rápidos' })).toBeNull();
  });
});

// CRM-ISEIE#1293: lo que se elige en Configuración › Atajos rápidos es lo que sale.
describe('los atajos que eligió el campus', () => {
  const abrir = () => {
    pantalla(true);
    render(
      <MemoryRouter initialEntries={['/']}>
        <Sidebar onToggleCollapsed={() => {}} />
        <Routes><Route path="*" element={<Donde />} /></Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Atajos' }));
    return within(screen.getByRole('menu', { name: 'Atajos' })).getAllByRole('menuitem');
  };

  it('salen esos, sin los que son para otro rol, y llevan a su pantalla', () => {
    campus.shortcuts = [
      { id: 'new_form', label: 'Nuevo formulario', icon: 'FileText', route: '/forms?new=1', roles: ['admin'] },
      { id: 'reports', label: 'Ver reportes', icon: 'ChartBar', route: '/informes', roles: ['gestor'] },
    ];
    const opciones = abrir();
    expect(opciones.map((b) => b.textContent)).toEqual(['Ver reportes']);
    fireEvent.click(opciones[0]);
    expect(screen.getByTestId('ruta')).toHaveTextContent('/informes');
  });

  it('si a su rol no le toca ninguno, los cuatro de serie', () => {
    campus.shortcuts = [{ id: 'new_form', label: 'Nuevo formulario', icon: 'FileText', route: '/forms?new=1', roles: ['admin'] }];
    expect(abrir().map((b) => b.textContent)).toEqual(NOMBRES);
  });

  it('uno guardado sin nada que hacer no se enseña', () => {
    campus.shortcuts = [
      { id: 'note', label: 'Nueva nota', icon: 'NotePencil', action: 'open_note_dialog' },
      { id: 'reports', label: 'Ver reportes', icon: 'ChartBar', route: '/informes' },
    ];
    expect(abrir().map((b) => b.textContent)).toEqual(['Ver reportes']);
  });
});
