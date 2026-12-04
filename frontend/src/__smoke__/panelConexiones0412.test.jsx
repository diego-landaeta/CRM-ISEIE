// @vitest-environment jsdom
// Gemela de la del 360 (panel de conexiones, 04/12). ISEIE no tiene un setup común de pruebas:
// el entorno, los matchers y la limpieza se ponen aquí.
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent, cleanup } from '@testing-library/react';

/**
 * Panel de conexiones (Diego, 04/12/2026: «no es nada amigable»): todas las
 * conexiones agrupadas, cada una con UN estado claro y un botón que lleva a su
 * tarjeta. El mismo fichero en el 360 y en ISEIE.
 */
const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get } }));

const { default: PanelDeConexiones, estadoEnCampus, CONEXIONES } = await import('@/modules/accounting/components/PanelDeConexiones');

const DISP = { stripe_links: true, paypal: false, supabase: false, google_ads: true };
const conCampus = (campus, extra = {}) => ({
  success: true,
  data: { campus, disponibles: { ...DISP, ...(extra.disponibles || {}) }, globales: { monitask: extra.monitask ?? null } },
});
const UNO = [{ id: 4, nombre: 'ICTESS', type: 'crm', integraciones: [
  { provider: 'stripe', has_secret: true, last_test_status: 'success', last_test_at: null },
  { provider: 'ga4', has_secret: true, last_test_status: 'error', last_test_at: null },
  { provider: 'gsc', has_secret: true, last_test_status: null, last_test_at: null },
] }];

beforeEach(() => { get.mockReset(); });
afterEach(() => { cleanup(); });

describe('Panel de conexiones · un campus', () => {
  it('cada conexión con su estado y «Conectar» o «Revisar», que lleva a su tarjeta', async () => {
    get.mockResolvedValue(conCampus(UNO));
    const alElegir = vi.fn();
    render(<PanelDeConexiones params={{ projectId: 4 }} alElegir={alElegir} />);
    await screen.findByText('Tus conexiones');
    expect(get).toHaveBeenCalledWith('/integrations/conexiones', { params: { projectId: 4 } });
    const cobros = screen.getByTestId('grupo-Cobros');
    expect(within(cobros).getByText('Conectado')).toBeTruthy();
    const web = screen.getByTestId('grupo-Web y publicidad');
    expect(within(web).getByText('Con error')).toBeTruthy(); // Google Analytics
    expect(within(web).getByText('Guardado, sin probar')).toBeTruthy(); // Search Console
    fireEvent.click(screen.getByRole('button', { name: 'Conectar Google Analytics' }));
    expect(alElegir).toHaveBeenCalledWith(4, 'ga4');
    fireEvent.click(screen.getByRole('button', { name: 'Revisar Stripe' }));
    expect(alElegir).toHaveBeenCalledWith(4, 'stripe');
    // Sin tabla de campus con uno solo.
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('lo que el servidor tiene apagado dice «Apagado» y no ofrece conectar', async () => {
    get.mockResolvedValue(conCampus(UNO));
    render(<PanelDeConexiones alElegir={vi.fn()} />);
    const cobros = await screen.findByTestId('grupo-Cobros');
    expect(within(cobros).getByText('Apagado')).toBeTruthy(); // PayPal
    expect(screen.queryByRole('button', { name: 'Conectar PayPal' })).toBeNull();
  });

  it('cuenta cuántas faltan', async () => {
    get.mockResolvedValue(conCampus(UNO));
    render(<PanelDeConexiones alElegir={vi.fn()} />);
    // Falta: links de pago, Moodle, Brevo, Google Ads; con error: Analytics. PayPal está apagado.
    expect((await screen.findByTestId('panel-conexiones-faltan')).textContent).toBe('Faltan 5 conexiones por hacer.');
  });

  it('Google Ads no sale en un CRM que no lo trae (ISEIE)', async () => {
    get.mockResolvedValue(conCampus(UNO, { disponibles: { google_ads: false } }));
    render(<PanelDeConexiones alElegir={vi.fn()} />);
    await screen.findByText('Tus conexiones');
    expect(screen.queryByText('Google Ads')).toBeNull();
  });

  it('Monitask es de todo el CRM: conectar lleva a su tarjeta, sin campus', async () => {
    get.mockResolvedValue(conCampus(UNO, { monitask: { activo: true, conectada: false } }));
    const alElegir = vi.fn();
    render(<PanelDeConexiones alElegir={alElegir} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Conectar Monitask' }));
    expect(alElegir).toHaveBeenCalledWith(null, 'monitask');
  });
});

describe('Panel de conexiones · varios campus', () => {
  const DOS = [...UNO, { id: 5, nombre: 'ISEF', type: 'crm', integraciones: [] }];

  it('resume «Conectado en 1 de 2» y la tabla lleva a conectar en ese campus', async () => {
    get.mockResolvedValue(conCampus(DOS));
    const alElegir = vi.fn();
    render(<PanelDeConexiones alElegir={alElegir} />);
    const cobros = await screen.findByTestId('grupo-Cobros');
    expect(within(cobros).getByText('Conectado en 1 de 2 campus')).toBeTruthy();
    const tabla = screen.getByRole('table', { name: 'Conexiones de cada campus' });
    fireEvent.click(within(tabla).getByRole('button', { name: 'Search Console en ISEF: Falta conectar. Conectar' }));
    expect(alElegir).toHaveBeenCalledWith(5, 'gsc');
  });
});

describe('estadoEnCampus', () => {
  const stripe = CONEXIONES.find((c) => c.clave === 'stripe');
  it('el Stripe prestado de otro campus cuenta como conectado', () => {
    expect(estadoEnCampus(stripe, { id: 9, nombre: 'X', integraciones: [], stripe_prestado_de: { id: 4 } }, DISP)).toBe('ok');
  });
  it('sin clave, «sin»', () => {
    expect(estadoEnCampus(stripe, { id: 9, nombre: 'X', integraciones: [] }, DISP)).toBe('sin');
  });
});
