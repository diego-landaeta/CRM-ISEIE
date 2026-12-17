// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';

/*
  CRM-ISEIE#1061 (gemela de CRM#1450, Diego 07/12/2026): la cola de facturación va
  por la hora del cargo en Stripe. Un cargo de las 7 que se apuntó después que
  otro de las 11 va primero, y la cola lo avisa. Si cuando llegó ya había salido
  la factura de un cobro posterior, también lo dice: esa no se renumera.
*/

const get = vi.fn();
vi.mock('@/shared/api/client', () => ({ default: { get: (...a: unknown[]) => get(...a), post: vi.fn() } }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/useConfirm', () => ({ useConfirm: () => vi.fn() }));

const { default: FacturacionAlDiaCard } = await import('./FacturacionAlDiaCard');

const base = { conversion_id: 1, fecha: '2026-12-05', importe: 100, producto: null, gestora: null, origen: 'stripe' as const };
let cola: unknown[] = [];

beforeEach(() => {
  get.mockReset();
  get.mockImplementation(async () => ({
    success: true,
    data: { al_dia_hasta: null, updated_at: null, pagos_sin_factura: cola.length, importe_sin_factura: 0, cola },
  }));
});

afterEach(cleanup);

describe('#1061 · la cola por la hora del cargo en Stripe', () => {
  it('cada cobro enseña su hora', async () => {
    cola = [
      { ...base, payment_id: 11, cliente: 'Alumna Siete', hora: '07:00', es_el_siguiente: true },
      { ...base, payment_id: 10, cliente: 'Alumna Once', hora: '11:00', es_el_siguiente: false },
    ];
    render(<FacturacionAlDiaCard projectId={9} />);
    const fila = (await screen.findByText('Alumna Siete')).closest('tr')!;
    expect(within(fila).getByText('07:00')).toHaveAttribute('title', 'Hora del cargo en Stripe (hora de España)');
    // El día del cobro, también en Latinoamérica (antes salía el 04: medianoche UTC).
    expect(within(fila).getByText('05 dic 2026')).toBeTruthy();
    // Sin avisos, no sale la nota.
    expect(screen.queryByTestId('avisos-orden-cola')).toBeNull();
  });

  it('«se adelanta»: etiqueta en la fila y la nota con el texto entero', async () => {
    const texto = 'Llegó al CRM después que el cobro de las 11:00 de Alumna Once, pero en Stripe es anterior: va primero.';
    cola = [
      { ...base, payment_id: 11, cliente: 'Alumna Siete', hora: '07:00', es_el_siguiente: true,
        se_adelanta: { payment_id: 10, texto } },
      { ...base, payment_id: 10, cliente: 'Alumna Once', hora: '11:00', es_el_siguiente: false },
    ];
    render(<FacturacionAlDiaCard projectId={9} />);
    const fila = (await screen.findByText('Alumna Siete')).closest('tr')!;
    expect(within(fila).getByText('Va antes: en Stripe es anterior')).toHaveAttribute('title', texto);
    const nota = screen.getByTestId('avisos-orden-cola');
    expect(nota).toHaveTextContent('La cola va por la hora del cargo en Stripe');
    expect(nota).toHaveTextContent(`Alumna Siete (05 dic 2026, 07:00): ${texto}`);
  });

  it('«llegó tarde»: dice qué factura ya salió y que no se renumera', async () => {
    const texto = 'Cuando llegó, ya estaba emitida la factura 0339, de un cobro posterior. Una factura emitida no se renumera: este cobro sale con el número siguiente.';
    cola = [{ ...base, payment_id: 12, cliente: 'Alumna Tarde', hora: '09:15', es_el_siguiente: true,
      factura_posterior: { numero: '0339', texto } }];
    render(<FacturacionAlDiaCard projectId={9} />);
    expect(await screen.findByText('Llegó tarde: la 0339 ya salió')).toBeTruthy();
    expect(screen.getByTestId('avisos-orden-cola')).toHaveTextContent('no se renumera');
  });

  it('con más de tres avisos, la nota enseña tres y cuenta el resto', async () => {
    cola = [1, 2, 3, 4, 5].map((i) => ({ ...base, payment_id: i, cliente: `Alumna ${i}`, hora: '10:00', es_el_siguiente: i === 1,
      se_adelanta: { payment_id: 99, texto: 'va primero.' } }));
    render(<FacturacionAlDiaCard projectId={9} />);
    const nota = await screen.findByTestId('avisos-orden-cola');
    expect(within(nota).getAllByRole('listitem')).toHaveLength(3);
    expect(nota).toHaveTextContent('Y 2 más');
  });
});
