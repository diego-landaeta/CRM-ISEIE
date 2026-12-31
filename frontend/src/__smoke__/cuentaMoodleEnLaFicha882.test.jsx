// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno, los matchers de jest-dom
// y la limpieza se ponen aquí.
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within, cleanup } from '@testing-library/react';

/*
  CRM-ISEIE#882 (gemela de CRM#1263) · «Cuenta de Moodle por campus» en la ficha de Usuarios
  (en ISEIE, `EditUserModal`, dentro de Configuración).

  - Con `users.edit` y una persona que usa «Mi campus»: el estado en cada campus
    conectado (enlazada, pendiente o sin cuenta) y, si está enlazada, el nombre y el usuario.
  - «Buscar cuenta» por correo; «Enlazar» pregunta antes y, al confirmar, llama al servidor.
  - La cuenta de administración del sitio: el aviso («las acciones saldrán con el nombre de esa
    cuenta») y la casilla de la excepción; sin marcarla no se puede enlazar.
  - «Desenlazar» pregunta antes.
  - Sin el permiso, o si la persona no usa «Mi campus», la sección no sale.
*/

const avisos = vi.hoisted(() => ({ toast: vi.fn() }));
const red = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
const permisos = vi.hoisted(() => ({ editar: true }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: avisos.toast }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }) => children }));
vi.mock('@/shared/api/client', () => ({ default: red }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, role: 'superadmin' }, projects: [{ id: 1, nombre: 'ISEIE' }] }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => (k === 'users.edit' ? permisos.editar : false), role: 'superadmin', roles: ['superadmin'], tieneRol: () => true, isAdmin: true }) }));
vi.mock('@/modules/equipo-comercial/components/EquipoComercial', () => ({ default: () => null }));
vi.mock('@/modules/permissions/api/permissions.api', () => ({
  getCatalogo: vi.fn(async () => ({ roles: [], secciones: [] })),
  getFicha: vi.fn(async () => null),
  guardarExcepciones: vi.fn(), cambiarRolAMedida: vi.fn(), vistaPreviaDeAlta: vi.fn(),
}));

const { EditUserModal } = await import('@/shared/pages/SettingsPage');

afterEach(cleanup);

const barbara = { id: 4, nombre: 'Bárbara', email: 'barbara@empresa.com', role: 'admin', projects: [] };
const PROYECTOS = [{ id: 1, nombre: 'ISEIE' }];
const ficha = () => <EditUserModal user={barbara} projects={PROYECTOS} onClose={vi.fn()} onSaved={vi.fn()} />;
const campus = (extra) => ({
  project_id: 1, campus: 'ISEIE', gestionable: true, estado: 'sin_cuenta', moodle_user_id: null, cuenta: null, aviso: null, error: null,
  admin_sitio_excepcion: false, admin_sitio_excepcion_at: null, admin_sitio_excepcion_por: null, ...extra,
});
const TRES = {
  aplica: true,
  campus: [
    campus({ project_id: 1, campus: 'ISEIE', estado: 'enlazada', moodle_user_id: 77, cuenta: { id: 77, nombre: 'Bárbara Moodle', usuario: 'barbara.m', email: 'b@m.test', suspendido: false } }),
    campus({ project_id: 2, campus: 'ISECD', estado: 'pendiente' }),
    campus({ project_id: 3, campus: 'ISAEG', estado: 'sin_cuenta', gestionable: false }),
  ],
};
const CUENTA = { id: 5, nombre: 'Admin del sitio', email: 'admin@m.test', suspendido: false };
const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const pidioLaFicha = () => red.get.mock.calls.some(([url]) => url === '/users/4/moodle-campus');
let respuesta;

beforeEach(() => {
  vi.clearAllMocks();
  permisos.editar = true;
  respuesta = TRES;
  red.get.mockImplementation(async (url) => {
    if (url === '/users/4/moodle-campus') return { success: true, data: respuesta };
    if (url.startsWith('/users/4/moodle-campus/2/buscar-cuenta')) return { success: true, data: CUENTA };
    return { success: true, data: [] };
  });
  red.post.mockResolvedValue({ success: true, data: TRES });
});

describe('CRM-ISEIE#882 · la sección «Cuenta de Moodle por campus» de la ficha', () => {
  it('el estado de cada campus y, si está enlazada, la cuenta con su nombre y su usuario', async () => {
    render(ficha());
    const seccion = await screen.findByTestId('cuenta-moodle-por-campus');
    const s = within(seccion);
    expect(s.getByRole('heading', { name: 'Cuenta de Moodle por campus' })).toBeInTheDocument();
    expect(within(s.getByTestId('campus-moodle-1')).getByText('Enlazada')).toBeInTheDocument();
    expect(s.getByTestId('cuenta-enlazada-1')).toHaveTextContent('Bárbara Moodle');
    expect(s.getByTestId('cuenta-enlazada-1')).toHaveTextContent('usuario barbara.m');
    expect(within(s.getByTestId('campus-moodle-2')).getByText('Pendiente')).toBeInTheDocument();
    expect(within(s.getByTestId('campus-moodle-3')).getByText('Sin cuenta')).toBeInTheDocument();
    // El campus de otra empresa: solo el estado, sin botones.
    expect(within(s.getByTestId('campus-moodle-3')).queryByRole('button')).toBeNull();
  });

  it('sin el permiso no sale y ni se pregunta al servidor; si no usa «Mi campus» o el servidor dice que no, tampoco', async () => {
    permisos.editar = false;
    const { unmount } = render(ficha());
    await esperar();
    expect(screen.queryByTestId('cuenta-moodle-por-campus')).toBeNull();
    expect(pidioLaFicha()).toBe(false);
    unmount();

    permisos.editar = true;
    respuesta = { aplica: false, campus: [] };
    const otra = render(ficha());
    await esperar();
    expect(pidioLaFicha()).toBe(true);
    expect(screen.queryByTestId('cuenta-moodle-por-campus')).toBeNull();
    otra.unmount();

    red.get.mockImplementation(async (url) => {
      if (url === '/users/4/moodle-campus') throw Object.assign(new Error('Prohibido'), { status: 403 });
      return { success: true, data: [] };
    });
    render(ficha());
    await esperar();
    expect(screen.queryByTestId('cuenta-moodle-por-campus')).toBeNull();
  });

  it('«Buscar cuenta» por correo y «Enlazar» pregunta antes; al confirmar enlaza sin excepción', async () => {
    red.get.mockImplementation(async (url) => {
      if (url === '/users/4/moodle-campus') return { success: true, data: respuesta };
      if (url === '/users/4/moodle-campus/2/buscar-cuenta?q=ana%40m.test') return { success: true, data: { id: 10, nombre: 'Ana Profe', email: 'ana@m.test', suspendido: false } };
      return { success: true, data: [] };
    });
    render(ficha());
    const fila = within(await screen.findByTestId('campus-moodle-2'));
    fireEvent.click(fila.getByRole('button', { name: 'Buscar cuenta' }));
    fireEvent.change(fila.getByLabelText(/Su nombre, usuario o correo en el Moodle de ISECD/), { target: { value: 'ana@m.test' } });
    fireEvent.click(fila.getByRole('button', { name: 'Buscar' }));
    expect(await fila.findByText('Ana Profe')).toBeInTheDocument();

    fireEvent.click(fila.getByRole('button', { name: 'Enlazar' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Enlazar la cuenta de Moodle' }));
    expect(dialogo.getByText(/Quedará en el Registro quién lo hizo y cuándo/)).toBeInTheDocument();
    expect(red.post).not.toHaveBeenCalled();
    fireEvent.click(dialogo.getByRole('button', { name: 'Sí, enlazar' }));
    await waitFor(() => expect(red.post).toHaveBeenCalledWith('/users/4/moodle-campus/2/vincular', { moodleUserId: 10 }));
    expect(avisos.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Cuenta enlazada' }));
  });

  it('la cuenta de administración del sitio: aviso, casilla y confirmación; solo así se enlaza como excepción', async () => {
    red.get.mockImplementation(async (url) => {
      if (url === '/users/4/moodle-campus') return { success: true, data: respuesta };
      if (url.startsWith('/users/4/moodle-campus/2/buscar-cuenta')) {
        throw Object.assign(new Error('Esa cuenta es la del administrador del sitio'), {
          status: 409, data: { success: false, code: 'ADMIN_DEL_SITIO', data: { cuenta: CUENTA, aviso: 'x' } },
        });
      }
      return { success: true, data: [] };
    });
    render(ficha());
    const fila = within(await screen.findByTestId('campus-moodle-2'));
    fireEvent.click(fila.getByRole('button', { name: 'Buscar cuenta' }));
    fireEvent.change(fila.getByLabelText(/Su nombre, usuario o correo en el Moodle de ISECD/), { target: { value: 'admin@m.test' } });
    fireEvent.click(fila.getByRole('button', { name: 'Buscar' }));

    const aviso = within(await screen.findByTestId('excepcion-admin'));
    expect(aviso.getByText(/Es la cuenta de administración del sitio/)).toBeInTheDocument();
    expect(aviso.getByText(/Las acciones saldrán con el nombre de esa cuenta/)).toBeInTheDocument();
    const boton = aviso.getByRole('button', { name: 'Enlazar como excepción' });
    expect(boton).toBeDisabled();
    fireEvent.click(aviso.getByRole('checkbox'));
    expect(boton).toBeEnabled();

    fireEvent.click(boton);
    const dialogo = within(await screen.findByRole('dialog', { name: 'Enlazar la cuenta de Moodle' }));
    expect(dialogo.getByText(/se enlaza como excepción confirmada/)).toBeInTheDocument();
    expect(red.post).not.toHaveBeenCalled();
    fireEvent.click(dialogo.getByRole('button', { name: 'Sí, enlazar' }));
    await waitFor(() => expect(red.post).toHaveBeenCalledWith('/users/4/moodle-campus/2/vincular', { moodleUserId: 5, excepcionAdminDelSitio: true }));
  });

  it('«Desenlazar» pregunta antes y, al confirmar, llama al servidor', async () => {
    render(ficha());
    const fila = within(await screen.findByTestId('campus-moodle-1'));
    fireEvent.click(fila.getByRole('button', { name: 'Desenlazar' }));
    const dialogo = within(await screen.findByRole('dialog', { name: 'Desenlazar la cuenta de Moodle' }));
    expect(dialogo.getByText(/Se olvidará la cuenta de Moodle de/)).toBeInTheDocument();
    expect(red.post).not.toHaveBeenCalled();
    fireEvent.click(dialogo.getByRole('button', { name: 'Cancelar' }));
    expect(red.post).not.toHaveBeenCalled();

    fireEvent.click(fila.getByRole('button', { name: 'Desenlazar' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Desenlazar la cuenta de Moodle' })).getByRole('button', { name: 'Sí, desenlazar' }));
    await waitFor(() => expect(red.post).toHaveBeenCalledWith('/users/4/moodle-campus/1/desvincular', {}));
  });

  it('«Buscar cuenta» por nombre: la lista, y la de administración del sitio pide confirmar la excepción', async () => {
    red.get.mockImplementation(async (url) => {
      if (url === '/users/4/moodle-campus') return { success: true, data: respuesta };
      if (url === '/users/4/moodle-campus/2/buscar-cuentas?q=ana%20p') {
        return { success: true, data: { hay_mas: true, cuentas: [
          { id: 10, nombre: 'Ana Profe', usuario: 'ana.prof', email: 'ana@m.test', suspendido: false, admin_del_sitio: false },
          { ...CUENTA, usuario: 'admin', admin_del_sitio: true },
        ] } };
      }
      if (url === '/users/4/moodle-campus/2/buscar-cuentas?q=nadie') return { success: true, data: { hay_mas: false, cuentas: [] } };
      throw new Error('No');
    });
    render(ficha());
    const fila = within(await screen.findByTestId('campus-moodle-2'));
    fireEvent.click(fila.getByRole('button', { name: 'Buscar cuenta' }));
    const caja = fila.getByLabelText(/Su nombre, usuario o correo en el Moodle de ISECD/);
    fireEvent.change(caja, { target: { value: 'an' } });
    expect(fila.getByRole('button', { name: 'Buscar' })).toBeDisabled();
    fireEvent.change(caja, { target: { value: 'nadie' } });
    fireEvent.click(fila.getByRole('button', { name: 'Buscar' }));
    expect(await fila.findByText(/Nadie que dé clase en este campus se llama así/)).toBeInTheDocument();
    fireEvent.change(caja, { target: { value: 'ana p' } });
    fireEvent.click(fila.getByRole('button', { name: 'Buscar' }));
    expect(await fila.findByTestId('cuenta-encontrada-10')).toHaveTextContent('usuario ana.prof');
    expect(fila.getByText(/Hay más de diez/)).toBeInTheDocument();
    fireEvent.click(within(fila.getByTestId('cuenta-encontrada-5')).getByRole('button', { name: 'Enlazar' }));
    expect(within(await screen.findByTestId('excepcion-admin')).getByRole('button', { name: 'Enlazar como excepción' })).toBeDisabled();
    expect(red.post).not.toHaveBeenCalled();
  });

  it('«Que pueda responder y corregir desde el CRM» solo sale con la excepción, y pregunta antes', async () => {
    respuesta = { aplica: true, campus: [
      campus({ project_id: 1, estado: 'enlazada', moodle_user_id: 5, admin_sitio_excepcion: true, admin_sitio_permitida: false }),
      campus({ project_id: 2, campus: 'ISECD', estado: 'enlazada', moodle_user_id: 9 }),
    ] };
    render(ficha());
    const sw = await screen.findByRole('switch', { name: /Que pueda responder y corregir desde el CRM/ });
    expect(screen.getAllByRole('switch', { name: /responder y corregir/ })).toHaveLength(1);
    expect(sw).not.toBeChecked();
    fireEvent.click(sw);
    const dialogo = within(await screen.findByRole('dialog', { name: 'Responder y corregir desde el CRM' }));
    expect(red.post).not.toHaveBeenCalled();
    red.post.mockResolvedValue({ success: true, data: { ...respuesta, campus: [{ ...respuesta.campus[0], admin_sitio_permitida: true }, respuesta.campus[1]] } });
    fireEvent.click(dialogo.getByRole('button', { name: 'Sí, cambiar' }));
    await waitFor(() => expect(red.post).toHaveBeenCalledWith('/users/4/moodle-campus/1/responder', { permitir: true }));
    await waitFor(() => expect(screen.getByRole('switch', { name: /responder y corregir/ })).toBeChecked());
  });

  it('la excepción ya enlazada se ve en la ficha, con quién y cuándo', async () => {
    respuesta = { aplica: true, campus: [campus({
      estado: 'enlazada', moodle_user_id: 5, cuenta: { id: 5, nombre: 'Admin del sitio', usuario: null, email: null, suspendido: false },
      admin_sitio_excepcion: true, admin_sitio_excepcion_at: '2026-12-01T10:00:00Z', admin_sitio_excepcion_por: 'Diego',
    })] };
    render(ficha());
    const texto = (await screen.findByTestId('excepcion-1')).textContent;
    expect(texto).toMatch(/administración del sitio, enlazada como excepción por Diego el /);
  });
});
