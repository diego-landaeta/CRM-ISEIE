// @vitest-environment jsdom
// Sin jest-dom: la misma prueba en los dos CRM (en ISEIE no está instalado).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

/*
  CRM-ISEIE#1065 (gemela CRM#1454, Diego 07/12/2026): al registrar un pago, si
  su factura iría después de un número que falta en la serie, se dice ANTES de
  guardar, debajo de lo que va a salir.
*/

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: api }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { default: DocumentoAlCobrar, espera } = await import('@/modules/conversions/components/DocumentoAlCobrar');

const BASE = { documento: 'factura', cuando: 'ya', titulo: 'Al guardar sale la factura 2026/0341 por 300,00 €', porque: null, que_hacer: null, numero_previsto: '2026/0341' };

beforeEach(() => { api.get.mockReset(); espera.ms = 0; });
afterEach(cleanup);

describe('#1454 · el hueco, antes de guardar el cobro', () => {
  it('con hueco: se dice debajo, con el número que falta', async () => {
    const texto = 'En la serie falta la 2026/0339: la factura de este cobro saldría después del hueco. Si ese número es el de este cobro, emítela con él desde la cola; si no, avisa a administración antes.';
    api.get.mockResolvedValue({ success: true, data: { ...BASE, hueco_antes: { numeros: ['2026/0339'], texto } } });
    render(<DocumentoAlCobrar conversionId={540} importe={300} />);
    const aviso = await screen.findByTestId('documento-al-cobrar-hueco');
    expect(aviso.textContent).toContain(texto);
  });

  it('sin hueco: no sale nada de más', async () => {
    api.get.mockResolvedValue({ success: true, data: BASE });
    render(<DocumentoAlCobrar conversionId={540} importe={300} />);
    await screen.findByTestId('documento-al-cobrar');
    expect(screen.queryByTestId('documento-al-cobrar-hueco')).toBeNull();
  });
});
