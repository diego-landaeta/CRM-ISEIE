// @vitest-environment jsdom
// Sin jest-dom: la misma prueba en los dos CRM (en ISEIE no está instalado).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

/*
  CRM-ISEIE#1062 (gemela CRM#1451, Diego 07/12/2026) · el número lo da el CRM y el Excel lo copia.

  Antes, al poner el número a mano, el aviso decía «comprueba el Excel primero»:
  con dos sitios repartiendo números, el mismo acababa en dos cobros. Ahora
  todas las pantallas dicen lo mismo: el número lo da el CRM, se puede rellenar
  un hueco sin saltar, y una emitida no se renumera (abono).
*/

const permisos = { cola: true };
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ({ can: (k) => (k === 'facturas.cola' ? permisos.cola : false), llevaEquipo: false }),
}));
vi.mock('@/shared/lib/linksPago', () => ({ useLinksPagoEncendidos: () => false, linksPagoEncendidos: () => false }));
vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }) => children }));
vi.mock('@/shared/hooks/useDialogA11y', () => ({ useEscapeKey: () => {} }));
vi.mock('@/modules/products/hooks/useProducts', () => ({ useProducts: () => ({ products: [] }) }));

const toastMock = vi.fn();
vi.mock('@/shared/hooks/useToast', () => ({ toast: (...a) => toastMock(...a) }));

const preguntar = vi.fn(async () => true);
vi.mock('@/modules/invoices/lib/posibleDuplicada', async (original) => ({
  ...(await original()),
  preguntarSiEmitirDuplicada: (...a) => preguntar(...a),
}));

const get = vi.fn();
const post = vi.fn();
vi.mock('@/shared/api/client', () => ({
  default: { get: (...a) => get(...a), post: (...a) => post(...a), patch: vi.fn(), delete: vi.fn() },
  APP_BASE_URL: '',
}));

const createMock = vi.fn();
vi.mock('@/modules/conversions/api/conversions.api', () => ({
  conversionsApi: { create: (...a) => createMock(...a) },
}));
vi.mock('@/shared/components/ui/useConfirm', () => ({ useConfirm: () => vi.fn() }));

const { default: EmitirFacturaCobro } = await import('@/modules/invoices/components/EmitirFacturaCobro');
const { NUMERO_LO_DA_EL_CRM } = await import('@/modules/invoices/lib/numeroLoDaElCrm');

const COBRO = { payment_id: 700, fecha: '2026-11-23', importe: 300, origen: 'stripe', es_el_siguiente: true, posible_duplicada: null };
let cola;

beforeEach(() => {
  permisos.cola = true;
  cola = { project_id: 5, cobros: [COBRO], facturas: [], puede_emitir: true };
  get.mockReset();
  post.mockReset();
  preguntar.mockClear();
  toastMock.mockReset();
  createMock.mockReset();
  get.mockImplementation(async (url) => {
    if (url.startsWith('/invoices/cola/venta/')) return { success: true, data: cola };
    if (url.startsWith('/invoices/siguiente-numero')) return { success: true, data: { siguiente: 37 } };
    return { success: true, data: {} };
  });
  post.mockResolvedValue({ success: true, data: { id: 91, codigo: '2026/0037', payment_id: 700 } });
});
afterEach(cleanup);


describe('#1062 · el aviso del número', () => {
  it('dice que el número lo da el CRM y no manda mirar antes el Excel', async () => {
    render(<EmitirFacturaCobro conversionId={42} />);
    await screen.findByRole('button', { name: /Emitir ya la factura de este cobro/i });
    const aviso = screen.getByText((t) => t.includes('El número lo da el CRM'));
    expect(aviso.textContent).toContain(NUMERO_LO_DA_EL_CRM);
    expect(aviso.textContent).toMatch(/se anula \(abono\)/);
    expect(screen.queryByText(/Comprueba la numeración en el Excel/)).toBeNull();
  });

  it('la frase: el CRM da el número, el hueco sin saltar y la emitida no se renumera', () => {
    expect(NUMERO_LO_DA_EL_CRM).toMatch(/lo da el CRM/);
    expect(NUMERO_LO_DA_EL_CRM).toMatch(/hueco anterior, sin saltarte ninguno/);
    expect(NUMERO_LO_DA_EL_CRM).toMatch(/no se renumera/);
  });
});
