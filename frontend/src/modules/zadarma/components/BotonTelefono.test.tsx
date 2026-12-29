// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';

/** «Teléfono» en el menú lateral (Diego, 23/12/2026): a la vista, y solo para quien puede llamar. */
const m = vi.hoisted(() => ({ getEstado: vi.fn(), can: vi.fn() }));
vi.mock('../api/zadarma.api', () => ({ getEstado: m.getEstado }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: m.can }) }));
import BotonTelefono from './BotonTelefono';
import { EVENTO_TELEFONO } from '../lib/telefono';

beforeEach(() => {
  cleanup(); vi.clearAllMocks(); m.can.mockReturnValue(true);
  m.getEstado.mockResolvedValue([{ project_id: 1, extension: '100' }]);
});

describe('el botón del teléfono en el menú', () => {
  it('se ve con su nombre, abre el teléfono y avisa al menú', async () => {
    const abierto = vi.fn(); const cierra = vi.fn();
    window.addEventListener(EVENTO_TELEFONO, abierto, { once: true });
    render(<BotonTelefono enMenu onAbrir={cierra} />);
    fireEvent.click(await screen.findByText('Teléfono'));
    expect(abierto).toHaveBeenCalledTimes(1);
    expect(cierra).toHaveBeenCalledTimes(1);
  });

  it('con el menú plegado queda el icono, con su nombre accesible', async () => {
    render(<BotonTelefono enMenu plegado />);
    expect(await screen.findByLabelText('Llamar por teléfono')).toBeTruthy();
    expect(screen.queryByText('Teléfono')).toBeNull();
  });

  it('sin permiso o sin extensión no sale', async () => {
    m.can.mockReturnValue(false);
    render(<BotonTelefono enMenu />);
    expect(m.getEstado).not.toHaveBeenCalled();
    m.can.mockReturnValue(true); m.getEstado.mockResolvedValue([{ project_id: 1, extension: null }]);
    await act(async () => { render(<BotonTelefono enMenu />); });
    expect(screen.queryByLabelText('Llamar por teléfono')).toBeNull();
  });
});
