// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';

/*
  CRM#1523, QA ronda 1 (gemela en ISEIE): la lista de Prospectos, botón por botón (click-path).
  Se pinta la pantalla entera con el `useLeads` de verdad y la dirección en una
  MemoryRouter, y se mira lo que queda en la dirección y en la pantalla después
  de cada clic, que es lo que ve quien la usa.
*/

// Los mismos objetos en cada pintada, como los de verdad: uno nuevo cada vez
// relanza los efectos que dependen de ellos y la lista no para de pedir.
const ctx = vi.hoisted(() => ({
  proyecto: { id: 1, nombre: 'Campus Uno', slug: 'uno' },
  emisor: null,
  campus: [{ id: 1, nombre: 'Campus Uno' }, { id: 2, nombre: 'Campus Dos' }],
  sesion: { user: { id: 3, nombre: 'Persona Admin', role: 'admin' }, permissions: { '*': true } },
  permisos: { can: () => true, veGestoras: true, llevaEquipo: false },
  productos: { products: [] },
  plantillas: { templates: [] },
}));
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));

vi.mock('@/shared/api/client', () => ({ default: api, API_BASE_URL: '/api', getAccessToken: () => 't' }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ctx.sesion,
}));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({
    activeProject: ctx.proyecto,
    projects: ctx.campus,
    isAllProjects: false,
    activeIssuerId: ctx.emisor,
    activeIssuer: null,
  }),
}));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({}), useOptionalTheme: () => 'light' }));
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ctx.permisos,
}));
const porQueNo = vi.hoisted(() => () => '');
vi.mock('@/shared/lib/faltaPermiso', () => ({ usePorQueNo: () => porQueNo }));
vi.mock('@/modules/products/hooks/useProducts', () => ({ useProducts: () => ctx.productos }));
vi.mock('@/modules/leads/hooks/useWhatsappTemplates', () => ({ useWhatsappTemplates: () => ctx.plantillas }));
const nada = vi.hoisted(() => () => ({ default: () => null }));
vi.mock('@/modules/reports/components/ComoVoy', nada);
vi.mock('@/modules/leads/components/UltimoLeadAsignado', nada);
vi.mock('@/modules/leads/components/LoQueTocaHoyYManana', nada);
vi.mock('@/shared/components/ui/VerRecorrido', nada);
vi.mock('@/modules/users/components/NombreGestora', nada);

const { default: LeadsPage } = await import('@/modules/leads/pages/LeadsPage');

// Tres páginas de dos prospectos: cada página trae los suyos.
function filasDe(pagina) {
  const base = (pagina - 1) * 2;
  return [1, 2].map((n) => ({
    id: base + n, nombre: `Prospecto ${base + n}`, email: `p${base + n}@x.test`, status: 'nuevo', project_id: 1,
  }));
}

beforeEach(() => {
  ctx.proyecto = { id: 1, nombre: 'Campus Uno', slug: 'uno' };
  ctx.emisor = null;
  api.get.mockImplementation((url) => {
    if (url.startsWith('/leads?')) {
      const p = new URLSearchParams(url.slice('/leads?'.length));
      const pagina = Number(p.get('page') || 1);
      return Promise.resolve({ success: true, data: filasDe(pagina), pagination: { total: 6, page: pagina, totalPages: 3 } });
    }
    if (url.startsWith('/leads/stats')) return Promise.resolve({ success: true, data: { total: 6, nuevos: 6 } });
    return Promise.resolve({ success: true, data: [] });
  });
});
afterEach(cleanup);

/** La dirección, a la vista, y un botón para «volver a Prospectos» desde el menú. */
function Direccion() {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="direccion">{loc.search}</output>
      <button type="button" onClick={() => navigate('/prospectos')}>Menú: Prospectos</button>
    </>
  );
}

function pintar(ruta = '/prospectos') {
  const utils = render(
    <MemoryRouter initialEntries={[ruta]}>
      <Routes>
        <Route path="/prospectos" element={<><Direccion /><LeadsPage /></>} />
      </Routes>
    </MemoryRouter>,
  );
  return utils;
}
const direccion = () => new URLSearchParams(screen.getByTestId('direccion').textContent);

async function listaCargada(nombre = 'Prospecto 1') {
  await waitFor(() => expect(screen.getAllByText(nombre).length).toBeGreaterThan(0));
}

describe('CLICK-PATH-003 · «Quitar todos» y «Estado» con un filtro rápido', () => {
  it('«Quitar todos» quita todos los filtros de una vez, también paso y el filtro rápido', async () => {
    pintar('/prospectos?q=ana&estado=en_seguimiento&paso=visita&origen=meta_ads&pais=ES&resp=3&prod=9&from=2026-01-01&to=2026-02-01&qf=today&dup=1&rein=1&page=2&sort=value');
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Más filtros/ }));
    const panel = screen.getByRole('dialog', { name: 'Filtros' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Quitar todos' }));
    const d = direccion();
    for (const k of ['q', 'estado', 'paso', 'origen', 'pais', 'resp', 'prod', 'from', 'to', 'qf', 'dup', 'rein', 'page']) {
      expect(d.get(k), k).toBeNull();
    }
    // El orden no es un filtro: se queda.
    expect(d.get('sort')).toBe('value');
  });

  it('elegir «Estado» con «Acción hoy» puesto apaga el filtro rápido y deja el estado', async () => {
    pintar('/prospectos?qf=urgent');
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Más filtros/ }));
    const panel = screen.getByRole('dialog', { name: 'Filtros' });
    fireEvent.change(within(panel).getByRole('combobox', { name: 'Estado' }), { target: { value: 'contactado' } });
    const d = direccion();
    expect(d.get('estado')).toBe('contactado');
    expect(d.get('qf')).toBeNull();
  });
});

describe('CLICK-PATH-004 · la selección es de lo que se ve', () => {
  it('se vacía al cambiar de página, y la casilla de arriba no dice «todos» con filas de otra página', async () => {
    pintar();
    await listaCargada('Prospecto 1');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar a Prospecto 1' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar a Prospecto 2' }));
    expect(screen.getByText('2 seleccionados')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    await listaCargada('Prospecto 3');
    expect(screen.queryByText(/seleccionados?$/)).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Seleccionar todos los de esta página' })).not.toBeChecked();
  });

  it('se vacía al poner un filtro o buscar', async () => {
    pintar();
    await listaCargada('Prospecto 1');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar a Prospecto 1' }));
    expect(screen.getByText('1 seleccionado')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Buscar en prospectos'), { target: { value: 'otra' } });
    await waitFor(() => expect(screen.queryByText('1 seleccionado')).toBeNull());

    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar a Prospecto 2' }));
    expect(screen.getByText('1 seleccionado')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Más filtros/ }));
    const panel = screen.getByRole('dialog', { name: 'Filtros' });
    fireEvent.change(within(panel).getByRole('combobox', { name: 'Canal de entrada' }), { target: { value: 'meta_ads' } });
    await waitFor(() => expect(screen.queryByText('1 seleccionado')).toBeNull());
  });

  // En ISEIE no se cambia de campus desde arriba: siempre hay uno activo.

  it('la casilla de arriba solo dice «todos» si están marcadas TODAS las filas que se ven', async () => {
    pintar();
    await listaCargada('Prospecto 1');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar a Prospecto 1' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar a Prospecto 2' }));
    expect(screen.getByRole('checkbox', { name: 'Seleccionar todos los de esta página' })).toBeChecked();
  });
});

describe('CLICK-PATH-009 · volver a Prospectos desde el menú', () => {
  const chip = (nombre) => screen.getAllByRole('button', { name: new RegExp(`^${nombre}\\b`) })[0];

  it('el chip de «Cuándo toca» sigue a la dirección: sin `qf`, marca «Todos»', async () => {
    pintar('/prospectos?qf=today');
    await listaCargada('Prospecto 1');
    expect(chip('Hoy')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Menú: Prospectos' }));
    await waitFor(() => expect(chip('Hoy')).toHaveAttribute('aria-pressed', 'false'));
    expect(chip('Todos')).toHaveAttribute('aria-pressed', 'true');
  });

  it('la pestaña Lista/Equipo sigue a la dirección', async () => {
    pintar('/prospectos?vista=equipo');
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Equipo' })).toHaveAttribute('aria-selected', 'true'));
    fireEvent.click(screen.getByRole('button', { name: 'Menú: Prospectos' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Lista' })).toHaveAttribute('aria-selected', 'true'));
  });
});

describe('CLICK-PATH-012 · los chips de «Cuándo toca» vuelven a la página 1', () => {
  it('desde la página 3, «Vencidos» quita `page` de la dirección', async () => {
    pintar('/prospectos?page=3');
    await listaCargada('Prospecto 5');
    fireEvent.click(screen.getAllByRole('button', { name: /^Vencidos\b/ })[0]);
    const d = direccion();
    expect(d.get('qf')).toBe('overdue');
    expect(d.get('page')).toBeNull();
  });
});

describe('Pasada 1 · un nombre largo no estira la columna Nombre', () => {
  it('el nombre se corta con su texto entero en el título, y «Siguiente paso» va detrás de Estado', async () => {
    const largo = 'Prospecto Con Un Nombre Muy Largo Que Antes Empujaba La Tabla';
    api.get.mockImplementation((url) => {
      if (url.startsWith('/leads?')) {
        return Promise.resolve({ success: true, data: [{ id: 1, nombre: largo, email: 'l@x.test', estado: 'contactado', project_id: 1 }], pagination: { total: 1, page: 1, totalPages: 1 } });
      }
      return Promise.resolve({ success: true, data: [] });
    });
    pintar();
    await listaCargada(largo);
    const celda = screen.getAllByText(largo).find((el) => el.closest('td'));
    expect(celda).toBeTruthy();
    expect(celda).toHaveAttribute('title', largo);
    expect(celda.className).toMatch(/\btruncate\b/);
    expect(celda.className).toMatch(/max-w-\[240px\]/);
    const cabeceras = screen.getAllByRole('columnheader').map((th) => th.textContent.trim()).filter(Boolean);
    expect(cabeceras.indexOf('Siguiente paso')).toBe(cabeceras.indexOf('Estado') + 1);
  });
});
