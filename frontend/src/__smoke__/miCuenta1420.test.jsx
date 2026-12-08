// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM#1420 · «Mi cuenta», igual en el 360 y en ISEIE.

   npx vitest run src/__smoke__/miCuenta1420.test.jsx

  Queda la disposición que ya tenía ISEIE (dos pestañas, la foto a la izquierda)
  con lo que solo tenía el 360 dentro: quitar la foto, los campus de cada uno,
  ver la contraseña que se escribe, el error debajo de su campo y el tema.
*/

const avisos = vi.hoisted(() => ({ toast: vi.fn() }));
const api = vi.hoisted(() => ({ post: vi.fn(), patch: vi.fn(), get: vi.fn(), delete: vi.fn(), upload: vi.fn() }));
const sesion = vi.hoisted(() => ({ permisos: {}, user: null, proyectos: [], tema: { theme: 'light', toggleTheme: null } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: avisos.toast }));
vi.mock('@/shared/api/client', () => ({ default: api }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }) => children }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: sesion.user, permissions: sesion.permisos, refreshUser: vi.fn(), logout: vi.fn() }),
}));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ projects: sesion.proyectos }) }));
vi.mock('@/contexts/ThemeContext', () => ({
  useTheme: () => sesion.tema, useOptionalTheme: () => sesion.tema.theme,
}));

const { default: ProfilePage } = await import('@/shared/pages/ProfilePage');
const pintar = () => render(<MemoryRouter><ProfilePage /></MemoryRouter>);

afterEach(() => cleanup());
beforeEach(() => {
  vi.clearAllMocks();
  sesion.permisos = { 'cuenta.cambiar_correo': true };
  sesion.user = { id: 9, nombre: 'Ana Gestora', email: 'ana@soporte.test', role: 'gestor', avatar_url: null };
  sesion.proyectos = [{ id: 1, nombre: 'Campus Norte' }, { id: 2, nombre: 'Campus Sur' }, { id: 3, nombre: 'Campus Este' }];
  sesion.tema = { theme: 'light', toggleTheme: vi.fn() };
});

describe('«Mi cuenta» · la disposición (#1420)', () => {
  it('se llama «Mi cuenta»', () => {
    pintar();
    expect(screen.getByRole('heading', { level: 1, name: 'Mi cuenta' })).toBeInTheDocument();
    expect(screen.queryByText('Mi Perfil')).toBeNull();
  });

  it('dos pestañas: se entra en «Perfil» y la contraseña está en la suya', () => {
    pintar();
    const pestanas = screen.getByRole('tablist', { name: 'Mi cuenta' });
    const perfil = within(pestanas).getByRole('tab', { name: 'Perfil' });
    const clave = within(pestanas).getByRole('tab', { name: 'Contraseña' });
    expect(perfil).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText(/^Nombre/)).toHaveValue('Ana Gestora');
    expect(screen.queryByLabelText(/^Contraseña actual/)).toBeNull();

    fireEvent.click(clave);
    expect(clave).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText(/^Contraseña actual/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Nueva contraseña/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Nombre/)).toBeNull();
  });

  it('la tarjeta de la foto dice quién es: nombre, correo y rol', () => {
    pintar();
    const tarjeta = screen.getByRole('region', { name: 'Tu foto y tu rol' });
    expect(within(tarjeta).getByText('Ana Gestora')).toBeInTheDocument();
    expect(within(tarjeta).getByText('ana@soporte.test')).toBeInTheDocument();
    expect(within(tarjeta).getByText('Gestor')).toBeInTheDocument();
  });

  it('el rol sale con su nombre, también el de una tutora', () => {
    sesion.user = { ...sesion.user, role: 'tutor' };
    pintar();
    const tarjeta = screen.getByRole('region', { name: 'Tu foto y tu rol' });
    expect(within(tarjeta).getByText('Tutor')).toBeInTheDocument();
    expect(within(tarjeta).queryByText('tutor')).toBeNull();
  });

  it('los campus son un contador que se despliega, no una pared de etiquetas', () => {
    pintar();
    const boton = screen.getByRole('button', { name: /3 campus/ });
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Campus Norte')).toBeNull();

    fireEvent.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    const lista = screen.getByRole('list', { name: 'Tus campus' });
    expect(within(lista).getAllByRole('listitem')).toHaveLength(3);
    expect(within(lista).getByText('Campus Sur')).toBeInTheDocument();
  });

  it('con un solo campus dice «1 campus», y sin ninguno no sale el contador', () => {
    sesion.proyectos = [{ id: 1, nombre: 'Campus Norte' }];
    const { unmount } = pintar();
    expect(screen.getByRole('button', { name: /^1 campus/ })).toBeInTheDocument();
    unmount();
    sesion.proyectos = [];
    pintar();
    expect(screen.queryByRole('button', { name: /campus/ })).toBeNull();
  });

  it('«Cambiar mi correo» lleva su título', () => {
    pintar();
    expect(screen.getByRole('heading', { name: 'Cambiar mi correo' })).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Cambiar mi correo' })).toBeInTheDocument();
  });

  it('el correo dice debajo cómo se cambia, sin tener que pasar el ratón', () => {
    pintar();
    expect(screen.getByText('Es con lo que entras. Puedes cambiarlo abajo.')).toBeInTheDocument();
  });

  it('sin el permiso, el correo dice a quién pedírselo y no hay formulario', () => {
    sesion.permisos = {};
    pintar();
    expect(screen.getByText('Es con lo que entras. Para cambiarlo, pídeselo a administración.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Cambiar mi correo' })).toBeNull();
  });

  it('el tema se cambia desde «Perfil»', () => {
    pintar();
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar a tema oscuro' }));
    expect(sesion.tema.toggleTheme).toHaveBeenCalledTimes(1);
  });

  it('sin foto no se ofrece quitarla; con foto, sí, y pide confirmación', async () => {
    const { unmount } = pintar();
    expect(screen.getByRole('button', { name: 'Subir foto de perfil' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Eliminar foto de perfil' })).toBeNull();
    unmount();

    sesion.user = { ...sesion.user, avatar_url: 'avatars/9.png' };
    pintar();
    expect(screen.getByRole('button', { name: 'Cambiar foto de perfil' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar foto de perfil' }));
    expect(await screen.findByText('¿Eliminar foto de perfil?')).toBeInTheDocument();
    expect(api.delete).not.toHaveBeenCalled();
  });
});

describe('«Mi cuenta» · la contraseña (#1420)', () => {
  const abrir = () => { pintar(); fireEvent.click(screen.getByRole('tab', { name: 'Contraseña' })); };
  const escribir = (etiqueta, valor) => fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } });

  it('el error sale debajo de su campo y no se llama al servidor', async () => {
    abrir();
    escribir(/^Contraseña actual/, 'Vieja1234');
    escribir(/^Nueva contraseña/, 'corta');
    escribir(/^Confirmar la nueva/, 'corta');
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }));
    expect(await screen.findByText('Mínimo 8 caracteres')).toHaveAttribute('role', 'alert');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('si no coinciden, lo dice en «Confirmar la nueva»', async () => {
    abrir();
    escribir(/^Contraseña actual/, 'Vieja1234');
    escribir(/^Nueva contraseña/, 'Nueva1234');
    escribir(/^Confirmar la nueva/, 'Nueva12345');
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }));
    expect(await screen.findByText('Las contraseñas no coinciden')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('la nueva se puede ver mientras se escribe, y la confirmación con ella', () => {
    abrir();
    expect(screen.getByLabelText(/^Nueva contraseña/)).toHaveAttribute('type', 'password');
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar contraseña' }));
    expect(screen.getByLabelText(/^Nueva contraseña/)).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText(/^Confirmar la nueva/)).toHaveAttribute('type', 'text');
    expect(screen.getByLabelText(/^Contraseña actual/)).toHaveAttribute('type', 'password');
  });

  it('con todo bien, manda las tres al servidor y avisa', async () => {
    api.post.mockResolvedValue({ success: true });
    abrir();
    escribir(/^Contraseña actual/, 'Vieja1234');
    escribir(/^Nueva contraseña/, 'Nueva1234');
    escribir(/^Confirmar la nueva/, 'Nueva1234');
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }));
    await vi.waitFor(() => expect(api.post).toHaveBeenCalledWith('/auth/change-password', {
      currentPassword: 'Vieja1234', newPassword: 'Nueva1234', confirmPassword: 'Nueva1234',
    }));
    await vi.waitFor(() => expect(avisos.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Contraseña actualizada' })));
  });
});
