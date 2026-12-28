// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

/*
  CRM-ISEIE#858 (gemela CRM#1230) · revisión de Diego (28/11). Apuntar un cobro
  en una venta con la comisión de la gestora ya pagada no la sube, y el servidor
  devuelve `aviso`. Tiene que verse en pantalla, como al borrar un cobro: una
  advertencia «Comisión ya pagada», no un éxito callado. Vale para «Registrar
  abono» y para la proforma «Cobrada», que entran por el mismo `addPayment`.
*/

vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }) => children }));
vi.mock('@/shared/hooks/useDialogA11y', () => ({ useEscapeKey: () => {} }));

const addPaymentMock = vi.fn();
vi.mock('@/modules/conversions/api/conversions.api', () => ({
  conversionsApi: { addPayment: (...a) => addPaymentMock(...a) },
}));
const cobrarProformaMock = vi.fn();
vi.mock('@/modules/invoices/api/invoices.api', () => ({
  invoicesApi: { cobrarProforma: (...a) => cobrarProformaMock(...a) },
}));
const toastMock = vi.fn();
vi.mock('@/shared/hooks/useToast', () => ({ toast: (...a) => toastMock(...a) }));
// El paso de después (emitir la factura del cobro) no es de esta prueba.
vi.mock('@/modules/invoices/components/EmitirFacturaCobro', () => ({ default: () => null, QueEsCadaUna: () => null }));
vi.mock('@/shared/components/ui/useConfirm', () => ({ useConfirm: () => vi.fn() }));

import PaymentDialog from '@/modules/conversions/components/PaymentDialog';
import CobrarProformaDialog from '@/modules/invoices/components/CobrarProformaDialog';

const AVISO = 'La comisión de la gestora de esta venta ya está pagada (10,00 €, el 20/11/2026): '
  + 'con este cobro le corresponderían 20,00 €, y no se ha subido. Regularízala a mano si hace falta.';
const venta = { id: 42, importe_total: 1000, importe_pagado: 300, producto_contratado: 'Master IA' };
const advertencia = () => toastMock.mock.calls.map(([t]) => t).filter((t) => t.title === 'Comisión ya pagada');

async function registrar(respuesta) {
  addPaymentMock.mockResolvedValue(respuesta);
  const { container } = render(<PaymentDialog open onClose={vi.fn()} conversion={venta} onPaid={vi.fn()} />);
  fireEvent.change(container.querySelector('input[type="number"]'), { target: { value: '100' } });
  fireEvent.submit(container.querySelector('form'));
  await waitFor(() => expect(addPaymentMock).toHaveBeenCalled());
  await waitFor(() => expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ title: 'Pago registrado' })));
}

describe('aviso de comisión ya pagada al apuntar un cobro', () => {
  beforeEach(() => { addPaymentMock.mockReset(); cobrarProformaMock.mockReset(); toastMock.mockReset(); });

  it('«Registrar abono»: el aviso del servidor sale como advertencia', async () => {
    await registrar({ success: true, data: { payment: { id: 7 }, aviso: AVISO } });
    expect(advertencia()).toEqual([expect.objectContaining({ description: AVISO, variant: 'warning' })]);
  });

  it('«Registrar abono» sin aviso: solo el «Pago registrado» de siempre', async () => {
    await registrar({ success: true, data: { payment: { id: 7 }, aviso: null } });
    expect(advertencia()).toEqual([]);
  });

  it('proforma «Cobrada»: el aviso también sale', async () => {
    cobrarProformaMock.mockResolvedValue({ success: true, data: { id: 5, estado: 'emitida', aviso: AVISO } });
    const factura = { id: 5, codigo: '2026/0001', cliente_nombre: 'Alumno', conversion_id: 42, total: 100, pendiente_de_la_venta: 100 };
    render(<CobrarProformaDialog invoice={factura} onClose={vi.fn()} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Apuntar cobro y facturar/ }));
    await waitFor(() => expect(cobrarProformaMock).toHaveBeenCalled());
    await waitFor(() => expect(advertencia()).toEqual([expect.objectContaining({ description: AVISO, variant: 'warning' })]));
  });
});
