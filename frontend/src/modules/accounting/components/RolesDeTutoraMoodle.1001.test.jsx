// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';

/**
 * CRM-ISEIE#1001 / CRM-ISEIE#1001 · Integraciones › Moodle: qué roles del curso cuentan como
 * tutora en el campus, elegidos desde la pantalla.
 *   · «Profesor» y «Profesor sin permiso de edición», fijos (sin casilla que quitar);
 *   · marcar «Gestor» y guardar manda el PUT con los roles;
 *   · «Volver al valor de serie» (solo si lo de hoy sale de la pantalla) manda roles null;
 *   · sin «Configurar integraciones», nada se puede cambiar.
 *
 *   npx vitest run src/test/rolesDeTutora1393.test.jsx      (360)
 */
const get = vi.hoisted(() => vi.fn());
const put = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const permisos = vi.hoisted(() => ({ editar: true }));
vi.mock('@/shared/api/client', () => ({ default: { get, put }, API_BASE_URL: '/api', getAccessToken: () => null, setAccessToken: () => {} }));
vi.mock('@/shared/hooks/useToast', () => ({ toast }));
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ({ can: (p) => (p === 'integrations.edit' ? permisos.editar : p === 'integrations.view') }),
}));

const { default: RolesDeTutoraMoodle } = await import('@/modules/accounting/components/RolesDeTutoraMoodle');

const SIEMPRE = [
  { rol: 'editingteacher', nombre: 'Profesor' },
  { rol: 'teacher', nombre: 'Profesor sin permiso de edición' },
];
const DISPONIBLES = [
  { rol: 'manager', nombre: 'Gestor' },
  { rol: 'coursecreator', nombre: 'Creador de cursos' },
];
const estado = (o = {}) => ({ siempre: SIEMPRE, anadidos: [], origen: 'serie', servidor: [], guardados: null, disponibles: DISPONIBLES, ...o });

beforeEach(() => { get.mockReset(); put.mockReset(); toast.mockReset(); permisos.editar = true; });
afterEach(cleanup);

describe('Integraciones › Moodle: roles que cuentan como tutora', () => {
  it('los dos de siempre salen fijos, sin casilla; los disponibles, con nombre y nombre corto', async () => {
    get.mockResolvedValue({ success: true, data: estado() });
    render(<RolesDeTutoraMoodle projectId={7} />);

    const siempre = await screen.findByTestId('moodle-roles-siempre');
    expect(get).toHaveBeenCalledWith('/integrations/moodle/roles-tutora?projectId=7');
    expect(within(siempre).getByText('Profesor')).toBeInTheDocument();
    expect(within(siempre).getByText('Profesor sin permiso de edición')).toBeInTheDocument();
    expect(within(siempre).queryAllByRole('checkbox')).toHaveLength(0);
    // Las casillas son solo las de los añadidos.
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(screen.getByRole('checkbox', { name: /Gestor\s*manager/ })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Creador de cursos\s*coursecreator/ })).not.toBeChecked();
    expect(screen.getByTestId('moodle-roles-origen')).toHaveTextContent(/de serie/);
    // De serie, no hay nada que devolver al valor de serie.
    expect(screen.queryByRole('button', { name: /Volver al valor de serie/ })).not.toBeInTheDocument();
  });

  it('marcar «Gestor» y guardar manda el PUT con los roles y avisa', async () => {
    get.mockResolvedValue({ success: true, data: estado() });
    put.mockResolvedValue({ success: true, data: estado({ anadidos: ['manager'], origen: 'pantalla', guardados: ['manager'] }) });
    render(<RolesDeTutoraMoodle projectId={7} />);

    fireEvent.click(await screen.findByRole('checkbox', { name: /Gestor/ }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar roles/ }));

    await waitFor(() => expect(put).toHaveBeenCalledWith('/integrations/moodle/roles-tutora', { projectId: 7, roles: ['manager'] }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Roles de tutora guardados' })));
    expect(screen.getByRole('checkbox', { name: /Gestor/ })).toBeChecked();
    expect(screen.getByTestId('moodle-roles-origen')).toHaveTextContent(/elegido en esta pantalla/);
  });

  it('un rol escrito a mano sale marcado y se guarda; los de alumno se rechazan', async () => {
    get.mockResolvedValue({ success: true, data: estado() });
    put.mockResolvedValue({ success: true, data: estado({ anadidos: ['tutora_redactora'], origen: 'pantalla', guardados: ['tutora_redactora'] }) });
    render(<RolesDeTutoraMoodle projectId={7} />);

    const campo = await screen.findByLabelText(/Otro rol/);
    fireEvent.change(campo, { target: { value: 'student' } });
    fireEvent.click(screen.getByRole('button', { name: /Añadir/ }));
    expect(screen.getByRole('alert')).toHaveTextContent(/no puede contar como tutora/);

    fireEvent.change(campo, { target: { value: ' tutora_redactora ' } });
    fireEvent.click(screen.getByRole('button', { name: /Añadir/ }));
    expect(screen.getByRole('checkbox', { name: /tutora_redactora/ })).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /Guardar roles/ }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/integrations/moodle/roles-tutora', { projectId: 7, roles: ['tutora_redactora'] }));
  });

  it('sin cambios no se puede guardar; con un cambio, lo avisa hasta guardarlo o deshacerlo (QA)', async () => {
    get.mockResolvedValue({ success: true, data: estado() });
    render(<RolesDeTutoraMoodle projectId={7} />);

    const guardar = await screen.findByRole('button', { name: /Guardar roles/ });
    expect(guardar).toBeDisabled();
    expect(screen.queryByTestId('moodle-roles-sin-guardar')).not.toBeInTheDocument();

    const gestor = screen.getByRole('checkbox', { name: /Gestor/ });
    fireEvent.click(gestor);
    expect(guardar).toBeEnabled();
    expect(screen.getByTestId('moodle-roles-sin-guardar')).toHaveTextContent(/cambios sin guardar/);

    fireEvent.click(gestor);
    expect(guardar).toBeDisabled();
    expect(screen.queryByTestId('moodle-roles-sin-guardar')).not.toBeInTheDocument();
  });

  it('si falla el guardado, avisa con el error del servidor', async () => {
    get.mockResolvedValue({ success: true, data: estado() });
    put.mockRejectedValue({ data: { error: 'Este campus no tiene su Moodle conectado.' } });
    render(<RolesDeTutoraMoodle projectId={7} />);

    fireEvent.click(await screen.findByRole('checkbox', { name: /Gestor/ }));
    fireEvent.click(screen.getByRole('button', { name: /Guardar roles/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      title: 'No se han podido guardar los roles', description: 'Este campus no tiene su Moodle conectado.', variant: 'destructive',
    })));
  });

  it('«Del servidor» si sale del .env, sin botón de volver; con lo elegido aquí, «Volver al valor de serie» manda null', async () => {
    get.mockResolvedValueOnce({ success: true, data: estado({ anadidos: ['manager'], origen: 'servidor', servidor: ['manager'] }) });
    const { unmount } = render(<RolesDeTutoraMoodle projectId={7} />);
    expect(await screen.findByTestId('moodle-roles-origen')).toHaveTextContent(/del servidor, el valor de serie: Gestor \(manager\)\./);
    expect(screen.getByRole('checkbox', { name: /Gestor/ })).toBeChecked();
    expect(screen.queryByRole('button', { name: /Volver al valor de serie/ })).not.toBeInTheDocument();
    unmount();

    get.mockResolvedValueOnce({ success: true, data: estado({ anadidos: ['coursecreator'], origen: 'pantalla', servidor: ['manager'], guardados: ['coursecreator'] }) });
    put.mockResolvedValue({ success: true, data: estado({ anadidos: ['manager'], origen: 'servidor', servidor: ['manager'] }) });
    render(<RolesDeTutoraMoodle projectId={7} />);
    fireEvent.click(await screen.findByRole('button', { name: /Volver al valor de serie/ }));

    await waitFor(() => expect(put).toHaveBeenCalledWith('/integrations/moodle/roles-tutora', { projectId: 7, roles: null }));
    await waitFor(() => expect(screen.getByTestId('moodle-roles-origen')).toHaveTextContent(/del servidor/));
    expect(screen.getByRole('checkbox', { name: /Gestor/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Creador de cursos/ })).not.toBeChecked();
  });

  it('sin «Configurar integraciones» se ve pero no se puede cambiar', async () => {
    permisos.editar = false;
    get.mockResolvedValue({ success: true, data: estado({ anadidos: ['manager'], origen: 'pantalla', guardados: ['manager'] }) });
    render(<RolesDeTutoraMoodle projectId={7} />);

    const gestor = await screen.findByRole('checkbox', { name: /Gestor/ });
    expect(gestor).toBeChecked();
    for (const c of screen.getAllByRole('checkbox')) expect(c).toBeDisabled();
    expect(screen.getByLabelText(/Otro rol/)).toBeDisabled();
    expect(screen.getByRole('button', { name: /Guardar roles/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Volver al valor de serie/ })).toBeDisabled();
    expect(screen.getByText(/Solo lo cambia quien tiene «Configurar integraciones»/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Guardar roles/ }));
    expect(put).not.toHaveBeenCalled();
  });

  it('sin conexión con el servidor no enseña «Failed to fetch», sino qué pasa (QA)', async () => {
    get.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<RolesDeTutoraMoodle projectId={7} />);
    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent(/No hay conexión con el servidor/);
    expect(alerta).not.toHaveTextContent(/Failed to fetch/);
  });

  it('si no se pueden leer, lo dice y deja reintentar', async () => {
    get.mockRejectedValueOnce({ data: { error: 'Error de red' } });
    get.mockResolvedValueOnce({ success: true, data: estado() });
    render(<RolesDeTutoraMoodle projectId={7} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/No se han podido leer los roles/);
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByTestId('moodle-roles-siempre')).toBeInTheDocument();
  });
});
