// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom/vitest';

/*
  CRM#1339 (Soporte ISEIE #10, 27/11): la cuota 4 quedó cobrada dos veces. Entró por
  Stripe un cargo que no se enlazó a la venta y, al día siguiente, la gestora pulsó
  «Marcar pagada» sin ver nada. Ahora la cuota lo dice, y apuntarla a mano pide
  revisarlo y confirmarlo.
*/

const api = vi.hoisted(() => ({ listInstallments: vi.fn(), payInstallment: vi.fn(), toast: vi.fn() }));
vi.mock('@/modules/conversions/api/conversions.api', () => ({ conversionsApi: api }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: api.toast }));
vi.mock('@/modules/conversions/components/DocumentoAlCobrar', () => ({ default: () => null }));
vi.mock('@/modules/invoices/components/EmitirFacturaCobro', () => ({ default: () => null }));
vi.mock('@/shared/components/ui/useConfirm', () => ({ useConfirm: () => vi.fn() }));

import InstallmentsDialog from '@/modules/conversions/components/InstallmentsDialog';

const conversion = { id: 547, importe_total: 600, importe_pagado: 450, metodo_pago: 'fraccionado' };
const cuota = (extra = {}) => ({ id: 40, numero: 4, importe_previsto: 150, fecha_vencimiento: '2026-11-25', fecha_cobro: null, ...extra });
const abrir = async () => {
  render(<MemoryRouter><InstallmentsDialog conversion={conversion} onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
  return screen.findByRole('button', { name: 'Marcar pagada' });
};

describe('Cuota que puede estar ya pagada por Stripe (#1339)', () => {
  beforeEach(() => { vi.clearAllMocks(); api.payInstallment.mockResolvedValue({ success: true, data: {} }); });
  afterEach(() => cleanup());

  it('la cuota lo dice, y apuntarla a mano pide revisarlo y confirmarlo', async () => {
    api.listInstallments.mockResolvedValue({ success: true, data: [cuota({ posible_stripe: { cargo_id: 77, importe: 150, fecha: '2026-11-25T10:00:00Z' } })] });
    const marcar = await abrir();
    expect(screen.getByTestId('posible-stripe')).toHaveTextContent('¿Ya pagada por Stripe?');
    fireEvent.click(marcar);
    const aviso = screen.getByTestId('aviso-posible-stripe');
    expect(aviso).toHaveTextContent('Puede que ya esté pagada por Stripe');
    expect(aviso).toHaveTextContent('150,00');
    expect(within(aviso).getByRole('link', { name: 'Revisarlo en Conciliación' })).toHaveAttribute('href', '/accounting/conciliacion/cargos-stripe');
    const guardar = screen.getAllByRole('button').find((b) => /^(Cobrar|Guardar|Confirmar|Registrar)/.test(b.textContent || '') && b.closest('[role="dialog"]')?.textContent?.includes('Cobrar cuota'));
    expect(guardar).toBeDisabled();
    fireEvent.click(within(aviso).getByRole('checkbox'));
    expect(guardar).toBeEnabled();
  });

  it('sin cargo de Stripe, como siempre: ni aviso ni casilla', async () => {
    api.listInstallments.mockResolvedValue({ success: true, data: [cuota({ posible_stripe: null })] });
    fireEvent.click(await abrir());
    expect(screen.queryByTestId('posible-stripe')).not.toBeInTheDocument();
    expect(screen.queryByTestId('aviso-posible-stripe')).not.toBeInTheDocument();
  });

  it('la cuota pagada por Stripe lo dice', async () => {
    api.listInstallments.mockResolvedValue({ success: true, data: [
      cuota({ id: 41, numero: 3, fecha_cobro: '2026-10-25', importe_cobrado: 150, pago_metodo: 'tarjeta_stripe' }),
      cuota(),
    ] });
    await abrir();
    expect(screen.getByText(/Pagada por Stripe el/)).toBeInTheDocument();
  });
});
