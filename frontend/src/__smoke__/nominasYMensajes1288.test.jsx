// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, act, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';

/*
  #1288 · Nóminas avisa cuando algo falla y pregunta antes de borrar horas, y en
  Mensajes un producto adjunto llega al texto.
*/

const { api, toast } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn(), put: vi.fn(), patch: vi.fn() }, toast: vi.fn(),
}));
const PROYECTO = { id: 7, nombre: 'Campus de prueba' };
const CONTEXTO = { projects: [PROYECTO], activeProject: PROYECTO, activeIssuerId: null };

vi.mock('@/shared/api/client', () => ({ default: api }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: (...a) => toast(...a), useToast: () => ({ toasts: [] }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => CONTEXTO }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (p) => permisos.has(p) }) }));
vi.mock('@/shared/components/ui/VerRecorrido', () => ({ default: () => null }));

const { default: PayrollPage } = await import('@/modules/payroll/pages/PayrollPage');
const { default: useMessages } = await import('@/modules/messages/hooks/useMessages');
const { default: ChatInput } = await import('@/modules/messages/components/ChatInput');

const plan = (user_id, user_nombre, extra) => ({ id: user_id, user_id, user_nombre, modo_fijo: 100, modo_horas: 10, modo_comisiones: false, active: true, ...extra });
const periodo = (id, estado) => ({ id, user_nombre: `Persona ${id}`, fijo: 1, monto_horas: 0, monto_comisiones: 0, ajustes: 0, total: 1, estado });
const fallo = (error, code) => Object.assign(new Error(error), { data: { error, code } });
let planes; let periodos; let permisos;

beforeEach(() => {
  planes = [plan(1, 'Uno'), plan(2, 'Dos')];
  permisos = new Set(['users.view', 'payroll.create', 'payroll.edit', 'payroll.delete']);
  periodos = [periodo(11, 'abierto'), periodo(12, 'cerrado')];
  for (const f of [...Object.values(api), toast]) f.mockReset();
  for (const m of ['post', 'delete', 'put', 'patch']) api[m].mockResolvedValue({ success: true });
  api.get.mockImplementation(async (url) => {
    if (url.startsWith('/payroll/plans')) return { success: true, data: planes };
    if (url.startsWith('/payroll/periods')) return { success: true, data: periodos };
    if (url.startsWith('/payroll/hours')) return { success: true, data: [{ id: 5, user_nombre: 'Uno', fecha: '2026-10-02', horas: 3 }] };
    if (url.startsWith('/products')) return { success: true, data: [{ id: 9, nombre: 'Curso de prueba', sku: null }] };
    return { success: true, data: [] };
  });
});
afterEach(cleanup);

const enPestana = async (nombre) => {
  render(<PayrollPage />);
  fireEvent.click(screen.getByRole('button', { name: nombre }));
};
const pulsar = async (nombre) => fireEvent.click((await screen.findAllByRole('button', { name: nombre }))[0]);
const cargas = (ruta) => api.get.mock.calls.filter(([u]) => u.startsWith(ruta)).length;

describe('Nóminas › planes de quien no puede ver Usuarios (#1288)', () => {
  it('ve los planes y no se pide Usuarios', async () => {
    permisos = new Set(['payroll.view']);
    const bien = api.get.getMockImplementation();
    api.get.mockImplementation(async (url) => { if (url.startsWith('/users')) throw fallo('Para esto hace falta «Ver usuarios»'); return bien(url); });
    render(<PayrollPage />);
    expect((await screen.findAllByText('Uno')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Sin planes')).toBeNull();
    expect(cargas('/users')).toBe(0);
  });

  it.each(['users.view', 'equipos.su_equipo'])('con «%s» sí se pide', async (permiso) => {
    permisos = new Set(['payroll.view', permiso]);
    render(<PayrollPage />);
    await waitFor(() => expect(cargas('/users')).toBe(1));
  });
});

describe('Nóminas › generar periodos (#1288)', () => {
  const generar = async () => {
    await enPestana('Periodos');
    await screen.findAllByText('Persona 11');
    await pulsar(/Generar o recalcular periodos/);
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledTimes(1);
    return toast.mock.calls[0][0];
  };

  it('si van todos, «Periodos generados»', async () => {
    const aviso = await generar();
    expect(aviso.title).toBe('Periodos generados');
    expect(aviso.variant).toBeUndefined();
  });

  it('si falla alguno, dice cuál', async () => {
    api.post.mockImplementation(async (_u, b) => { if (b.user_id === 2) throw fallo('Se cayó'); return { success: true }; });
    const aviso = await generar();
    expect(aviso).toMatchObject({ title: 'Faltan periodos por generar', variant: 'destructive' });
    expect(aviso.description).toContain('Dos');
    expect(aviso.description).not.toContain('Uno');
  });

  it('los ya cerrados no son un fallo, y los planes inactivos no se piden', async () => {
    planes = [plan(1, 'Uno'), plan(2, 'Dos'), plan(3, 'Tres', { active: false })];
    api.post.mockImplementation(async (_u, b) => { if (b.user_id === 2) throw fallo('Periodo ya cerrado', 'PERIODO_CERRADO'); return { success: true }; });
    const aviso = await generar();
    expect(aviso).toMatchObject({ title: 'Periodos generados', description: '1 ya estaba cerrado y no se ha tocado.' });
    expect(api.post).toHaveBeenCalledTimes(2);
  });
});

describe('Nóminas › generar antes de que llegue la lista de planes (#1288)', () => {
  const conPlanes = (respuesta) => {
    const bien = api.get.getMockImplementation();
    api.get.mockImplementation((url) => (url.startsWith('/payroll/plans') ? respuesta() : bien(url)));
  };

  it('espera a la lista: no genera a nadie ni dice que no había periodos', async () => {
    let llega;
    await enPestana('Periodos');
    await screen.findAllByText('Persona 11');
    conPlanes(() => new Promise((ok) => { llega = () => ok({ success: true, data: planes }); }));
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2031' } });
    const boton = () => screen.getByRole('button', { name: /Generar o recalcular periodos/ });
    expect(boton()).toBeDisabled();
    fireEvent.click(boton());
    expect(toast).not.toHaveBeenCalled();
    expect(api.post).not.toHaveBeenCalled();
    await act(async () => { llega(); });
    await waitFor(() => expect(boton()).toBeEnabled());
    fireEvent.click(boton());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Periodos generados' })));
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it('si la lista no carga, lo dice en vez de dar el mes por hecho', async () => {
    render(<PayrollPage />);
    conPlanes(async () => { throw fallo('Error interno'); });
    fireEvent.click(screen.getByRole('button', { name: 'Periodos' }));
    const boton = screen.getByRole('button', { name: /Generar o recalcular periodos/ });
    await waitFor(() => expect(boton).toBeEnabled());
    await act(async () => { fireEvent.click(boton); });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No se han generado los periodos', variant: 'destructive' }));
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe('Nóminas › cerrar, pagar y borrar horas (#1288)', () => {
  it.each([
    ['Cerrar', '/payroll/periods/11/close', 'No se ha cerrado el periodo'],
    ['Pagar', '/payroll/periods/12/pay', 'No se ha pagado la nómina'],
  ])('%s avisa con el motivo si falla, y recarga', async (boton, ruta, title) => {
    api.post.mockRejectedValue(fallo('El motivo'));
    await enPestana('Periodos');
    await pulsar(boton);
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title, description: 'El motivo', variant: 'destructive' }));
    expect(api.post.mock.calls[0][0]).toBe(ruta);
    await waitFor(() => expect(cargas('/payroll/periods')).toBe(2));
  });

  it('borrar horas pregunta: cancelar no borra, confirmar sí', async () => {
    await enPestana('Horas');
    await pulsar('Eliminar');
    let dialogo = await screen.findByRole('dialog');
    expect(dialogo).toHaveTextContent('3.00 h de Uno del 2026-10-02');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    expect(api.delete).not.toHaveBeenCalled();
    await pulsar('Eliminar');
    dialogo = await screen.findByRole('dialog');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/payroll/hours/5'));
    expect(toast).not.toHaveBeenCalled();
  });

  it('y si el borrado falla, lo dice', async () => {
    api.delete.mockRejectedValue(new TypeError('Failed to fetch'));
    await enPestana('Horas');
    await pulsar('Eliminar');
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Eliminar' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'No se han borrado las horas', description: 'Inténtalo otra vez.', variant: 'destructive' }));
  });
});

describe('Nóminas › un doble clic es una sola petición (#1288)', () => {
  it.each([
    ['Cerrar', '/payroll/periods/11/close'],
    ['Pagar', '/payroll/periods/12/pay'],
    [/Generar o recalcular periodos/, '/payroll/periods/generate'],
  ])('%s', async (nombre, ruta) => {
    planes = [plan(1, 'Uno')];
    // Como el servidor: la segunda llega cuando ya está hecho.
    let soltar;
    api.post.mockImplementationOnce(() => new Promise((ok) => { soltar = () => ok({ success: true }); }));
    api.post.mockRejectedValue(fallo('Ya está hecho', 'PERIODO_YA_PAGADO'));
    await enPestana('Periodos');
    const boton = (await screen.findAllByRole('button', { name: nombre }))[0];
    fireEvent.click(boton);
    fireEvent.click(boton);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(boton).toBeDisabled();
    soltar();
    await waitFor(() => expect(cargas('/payroll/periods')).toBe(2));
    expect(api.post.mock.calls.map(([u]) => u)).toEqual([ruta]);
    expect(toast.mock.calls.filter(([a]) => a.variant === 'destructive')).toEqual([]);
    // Y al terminar se puede seguir.
    await waitFor(() => expect(screen.getAllByRole('button', { name: nombre })[0]).toBeEnabled());
  });
});

describe('Nóminas › al cambiar de ámbito (#1288)', () => {
  const TODOS = { id: -1, nombre: 'Todos los proyectos' };
  afterEach(() => { Object.assign(CONTEXTO, { activeProject: PROYECTO, activeIssuerId: null }); });

  // «Todos» y una empresa llevan el mismo proyecto (-1): solo cambia la empresa.
  it.each([['Planes', '/payroll/plans'], ['Periodos', '/payroll/periods'], ['Horas', '/payroll/hours']])(
    '%s: de «Todos» a una empresa vuelve a pedir la lista', async (nombre, ruta) => {
      Object.assign(CONTEXTO, { activeProject: TODOS, activeIssuerId: null });
      const { rerender } = render(<PayrollPage />);
      fireEvent.click(screen.getByRole('button', { name: nombre }));
      await waitFor(() => expect(cargas(ruta)).toBeGreaterThan(0));
      expect(cargas(`${ruta}?issuerId=3`)).toBe(0);
      CONTEXTO.activeIssuerId = 3;
      rerender(<PayrollPage />);
      await waitFor(() => expect(cargas(`${ruta}?issuerId=3`)).toBe(1));
    });

  it('si la lista de antes llega tarde, no pisa la nueva', async () => {
    let tarde;
    const usuarios = { success: true, data: [] };
    api.get.mockImplementation((url) => {
      if (url.includes('issuerId=3')) return Promise.resolve({ success: true, data: [plan(1, 'De la empresa')] });
      if (url.startsWith('/payroll/plans')) return new Promise((ok) => { tarde = () => ok({ success: true, data: [plan(2, 'De otra')] }); });
      return Promise.resolve(usuarios);
    });
    Object.assign(CONTEXTO, { activeProject: TODOS, activeIssuerId: null });
    const { rerender } = render(<PayrollPage />);
    CONTEXTO.activeIssuerId = 3;
    rerender(<PayrollPage />);
    await screen.findAllByText('De la empresa');
    await act(async () => { tarde(); });
    expect(screen.queryByText('De otra')).toBeNull();
    expect(screen.getAllByText('De la empresa').length).toBeGreaterThan(0);
  });
});

describe('Mensajes › adjuntar un producto (#1288)', () => {
  const escribir = (texto) => fireEvent.change(screen.getByPlaceholderText('Escribe un mensaje'), { target: { value: texto } });

  it('va escrito al final del mensaje, con su campus', async () => {
    const onSend = vi.fn().mockResolvedValue(undefined);
    render(<ChatInput onSend={onSend} />);
    fireEvent.click(screen.getAllByRole('button')[0]);
    fireEvent.click(await screen.findByText('Producto'));
    fireEvent.click(await screen.findByText('Curso de prueba'));
    escribir('Mira este');
    fireEvent.click(screen.getByTitle('Enviar (Enter)'));
    await waitFor(() => expect(onSend).toHaveBeenCalledWith('Mira este\n\nProducto: Curso de prueba (Campus de prueba)', undefined));
    // Enviado: el siguiente ya no lo lleva.
    await waitFor(() => expect(screen.queryByText(/Curso de prueba/)).toBeNull());
  });

  it('sin adjunto, el texto tal cual', async () => {
    const onSend = vi.fn().mockResolvedValue(undefined);
    render(<ChatInput onSend={onSend} />);
    escribir('Hola');
    fireEvent.click(screen.getByTitle('Enviar (Enter)'));
    await waitFor(() => expect(onSend).toHaveBeenCalledWith('Hola', undefined));
  });
});

describe('Mensajes › demasiado largo o sin enviar (#1288)', () => {
  const caja = () => screen.getByPlaceholderText('Escribe un mensaje');
  const escribir = (texto) => fireEvent.change(caja(), { target: { value: texto } });
  const enviar = () => fireEvent.click(screen.getByTitle('Enviar (Enter)'));
  const adjuntar = async () => {
    fireEvent.click(screen.getAllByRole('button')[0]);
    fireEvent.click(await screen.findByText('Producto'));
    fireEvent.click(await screen.findByText('Curso de prueba'));
  };
  const COLA = '\n\nProducto: Curso de prueba (Campus de prueba)'.length;

  it('avisa de cuánto sobra contando el producto, y no lo envía', async () => {
    const onSend = vi.fn().mockResolvedValue(undefined);
    render(<ChatInput onSend={onSend} />);
    escribir('a'.repeat(5000));
    expect(screen.queryByRole('alert')).toBeNull();
    await adjuntar();
    expect(screen.getByRole('alert')).toHaveTextContent(`Sobran ${COLA} caracteres`);
    enviar();
    fireEvent.keyDown(caja(), { key: 'Enter' });
    expect(onSend).not.toHaveBeenCalled();
    // Recortado, cabe justo y sale.
    escribir('a'.repeat(5000 - COLA));
    expect(screen.queryByRole('alert')).toBeNull();
    enviar();
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend.mock.calls[0][0]).toHaveLength(5000);
  });

  it('si el envío falla lo dice, y deja el texto y el producto', async () => {
    const onSend = vi.fn().mockRejectedValue(fallo('No participas en esta conversación'));
    render(<ChatInput onSend={onSend} />);
    await adjuntar();
    escribir('Mira este');
    enviar();
    await waitFor(() => expect(toast).toHaveBeenCalledWith({
      title: 'No se ha enviado el mensaje', description: 'No participas en esta conversación', variant: 'destructive',
    }));
    expect(caja()).toHaveValue('Mira este');
    expect(screen.getByText('Curso de prueba (Campus de prueba)')).toBeInTheDocument();
    await waitFor(() => expect(caja()).toBeEnabled());
  });

  it('un «no» del servidor sin excepción también es un fallo', async () => {
    api.post.mockResolvedValue({ success: false, error: 'Falta el campus' });
    const { result } = renderHook(() => useMessages(4));
    await act(async () => {
      await expect(result.current.send('Hola')).rejects.toMatchObject({ data: { error: 'Falta el campus' } });
    });
  });
});
