// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/** Meta Ads › Configuración › «Enviar las compras a Meta». */
const p = vi.hoisted(() => ({ puede: true, api: null }));
vi.mock('@/shared/hooks/usePermission', () => {
  const usar = () => ({ can: () => p.puede });
  return { default: usar, usePermission: usar };
});
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
p.api = { ver: vi.fn(), guardar: vi.fn(), probar: vi.fn(), reenviar: vi.fn() };
vi.mock('@/modules/compras-meta/api/comprasMeta.api', () => ({ comprasMetaApi: p.api }));
const { default: Panel } = await import('@/modules/compras-meta/components/ComprasMetaPanel');

const DATOS = { activo: false, pixelId: '', token: null, moneda: 'EUR', desde: null, privacidad: null, cuentas: {}, envios: [] };
const pintar = () => render(<MemoryRouter><Panel projectId={3} /></MemoryRouter>);

afterEach(cleanup);
beforeEach(() => { p.puede = true; Object.values(p.api).forEach((f) => f.mockReset()); });

describe('Enviar las compras a Meta', () => {
  it('sin permiso no sale ni pide nada', () => {
    p.puede = false;
    expect(pintar().container).toBeEmptyDOMElement();
    expect(p.api.ver).not.toHaveBeenCalled();
  });
  it('no se enciende sin conexión ni sin confirmar la privacidad', async () => {
    p.api.ver.mockResolvedValue({ ...DATOS, pixelId: '12345678901', token: '••••wxyz' });
    p.api.guardar.mockResolvedValue({ ...DATOS, activo: true, desde: '2026-12-30', pixelId: '12345678901', token: '••••wxyz' });
    pintar();
    const interruptor = await screen.findByLabelText('Apagado en este campus');
    expect(interruptor).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/La política de privacidad/));
    expect(interruptor).toBeEnabled();
    fireEvent.click(interruptor);
    await waitFor(() => expect(p.api.guardar).toHaveBeenCalledWith(3, { activo: true, privacidad_confirmada: true }));
  });
  it('dice lo que falló y deja reenviarlo', async () => {
    const con = { ...DATOS, activo: true, desde: '2026-12-01', pixelId: '12345678901', token: '••••wxyz', cuentas: { error: 1 },
      envios: [{ id: 1, conversion_id: 5, lead_id: 9, alumno: 'Alumno Inventado', importe: 300, moneda: 'EUR', cobrada_el: '2026-12-20', estado: 'error', detalle: 'Token caducado', intentos: 1, intentada_at: null, deshecha: false }] };
    p.api.ver.mockResolvedValue(con);
    p.api.reenviar.mockResolvedValue({ ...con, reenviadas: { aceptadas: 1, fallidas: 0 } });
    pintar();
    expect(await screen.findByText('Token caducado')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reenviar las fallidas' }));
    await waitFor(() => expect(p.api.reenviar).toHaveBeenCalledWith(3));
  });
});
