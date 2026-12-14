// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1021 (gemela CRM#1430) · El panel de «ficha parecida con venta o
  cobro» dentro de RegisterSaleDialog: tras crear la venta, si la respuesta
  trae `fichas_parecidas`, se avisa (no se cierra el diálogo) con el enlace a
  la ficha y el botón «Fusionar fichas», que abre MergeLeadDialog con esa
  ficha preseleccionada como loser. Sin fichas parecidas, el comportamiento de
  siempre no cambia.
*/

const get = vi.fn();
const post = vi.fn();
vi.mock('@/shared/api/client', () => ({ default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => false }) }));
vi.mock('@/modules/conversions/hooks/useProductosConCurso', () => ({
  useProductosConCurso: () => null,
  algunoConCurso: () => false,
}));
vi.mock('@/modules/factura-automatica/hooks/useEnvioFacturaAlta', () => ({
  useEnvioFacturaAlta: () => ({ visible: false, envio: {}, setEnvio: vi.fn(), falta: () => null, cuerpo: () => undefined }),
}));
vi.mock('@/modules/factura-automatica/hooks/useFacturaAutomatica', () => ({
  useModoPorEnviar: () => false,
  useFacturaAutomaticaActiva: () => false,
}));
vi.mock('@/modules/conversions/components/FechaInicioCurso', () => ({
  default: () => null,
  faltaFechaInicio: () => null,
}));
vi.mock('@/modules/factura-automatica/components/EnvioFacturaCampos', () => ({ default: () => null }));
vi.mock('@/modules/factura-automatica/components/DatosFiscalesVenta', () => ({
  default: () => null,
  DATOS_FISCALES_VACIOS: { nif: '', direccion: '' },
  aDatosFiscales: () => null,
  deLaFicha: () => ({ nif: '', direccion: '' }),
  faltanDatosFiscales: () => [],
  errorDelNif: () => null,
}));
vi.mock('@/modules/invoices/components/EmitirFacturaCobro', () => ({ default: () => null, QueEsCadaUna: () => null }));
vi.mock('@/modules/conversions/components/VentaYaExisteAviso', () => ({
  default: () => null,
  ventaYaExistente: () => null,
}));

const { mergeLeadDialogSpy } = vi.hoisted(() => ({ mergeLeadDialogSpy: vi.fn() }));
vi.mock('@/modules/leads/components/MergeLeadDialog', () => ({
  default: (props: Record<string, unknown>) => { mergeLeadDialogSpy(props); return null; },
}));

const { default: RegisterSaleDialog } = await import('./RegisterSaleDialog');

const PRODUCTO = { id: 42, nombre: 'Curso de Pruebas Unitarias', precio: 500 };

beforeEach(() => {
  get.mockReset(); post.mockReset(); mergeLeadDialogSpy.mockReset();
  get.mockImplementation((url: string) => (url === '/products' ? Promise.resolve({ data: [PRODUCTO] }) : Promise.resolve({ data: [] })));
});
afterEach(() => { cleanup(); });

async function rellenarYRegistrar() {
  fireEvent.change(document.querySelector('#venta-nombre')!, { target: { value: 'Cliente de prueba' } });
  fireEvent.change(document.querySelector('#venta-email')!, { target: { value: 'cliente@prueba.test' } });
  const buscarProducto = screen.getByPlaceholderText('Buscar producto…');
  fireEvent.change(buscarProducto, { target: { value: 'Curso de Pruebas Unitarias' } });
  await waitFor(() => expect((document.querySelector('#venta-importe-total') as HTMLInputElement).value).toBe('500'));
  fireEvent.change(document.querySelector('#venta-importe-pagado')!, { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: /Registrar venta/ }));
}

describe('#1021/#1430 · aviso de ficha parecida al registrar una venta', () => {
  it('sin fichas parecidas: cierra el diálogo como siempre', async () => {
    post.mockResolvedValue({ data: { sale_id: 1, lead_id: 10, retroactiva: false, duplicado: false, fichas_parecidas: [] } });
    const onClose = vi.fn();
    render(<MemoryRouter><RegisterSaleDialog open onClose={onClose} project={{ id: 1 }} modoInicial="new" /></MemoryRouter>);
    await rellenarYRegistrar();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(screen.queryByText(/ficha parecida/)).toBeNull();
  });

  it('con una ficha parecida: avisa con el motivo y no cierra el diálogo', async () => {
    post.mockResolvedValue({
      data: {
        sale_id: 2, lead_id: 20, retroactiva: false, duplicado: false,
        fichas_parecidas: [{ id: 99, nombre: 'Ana García', email: 'ana@prueba.test', telefono: '600111111', tiene_venta: true, tiene_cobro: false, motivo: 'nombre_curso' }],
      },
    });
    const onClose = vi.fn();
    render(<MemoryRouter><RegisterSaleDialog open onClose={onClose} project={{ id: 1 }} modoInicial="new" /></MemoryRouter>);
    await rellenarYRegistrar();
    expect(await screen.findByText(/pero hay una ficha parecida/)).toBeTruthy();
    expect(screen.getByText('Ana García')).toBeTruthy();
    expect(screen.getByText(/mismo nombre y curso/)).toBeTruthy();
    expect(screen.getByText(/ya tiene una venta/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Cerrar/ }));
    expect(onClose).toHaveBeenCalled();
  });

  it('«Fusionar fichas» abre MergeLeadDialog con esa ficha como loser preseleccionado', async () => {
    post.mockResolvedValue({
      data: {
        sale_id: 3, lead_id: 30, retroactiva: false, duplicado: false,
        fichas_parecidas: [{ id: 77, nombre: 'Pedro Ramírez', email: 'pedro@prueba.test', tiene_venta: false, tiene_cobro: true, motivo: 'correo' }],
      },
    });
      render(<MemoryRouter><RegisterSaleDialog open onClose={vi.fn()} project={{ id: 1 }} modoInicial="new" /></MemoryRouter>);
    await rellenarYRegistrar();
    expect(await screen.findByText(/pero hay una ficha parecida/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Fusionar fichas/ }));
    await waitFor(() => expect(mergeLeadDialogSpy).toHaveBeenCalled());
    const ultimaLlamada = mergeLeadDialogSpy.mock.calls.at(-1)?.[0];
    expect(ultimaLlamada).toMatchObject({ open: true, initialLoserId: 77, winner: { id: 30, nombre: 'Cliente de prueba' } });
  });
});