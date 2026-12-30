// @vitest-environment jsdom
// Gemela de diego-landaeta/CRM#1272. ISEIE no tiene un setup común de pruebas:
// el entorno, los matchers de jest-dom y la limpieza entre pruebas se ponen aquí.
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';

/*
  #1272 · Prueba de usabilidad del 28/11: a la gestora `/ventas/resumen` le
  daba 403, `d` se quedaba en null y las cinco tarjetas del resumen seguían en
  gris, cargando, para siempre. Ahora la ruta la puede pedir (recortada a lo
  suyo) y, si algo falla, el resumen lo dice en vez de quedarse cargando.
*/

const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get, post: vi.fn() } }));

const { default: ResumenVentas } = await import('@/modules/sales/components/ResumenVentas');

const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const AVISO = 'No se ha podido cargar el resumen de ventas de este periodo.';

beforeEach(() => { get.mockReset(); });

describe('Resumen de Ventas tras un error (#1272)', () => {
  it('un 403 no deja las tarjetas cargando: sale el aviso', async () => {
    get.mockRejectedValue(Object.assign(new Error('Forbidden'), { response: { status: 403 } }));
    const { container } = render(<ResumenVentas projectId={1} from="2026-11-01" to="2026-11-28" />);
    await esperar();
    expect(screen.getByText(AVISO)).toBeInTheDocument();
    expect(container.querySelector('.animate-pulse')).toBeNull();
  });

  it('una respuesta sin datos, igual', async () => {
    get.mockResolvedValue({ success: false, error: 'x' });
    const { container } = render(<ResumenVentas projectId={1} from="2026-11-01" to="2026-11-28" />);
    await esperar();
    expect(screen.getByText(AVISO)).toBeInTheDocument();
    expect(container.querySelector('.animate-pulse')).toBeNull();
  });

  it('mientras llega, las tarjetas en gris; con datos, las cifras', async () => {
    let soltar;
    get.mockReturnValue(new Promise((r) => { soltar = r; }));
    const { container } = render(<ResumenVentas projectId={1} from="2026-11-01" to="2026-11-28" />);
    expect(container.querySelectorAll('[aria-busy="true"] > div')).toHaveLength(5);
    expect(screen.queryByText(AVISO)).toBeNull();
    await act(async () => { soltar({ success: true, data: { ventas: 3, clientes: 2, importe: 900, cuotas: {} } }); });
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.queryByText(AVISO)).toBeNull();
  });
});

afterEach(cleanup);
