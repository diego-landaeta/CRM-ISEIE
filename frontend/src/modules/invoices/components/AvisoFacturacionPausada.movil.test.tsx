// @vitest-environment jsdom
// En el móvil, el aviso cerrado deja solo el texto y «Ver los errores»; y nada de «error(es)».
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get, post: vi.fn() } }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
import AvisoFacturacionPausada from './AvisoFacturacionPausada';

const con = (n: number) => get.mockResolvedValue({ success: true, data: {
  activa: true, pausada: true, cola: { cobros: 1, importe: 100 },
  pausa: { id: 1, pausada_at: '2026-11-26T20:41:00Z', motivo: 'Facturas sin datos', incidencias: Array.from({ length: n }, (_, i) => ({ tipo: 'x', texto: `Error ${i}` })) },
} });
const pinta = () => render(<MemoryRouter><AvisoFacturacionPausada /></MemoryRouter>);

describe('El aviso de la facturación pausada', () => {
  beforeEach(() => get.mockReset());
  afterEach(cleanup);

  it('cerrado, los otros dos botones no salen en el móvil; al abrir, sí', async () => {
    con(6); pinta();
    const ver = await screen.findByRole('button', { name: 'Ver los 6 errores' });
    const arreglado = screen.getByRole('button', { name: /Marcar como solucionado/ });
    const ir = screen.getByRole('link', { name: 'Ir a Facturación' });
    for (const b of [arreglado, ir]) expect(b).toHaveClass('hidden', 'sm:inline-flex');
    fireEvent.click(ver);
    for (const b of [arreglado, ir]) expect(b).not.toHaveClass('hidden');
    expect(screen.getByText(/En espera, 1 cobro \(/)).toBeInTheDocument();
  });

  it('con un solo error, en singular', async () => {
    con(1); pinta();
    expect(await screen.findByRole('button', { name: 'Ver el error' })).toBeInTheDocument();
  });
});
