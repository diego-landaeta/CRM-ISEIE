// @vitest-environment jsdom
// CRM-ISEIE#1024, gemela de CRM#1433 (frontend/src/test/ventasCobradasDeMas1433.test.jsx).
// ISEIE no tiene un setup común de pruebas: el entorno y la limpieza, aquí.
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

// CRM-ISEIE#1024/CRM#1433 · La ficha de una venta cobrada de más: el aviso
// ofrece corregir el total, unir el cobro a otra venta o devolverlo; con más
// de un pago, manda a la acción fila por fila en la tabla de pagos.

vi.mock('@/shared/components/ui/portal', () => ({ default: ({ children }) => children }));

const venta = vi.hoisted(() => ({ actual: null }));
const otrasVentas = vi.hoisted(() => ({ actual: [] }));
const client = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: client, APP_BASE_URL: '' }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/modules/sales/components/RepartoVentaCard', () => ({ default: () => null }));
vi.mock('@/shared/lib/linksPago', async (original) => ({ ...(await original()), useLinksPagoEncendidos: () => false }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true, llevaEquipo: false }) }));

const { default: SaleDetailPage } = await import('@/modules/sales/pages/SaleDetailPage');

afterEach(cleanup);

const base = {
  id: 552, lead_id: 3, producto_contratado: 'Curso', importe_total: 500,
  fecha_conversion: '2026-10-12', fecha_compromiso_pago: null, metodo_pago: 'tarjeta',
  notas_pago: null, lead_nombre: 'Prueba', lead_email: 'p@test.com', proyecto_nombre: 'Campus',
  installments: [], items: [],
};

beforeEach(() => {
  client.get.mockReset();
  client.patch.mockReset();
  client.delete.mockReset();
  client.get.mockImplementation(async (url) => {
    if (url === '/conversions/by-lead/3') return { success: true, data: otrasVentas.actual };
    return { success: true, data: venta.actual };
  });
  client.patch.mockResolvedValue({ success: true, data: {} });
  client.delete.mockResolvedValue({ success: true, data: {} });
  otrasVentas.actual = [];
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});

function abrir() {
  return render(
    <MemoryRouter initialEntries={['/finanzas/ventas/552']}>
      <Routes><Route path="/finanzas/ventas/:id" element={<SaleDetailPage />} /></Routes>
    </MemoryRouter>,
  );
}

describe('CRM-ISEIE#1024 · un solo pago de más: el aviso trae las 3 acciones', () => {
  beforeEach(() => {
    venta.actual = {
      ...base, importe_pagado: 650, importe_pendiente: 0, importe_pagado_guardado: 650, cobrado_de_mas: 150,
      payments: [{ id: 9, importe: 650, fecha: '2026-12-01', notas: null, metodo: 'transferencia', cuota_numero: null }],
    };
  });

  it('corregir el total: guarda a mano el importe escrito', async () => {
    abrir();
    const aviso = await screen.findByRole('alert');
    fireEvent.click(within(aviso).getByRole('button', { name: 'Corregir el total' }));
    const input = screen.getByDisplayValue('500');
    fireEvent.change(input, { target: { value: '1200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(client.patch).toHaveBeenCalledWith('/conversions/552', { importe_total: 1200 }));
  });

  it('unir a otra venta: lista las otras ventas del mismo alumno y mueve el cobro con el comentario obligatorio', async () => {
    otrasVentas.actual = [{ id: 42, producto_contratado: 'Otro curso', importe_total: 300, importe_pagado: 0 }];
    abrir();
    const aviso = await screen.findByRole('alert');
    fireEvent.click(within(aviso).getByRole('button', { name: 'Unir a otra venta' }));
    const opcion = await screen.findByText('Otro curso');
    fireEvent.click(opcion.closest('label').querySelector('input[type="radio"]'));
    fireEvent.change(screen.getByPlaceholderText(/se apuntó el cobro/), { target: { value: 'Motivo de prueba' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mover el cobro' }));
    await waitFor(() => expect(client.patch).toHaveBeenCalledWith('/conversions/payments/9/mover/42', { comentario: 'Motivo de prueba' }));
  });

  it('devolver: confirma y reduce (o borra, si es íntegro) el pago que sobra', async () => {
    abrir();
    const aviso = await screen.findByRole('alert');
    fireEvent.click(within(aviso).getByRole('button', { name: 'Devolver' }));
    expect(window.confirm).toHaveBeenCalled();
    await waitFor(() => expect(client.patch).toHaveBeenCalledWith('/conversions/payments/9/devolver-exceso', {}));
  });
});

describe('CRM-ISEIE#1024 · con varios pagos, la acción es fila por fila', () => {
  beforeEach(() => {
    venta.actual = {
      ...base, importe_pagado: 650, importe_pendiente: 0, importe_pagado_guardado: 650, cobrado_de_mas: 150,
      payments: [
        { id: 9, importe: 500, fecha: '2026-12-01', notas: null, metodo: 'transferencia', cuota_numero: null },
        { id: 10, importe: 150, fecha: '2026-12-02', notas: null, metodo: 'transferencia', cuota_numero: null },
      ],
    };
  });

  it('el aviso no adivina cuál sobra: manda a la tabla', async () => {
    abrir();
    const aviso = await screen.findByRole('alert');
    expect(aviso.textContent).toMatch(/Usa «Unir a otra venta» o «Quitar»/);
    expect(within(aviso).queryByRole('button', { name: 'Devolver' })).toBeNull();
  });

  it('«Quitar» en la fila del pago que sobra lo borra', async () => {
    abrir();
    await screen.findByRole('alert');
    const fila = screen.getByText('150,00 €').closest('tr');
    fireEvent.click(within(fila).getByRole('button', { name: 'Quitar' }));
    await waitFor(() => expect(client.delete).toHaveBeenCalledWith('/conversions/payments/10'));
  });

   it('un pago con factura ya emitida no se puede mover ni quitar', async () => {
    venta.actual.payments[1] = {
      ...venta.actual.payments[1], factura_codigo: 'F-2026-9',
      cobro_bloqueo: 'Ese cobro tiene la factura F-2026-9. Anúlala antes de borrar el cobro.',
    };
    abrir();
    await screen.findByRole('alert');
    const fila = screen.getByText('150,00 €').closest('tr');
    expect(within(fila).getByRole('button', { name: 'Quitar' })).toBeDisabled();
    expect(within(fila).getByRole('button', { name: 'Unir a otra venta' })).toBeDisabled();
  });
});
