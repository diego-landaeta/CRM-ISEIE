// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';

// En ISEIE no hay limpieza global entre pruebas: cada fichero la pide.
afterEach(cleanup);

/**
 * #1276 (segunda parte) · Los módulos en Configuración › Módulos y tareas
 * programadas: cada uno con su interruptor, su frase, de dónde sale lo que se
 * usa (del CRM, fijado en el servidor, servidor de pruebas o de serie) y si
 * necesita otro. Cada cambio se confirma antes.
 */

const api = vi.hoisted(() => ({ listar: vi.fn(), cambiar: vi.fn(), cambiarModulo: vi.fn() }));
const permisos = vi.hoisted(() => ({ v: { 'tareas_programadas.view': true, 'tareas_programadas.edit': true } }));
vi.mock('@/modules/tareas-programadas/api/tareasProgramadas.api', () => ({ tareasProgramadasApi: api }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => !!permisos.v[k] }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { default: TareasProgramadasPage } = await import('@/modules/tareas-programadas/pages/TareasProgramadasPage');

const modulo = (extra) => ({
  clave: 'MONITASK_ACTIVO', grupo: 'otros', tipo: 'interruptor', titulo: 'Monitask',
  frase: 'Las horas y la actividad del equipo cada noche.', encendido: false, origen: 'serie',
  en_pantalla: null, variable: 'MONITASK_ACTIVO', de_serie: false, requiere: null,
  cambiado_por: null, cambiado_at: null, ...extra,
});

const MODULOS = [
  modulo({
    clave: 'LINKS_PAGO_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', titulo: 'Links de pago',
    frase: 'Crear links de Stripe para las ventas.', encendido: false, origen: 'serie', variable: 'LINKS_PAGO_EN_PRODUCCION', de_serie: null,
  }),
  modulo({
    clave: 'COBRO_AUTOMATICO_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', titulo: 'Cobro automático de cuotas',
    frase: 'MUEVE DINERO.', encendido: false, origen: 'pantalla', en_pantalla: true, variable: 'COBRO_AUTOMATICO_EN_PRODUCCION', de_serie: null,
    requiere: { clave: 'LINKS_PAGO_EN_PRODUCCION', titulo: 'Links de pago' }, cambiado_por: 'Diego',
  }),
  modulo({ clave: 'STRIPE_DISPUTAS_ACTIVO', grupo: 'stripe', titulo: 'Disputas: traerlas de Stripe', encendido: true, origen: 'servidor', variable: 'STRIPE_DISPUTAS_ACTIVO' }),
  modulo(),
];
const GRUPOS = { pruebas: 'Paso a producción', stripe: 'Stripe', otros: 'Otros' };

beforeEach(() => {
  vi.clearAllMocks();
  permisos.v = { 'tareas_programadas.view': true, 'tareas_programadas.edit': true };
  api.listar.mockResolvedValue({ success: true, data: { tareas: [], modulos: MODULOS, grupos: GRUPOS } });
  api.cambiarModulo.mockImplementation(async (clave, encendido) => ({
    success: true,
    data: { modulo: { ...MODULOS.find((m) => m.clave === clave), encendido: !!encendido, origen: encendido === null ? 'serie' : 'pantalla', en_pantalla: encendido } },
  }));
});

const fila = (clave) => document.querySelector(`[data-modulo="${clave}"]`);

describe('los módulos (#1276, segunda parte)', () => {
  it('agrupados, con su frase y de dónde sale cada uno', async () => {
    render(<TareasProgramadasPage />);
    await screen.findByText('Monitask');
    expect(screen.getByText(/1 de 4 módulos encendidos/)).toBeTruthy();
    for (const g of Object.values(GRUPOS)) expect(screen.getByText(g)).toBeTruthy();
    expect(screen.getByTestId('origen-MONITASK_ACTIVO').textContent).toMatch(/Apagado de serie/);
    expect(screen.getByTestId('origen-STRIPE_DISPUTAS_ACTIVO').textContent).toMatch(/Fijado en el servidor: STRIPE_DISPUTAS_ACTIVO/);
    expect(screen.getByTestId('origen-LINKS_PAGO_EN_PRODUCCION').textContent).toMatch(/Apagado en producción hasta aprobarlo/);
    expect(screen.getByTestId('origen-COBRO_AUTOMATICO_EN_PRODUCCION').textContent).toMatch(/Puesto aquí por Diego/);
    // Puesto en la pantalla pero sin lo que necesita: lo dice.
    expect(within(fila('COBRO_AUTOMATICO_EN_PRODUCCION')).getByText(/Necesita «Links de pago», que está apagado/)).toBeTruthy();
  });

  it('encender pide confirmación y solo entonces llama al servidor', async () => {
    render(<TareasProgramadasPage />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Monitask: encendido' }));
    expect(api.cambiarModulo).not.toHaveBeenCalled();
    expect(await screen.findByText(/Se enciende «Monitask» en este servidor, al momento y sin reiniciar/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Encender' }));
    await waitFor(() => expect(api.cambiarModulo).toHaveBeenCalledWith('MONITASK_ACTIVO', true));
  });

  it('cancelar no cambia nada', async () => {
    render(<TareasProgramadasPage />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Disputas: traerlas de Stripe: encendido' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(api.cambiarModulo).not.toHaveBeenCalled();
  });

  it('lo puesto aquí se puede devolver al servidor', async () => {
    render(<TareasProgramadasPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cobro automático de cuotas: que vuelva a mandar el servidor' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Devolver' }));
    await waitFor(() => expect(api.cambiarModulo).toHaveBeenCalledWith('COBRO_AUTOMATICO_EN_PRODUCCION', null));
  });

  it('sin «Cambiar», ve el estado pero no puede tocar nada', async () => {
    permisos.v = { 'tareas_programadas.view': true };
    render(<TareasProgramadasPage />);
    const sw = await screen.findByRole('switch', { name: 'Monitask: encendido' });
    expect(sw.disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /que vuelva a mandar el servidor/ })).toBeNull();
  });

  it('una tarea de un módulo apagado lo avisa', async () => {
    api.listar.mockResolvedValue({ success: true, data: {
      modulos: MODULOS, grupos: GRUPOS,
      tareas: [{
        nombre: 'links_pago_caducidad', titulo: 'Links de pago: desactivar los caducados', frase: null,
        apagada: { valor: false, origen: 'defecto', variable: null },
        cada: { minutos: 60, origen: 'defecto', variable: null }, horas: [],
        estado: null, corriendo: false, ultima: null, cambiadoPor: null, cambiadoAt: null,
        modulo: { clave: 'LINKS_PAGO_EN_PRODUCCION', encendido: false },
      }],
    } });
    render(<TareasProgramadasPage />);
    expect((await screen.findByTestId('modulo-apagado-links_pago_caducidad')).textContent).toMatch(/LINKS_PAGO_EN_PRODUCCION\) está apagado/);
  });
});

describe('revisión de Diego en la #1299', () => {
  it('en producción, un «pruebas» apagado no se puede encender desde aquí, y lo dice', async () => {
    api.listar.mockResolvedValue({ success: true, data: { tareas: [], grupos: GRUPOS, modulos: [
      modulo({ clave: 'COBRO_AUTOMATICO_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', titulo: 'Cobro automático de cuotas',
        encendido: false, origen: 'serie', variable: 'COBRO_AUTOMATICO_EN_PRODUCCION', de_serie: null, solo_apagar: true }),
      modulo({ clave: 'PLUGIN_MOODLE_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', titulo: 'Plugin del CRM en Moodle',
        encendido: true, origen: 'servidor', variable: 'PLUGIN_MOODLE_EN_PRODUCCION', de_serie: null, solo_apagar: false }),
    ] } });
    render(<TareasProgramadasPage />);
    const cobro = await screen.findByRole('switch', { name: 'Cobro automático de cuotas: encendido' });
    expect(cobro.disabled).toBe(true);
    expect(screen.getByTestId('solo-apagar-COBRO_AUTOMATICO_EN_PRODUCCION').textContent).toMatch(/desplegando COBRO_AUTOMATICO_EN_PRODUCCION=1/);
    // El que ya enciende el servidor sí se puede apagar.
    expect(screen.getByRole('switch', { name: 'Plugin del CRM en Moodle: encendido' }).disabled).toBe(false);
  });

  it('los que el frontal decide al compilar avisan de que esperan a la #1278', async () => {
    api.listar.mockResolvedValue({ success: true, data: { tareas: [], grupos: GRUPOS, modulos: [
      modulo({ clave: 'TAREAS_EN_PRODUCCION', grupo: 'pruebas', tipo: 'pruebas', titulo: 'Tablero de tareas',
        encendido: true, origen: 'pruebas', variable: 'TAREAS_EN_PRODUCCION', de_serie: null, pantallas_al_compilar: true }),
      modulo(),
    ] } });
    render(<TareasProgramadasPage />);
    expect((await screen.findByTestId('al-compilar-TAREAS_EN_PRODUCCION')).textContent).toMatch(/CRM#1278/);
    expect(screen.queryByTestId('al-compilar-MONITASK_ACTIVO')).toBeNull();
  });
});
