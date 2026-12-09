// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

// En ISEIE no hay limpieza global entre pruebas: cada fichero la pide.
afterEach(() => cleanup());

/**
 * #870 (gemela de CRM#1252) · El freno de correos a tutores en Configuración › Módulos y tareas
 * programadas: «Correos a los tutores». Se ve si está puesto, qué deja de
 * salir, quién lo cambió y cuándo; se quita o se pone con confirmación y solo
 * con su permiso propio (`correos_tutores.edit`), no con el general.
 */

const api = vi.hoisted(() => ({ listar: vi.fn(), cambiar: vi.fn(), cambiarModulo: vi.fn() }));
const permisos = vi.hoisted(() => ({ v: {} }));
vi.mock('@/modules/tareas-programadas/api/tareasProgramadas.api', () => ({ tareasProgramadasApi: api }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => !!permisos.v[k] }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { default: TareasProgramadasPage } = await import('@/modules/tareas-programadas/pages/TareasProgramadasPage');

const FRASE = 'Apagado, el freno está puesto: a ningún tutor le sale ningún correo del CRM. Ni el código para cambiar su correo, ni «Avisar al tutor». Encendido, les vuelven a salir todos.';
const freno = (extra) => ({
  clave: 'CORREOS_A_TUTORES', grupo: 'correos', tipo: 'interruptor', titulo: 'Correos a los tutores', frase: FRASE,
  encendido: false, origen: 'serie', en_pantalla: null, variable: 'CORREOS_A_TUTORES', de_serie: false, requiere: null,
  permiso: 'correos_tutores.edit', permiso_nombre: 'Levantar o poner el freno de correos a tutores', cambiado_por: null, cambiado_at: null, ...extra,
});
const monitask = {
  clave: 'MONITASK_ACTIVO', grupo: 'otros', tipo: 'interruptor', titulo: 'Monitask', frase: 'Las horas y la actividad del equipo cada noche.',
  encendido: false, origen: 'serie', en_pantalla: null, variable: 'MONITASK_ACTIVO', de_serie: false, requiere: null,
  permiso: null, cambiado_por: null, cambiado_at: null,
};
const GRUPOS = { correos: 'Correos', otros: 'Otros' };
const lista = (f = freno()) => ({ success: true, data: { tareas: [], modulos: [f, monitask], grupos: GRUPOS } });

beforeEach(() => {
  vi.clearAllMocks();
  permisos.v = { 'tareas_programadas.view': true, 'tareas_programadas.edit': true, 'correos_tutores.edit': true };
  api.listar.mockResolvedValue(lista());
  api.cambiarModulo.mockImplementation(async (clave, encendido) => ({
    success: true, data: { modulo: freno({ encendido: !!encendido, origen: 'pantalla', en_pantalla: encendido }) },
  }));
});

describe('#870 (CRM#1252) · el freno de correos a tutores, en la pantalla', () => {
  it('dice si está puesto y qué deja de salir', async () => {
    render(<TareasProgramadasPage />);
    const sw = await screen.findByRole('switch', { name: 'Correos a los tutores: encendido' });
    expect(sw.checked).toBe(false);
    expect(screen.getByText('Correos')).toBeTruthy();
    expect(screen.getByText(/el freno está puesto/)).toBeTruthy();
    expect(screen.getByText(/Avisar al tutor/)).toBeTruthy();
  });

  it('quitarlo pide confirmación con lo que va a salir, y solo entonces llama al servidor', async () => {
    render(<TareasProgramadasPage />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Correos a los tutores: encendido' }));
    expect(api.cambiarModulo).not.toHaveBeenCalled();
    expect(await screen.findByText(/Se enciende «Correos a los tutores» en este servidor/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Encender' }));
    await waitFor(() => expect(api.cambiarModulo).toHaveBeenCalledWith('CORREOS_A_TUTORES', true));
  });

  it('con la pantalla de módulos pero sin su permiso propio, no se puede tocar y dice qué falta', async () => {
    permisos.v = { 'tareas_programadas.view': true, 'tareas_programadas.edit': true };
    render(<TareasProgramadasPage />);
    expect((await screen.findByRole('switch', { name: 'Correos a los tutores: encendido' })).disabled).toBe(true);
    expect(screen.getByTestId('falta-permiso-CORREOS_A_TUTORES').textContent).toMatch(/Levantar o poner el freno de correos a tutores/);
    // Los demás módulos, como siempre.
    expect(screen.getByRole('switch', { name: 'Monitask: encendido' }).disabled).toBe(false);
  });

  it('con su permiso propio basta, aunque no pueda cambiar los demás módulos', async () => {
    permisos.v = { 'tareas_programadas.view': true, 'correos_tutores.edit': true };
    render(<TareasProgramadasPage />);
    expect((await screen.findByRole('switch', { name: 'Correos a los tutores: encendido' })).disabled).toBe(false);
    expect(screen.getByRole('switch', { name: 'Monitask: encendido' }).disabled).toBe(true);
  });

  it('quién lo quitó y desde cuándo', async () => {
    api.listar.mockResolvedValue(lista(freno({
      encendido: true, origen: 'pantalla', en_pantalla: true, cambiado_por: 'Diego', cambiado_at: '2026-12-03T17:40:00Z',
    })));
    render(<TareasProgramadasPage />);
    const origen = await screen.findByTestId('origen-CORREOS_A_TUTORES');
    expect(origen.textContent).toMatch(/Puesto aquí por Diego el 03\/12\/2026/);
  });
});
