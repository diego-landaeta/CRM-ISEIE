// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1021 (gemela de CRM#1430), revisión de molinangel del 28/12 · En
  CrearLinkAsistente, los dos avisos — venta repetida (CRM#898) y ficha
  parecida (#1021/#1430) — pueden salir seguidos, en cualquier orden: aceptar
  uno no puede tirar el forzar del otro (bucle infinito), y un aviso tiene que
  cerrarse antes de que se vea otro error distinto.
*/

const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get, post, put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => false }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: { id: 1 }, projects: [{ id: 1, nombre: 'Campus Uno' }] }) }));
vi.mock('@/shared/lib/recordatoriosLinks', () => ({ useRecordatoriosLinks: () => false }));
vi.mock('@/shared/lib/faltaPermiso', () => ({ usePorQueNo: () => () => '' }));
vi.mock('@/modules/factura-automatica/hooks/useEnvioFacturaAlta', () => ({
  useEnvioFacturaAlta: () => ({ visible: false, envio: {}, setEnvio: vi.fn(), falta: () => null, cuerpo: () => undefined }),
}));
vi.mock('@/modules/factura-automatica/components/EnvioFacturaCampos', () => ({ default: () => null, SIN_CORREO_LINK: '' }));
vi.mock('@/shared/components/ui/VerRecorrido', () => ({ default: () => null }));
vi.mock('./AvisoConectarStripe', () => ({
  default: () => null, AvisoCobroAutoApagado: () => null, tipoDeAviso: () => null,
}));
vi.mock('./AvisoComoSeCobra', () => ({ default: () => null }));

const { default: CrearLinkAsistente } = await import('./CrearLinkAsistente');

const CURSO = { id: 7, nombre: 'Máster en Terapia', precio: '900.00', moneda: 'EUR' };
const CFG = { project_id: 1, descuento_max_pct: 0, caducidad_dias: 7, caducidad_max_dias: 30, cuotas_admitidas: false, cuotas_max: 12, monedas: ['EUR'], moneda_defecto: 'EUR', codigos_promo: false };

const error409Venta = (venta: unknown) => ({ status: 409, data: { code: 'VENTA_YA_EXISTE', error: 'Ya existe esa venta', data: { venta } } });
const error409Ficha = (fichas: unknown[]) => ({ status: 409, data: { code: 'FICHA_PARECIDA_CON_VENTA', error: 'Hay otra ficha parecida', data: { fichas } } });

beforeEach(() => {
  get.mockReset(); post.mockReset();
  get.mockImplementation(async (url: string) => {
    if (url.startsWith('/links-pago/config')) return { success: true, data: CFG };
    if (url === '/links-pago/cuotas-disponibles') return { success: true, data: { disponible: false, motivo: 'no', cuotas_max: 12 } };
    if (url === '/products') return { success: true, data: [CURSO] };
    return { success: true, data: [] };
  });
});
afterEach(cleanup);

async function elegirCursoYCrear() {
  render(<MemoryRouter><CrearLinkAsistente onClose={vi.fn()} onCreado={vi.fn()} /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: /Máster en Terapia/ }));
  await waitFor(() => expect((document.querySelector('#link-importe') as HTMLInputElement).value).toBe('900'));
  fireEvent.click(screen.getByRole('button', { name: 'Crear link' }));
}

describe('#1021/#1430 · los dos avisos seguidos al crear un link de pago (molinangel, 28/12)', () => {
  it('venta repetida y después ficha parecida: acepta las dos y el link sale con los dos forzar juntos', async () => {
    post
      .mockRejectedValueOnce(error409Venta({ id: 50, lead_id: 9, alumno: 'Ana', total: 900, cobrado: 0, pendiente: 900 }))
      .mockRejectedValueOnce(error409Ficha([{ id: 60, nombre: 'Ana García', tiene_venta: true, tiene_cobro: false, motivo: 'nombre_curso' }]))
      .mockResolvedValueOnce({ success: true, data: { id: 1, url: 'https://pay.test/1', importe: 900, moneda: 'EUR', caduca_el: null } });

    await elegirCursoYCrear();

    expect(await screen.findByText('Este alumno ya tiene una venta de este programa')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Crear otra venta igualmente/ }));

    expect(await screen.findByText('Ficha parecida con venta o cobro')).toBeTruthy();
    expect(screen.queryByText('Este alumno ya tiene una venta de este programa')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Crear la venta igualmente/ }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    expect(post.mock.calls[2][1]).toMatchObject({ forzar: true, forzar_ficha_parecida: true });
  });

  it('otro error después de un aviso: se cierra el aviso para que se vea el mensaje', async () => {
    post
      .mockRejectedValueOnce(error409Venta({ id: 50, lead_id: 9, alumno: 'Ana', total: 900, cobrado: 0, pendiente: 900 }))
      .mockRejectedValueOnce({ status: 500, data: { error: 'Stripe no responde' } });

    await elegirCursoYCrear();
    expect(await screen.findByText('Este alumno ya tiene una venta de este programa')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Crear otra venta igualmente/ }));
    expect(await screen.findByText(/Stripe no responde/)).toBeTruthy();
    expect(screen.queryByText('Este alumno ya tiene una venta de este programa')).toBeNull();
  });

  it('tras aceptar el aviso y fallar por otro motivo, el botón principal no hereda el forzar de antes (molinangel, 2ª revisión 28/12)', async () => {
    post
      .mockRejectedValueOnce(error409Venta({ id: 50, lead_id: 9, alumno: 'Ana', total: 900, cobrado: 0, pendiente: 900 }))
      .mockRejectedValueOnce({ status: 500, data: { error: 'Stripe no responde' } })
      .mockResolvedValueOnce({ success: true, data: { id: 1, url: 'https://pay.test/1', importe: 900, moneda: 'EUR', caduca_el: null } });

    await elegirCursoYCrear();
    expect(await screen.findByText('Este alumno ya tiene una venta de este programa')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Crear otra venta igualmente/ }));
    expect(await screen.findByText(/Stripe no responde/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Crear link' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(3));
    expect(post.mock.calls[2][1]).not.toHaveProperty('forzar');
    expect(post.mock.calls[2][1]).not.toHaveProperty('forzar_ficha_parecida');
  });
});