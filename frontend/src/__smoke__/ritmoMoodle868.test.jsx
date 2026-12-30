// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';

/**
 * CRM-ISEIE#868 (gemela de CRM#1244) · Integraciones › Moodle › «Ritmo de llamadas», sin `.env`.
 *   · de solo lectura: llamadas en la última hora, la cola y los «Database connection failed»;
 *   · cada valor con su frase y de dónde sale (pantalla, servidor o el de siempre);
 *   · cambiar un valor y guardar manda SOLO lo cambiado; fuera de rango no deja guardar;
 *   · «Volver al valor de serie» manda null;
 *   · sin «Cambiar el ritmo de llamadas a los campus», se ve pero no se cambia.
 *
 *   npx vitest run src/__smoke__/ritmoMoodle868.test.jsx
 */
const get = vi.hoisted(() => vi.fn());
const put = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const permisos = vi.hoisted(() => ({ editar: true }));
vi.mock('@/shared/api/client', () => ({ default: { get, put }, API_BASE_URL: '/api', getAccessToken: () => null, setAccessToken: () => {} }));
vi.mock('@/shared/hooks/useToast', () => ({ toast }));
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ({ can: (p) => (p === 'integrations.moodle_ritmo' ? permisos.editar : p === 'integrations.view') }),
}));

const { default: RitmoDeLlamadasMoodle } = await import('@/modules/accounting/components/RitmoDeLlamadasMoodle');

const ajuste = (o) => ({
  etiqueta: o.clave, ayuda: 'Una frase.', unidad: 'por segundo', min: 1, max: 20, cero: 'sin tope',
  servidor: null, cambiadoPor: null, cambiadoAt: null, ...o,
});
const ritmo = ({ porSegundo = {}, espera = {}, estado = {} } = {}) => ({
  grupos: [
    {
      clave: 'ritmo', titulo: 'Ritmo',
      ajustes: [
        ajuste({ clave: 'MOODLE_LLAMADAS_POR_SEGUNDO', etiqueta: 'Llamadas que empiezan cada segundo', ayuda: 'Más bajo, el hosting respira.', valor: 4, defecto: 4, origen: 'defecto', ...porSegundo }),
        ajuste({ clave: 'MOODLE_LLAMADAS_A_LA_VEZ', etiqueta: 'Llamadas en curso a la vez', unidad: 'a la vez', max: 10, valor: 2, defecto: 2, origen: 'defecto' }),
      ],
    },
    {
      clave: 'esperas', titulo: 'Esperas en la cola',
      ajustes: [ajuste({ clave: 'MOODLE_ESPERA_TURNO_MS', etiqueta: 'Lo más que espera una persona', unidad: 's', max: 300, valor: 30, defecto: 30, origen: 'defecto', ...espera })],
    },
  ],
  estado: {
    llamadasUltimaHora: 12345, dbconnectionfailedUltimaHora: 0, ocupadoUltimaHora: 0, ultimoDbconnectionfailed: null,
    enCola: { personas: 1, tareas: 5 }, enCurso: 2, desde: '2026-12-07T08:00:00.000Z', ...estado,
  },
});

beforeEach(() => { get.mockReset(); put.mockReset(); toast.mockReset(); permisos.editar = true; });
afterEach(cleanup);

describe('Integraciones › Moodle › Ritmo de llamadas', () => {
  it('enseña lo que está pasando, cada valor con su frase y de dónde sale', async () => {
    get.mockResolvedValue({ success: true, data: ritmo({
      porSegundo: { valor: 2, origen: 'pantalla', servidor: 1, cambiadoPor: 'Carolina Ruiz', cambiadoAt: '2026-12-07T10:00:00.000Z' },
      estado: { dbconnectionfailedUltimaHora: 3, ultimoDbconnectionfailed: { at: '2026-12-07T10:30:00.000Z', campus: 'campus.demo.test' } },
    }) });
    render(<RitmoDeLlamadasMoodle />);

    expect(await screen.findByTestId('moodle-ritmo-llamadas')).toHaveTextContent(/12\.345/);
    expect(get).toHaveBeenCalledWith('/integrations/moodle/ritmo');
    expect(screen.getByTestId('moodle-ritmo-cola')).toHaveTextContent(/6.*1 de personas, 5 de tareas · 2 en curso/);
    expect(screen.getByTestId('moodle-ritmo-bd')).toHaveTextContent(/3.*campus\.demo\.test/);
    // La frase del 07/12, para qué sirve.
    expect(screen.getByText(/Operation not permitted/)).toBeInTheDocument();
    expect(screen.getByText(/Vale para todos los campus/)).toBeInTheDocument();

    expect(screen.getByLabelText('Llamadas que empiezan cada segundo')).toHaveValue(2);
    expect(screen.getByText(/Más bajo, el hosting respira/)).toBeInTheDocument();
    expect(screen.getByTestId('moodle-ritmo-MOODLE_LLAMADAS_POR_SEGUNDO-origen'))
      .toHaveTextContent(/Elegido en esta pantalla por Carolina Ruiz.*De serie: 1 por segundo, del servidor/);
    expect(screen.getByTestId('moodle-ritmo-MOODLE_LLAMADAS_A_LA_VEZ-origen')).toHaveTextContent(/El de siempre/);
    // Sin cambios no hay nada que guardar.
    expect(screen.getByRole('button', { name: /Guardar ritmo/ })).toBeDisabled();
  });

  it('cambiar un valor y guardar manda solo lo cambiado, en las unidades de la pantalla', async () => {
    get.mockResolvedValue({ success: true, data: ritmo() });
    put.mockResolvedValue({ success: true, data: ritmo({ espera: { valor: 45, origen: 'pantalla' } }) });
    render(<RitmoDeLlamadasMoodle />);

    fireEvent.change(await screen.findByLabelText('Lo más que espera una persona'), { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar ritmo/ }));

    await waitFor(() => expect(put).toHaveBeenCalledWith('/integrations/moodle/ritmo', { cambios: { MOODLE_ESPERA_TURNO_MS: 45 } }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Ritmo guardado' })));
    expect(screen.getByTestId('moodle-ritmo-MOODLE_ESPERA_TURNO_MS-origen')).toHaveTextContent(/Elegido en esta pantalla/);
  });

  it('fuera de rango o con decimales lo dice y no deja guardar', async () => {
    get.mockResolvedValue({ success: true, data: ritmo() });
    render(<RitmoDeLlamadasMoodle />);

    const campo = await screen.findByLabelText('Llamadas que empiezan cada segundo');
    fireEvent.change(campo, { target: { value: '50' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/Entre 1 y 20, o 0 para «sin tope»/);
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('button', { name: /Guardar ritmo/ })).toBeDisabled();
    fireEvent.change(campo, { target: { value: '2.5' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/entero/);
    // El 0 vale: apaga el freno.
    fireEvent.change(campo, { target: { value: '0' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Guardar ritmo/ })).toBeEnabled();
  });

  it('«Volver al valor de serie» sale solo en lo elegido aquí y manda null', async () => {
    get.mockResolvedValue({ success: true, data: ritmo({ porSegundo: { valor: 2, origen: 'pantalla', servidor: 1 } }) });
    put.mockResolvedValue({ success: true, data: ritmo({ porSegundo: { valor: 1, origen: 'servidor', servidor: 1 } }) });
    render(<RitmoDeLlamadasMoodle />);

    const fila = await screen.findByTestId('moodle-ritmo-MOODLE_LLAMADAS_POR_SEGUNDO');
    expect(screen.getAllByRole('button', { name: /Volver al valor de serie/ })).toHaveLength(1);
    fireEvent.click(within(fila).getByRole('button', { name: /Volver al valor de serie/ }));

    await waitFor(() => expect(put).toHaveBeenCalledWith('/integrations/moodle/ritmo', { cambios: { MOODLE_LLAMADAS_POR_SEGUNDO: null } }));
    await waitFor(() => expect(screen.getByLabelText('Llamadas que empiezan cada segundo')).toHaveValue(1));
    expect(screen.getByTestId('moodle-ritmo-MOODLE_LLAMADAS_POR_SEGUNDO-origen')).toHaveTextContent(/Del servidor/);
    expect(screen.queryByRole('button', { name: /Volver al valor de serie/ })).not.toBeInTheDocument();
  });

  it('si el servidor lo rechaza, avisa con su error', async () => {
    get.mockResolvedValue({ success: true, data: ritmo() });
    put.mockRejectedValue({ data: { error: '«Llamadas que empiezan cada segundo»: entre 1 y 20.' } });
    render(<RitmoDeLlamadasMoodle />);

    fireEvent.change(await screen.findByLabelText('Llamadas que empiezan cada segundo'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar ritmo/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      title: 'No se ha podido guardar el ritmo', variant: 'destructive',
    })));
  });

  it('sin el permiso se ve todo, pero en gris y sin poder cambiarlo', async () => {
    permisos.editar = false;
    get.mockResolvedValue({ success: true, data: ritmo({ porSegundo: { valor: 2, origen: 'pantalla' } }) });
    render(<RitmoDeLlamadasMoodle />);

    expect(await screen.findByTestId('moodle-ritmo-llamadas')).toBeInTheDocument();
    for (const c of screen.getAllByRole('spinbutton')) expect(c).toBeDisabled();
    expect(screen.getByRole('button', { name: /Guardar ritmo/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Volver al valor de serie/ })).toBeDisabled();
    expect(screen.getByText(/Solo lo cambia quien tiene «Cambiar el ritmo de llamadas a los campus»/)).toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
  });

  it('si no se puede leer, lo dice y deja reintentar', async () => {
    get.mockRejectedValueOnce({ data: { error: 'Error de red' } });
    get.mockResolvedValueOnce({ success: true, data: ritmo() });
    render(<RitmoDeLlamadasMoodle />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/No se ha podido leer el ritmo/);
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByTestId('moodle-ritmo-llamadas')).toBeInTheDocument();
  });
});
