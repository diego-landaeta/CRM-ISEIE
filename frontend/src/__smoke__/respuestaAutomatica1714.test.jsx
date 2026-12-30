/** @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/* La respuesta automática propia (CRM#1714): apagada, ensayo o encendida, y
   encenderla pide confirmar que Make ya no contesta. */
const h = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), del: vi.fn(), toast: vi.fn(), puede: vi.fn() }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: h.puede }) }));
vi.mock('@/shared/api/client', () => ({ default: { get: h.get, post: h.post, patch: h.patch, delete: h.del } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: h.toast }));

import RespuestaAutomatica, { aQuien } from '@/modules/automatizaciones/components/RespuestaAutomatica';
import { leerPaises } from '@/modules/automatizaciones/components/ReglaDialogo';

const REGLA = {
  id: 4, nombre: 'Bienvenida', modo: 'ensayo', condiciones: {}, template_id: 2, plantilla: 'Hola', plantilla_activa: true,
  encendida_por_nombre: null, encendida_at: null, enviados: 0, ensayados: 3, omitidos: 0, fallidos: 0,
};
const responder = (extra = {}) => h.get.mockResolvedValue({ success: true, data: { reglas: [REGLA], opciones: { productos: [], gestoras: [] }, puede_editar: true, ...extra } });
const pintar = () => render(<MemoryRouter><RespuestaAutomatica projectId={1} /></MemoryRouter>);

afterEach(cleanup);

describe('Respuesta automática', () => {
  beforeEach(() => { vi.clearAllMocks(); h.puede.mockReturnValue(true); responder(); h.patch.mockResolvedValue({ success: true }); });

  it('encender pide confirmar que Make no contesta', async () => {
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: 'Encendida' }));
    expect(h.patch).not.toHaveBeenCalled();
    const encender = screen.getByRole('button', { name: 'Encender' });
    expect(encender.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(encender);
    await waitFor(() => expect(h.patch).toHaveBeenCalledWith('/automatizaciones/4?projectId=1', { modo: 'encendida', make_apagado: true }));
  });

  it('sin el permiso de verla, ni se ve ni se pide', async () => {
    h.puede.mockReturnValue(false);
    const { container } = pintar();
    await Promise.resolve();
    expect(container.textContent).toBe('');
    expect(h.get).not.toHaveBeenCalled();
  });

  it('apagar es directo', async () => {
    pintar();
    fireEvent.click(await screen.findByRole('button', { name: 'Apagada' }));
    await waitFor(() => expect(h.patch).toHaveBeenCalledWith('/automatizaciones/4?projectId=1', { modo: 'apagada' }));
  });

  it('sin permiso de cambiar, solo se mira', async () => {
    responder({ puede_editar: false });
    pintar();
    await screen.findByText('Bienvenida');
    expect(screen.queryByRole('button', { name: 'Encendida' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nueva regla' })).toBeNull();
  });

  it('sin permiso de ver no pinta nada; otro fallo se dice', async () => {
    h.get.mockRejectedValue({ status: 403 });
    const { container, unmount } = pintar();
    await waitFor(() => expect(h.get).toHaveBeenCalled());
    expect(container.textContent).toBe('');
    unmount();
    h.get.mockRejectedValue({ status: 500, data: { error: 'Se cayó' } });
    pintar();
    expect(await screen.findByText(/No se han podido leer las reglas/)).toBeTruthy();
  });

  it('dice a quién contesta y lee los países', () => {
    expect(aQuien({})).toBe('A todos los prospectos nuevos');
    expect(aQuien({ productos: [1, 2] })).toBe('Solo 2 formaciones');
    expect(leerPaises('ie, fr ie')).toEqual(['IE', 'FR']);
  });
});
