// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

/*
  CRM-ISEIE#1025 · «Facturas por revisar»: facturas con un abono por el
  total pero sin marcar anuladas (el hueco histórico). Un clic en «Marcar
  como Anulada» llama al callback con el id y el código; la pantalla hace
  la llamada real y el refresco (ver InvoicesPage.tsx).
*/

const { default: FacturasPorRevisar } = await import('./FacturasPorRevisar');

const ITEM = { id: 42, codigo: `${new Date().getFullYear()}/0099`, total: 121, fecha_emision: '2026-12-01', cliente_nombre: 'Ana', abonado: -121 };

afterEach(() => { cleanup(); });

describe('#1025 · bloque de revisión', () => {
  it('sin facturas pendientes, no se muestra', () => {
    const { container } = render(<FacturasPorRevisar items={[]} onMarcar={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it('muestra la fila y al marcar llama al callback con el id y el código', () => {
    const onMarcar = vi.fn();
    render(<FacturasPorRevisar items={[ITEM]} onMarcar={onMarcar} />);
    expect(screen.getByText(ITEM.codigo)).toBeTruthy();
    expect(screen.getByText('Ana')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Marcar como Anulada/ }));
    expect(onMarcar).toHaveBeenCalledWith(42, ITEM.codigo);
  });

  it('sin código, usa «#id»', () => {
    render(<FacturasPorRevisar items={[{ ...ITEM, codigo: null }]} onMarcar={vi.fn()} />);
    expect(screen.getByText('#42')).toBeTruthy();
  });
});