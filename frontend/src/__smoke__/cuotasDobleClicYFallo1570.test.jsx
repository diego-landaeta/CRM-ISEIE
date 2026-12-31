// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom/vitest';

/** Un doble clic no manda el plan dos veces, y si «Por cobrar» no carga, se dice (CRM#1570). */
const api = vi.hoisted(() => ({ listInstallments: vi.fn(), generateInstallments: vi.fn(), update: vi.fn(), receivable: vi.fn() }));
const ctx = vi.hoisted(() => ({ activeProject: { id: 2 }, activeIssuerId: null, projects: [], user: { role: 'admin' } }));
vi.mock('@/modules/conversions/api/conversions.api', () => ({ conversionsApi: api }));
vi.mock('@/modules/accounting/api/accounting.api', () => ({ accountingApi: { receivable: api.receivable } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('react-router-dom', async (o) => ({ ...(await o()), useNavigate: () => vi.fn() }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ctx }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ctx }));
vi.mock('@/shared/hooks/useAmbito', () => ({ useProyectosDelAmbito: () => [] }));
vi.mock('@/shared/components/ui/VerRecorrido', () => ({ default: () => null }));

import InstallmentsDialog from '@/modules/conversions/components/InstallmentsDialog';
import ReceivablePage from '@/modules/accounting/pages/ReceivablePage';

beforeEach(() => {
  vi.clearAllMocks();
  api.listInstallments.mockResolvedValue({ success: true, data: [] });
  api.update.mockResolvedValue({ success: true });
});
afterEach(() => cleanup());

describe('Guardar cuotas', () => {
  const conversion = { id: 7, importe_total: 900, importe_pagado: 0, metodo_pago: 'tarjeta' };
  it('un doble clic crea el plan una sola vez', async () => {
    let acaba;
    api.generateInstallments.mockReturnValue(new Promise((r) => { acaba = r; }));
    render(<InstallmentsDialog conversion={conversion} onClose={vi.fn()} onSaved={vi.fn()} />);
    const b = await screen.findByRole('button', { name: /Guardar cuotas/ });
    b.click(); b.click();
    await waitFor(() => expect(screen.getByRole('button', { name: /Guardando/ })).toBeDisabled());
    acaba({ success: true });
    await waitFor(() => expect(api.listInstallments).toHaveBeenCalledTimes(2));
    expect(api.generateInstallments).toHaveBeenCalledTimes(1);
  });
  it('el botón no sale antes que las cuotas: pulsado nada más pintarse, manda el plan', async () => {
    api.generateInstallments.mockResolvedValue({ success: true });
    const pulsado = new Promise((listo) => {
      const mira = new MutationObserver(() => {
        const b = [...document.querySelectorAll('button')].find((x) => /Guardar cuotas/.test(x.textContent));
        if (!b) return;
        mira.disconnect();
        b.click(); b.click();
        listo();
      });
      mira.observe(document.body, { childList: true, subtree: true });
    });
    render(<InstallmentsDialog conversion={conversion} onClose={vi.fn()} onSaved={vi.fn()} />);
    await pulsado;
    await waitFor(() => expect(api.generateInstallments).toHaveBeenCalledTimes(1));
    expect(api.generateInstallments.mock.calls[0][1].installments).toHaveLength(3);
  });
  it('si falla, se puede volver a intentar', async () => {
    api.generateInstallments.mockRejectedValueOnce(new Error('caído')).mockResolvedValue({ success: true });
    render(<InstallmentsDialog conversion={conversion} onClose={vi.fn()} onSaved={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Guardar cuotas/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Guardar cuotas/ })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /Guardar cuotas/ }));
    await waitFor(() => expect(api.generateInstallments).toHaveBeenCalledTimes(2));
  });
});

describe('Si el plan no se puede leer', () => {
  const conversion = { id: 7, importe_total: 900, importe_pagado: 0, metodo_pago: 'fraccionado' };
  it.each([['la red falla', () => Promise.reject(new Error('caído'))], ['el servidor dice que no', () => Promise.resolve({ success: false })]])(
    '%s: lo dice y no deja crear otro encima', async (_, responde) => {
      api.listInstallments.mockImplementationOnce(responde)
        .mockResolvedValue({ success: true, data: [{ id: 1, numero: 1, importe_previsto: 900, fecha_vencimiento: '2027-01-15', fecha_cobro: null }] });
      render(<InstallmentsDialog conversion={conversion} onClose={vi.fn()} onSaved={vi.fn()} />);
      expect(await screen.findByRole('alert')).toHaveTextContent('No se han podido cargar las cuotas');
      expect(screen.queryByRole('button', { name: /Guardar cuotas/ })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
      expect(await screen.findByText('Cuotas programadas:')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(api.generateInstallments).not.toHaveBeenCalled();
    });
});

describe('Cuentas por cobrar', () => {
  const vacio = { success: true, data: { items: [], gestoras: [], resumen: { total_pendiente: 0, total_vencido: 0, count: 0, count_vencidas: 0 } } };
  it('si la carga falla lo dice, sin «Nada por cobrar» ni ceros, y deja reintentar', async () => {
    api.receivable.mockRejectedValueOnce(new Error('caído')).mockResolvedValue(vacio);
    render(<MemoryRouter><ReceivablePage /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent('No se han podido cargar los cobros');
    expect(screen.queryByText('Nada por cobrar')).toBeNull();
    expect(screen.queryByText('Total pendiente')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Nada por cobrar')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
