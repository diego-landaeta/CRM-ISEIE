// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const envio = vi.hoisted(() => ({ ver: vi.fn(), fecha: vi.fn(), persona: vi.fn(), ahora: vi.fn() }));
const nota = vi.hoisted(() => ({ traerProgramada: vi.fn(), programarNota: vi.fn(), enviarNotaAhora: vi.fn() }));
vi.mock('@/modules/facturas-colaborador/api/envioMes.api', () => ({ envioMesApi: envio }));
vi.mock('@/modules/novedades/programar.api', () => nota);
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { default: EnvioDelMes } = await import('@/modules/facturas-colaborador/components/EnvioDelMes');
const { default: EnviarNota } = await import('@/modules/novedades/components/EnviarNota');

/** Los envíos se programan desde el CRM (CRM-ISEIE#1322). */
const persona = (id, nombre, estado) => ({ colaborador_id: id, nombre, email: `${id}@ejemplo.test`, tipo: 'colaborador', estado, enviado_at: null, preparada: false });
const DATOS = {
  periodo: '2031-03', ahora: '2031-03-20T10:00', hasta: '2031-04-04T23:00', de_serie: '2031-03-31T10:00', correos: true,
  empresas: [
    { issuer_id: 7, razon_social: 'Empresa Uno', campo: '2031-03-31T10:00', cambiada: false, cambiado_por: null,
      personas: [persona(1, 'Ana', 'pendiente'), persona(2, 'Beto', 'pendiente'), persona(3, 'Caro', 'fuera')] },
    { issuer_id: 9, razon_social: 'Empresa Dos', campo: '2031-03-30T09:00', cambiada: true, cambiado_por: 'Quien sea', personas: [persona(4, 'Dani', 'enviado')] },
  ],
};
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  envio.ver.mockResolvedValue({ data: DATOS });
  envio.fecha.mockResolvedValue({ data: DATOS });
  envio.persona.mockResolvedValue({ data: DATOS });
  envio.ahora.mockResolvedValue({ data: { mandados: 1, preparados: 1, estado: DATOS } });
});

describe('Envío de enlaces', () => {
  it('enseña cuándo salen y a quién; con una empresa en la cabecera, solo la suya', async () => {
    render(<EnvioDelMes empresa={7} />);
    const uno = await screen.findByRole('region', { name: 'Empresa Uno' });
    expect(uno).toHaveTextContent('lunes, 31 de marzo, 10:00');
    expect(uno).toHaveTextContent('2 por enviar, 0 enviados, 1 fuera este mes');
    expect(screen.queryByText('Empresa Dos')).toBeNull();
  });

  it('cambia la fecha y deja a alguien fuera', async () => {
    render(<EnvioDelMes empresa={7} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar fecha' }));
    fireEvent.change(screen.getByLabelText('Día y hora (Madrid)'), { target: { value: '2031-03-30T09:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar fecha' }));
    await waitFor(() => expect(envio.fecha).toHaveBeenCalledWith(7, '2031-03-30T09:00'));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar fecha' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'No enviar este mes a Beto' }));
    await waitFor(() => expect(envio.persona).toHaveBeenCalledWith(7, 2, true));
  });

  it('«Enviar ahora» enseña a quién antes de mandar nada', async () => {
    render(<EnvioDelMes empresa={7} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar ahora' }));
    const d = screen.getByRole('dialog');
    expect(d).toHaveTextContent('Ana');
    expect(d).toHaveTextContent('Beto');
    expect(d).not.toHaveTextContent('Caro');
    expect(envio.ahora).not.toHaveBeenCalled();
    fireEvent.click(within(d).getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(envio.ahora).toHaveBeenCalledWith(7, null));
  });
});

describe('La nota de la versión', () => {
  it('se programa a una hora para administradores y gestoras', async () => {
    nota.traerProgramada.mockResolvedValue({ programada: null, personas: [{ id: 1, nombre: 'Ana' }] });
    nota.programarNota.mockResolvedValue({});
    render(<EnviarNota version="3.1.37" alMandar={() => {}} />);
    await screen.findByText(/Le llega a 1 persona\./);
    fireEvent.change(screen.getByLabelText('Día y hora (Madrid)'), { target: { value: '2031-03-30T09:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Programar' }));
    await waitFor(() => expect(nota.programarNota).toHaveBeenCalledWith('3.1.37', '2031-03-30T09:00', 'gestion'));
  });

  it('puesta ya: dice cuándo y se puede cancelar', async () => {
    nota.traerProgramada.mockResolvedValue({ programada: { version: '3.1.37', campo: '2031-03-30T09:00', a_quien: 'equipo', enviado_at: null, error: null }, personas: [] });
    render(<EnviarNota version="3.1.37" alMandar={() => {}} />);
    expect(await screen.findByText('domingo, 30 de marzo, 09:00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar el envío' }));
    await waitFor(() => expect(nota.programarNota).toHaveBeenCalledWith('3.1.37', null, 'gestion'));
  });
});
