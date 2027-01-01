// @vitest-environment jsdom
// Sin jest-dom: la misma prueba en los dos CRM.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

/*
  01/01/2027 · «Facturación 2026» y «Facturación 2027»: los dos botones encima de
  la lista, con su número siguiente, y el año de cada cobro del 30 y 31 de diciembre.
*/
const get = vi.fn();
const post = vi.fn();
vi.mock('@/shared/api/client', () => ({ default: { get: (...a) => get(...a), post: (...a) => post(...a) }, APP_BASE_URL: '' }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { default: AnoFacturacion } = await import('@/modules/invoices/components/AnoFacturacion');
const { default: FacturacionAlDiaCard } = await import('@/modules/invoices/components/FacturacionAlDiaCard');
const { default: EmitirFacturaCobro } = await import('@/modules/invoices/components/EmitirFacturaCobro');
const { anosDeFacturacion, anoDelPeriodo } = await import('@/modules/invoices/lib/anoFacturacion');
const [A, B] = anosDeFacturacion();
const fila = (id, fecha, anos) => ({ payment_id: id, conversion_id: id, fecha, importe: 100, cliente: `Persona ${id}`, producto: null,
  gestora: null, origen: 'stripe', es_el_siguiente: true, anos_factura: anos });

beforeEach(() => {
  get.mockReset(); post.mockReset();
  get.mockImplementation(async (url) => {
    if (url.includes('/siguiente-numero')) {
      const ano = Number(new URLSearchParams(url.split('?')[1]).get('ano')) || B;
      return { success: true, data: { ano, serie: 'X', siguiente: ano === A ? 1172 : 1, codigo: `${ano}/${ano === A ? '1172' : '0001'}`, huecos: [] } };
    }
    if (url.startsWith('/invoices/cola/venta/')) return { success: true, data: { project_id: 5, facturas: [], cobros: [fila(1, `${A}-12-31`, [A, B])] } };
    return { success: true, data: { pagos_sin_factura: 2, importe_sin_factura: 200, cola: [fila(1, `${A}-12-31`, [A, B]), fila(2, `${B}-01-01`, [B])] } };
  });
  post.mockResolvedValue({ success: true, data: { codigo: 'X' } });
});
afterEach(cleanup);

describe('los dos años, encima de la lista', () => {
  it('el año es el de España y solo cuenta el año entero', () => {
    expect(anosDeFacturacion(new Date('2026-12-31T23:30:00Z'))).toEqual([2026, 2027]);
    expect(anoDelPeriodo({ from: '2026-01-01', to: '2026-12-31' })).toBe(2026);
    expect(anoDelPeriodo({ from: '2026-01-01', to: '2026-06-30' })).toBeNull();
    expect(anoDelPeriodo({ from: '', to: '' })).toBeNull();
  });
  it('elegir uno pone su periodo; volver a pulsarlo lo quita; y se ve el número de cada uno', async () => {
    const alElegir = vi.fn();
    const { rerender } = render(<AnoFacturacion periodo={{ from: '', to: '' }} alElegir={alElegir} projectId={5} />);
    expect(await screen.findByText(`${A}/1172`)).toBeTruthy();
    expect(screen.getByText(`${B}/0001`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: `Facturación ${A}` }));
    expect(alElegir).toHaveBeenLastCalledWith({ from: `${A}-01-01`, to: `${A}-12-31` });
    rerender(<AnoFacturacion periodo={{ from: `${A}-01-01`, to: `${A}-12-31` }} alElegir={alElegir} projectId={5} />);
    const b = screen.getByRole('button', { name: `Facturación ${A}` });
    expect(b.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText(`${B}/0001`)).toBeNull();
    fireEvent.click(b);
    expect(alElegir).toHaveBeenLastCalledWith({ from: '', to: '' });
  });
  it('sin un campus, los botones salen igual y no se pide ningún número', () => {
    render(<AnoFacturacion periodo={{ from: '', to: '' }} alElegir={vi.fn()} projectId={-1} />);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(get).not.toHaveBeenCalled();
  });
});

async function emitir(indice) {
  fireEvent.click(screen.getAllByRole('button', { name: 'Generar factura' })[indice]);
  // En MultiCRM se pide antes el número; en ISEIE sale directa.
  await waitFor(() => expect(post.mock.calls.length || screen.queryByRole('button', { name: 'Emitir la factura' })).toBeTruthy());
  const ok = screen.queryByRole('button', { name: 'Emitir la factura' });
  if (ok) fireEvent.click(ok);
  await waitFor(() => expect(post).toHaveBeenCalled());
  return post.mock.calls[0][1];
}

describe('el año de cada cobro de la cola', () => {
  it('solo el del 31 elige año, y sale el suyo', async () => {
    render(<FacturacionAlDiaCard projectId={5} />);
    expect((await screen.findAllByLabelText('Año de la factura')).map((s) => s.value)).toEqual([String(A)]);
    expect(await emitir(0)).toMatchObject({ paymentId: 1, ano: A });
  });
  it('pasado al año nuevo, viaja el nuevo', async () => {
    render(<FacturacionAlDiaCard projectId={5} />);
    fireEvent.change(await screen.findByLabelText('Año de la factura'), { target: { value: String(B) } });
    expect(await emitir(0)).toMatchObject({ paymentId: 1, ano: B });
  });
  it('el de enero va sin año: el de hoy', async () => {
    render(<FacturacionAlDiaCard projectId={5} />);
    await screen.findByLabelText('Año de la factura');
    const d = await emitir(1);
    expect(d.paymentId).toBe(2);
    expect('ano' in d).toBe(false);
  });
  it('«Emitir ya»: cambiar el año cambia el número que se propone', async () => {
    render(<EmitirFacturaCobro conversionId={1} />);
    expect((await screen.findByLabelText('Número de la factura')).value).toBe('1172');
    fireEvent.change(screen.getByLabelText('Año de la factura'), { target: { value: String(B) } });
    await waitFor(() => expect(screen.getByLabelText('Número de la factura').value).toBe('1'));
    fireEvent.click(screen.getByRole('button', { name: /Emitir ya/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/invoices/cola/generar', expect.objectContaining({ ano: B, numero: 1 })));
  });
});
