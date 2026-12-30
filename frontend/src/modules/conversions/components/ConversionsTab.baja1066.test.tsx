// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

/*
  CRM-ISEIE#1066 / CRM-ISEIE#1066 (Diego, 07/12/2026): «Dar de baja» en la ficha del
  cliente, en cada compra. Abre la misma tarjeta de baja que la ficha de la venta,
  y la compra que ya tiene baja lo enseña con una etiqueta.
*/

let ventas: unknown[] = [];
vi.mock('../api/conversions.api', () => ({
  conversionsApi: new Proxy({}, {
    get: (_t, nombre) => (nombre === 'byLead'
      ? () => Promise.resolve({ success: true, data: ventas })
      : () => Promise.resolve({ success: true, data: [] })),
  }),
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/modules/invoices/api/invoices.api', () => ({
  invoicesApi: new Proxy({}, { get: () => () => Promise.resolve({ success: true, data: [] }) }),
}));
vi.mock('@/modules/invoices/components/InvoiceButton', () => ({ default: () => null }));
vi.mock('@/modules/invoices/components/EmitirBorradorDialog', () => ({ default: () => null }));
vi.mock('@/modules/invoices/components/SendInvoiceDialog', () => ({ default: () => null }));
vi.mock('./ConversionDialog', () => ({ default: () => null }));
vi.mock('./PaymentDialog', () => ({ default: () => null }));
vi.mock('./RefundDialog', () => ({ default: () => null }));
vi.mock('./EditConversionDialog', () => ({ default: () => null }));
vi.mock('./InstallmentsDialog', () => ({ default: () => null }));
vi.mock('@/modules/sales/components/BajaAlumnoCard', () => ({
  default: ({ conversionId }: { conversionId: number }) => <div data-testid="tarjeta-baja">baja de la venta {conversionId}</div>,
}));

const { default: ConversionsTab } = await import('./ConversionsTab');
const venta = (extra = {}) => ({
  id: 77, lead_id: 5, project_id: 2, producto_contratado: 'Curso de prueba', importe_total: 300,
  importe_pagado: 100, metodo_pago: 'fraccionado', fecha_conversion: '2026-10-01', payments: [], ...extra,
});

afterEach(() => cleanup());

describe('ConversionsTab · dar de baja desde la ficha (CRM-ISEIE#1066)', () => {
  it('cada compra tiene «Dar de baja» y abre la tarjeta de su venta', async () => {
    ventas = [venta()];
    render(<ConversionsTab lead={{ id: 5 }} projectId={2} canManage />);
    fireEvent.click(await screen.findByRole('menuitem', { name: /Dar de baja/ }));
    expect(screen.getByRole('dialog', { name: /Baja del alumno: Curso de prueba/ })).toBeInTheDocument();
    expect(screen.getByTestId('tarjeta-baja')).toHaveTextContent('baja de la venta 77');
    // La X de arriba y «Cerrar» del pie: los dos cierran.
    for (const cual of [0, 1]) {
      if (cual) fireEvent.click(screen.getByRole('menuitem', { name: /Dar de baja/ }));
      fireEvent.click(screen.getAllByRole('button', { name: 'Cerrar' })[cual]);
      expect(screen.queryByTestId('tarjeta-baja')).not.toBeInTheDocument();
    }
  });

  it('Escape cierra el diálogo', async () => {
    ventas = [venta()];
    render(<ConversionsTab lead={{ id: 5 }} projectId={2} canManage />);
    fireEvent.click(await screen.findByRole('menuitem', { name: /Dar de baja/ }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('tarjeta-baja')).not.toBeInTheDocument();
  });

  it('una compra con baja lo enseña y el botón dice «Baja»', async () => {
    ventas = [venta({ baja_fecha: '2026-11-01' })];
    render(<ConversionsTab lead={{ id: 5 }} projectId={2} canManage />);
    expect(await screen.findByText('De baja')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^Baja$/ })).toBeInTheDocument();
  });

  it('una baja con fecha futura sale como «Baja programada»', async () => {
    ventas = [venta({ baja_fecha: '2099-01-01' })];
    render(<ConversionsTab lead={{ id: 5 }} projectId={2} canManage />);
    expect(await screen.findByText('Baja programada')).toBeInTheDocument();
  });
});
