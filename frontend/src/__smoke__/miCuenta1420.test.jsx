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

  it('las pestañas se recorren con las flechas, y solo la elegida entra en el tabulador', () => {
    pintar();
    const perfil = screen.getByRole('tab', { name: 'Perfil' });
    const clave = screen.getByRole('tab', { name: 'Contraseña' });
    expect(perfil).toHaveAttribute('tabindex', '0');
    expect(clave).toHaveAttribute('tabindex', '-1');
    perfil.focus();
    fireEvent.keyDown(perfil, { key: 'ArrowRight' });
    expect(clave).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(clave);
    expect(screen.getByLabelText(/^Contraseña actual/)).toBeInTheDocument();
    // Da la vuelta: desde la última, a la primera.
    fireEvent.keyDown(clave, { key: 'ArrowRight' });
    expect(perfil).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(perfil, { key: 'End' });
    expect(clave).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(clave, { key: 'Home' });
    expect(perfil).toHaveAttribute('aria-selected', 'true');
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

  it('un correo mal escrito se dice debajo, en castellano, y no se llama al servidor', () => {
    pintar();
    const form = screen.getByRole('form', { name: 'Cambiar mi correo' });
    // Sin la validación del navegador, que sale en el idioma del navegador.
    expect(form).toHaveAttribute('novalidate');
    fireEvent.change(within(form).getByLabelText('Mi correo nuevo'), { target: { value: 'esto-no-es-un-correo' } });
    fireEvent.change(within(form).getByLabelText('Mi contraseña actual'), { target: { value: 'Secreta123' } });
    fireEvent.submit(form);
    expect(within(form).getByText('Escribe un correo válido, con su @.')).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
    // Al corregirlo, el aviso se va.
    fireEvent.change(within(form).getByLabelText('Mi correo nuevo'), { target: { value: 'ana@nuevo.test' } });
    expect(within(form).queryByText('Escribe un correo válido, con su @.')).toBeNull();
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

describe('«Mi cuenta» · el código del correo (#1420, QA ronda 6)', () => {
  const LARGO = 'maria.fernanda.de.los.angeles.gutierrez@departamento-academico.ejemplo.test';
  async function hastaElPaso2() {
    api.post.mockResolvedValueOnce({ success: true, data: { minutos: 15 } });
    pintar();
    const form = screen.getByRole('form', { name: 'Cambiar mi correo' });
    fireEvent.change(within(form).getByLabelText('Mi correo nuevo'), { target: { value: LARGO } });
    fireEvent.change(within(form).getByLabelText('Mi contraseña actual'), { target: { value: 'Secreta123' } });
    fireEvent.submit(form);
    return screen.findByRole('form', { name: 'Confirmar mi correo nuevo' });
  }

  it('un correo largo no va en la etiqueta: va en su renglón, y puede partirse', async () => {
    const paso2 = await hastaElPaso2();
    expect(within(paso2).getByLabelText('El código de 6 cifras')).toBeInTheDocument();
    expect(within(paso2).getByText(LARGO)).toHaveClass('break-all');
  });

  it('tras un código que no vale, el campo se vacía para escribir otro', async () => {
    const paso2 = await hastaElPaso2();
    api.patch.mockRejectedValueOnce({ data: { error: 'El código no es correcto. Te quedan 4 intentos.' } });
    const campo = within(paso2).getByLabelText('El código de 6 cifras');
    fireEvent.change(campo, { target: { value: '123456' } });
    fireEvent.submit(paso2);
    await vi.waitFor(() => expect(campo).toHaveValue(''));
    expect(avisos.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No se pudo cambiar', description: 'El código no es correcto. Te quedan 4 intentos.' }));
  });
});

describe('«Mi cuenta» · la foto que no vale (#1420, QA ronda 5)', () => {
  const elegir = (archivo) => {
    const campo = document.querySelector('input[type=file]');
    fireEvent.change(campo, { target: { files: [archivo] } });
  };

  it('un archivo que no es imagen se rechaza aquí, sin ir al servidor, y dice cuáles valen', () => {
    pintar();
    elegir(new File(['hola'], 'nota.txt', { type: 'text/plain' }));
    expect(api.upload).not.toHaveBeenCalled();
    expect(avisos.toast).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Ese archivo no es una foto', description: 'Sube un PNG, un JPG o un WebP.', variant: 'destructive',
    }));
  });

  it('una foto de más de 2 MB se rechaza diciendo cuánto pesa', () => {
    pintar();
    elegir(new File([new Uint8Array(3 * 1024 * 1024)], 'grande.png', { type: 'image/png' }));
    expect(api.upload).not.toHaveBeenCalled();
    expect(avisos.toast).toHaveBeenCalledWith(expect.objectContaining({
      title: 'La foto pesa demasiado', description: 'Pesa 3,0 MB y el máximo son 2 MB.', variant: 'destructive',
    }));
  });

  it('si el servidor la rechaza, el aviso dice qué ha fallado, no «Error»', async () => {
    // En ISEIE la foto sube con client.upload (en el 360, con post).
    api.upload.mockRejectedValueOnce({ data: { error: 'No hay sitio en el disco' } });
    pintar();
    elegir(new File(['x'], 'foto.png', { type: 'image/png' }));
    await vi.waitFor(() => expect(avisos.toast).toHaveBeenCalledWith(expect.objectContaining({
      title: 'No se pudo subir la foto', description: 'No hay sitio en el disco',
    })));
  });
});

describe('«Mi cuenta» · cuando falla el servidor (#1420)', () => {
  it('guardar el nombre con el servidor caído no enseña «Error interno»: dice que se vuelva a intentar', async () => {
    api.patch.mockRejectedValueOnce({ status: 500, data: { error: 'Error interno del servidor' } });
    pintar();
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Ana Gestora Ruiz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await vi.waitFor(() => expect(avisos.toast).toHaveBeenCalled());
    const aviso = avisos.toast.mock.calls[0][0];
    expect(aviso.title).toBe('No se pudo guardar');
    expect(aviso.description).not.toMatch(/Error interno/);
    expect(aviso.description).toBe('Ha fallado el servidor. Prueba otra vez en un momento.');
    expect(screen.getByLabelText(/^Nombre/)).toHaveValue('Ana Gestora Ruiz');
  });

  it('sin conexión tampoco enseña «Network Error»', async () => {
    api.patch.mockRejectedValueOnce(new Error('Network Error'));
    pintar();
    fireEvent.change(screen.getByLabelText(/^Nombre/), { target: { value: 'Ana Gestora Ruiz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await vi.waitFor(() => expect(avisos.toast).toHaveBeenCalled());
    expect(avisos.toast.mock.calls[0][0].description).toBe('Ha fallado el servidor. Prueba otra vez en un momento.');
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
