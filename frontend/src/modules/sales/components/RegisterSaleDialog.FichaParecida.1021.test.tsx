// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1021 (gemela CRM#1430) · El aviso de «ficha parecida con venta o
  cobro» en RegisterSaleDialog: se mira ANTES de crear la venta, igual que
  «venta repetida» — el servidor da 409 FICHA_PARECIDA_CON_VENTA con las
  fichas, y el diálogo ofrece «Fusionar antes» (solo con cliente existente,
  que ya tiene una ficha propia con la que fusionar) o «Crear la venta
  igualmente» (reenvía con `forzar_ficha_parecida`).

  Sin fichas parecidas, el comportamiento de siempre no cambia.
*/

const get = vi.fn();
const post = vi.fn();
vi.mock('@/shared/api/client', () => ({ default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => false }) }));
// CRM-ISEIE#951 (gemela de CRM#1337): RegisterSaleDialog usa useAuth() para saber quién registra.
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, nombre: 'Quien prueba' } }) }));
vi.mock('@/modules/conversions/hooks/useProductosConCurso', () => ({
  useProductosConCurso: () => null,
  algunoConCurso: () => false,
}));
vi.mock('@/modules/factura-automatica/hooks/useEnvioFacturaAlta', () => ({
  useEnvioFacturaAlta: () => ({ visible: false, envio: {}, setEnvio: vi.fn(), falta: () => null, cuerpo: () => undefined }),
}));
vi.mock('@/modules/factura-automatica/hooks/useFacturaAutomatica', () => ({
  useModoPorEnviar: () => false,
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
const CLIENTE_EXISTENTE = { id: 500, nombre: 'Cliente Existente', email: 'cliente-existente@prueba.test' };

const error409 = (fichas: unknown[]) => ({
  status: 409,
  data: { code: 'FICHA_PARECIDA_CON_VENTA', error: 'Hay otra ficha parecida...', data: { fichas } },
});

beforeEach(() => {
  get.mockReset(); post.mockReset(); mergeLeadDialogSpy.mockReset();
  get.mockImplementation((url: string) => (url === '/products' ? Promise.resolve({ data: [PRODUCTO] }) : Promise.resolve({ data: [] })));
});
afterEach(() => { cleanup(); });

async function elegirProducto() {
  const buscarProducto = screen.getByPlaceholderText('Buscar producto…');
  fireEvent.change(buscarProducto, { target: { value: 'Curso de Pruebas Unitarias' } });
  await waitFor(() => expect((document.querySelector('#venta-importe-total') as HTMLInputElement).value).toBe('500'));
  fireEvent.change(document.querySelector('#venta-importe-pagado')!, { target: { value: '0' } });
}

async function rellenarYRegistrar() {
  fireEvent.change(document.querySelector('#venta-nombre')!, { target: { value: 'Cliente de prueba' } });
  fireEvent.change(document.querySelector('#venta-email')!, { target: { value: 'cliente@prueba.test' } });
  await elegirProducto();
  fireEvent.click(screen.getByRole('button', { name: /Registrar venta/ }));
}

describe('#1021/#1430 · aviso de ficha parecida al registrar una venta', () => {
  it('sin fichas parecidas: registra y cierra el diálogo como siempre', async () => {
    post.mockResolvedValue({ data: { sale_id: 1, lead_id: 10, retroactiva: false, duplicado: false } });
    const onClose = vi.fn();
    render(<MemoryRouter><RegisterSaleDialog open onClose={onClose} project={{ id: 1 }} modoInicial="new" /></MemoryRouter>);
    await rellenarYRegistrar();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(screen.queryByText(/ficha parecida/)).toBeNull();
  });

  it('con una ficha parecida: avisa ANTES de crear, y «Crear la venta igualmente» reenvía con forzar_ficha_parecida', async () => {
    post
      .mockRejectedValueOnce(error409([{ id: 99, nombre: 'Ana García', email: 'ana@prueba.test', telefono: '600111111', tiene_venta: true, tiene_cobro: false, motivo: 'nombre_curso' }]))
      .mockResolvedValueOnce({ data: { sale_id: 2, lead_id: 20, retroactiva: false, duplicado: false } });
    const onClose = vi.fn();
    render(<MemoryRouter><RegisterSaleDialog open onClose={onClose} project={{ id: 1 }} modoInicial="new" /></MemoryRouter>);
    await rellenarYRegistrar();
    expect(await screen.findByText(/Ficha parecida con venta o cobro/)).toBeTruthy();
    expect(screen.getByText('Ana García')).toBeTruthy();
    expect(screen.getByText(/mismo nombre y curso · ya tiene venta/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Crear la venta igualmente/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1]).toMatchObject({ forzar_ficha_parecida: true });
  });

  it('ficha de otra gestora: se muestra «De otra gestora» sin correo ni teléfono', async () => {
    post.mockRejectedValueOnce(error409([{ id: 77, nombre: 'Lucía Herrera', email: null, telefono: null, tiene_venta: true, tiene_cobro: false, motivo: 'correo', de_otra_gestora: true }]));
    render(<MemoryRouter><RegisterSaleDialog open onClose={vi.fn()} project={{ id: 1 }} modoInicial="new" /></MemoryRouter>);
    await rellenarYRegistrar();
    expect(await screen.findByText('Lucía Herrera')).toBeTruthy();
    expect(screen.getByText('De otra gestora')).toBeTruthy();
    // Sin cliente existente seleccionado no hay nada propio con que fusionar.
    expect(screen.queryByRole('button', { name: /Fusionar antes/ })).toBeNull();
  });

  it('«Fusionar antes» (solo con cliente existente) abre MergeLeadDialog con esa ficha como loser', async () => {
    get.mockImplementation((url: string) => {
      if (url === '/products') return Promise.resolve({ data: [PRODUCTO] });
      if (url === '/leads') return Promise.resolve({ data: [CLIENTE_EXISTENTE] });
      return Promise.resolve({ data: [] });
    });
    post.mockRejectedValueOnce(error409([{ id: 77, nombre: 'Pedro Ramírez', email: 'pedro@prueba.test', tiene_venta: false, tiene_cobro: true, motivo: 'correo' }]));
    render(<MemoryRouter><RegisterSaleDialog open onClose={vi.fn()} project={{ id: 1 }} /></MemoryRouter>);

    fireEvent.change(document.querySelector('#venta-buscar-cliente')!, { target: { value: 'Cliente Exist' } });
    fireEvent.click(await screen.findByText('Cliente Existente'));
    await elegirProducto();
    fireEvent.click(screen.getByRole('button', { name: /Registrar venta/ }));

    expect(await screen.findByText(/Ficha parecida con venta o cobro/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Fusionar antes/ }));
    await waitFor(() => expect(mergeLeadDialogSpy).toHaveBeenCalled());
    const ultimaLlamada = mergeLeadDialogSpy.mock.calls.at(-1)?.[0];
    expect(ultimaLlamada).toMatchObject({ open: true, initialLoserId: 77, winner: { id: 500, nombre: 'Cliente Existente' } });
  });
});