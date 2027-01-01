// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';

/**
 * CRM-ISEIE#840 (gemela de CRM#1207) · Integraciones › Moodle › «Ajustes del campus».
 *   · cada ajuste con su valor y de dónde sale (aquí, el servidor o el de siempre);
 *   · encender la matrícula y cambiar el plazo de consultas manda SOLO lo cambiado;
 *   · un valor fuera de rango se dice en rojo y no deja guardar;
 *   · «Volver al de serie» manda null;
 *   · el estado de la última matrícula automática;
 *   · sin el permiso, todo en gris.
 */
const get = vi.hoisted(() => vi.fn());
const put = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const permisos = vi.hoisted(() => ({ editar: true }));
vi.mock('@/shared/api/client', () => ({ default: { get, put }, API_BASE_URL: '/api', getAccessToken: () => null, setAccessToken: () => {} }));
vi.mock('@/shared/hooks/useToast', () => ({ toast }));
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ({ can: (p) => (p === 'integrations.moodle_ajustes' ? permisos.editar : p === 'integrations.view') }),
}));

const { default: AjustesDelCampusMoodle } = await import('@/modules/accounting/components/AjustesDelCampusMoodle');

const ajuste = (o) => ({
  frase: 'Una frase.', min: null, max: null, unidad: null, en_pantalla: null, servidor: null, cambiado_por: null, cambiado_at: null, ...o,
});
const estado = (o = {}) => ({
  campus: { id: 7, nombre: 'ISEIE' },
  grupos: [
    { clave: 'matricula', titulo: 'Matrícula automática' },
    { clave: 'consultas', titulo: 'Consultas de los alumnos' },
    { clave: 'cursos', titulo: 'Cursos pendientes y subidas' },
  ],
  ajustes: [
    ajuste({ clave: 'MATRICULA_MOODLE_ACTIVA', grupo: 'matricula', tipo: 'si_no', titulo: 'Matrícula automática', valor: false, origen: 'serie', de_serie: false }),
    ajuste({ clave: 'MATRICULA_MOODLE_HORA', grupo: 'matricula', tipo: 'entero', titulo: 'Hora de la matrícula', min: 0, max: 23, unidad: 'h', valor: 10, origen: 'servidor', servidor: 10, de_serie: 8 }),
    ajuste({ clave: 'CONSULTAS_PLAZO_HORAS', grupo: 'consultas', tipo: 'horas', titulo: 'Plazo para responder una consulta', min: 1, max: 720, unidad: 'h', valor: 24, origen: 'serie', de_serie: 24 }),
    ajuste({ clave: 'CONSULTAS_RECORDATORIO_HORAS', grupo: 'consultas', tipo: 'horas', titulo: 'Recordatorio a la tutora', min: 1, max: 720, unidad: 'h', valor: null, origen: 'serie', de_serie: null }),
    ajuste({
      clave: 'CURSOS_PENDIENTES_PLAZO_DIAS', grupo: 'cursos', tipo: 'plazos_tipo', titulo: 'Plazo para desarrollar un curso vendido', min: 1, max: 365, unidad: 'días',
      valor: { curso: 20, diplomado: 45, master: 60 }, origen: 'pantalla', en_pantalla: { curso: 20, diplomado: 45, master: 60 },
      de_serie: { curso: 30, diplomado: 45, master: 60 }, cambiado_por: 'Ana', cambiado_at: '2026-12-10T09:00:00Z',
    }),
  ],
  matricula: { ultima: { id: 1, estado: 'hecha', motivo: null, intentos: 1, cuando: '2026-12-12T08:00:00Z' }, programadas: 3, con_fallo: 0 },
  ...o,
});

beforeEach(() => { get.mockReset(); put.mockReset(); toast.mockReset(); permisos.editar = true; });
afterEach(cleanup);

describe('#840 · Ajustes del campus en Integraciones › Moodle', () => {
  it('pinta cada ajuste, de dónde sale y el estado de la matrícula', async () => {
    get.mockResolvedValue({ success: true, data: estado() });
    render(<AjustesDelCampusMoodle projectId={7} />);
    expect(await screen.findByRole('checkbox', { name: /Matrícula automática/ })).not.toBeChecked();
    expect(get).toHaveBeenCalledWith('/integrations/moodle/ajustes?projectId=7');
    expect(screen.getByLabelText('Hora de la matrícula')).toHaveValue(10);
    expect(screen.getByTestId('origen-MATRICULA_MOODLE_HORA')).toHaveTextContent(/Sale del servidor \(\.env\): 10:00/);
    expect(screen.getByTestId('origen-CONSULTAS_PLAZO_HORAS')).toHaveTextContent(/El de siempre: 24 h/);
    expect(screen.getByTestId('origen-CURSOS_PENDIENTES_PLAZO_DIAS')).toHaveTextContent(/Puesto aquí por Ana/);
    expect(screen.getByTestId('moodle-ajustes-matricula-estado')).toHaveTextContent(/hecha en Moodle/);
    expect(screen.getByTestId('moodle-ajustes-matricula-estado')).toHaveTextContent(/Esperan su momento: 3/);
    // Sin cambios, no hay nada que guardar.
    expect(screen.getByRole('button', { name: /Guardar ajustes/ })).toBeDisabled();
  });

  it('encender la matrícula y poner 48 h manda solo eso', async () => {
    get.mockResolvedValue({ success: true, data: estado() });
    put.mockResolvedValue({ success: true, data: estado(), cambios: 2 });
    render(<AjustesDelCampusMoodle projectId={7} />);
    fireEvent.click(await screen.findByRole('checkbox', { name: /Matrícula automática/ }));
    fireEvent.change(screen.getByLabelText('Plazo para responder una consulta'), { target: { value: '48' } });
    expect(screen.getByTestId('moodle-ajustes-sin-guardar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Guardar ajustes/ }));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put).toHaveBeenCalledWith('/integrations/moodle/ajustes', {
      projectId: 7, cambios: { MATRICULA_MOODLE_ACTIVA: true, CONSULTAS_PLAZO_HORAS: 48 },
    });
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Ajustes del campus guardados' })));
  });

  it('fuera de rango: lo dice y no deja guardar', async () => {
    get.mockResolvedValue({ success: true, data: estado() });
    render(<AjustesDelCampusMoodle projectId={7} />);
    fireEvent.change(await screen.findByLabelText('Hora de la matrícula'), { target: { value: '25' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('«Hora de la matrícula» va de 0 a 23 h.');
    expect(screen.getByLabelText('Hora de la matrícula')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: /Guardar ajustes/ })).toBeDisabled();
  });

  it('el recordatorio vacío es «calculado» y no cuenta como cambio', async () => {
    get.mockResolvedValue({ success: true, data: estado() });
    render(<AjustesDelCampusMoodle projectId={7} />);
    const campo = await screen.findByLabelText('Recordatorio a la tutora');
    expect(campo).toHaveValue(null);
    expect(campo).toHaveAttribute('placeholder', 'calculado');
    expect(screen.queryByTestId('moodle-ajustes-sin-guardar')).not.toBeInTheDocument();
  });

  it('«Volver al de serie» manda null para ese ajuste', async () => {
    get.mockResolvedValue({ success: true, data: estado() });
    put.mockResolvedValue({ success: true, data: estado() });
    render(<AjustesDelCampusMoodle projectId={7} />);
    fireEvent.click(await screen.findByRole('button', { name: /Volver al de serie/ }));
    await waitFor(() => expect(put).toHaveBeenCalledWith('/integrations/moodle/ajustes', {
      projectId: 7, cambios: { CURSOS_PENDIENTES_PLAZO_DIAS: null },
    }));
  });

  it('«Volver al de serie» no borra lo escrito sin guardar en otro campo', async () => {
    get.mockResolvedValue({ success: true, data: estado() });
    put.mockResolvedValue({ success: true, data: estado() });
    render(<AjustesDelCampusMoodle projectId={7} />);
    fireEvent.change(await screen.findByLabelText('Plazo para responder una consulta'), { target: { value: '48' } });
    fireEvent.click(screen.getByRole('button', { name: /Volver al de serie/ }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(screen.getByLabelText('Plazo para responder una consulta')).toHaveValue(48);
    expect(screen.getByTestId('moodle-ajustes-sin-guardar')).toBeInTheDocument();
  });

  it('al cambiar de campus, la respuesta tardía del anterior no pisa la del nuevo', async () => {
    const conHora = (valor) => ({
      success: true,
      data: estado({ ajustes: estado().ajustes.map((a) => (a.clave === 'MATRICULA_MOODLE_HORA' ? { ...a, valor } : a)) }),
    });
    let llegaElSiete;
    get.mockImplementation((url) => (url.endsWith('projectId=7')
      ? new Promise((r) => { llegaElSiete = () => r(conHora(5)); })
      : Promise.resolve(conHora(12))));
    const { rerender } = render(<AjustesDelCampusMoodle projectId={7} />);
    rerender(<AjustesDelCampusMoodle projectId={8} />);
    expect(await screen.findByLabelText('Hora de la matrícula')).toHaveValue(12);
    await act(async () => { llegaElSiete(); });
    expect(screen.getByLabelText('Hora de la matrícula')).toHaveValue(12);
  });

  it('sin el permiso, nada se puede cambiar', async () => {
    permisos.editar = false;
    get.mockResolvedValue({ success: true, data: estado() });
    render(<AjustesDelCampusMoodle projectId={7} />);
    expect(await screen.findByRole('checkbox', { name: /Matrícula automática/ })).toBeDisabled();
    expect(screen.getByLabelText('Hora de la matrícula')).toBeDisabled();
    expect(screen.getByRole('button', { name: /Volver al de serie/ })).toBeDisabled();
    expect(screen.getByText(/Solo lo cambia quien tiene/)).toBeInTheDocument();
  });

  it('si el servidor no contesta, lo dice en español y deja reintentar', async () => {
    get.mockRejectedValueOnce(new Error('Failed to fetch'));
    render(<AjustesDelCampusMoodle projectId={7} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/No hay conexión con el servidor/);
    get.mockResolvedValue({ success: true, data: estado() });
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByRole('checkbox', { name: /Matrícula automática/ })).toBeInTheDocument();
  });
});
