// @vitest-environment jsdom
// Gemela de CRM#1338 (CRM-ISEIE#952). ISEIE no tiene un setup común de pruebas: el entorno,
// los matchers de jest-dom y la limpieza entre pruebas se ponen aquí.
import '@testing-library/jest-dom/vitest';
import { afterEach as despuesDeCada } from 'vitest';
import { cleanup as limpiar } from '@testing-library/react';
despuesDeCada(() => limpiar());
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

/**
 * CRM#1338 · Qué documento sale al cobrar y cuál tiene cada cuota.
 *
 *   · «Cobrar cuota» / «Registrar abono»: antes de guardar dice lo que contesta
 *     el servidor (factura N por X €, va con la proforma, o no sale y por qué),
 *     y vuelve a preguntar al cambiar el importe;
 *   · la ficha de la venta: su factura (abre el PDF), la proforma, «Emitir
 *     factura» si está cobrada sin ella (con «Emitir desde la cola»), «en la cola»
 *     si no, y nada que hacer si la cuota está pendiente.
 */

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: api }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
const pdf = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/modules/invoices/api/invoices.api', () => ({ invoicesApi: { openPdf: pdf } }));
vi.mock('@/modules/invoices/components/EmitirFacturaCobro', () => ({
  default: ({ paymentId }) => <div data-testid="emitir-de-verdad">emitir el cobro {paymentId}</div>,
}));

const { default: DocumentoAlCobrar, espera } = await import('@/modules/conversions/components/DocumentoAlCobrar');
const { default: DocumentoCuota } = await import('@/modules/sales/components/DocumentoCuota');

beforeEach(() => {
  api.get.mockReset();
  pdf.mockClear();
  espera.ms = 0;
});

describe('antes de guardar el cobro', () => {
  it('dice la factura que sale, con su número y su importe, y qué hacer', async () => {
    api.get.mockResolvedValue({ success: true, data: {
      documento: 'factura', cuando: 'ya', titulo: 'Al guardar sale la factura 2026/0124 por 307,50 €',
      porque: 'Sale sola con los datos fiscales de Ana.', que_hacer: 'Queda «Por enviar».', numero_previsto: '2026/0124',
    } });
    render(<DocumentoAlCobrar conversionId={540} importe={307.5} fecha="2026-12-02" />);
    const nota = await screen.findByTestId('documento-al-cobrar');
    expect(nota).toHaveTextContent('Al guardar sale la factura 2026/0124 por 307,50 €');
    expect(nota).toHaveTextContent('Queda «Por enviar».');
    expect(nota.dataset.documento).toBe('factura');
    expect(api.get).toHaveBeenCalledWith('/conversions/540/documento-al-cobrar?importe=307.5&fecha=2026-12-02');
  });

  it('al cambiar el importe vuelve a preguntar; sin importe no pregunta', async () => {
    api.get.mockResolvedValue({ success: true, data: { documento: 'ninguno', cuando: 'a_mano', titulo: 'Al guardar no sale factura todavía', porque: 'En este campus…', que_hacer: null, numero_previsto: null } });
    const { rerender } = render(<DocumentoAlCobrar conversionId={540} importe={300} />);
    await screen.findByTestId('documento-al-cobrar');
    rerender(<DocumentoAlCobrar conversionId={540} importe={150} />);
    await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/conversions/540/documento-al-cobrar?importe=150'));
    api.get.mockClear();
    rerender(<DocumentoAlCobrar conversionId={540} importe={0} />);
    await waitFor(() => expect(screen.queryByTestId('documento-al-cobrar')).toBeNull());
    expect(api.get).not.toHaveBeenCalled();
  });

  it('si el servidor no contesta, no enseña nada (el cobro se guarda igual)', async () => {
    api.get.mockRejectedValue(new Error('caído'));
    render(<DocumentoAlCobrar conversionId={540} importe={300} />);
    await waitFor(() => expect(screen.queryByTestId('documento-al-cobrar-mirando')).toBeNull());
    expect(screen.queryByTestId('documento-al-cobrar')).toBeNull();
  });
});

describe('el documento de cada cuota en la ficha', () => {
  it('su factura abre el PDF', () => {
    render(<DocumentoCuota conversionId={540} doc={{ cuota_id: 1, tipo: 'factura', factura: { id: 77, codigo: '2026/0101' }, texto: 'Factura 2026/0101', accion: null }} />);
    fireEvent.click(screen.getByRole('button', { name: /Factura 2026\/0101/ }));
    expect(pdf).toHaveBeenCalledWith(77);
  });

  it('cobrada sin factura y con permiso: «Emitir factura» la emite aquí, con el cobro de esa cuota', () => {
    render(<DocumentoCuota conversionId={540} doc={{ cuota_id: 1, tipo: 'sin_factura', factura: null, texto: 'Sin factura', payment_id: 901, accion: 'emitir' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Emitir factura' }));
    expect(screen.getByTestId('emitir-de-verdad')).toHaveTextContent('emitir el cobro 901');
  });

  it('con proforma y cobrada: «Emitir factura (desde la proforma)», nunca «Cobrada»', () => {
    render(<DocumentoCuota conversionId={540} doc={{ cuota_id: 1, tipo: 'proforma', factura: { id: 5, codigo: '2026/0090' }, texto: 'Proforma 2026/0090 (por el total)', payment_id: 901, accion: 'emitir' }} />);
    expect(screen.getByRole('button', { name: /Proforma 2026\/0090/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Emitir factura (desde la proforma)' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cobrada/ })).toBeNull();
  });

  it('sin permiso, dice que la emite administración; pendiente, que no lleva documento', () => {
    const { unmount } = render(<DocumentoCuota conversionId={540} doc={{ cuota_id: 1, tipo: 'sin_factura', factura: null, texto: 'Sin factura', payment_id: 901, accion: 'en_cola' }} />);
    expect(screen.getByText('En la cola de facturación: la emite administración.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    render(<DocumentoCuota conversionId={540} doc={{ cuota_id: 2, tipo: 'pendiente', factura: null, texto: 'Sin factura hasta que se cobre', accion: null }} />);
    expect(screen.getByText('Sin factura hasta que se cobre')).toBeInTheDocument();
  });

  it('la primera fila lleva los anclajes del recorrido «Cuotas y facturas»', () => {
    const { container } = render(<DocumentoCuota primera conversionId={540} doc={{ cuota_id: 1, tipo: 'sin_factura', factura: null, texto: 'Sin factura', payment_id: 901, accion: 'emitir' }} />);
    expect(container.querySelector('[data-recorrido="cuota-documento"]')).not.toBeNull();
    expect(container.querySelector('[data-recorrido="cuota-documento-accion"]')).not.toBeNull();
  });
});
