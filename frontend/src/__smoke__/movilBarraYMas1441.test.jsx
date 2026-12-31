// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// El móvil del rediseño (CRM-ISEIE#1030, gemela de CRM#1441): la barra de abajo y el «Más». Lo que defiende:
// que salen del mismo menú filtrado por permisos que el del PC (nadie ve en el
// móvil una entrada que no podría abrir, ni pierde una que sí tiene).

const estado = vi.hoisted(() => ({ can: () => true }));

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 3, nombre: 'Laura Méndez', email: 'laura@ejemplo.test', role: 'gestor' },
    permissions: { '*': true },
    logout: vi.fn(),
  }),
}));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => estado.can(k) }) }));
vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
  useOptionalTheme: () => 'light',
}));
vi.mock('@/shared/api/client', () => ({
  default: { get: vi.fn().mockResolvedValue({ success: true, data: [] }), post: vi.fn() },
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

import Sidebar, { entradasVisiblesDelMenu, entradasDelMenu, destinoDeLaEntrada, entradaDeLaRuta } from '@/shared/components/layout/Sidebar';
import BarraInferior from '@/shared/components/layout/BarraInferior';
import { publicarCuenta } from '@/shared/lib/cuentasDelMenu';

beforeEach(() => { estado.can = () => true; localStorage.clear(); });
afterEach(cleanup);

const barra = (ruta = '/', props = {}) => render(
  <MemoryRouter initialEntries={[ruta]}><BarraInferior {...props} /></MemoryRouter>,
);

describe('la barra de abajo del móvil', () => {
  it('con todo: Hoy, WhatsApp, Buscar, Prospectos y Más, y marca dónde se está', () => {
    barra('/leads');
    const nav = screen.getByRole('navigation', { name: 'Navegación inferior' });
    const nombres = [...nav.children].map((e) => e.textContent);
    expect(nombres).toEqual(['Hoy', 'WhatsApp', 'Buscar', 'Prospectos', 'Más']);
    expect(within(nav).getByRole('link', { name: 'Prospectos' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Hoy' })).not.toHaveAttribute('aria-current');
    // Escritorio igual que antes: la barra no existe a partir de 1024 px.
    expect(nav.className).toMatch(/lg:hidden/);
  });

  it('sin permiso de prospectos ni de WhatsApp, esos huecos no salen; Buscar y Más, sí', () => {
    estado.can = (k) => !k.startsWith('leads.') && !k.startsWith('whatsapp.');
    barra('/');
    const nav = screen.getByRole('navigation', { name: 'Navegación inferior' });
    expect(within(nav).queryByRole('link', { name: 'Prospectos' })).toBeNull();
    expect(within(nav).queryByRole('link', { name: 'WhatsApp' })).toBeNull();
    expect(within(nav).getByRole('button', { name: 'Buscar' })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Más' })).toBeInTheDocument();
  });

  it('cada atajo es una pantalla que el menú ya le enseña', () => {
    const visibles = entradasVisiblesDelMenu({ user: { id: 3, role: 'gestor' }, can: estado.can });
    barra('/');
    for (const a of screen.getAllByRole('link')) {
      expect(visibles.map((e) => e.to)).toContain(a.getAttribute('href'));
    }
  });

  it('Más abre y cierra el menú, y con él abierto se marca Más y no la pantalla de debajo', () => {
    const onMas = vi.fn();
    barra('/', { masAbierto: true, onMas });
    const mas = screen.getByRole('button', { name: 'Más' });
    expect(mas).toHaveAttribute('aria-expanded', 'true');
    expect(mas).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Hoy' })).not.toHaveAttribute('aria-current');
    fireEvent.click(mas);
    expect(onMas).toHaveBeenCalled();
  });

  it('Buscar abre el buscador (Ctrl K, la tecla de la paleta de ISEIE)', () => {
    const teclas = vi.fn((e) => e.key === 'k' && e.ctrlKey);
    window.addEventListener('keydown', teclas);
    barra('/');
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    window.removeEventListener('keydown', teclas);
    expect(teclas).toHaveBeenCalledTimes(1);
    expect(teclas.mock.results[0].value).toBe(true);
  });

  it('Hoy y WhatsApp llevan su cuenta en un círculo; el nombre del enlace no cambia', () => {
    try {
      barra('/');
      const nav = screen.getByRole('navigation', { name: 'Navegación inferior' });
      // Sin nada publicado, no hay círculo.
      expect(nav.querySelectorAll('.bg-primary')).toHaveLength(0);
      // Lo que publica la cola de Hoy y lo que cuenta el menú, sin pedir nada más.
      act(() => { publicarCuenta('hoy', 9); publicarCuenta('whatsapp', 120); });
      const hoy = within(nav).getByRole('link', { name: 'Hoy' });
      const wa = within(nav).getByRole('link', { name: 'WhatsApp' });
      const circuloHoy = hoy.querySelector('.bg-primary');
      expect(circuloHoy).toHaveTextContent('9');
      expect(circuloHoy).toHaveAttribute('aria-hidden', 'true');
      expect(circuloHoy.className).toMatch(/h-\[18px\]/);
      expect(wa.querySelector('.bg-primary')).toHaveTextContent('99+');
      // Prospectos no lleva círculo; y a cero, desaparece.
      expect(within(nav).getByRole('link', { name: 'Prospectos' }).querySelector('.bg-primary')).toBeNull();
      act(() => publicarCuenta('hoy', 0));
      expect(hoy.querySelector('.bg-primary')).toBeNull();
    } finally {
      publicarCuenta('hoy', null);
      publicarCuenta('whatsapp', null);
    }
  });
});

describe('el «Más» del móvil', () => {
  const montarMas = () => render(<MemoryRouter><Sidebar movil onNavigate={() => {}} /></MemoryRouter>);
  const montarConBarra = () => render(
    <MemoryRouter><Sidebar movil onNavigate={() => {}} /><BarraInferior masAbierto /></MemoryRouter>,
  );
  const user = { id: 3, nombre: 'Laura Méndez', role: 'gestor' };
  const entradasDeLaGestora = () => entradasDelMenu({ user, can: estado.can, soloColab: false });

  it('entre el «Más» y la barra de abajo están todas las entradas del menú del PC, sin repetir ninguna', () => {
    montarConBarra();
    const menu = screen.getByRole('navigation', { name: 'Menu principal' });
    const barraDeAbajo = screen.getByRole('navigation', { name: 'Navegación inferior' });
    // «Mi cuenta y preferencias» abierta: ahí va la «Mi cuenta» de Ajustes.
    fireEvent.click(within(menu).getByRole('button', { name: 'Mi cuenta y preferencias' }));
    // «Ayuda y manual» abierta: ahí van el manual y soporte (filas que navegan, no enlaces).
    fireEvent.click(within(menu).getByRole('button', { name: 'Ayuda y manual' }));
    const porAyuda = { '/manual': 'Manual del CRM', '/soporte': 'Soporte' };
    const enMas = new Set(within(menu).getAllByRole('link').map((a) => a.getAttribute('href')));
    const enBarra = new Set(within(barraDeAbajo).getAllByRole('link').map((a) => a.getAttribute('href')));
    // Lo de la barra (Hoy, WhatsApp, Prospectos) no se repite en el «Más» (#1441).
    expect(enBarra.size).toBe(3);
    for (const r of enBarra) expect(enMas.has(r), r).toBe(false);
    // Menú corto (#1441): una fila por entrada, que lleva a su primera pantalla; lo
    // demás son pestañas dentro de su página. Cada una, en el «Más» o en la barra.
    const entradas = entradasDeLaGestora();
    for (const e of entradas) {
      // WhatsApp entra por su chat, que es el atajo de la barra.
      const d = destinoDeLaEntrada(e.paginas);
      const porLaBarra = enBarra.has(d) || e.paginas.some((p) => enBarra.has(p.to));
      const enAyuda = !!porAyuda[d] && !!within(menu).queryByRole('button', { name: porAyuda[d] });
      expect(enMas.has(d) || porLaBarra || enAyuda, `${e.seccion.label} › ${e.item.label}`).toBe(true);
    }
    // Y ninguna se pierde: cada pantalla que tiene en el menú es de alguna entrada.
    const visibles = entradasVisiblesDelMenu({ user, can: estado.can });
    expect(visibles.length).toBeGreaterThan(entradas.length);
    for (const p of visibles) expect(entradaDeLaRuta(p.to, entradas), p.to).toBeTruthy();
  });

  it('como en la propuesta: «Mi trabajo» primero, «›» en lo que lleva pestañas y «Avisos y ayuda» dentro de «Cuenta»', () => {
    montarMas();
    const menu = screen.getByRole('navigation', { name: 'Menu principal' });
    // Arriba, el título y el logo; los recorridos ya no (van en «Ayuda y manual»).
    expect(within(menu).queryByRole('button', { name: /^Ver recorrido/ })).toBeNull();
    const trabajo = within(menu).getByRole('group', { name: 'Mi trabajo' });
    const filas = within(trabajo).getAllByRole('link').map((a) => a.textContent);
    // Con todos los permisos no caben en «Registros»: Cobros sigue en Dinero, detrás.
    const orden = ['Tareas', 'Ventas', 'Clientes'].map((n) => filas.indexOf(n));
    expect(orden.every((i, k) => i >= 0 && (k === 0 || i > orden[k - 1])), filas.join(', ')).toBe(true);
    for (const nombre of ['Hoy', 'WhatsApp', 'Prospectos']) expect(filas).not.toContain(nombre);
    // Clientes lleva pestañas dentro: «›» y ninguna cuenta. Links de pago, a la vista y sin «›».
    expect(within(trabajo).getByRole('link', { name: 'Links de pago' }).lastElementChild?.tagName.toLowerCase()).toBe('span');
    expect(within(trabajo).getByRole('link', { name: 'Clientes' }).lastElementChild?.tagName.toLowerCase()).toBe('svg');
    // «Mi trabajo» es el primer grupo; «Avisos y ayuda» ya no es un grupo aparte.
    expect(menu.querySelector('[role="group"]')).toBe(trabajo);
    expect(within(menu).getByRole('link', { name: 'Cobros' })).toBeInTheDocument();
    expect(within(menu).queryByText('Avisos y ayuda')).toBeNull();
    const cuenta = within(menu).getByRole('group', { name: 'Cuenta' });
    expect(within(cuenta).getByRole('link', { name: 'Avisos' })).toBeInTheDocument();
    // «Mis vistas» solo si el CRM guardara vistas: hoy no las guarda, y no sale.
    expect(within(menu).queryByText('Mis vistas')).toBeNull();
  });

  it('cada bloque lleva su ancla del recorrido y las filas miden 44 px', () => {
    const { container } = montarMas();
    expect(container.querySelector('[data-recorrido="menu-hoy"]')).toBeTruthy();
    for (const a of screen.getAllByRole('link')) expect(a.className).toMatch(/\bh-11\b/);
  });

  it('lleva el logo (ISEIE es una sola empresa: no hay selector de proyecto) y, en «Cuenta», lo del menú del avatar', () => {
    montarMas();
    expect(screen.getByRole('heading', { name: 'Más' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'ISEIE' })).toBeInTheDocument();
    const cuenta = screen.getByRole('group', { name: 'Cuenta' });
    // El manual, soporte, pedir acceso y los recorridos, dentro de «Ayuda y manual».
    const ayuda = within(cuenta).getByRole('button', { name: 'Ayuda y manual' });
    expect(ayuda).toHaveAttribute('aria-expanded', 'false');
    expect(within(cuenta).queryByRole('button', { name: 'Manual del CRM' })).toBeNull();
    fireEvent.click(ayuda);
    expect(ayuda).toHaveAttribute('aria-expanded', 'true');
    // La brújula que estaba arriba (CRM#1012), aquí: el general siempre, con su ancla,
    // y el del menú por bloques (#928), que estaba junto al título.
    const recorridos = within(cuenta).getByRole('group', { name: 'Recorridos' });
    expect(recorridos).toHaveAttribute('data-recorrido', 'cabecera-recorrido');
    expect(within(recorridos).getByRole('button', { name: 'Recorrido general' })).toBeInTheDocument();
    expect(within(recorridos).getByRole('button', { name: /^Ver recorrido: / })).toBeInTheDocument();
    // Lo del menú del avatar, dentro de «Mi cuenta y preferencias».
    const miCuenta = within(cuenta).getByRole('button', { name: 'Mi cuenta y preferencias' });
    expect(within(cuenta).queryByRole('button', { name: 'Cerrar sesión' })).toBeNull();
    fireEvent.click(miCuenta);
    expect(miCuenta).toHaveAttribute('aria-expanded', 'true');
    for (const nombre of ['Mi cuenta', 'Manual del CRM', 'Soporte', 'Pedir acceso o permiso', 'Modo oscuro', 'Cerrar sesión']) {
      expect(within(cuenta).getByRole('button', { name: nombre })).toBeInTheDocument();
    }
    expect(within(cuenta).getByText('Laura Méndez · Gestor')).toBeInTheDocument();
  });

  it('«Avisos» lleva lo que hay sin leer en la campana', () => {
    try {
      act(() => publicarCuenta('avisos', 2));
      montarMas();
      const cuenta = screen.getByRole('group', { name: 'Cuenta' });
      expect(within(cuenta).getByRole('link', { name: /^Avisos/ })).toHaveTextContent('Avisos2');
    } finally {
      publicarCuenta('avisos', null);
    }
  });
});
