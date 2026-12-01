// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

/*
  CRM-ISEIE#914 (gemela de CRM#1301) · «Devolver a la cola de facturación»: la factura mal emitida y sin
  enviar, la última de su serie, se borra con su motivo y su cobro vuelve a la
  cola. Si no es la última, el botón no sale y una frase pide a administración
  que la anule.
*/

const post = vi.fn();
vi.mock('@/shared/api/client', () => ({ default: { post: (...a: unknown[]) => post(...a) } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { default: DevolverAColaDialog, devolverAColaEstado, NO_ES_LA_ULTIMA } = await import('@/modules/invoices/components/DevolverAColaDialog');
const { textoDatosFiscales, necesitaPersona } = await import('@/modules/invoices/lib/datosFiscalesCola');

const FACTURA = {
  id: 9, codigo: 'ISEIE-2026/0325', ano: 2026, numero: 325, fecha_emision: '2026-11-30', fecha_pago: '2026-11-30',
  cliente_nombre: 'Ana', cliente_nif: '000000', cliente_email: null, total: 121, iva_pct: 21,
  estado: 'pagada' as const, sent_at: null, tipo: 'normal' as const, anulada_at: null,
  es_ultima_de_serie: true, tiene_abono: false, en_mi_alcance: true,
};

beforeEach(() => { post.mockReset(); });
afterEach(() => { cleanup(); });

describe('#914 · cuándo se ofrece', () => {
  it('sin enviar, con cobro, de sus ventas y la última: sale el botón', () => {
    expect(devolverAColaEstado(FACTURA)).toBe('si');
  });
  it('no es la última: no sale, sale la frase', () => {
    expect(devolverAColaEstado({ ...FACTURA, es_ultima_de_serie: false })).toBe('no_es_la_ultima');
    expect(NO_ES_LA_ULTIMA).toMatch(/administración que la anule/);
  });
  it('enviada, anulada, con abono, de otra gestora, un abono, una proforma o un borrador: nada', () => {
    expect(devolverAColaEstado({ ...FACTURA, sent_at: '2026-11-30' })).toBeNull();
    expect(devolverAColaEstado({ ...FACTURA, estado: 'enviada' })).toBeNull();
    expect(devolverAColaEstado({ ...FACTURA, anulada_at: '2026-11-30' })).toBeNull();
    expect(devolverAColaEstado({ ...FACTURA, tiene_abono: true })).toBeNull();
    expect(devolverAColaEstado({ ...FACTURA, en_mi_alcance: false })).toBeNull();
    expect(devolverAColaEstado({ ...FACTURA, tipo: 'rectificativa' })).toBeNull();
    expect(devolverAColaEstado({ ...FACTURA, tipo: 'proforma' })).toBeNull();
    expect(devolverAColaEstado({ ...FACTURA, estado: 'borrador', numero: null })).toBeNull();
  });
});

describe('#914 · el diálogo', () => {
  it('sin motivo no deja; con motivo llama a la ruta y avisa', async () => {
    post.mockResolvedValue({ success: true, data: { id: 9, codigo: FACTURA.codigo, numero: 325 } });
    const onDevuelta = vi.fn();
    render(<DevolverAColaDialog invoice={FACTURA} onClose={vi.fn()} onDevuelta={onDevuelta} />);
    const boton = screen.getByRole('button', { name: /Devolver a la cola/ }) as HTMLButtonElement;
    expect(boton.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'NIF a 000000' } });
    expect(boton.disabled).toBe(false);
    fireEvent.click(boton);
    await waitFor(() => expect(onDevuelta).toHaveBeenCalled());
    expect(post).toHaveBeenCalledWith('/invoices/9/devolver-a-cola', { motivo: 'NIF a 000000' });
  });

  it('si el servidor dice que no (salió otra entretanto): lo explica y no deja seguir', async () => {
    post.mockRejectedValue({ status: 409, data: { code: 'NO_SE_PUEDE_DEVOLVER', error: 'La ISEIE-2026/0325 no es la última de su serie. Pide a administración que la anule.' } });
    render(<DevolverAColaDialog invoice={FACTURA} onClose={vi.fn()} onDevuelta={vi.fn()} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Mal emitida' } });
    fireEvent.click(screen.getByRole('button', { name: /Devolver a la cola/ }));
    expect(await screen.findByText(/no es la última de su serie/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Devolver a la cola/ })).toBeNull();
  });
});

describe('#914 · en la cola, la devuelta sale «En pausa»', () => {
  it('la automática de su venta, en pausa hasta corregir los datos', () => {
    const d = { estado: 'revision' as const, caduca_at: null, sale_sola: false, motivo_codigo: 'DEVUELTA_A_COLA', motivo: 'En pausa: corrige los datos y emítela' };
    expect(textoDatosFiscales(d)).toBe('En pausa: corrige los datos y emítela');
    expect(necesitaPersona(d)).toBe(true);
    // Una revisión de siempre sigue diciendo lo de siempre.
    expect(textoDatosFiscales({ ...d, motivo_codigo: 'REVISION' })).toBe('Revisar datos: no sale sola');
  });
});
