// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1021 (gemela CRM#1430), revisión de molinangel del 28/12 sobre
  c8a6d40d4/1320631113 de CRM: venta repetida (#898) y ficha parecida
  (#1021/#1430) pueden salir seguidas, en el único orden que da el servidor
  (primero repetida, luego parecida) — forzar la primera no puede perder el
  409 de la segunda, y el alta final tiene que mandar las dos banderas juntas.

  A diferencia de RegisterSaleDialog.FichaParecida.1021.test.tsx, aquí
  VentaYaExisteAviso NO se mockea: hace falta que se vea de verdad para
  encadenar los dos avisos.
*/

const get = vi.fn();
const post = vi.fn();
vi.mock('@/shared/api/client', () => ({ default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => false }) }));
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

const { mergeLeadDialogSpy } = vi.hoisted(() => ({ mergeLeadDialogSpy: vi.fn() }));
vi.mock('@/modules/leads/components/MergeLeadDialog', () => ({
  default: (props: Record<string, unknown>) => { mergeLeadDialogSpy(props); return null; },
}));

const { default: RegisterSaleDialog } = await import('./RegisterSaleDialog');

const PRODUCTO = { id: 42, nombre: 'Curso de Pruebas Unitarias', precio: 500 };

const error409Venta = (venta: unknown) => ({
  status: 409,
  data: { code: 'VENTA_YA_EXISTE', error: 'Ya existe esa venta', data: { venta } },
});
const error409Ficha = (fichas: unknown[]) => ({
  status: 409,
  data: { code: 'FICHA_PARECIDA_CON_VENTA', error: 'Hay otra ficha parecida...', data: { fichas } },
});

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

describe('#1021/#1430 · venta repetida y después ficha parecida, seguidas (molinangel, 28/12)', () => {
  it('forzar la venta repetida no pierde el 409 de ficha parecida que viene después; el alta final manda las dos banderas', async () => {
    post
      .mockRejectedValueOnce(error409Venta({ id: 50, lead_id: 9, alumno: 'Cliente de prueba', total: 500, cobrado: 0, pendiente: 500 }))
      .mockRejectedValueOnce(error409Ficha([{ id: 60, nombre: 'Cliente Parecido', tiene_venta: true, tiene_cobro: false, motivo: 'nombre_curso' }]))
      .mockResolvedValueOnce({ data: { sale_id: 3, lead_id: 30, retroactiva: false, duplicado: false } });

    const onClose = vi.fn();
    render(<MemoryRouter><RegisterSaleDialog open onClose={onClose} project={{ id: 1 }} modoInicial="new" /></MemoryRouter>);
    await rellenarYRegistrar();

    expect(await screen.findByText('Este alumno ya tiene una venta de este programa')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Crear otra venta igualmente/ }));

    expect(await screen.findByText(/Ficha parecida con venta o cobro/)).toBeTruthy();
    expect(screen.queryByText('Este alumno ya tiene una venta de este programa')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Crear la venta igualmente/ }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post).toHaveBeenCalledTimes(3);
    expect(post.mock.calls[2][1]).toMatchObject({ forzar: true, forzar_ficha_parecida: true });
  });
});