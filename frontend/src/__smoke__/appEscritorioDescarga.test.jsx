// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * «Descargar para Windows» (30/12): lo baja el navegador con el enlace firmado.
 * Antes la pantalla juntaba los 120 MB en memoria y el botón parecía muerto.
 */
const toast = vi.fn();
vi.mock('@/shared/hooks/useToast', () => ({ toast: (...a) => toast(...a), useToast: () => ({ toast }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => false }) }));
vi.mock('@/shared/components/ui/VerRecorrido', () => ({ default: () => null }));
const { appEscritorioApi } = await import('@/modules/whatsapp/api/appEscritorio.api');
const { default: Pagina } = await import('@/modules/whatsapp/pages/AppEscritorioPage');

let pulsados;
beforeEach(() => {
  pulsados = [];
  toast.mockClear();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function clic() { pulsados.push(this.href); });
  vi.spyOn(appEscritorioApi, 'mia').mockResolvedValue({ success: true, data: { user_id: 1, hayInstalador: true } });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const boton = async () => {
  render(<MemoryRouter><Pagina /></MemoryRouter>);
  const b = await screen.findByRole('button', { name: /Descargar para Windows/ });
  await waitFor(() => expect(b.disabled).toBe(false));
  return b;
};

describe('descargar la app de escritorio', () => {
  it('abre el enlace firmado una sola vez aunque se pulse tres, y lo dice', async () => {
    const pedir = vi.spyOn(appEscritorioApi, 'enlaceDescarga').mockResolvedValue({ success: true, data: { firma: 'exp=1&sig=abc', mb: 121 } });
    const b = await boton();
    fireEvent.click(b); fireEvent.click(b); fireEvent.click(b);
    await waitFor(() => expect(pulsados).toHaveLength(1));
    expect(pulsados[0]).toMatch(/\/api\/whatsapp-app\/instalador\?exp=1&sig=abc$/);
    expect(pedir).toHaveBeenCalledTimes(1);
    expect(b.disabled).toBe(true);
    expect(toast.mock.calls[0][0].description).toContain('121 MB');
  });

  it('si falla, dice por qué y deja volver a pulsar', async () => {
    vi.spyOn(appEscritorioApi, 'enlaceDescarga').mockRejectedValue(new Error('El instalador aún no está en el servidor.'));
    const b = await boton();
    fireEvent.click(b);
    await waitFor(() => expect(toast.mock.calls[0]?.[0].title).toBe('No se pudo descargar'));
    await waitFor(() => expect(b.disabled).toBe(false));
    expect(pulsados).toHaveLength(0);
  });
});
