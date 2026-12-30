// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

/** Pausar y activar campañas: apagado no se ve, y siempre pregunta antes de tocar nada. */
const permisos = new Set();
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (p) => permisos.has(p) }) }));
const api = vi.hoisted(() => ({ ver: vi.fn(), encender: vi.fn(), cambiar: vi.fn() }));
vi.mock('@/modules/campanas-control/api/campanasControl.api', () => ({ campanasControlApi: api }));
const toast = vi.hoisted(() => vi.fn());
vi.mock('@/shared/hooks/useToast', () => ({ toast }));

const { useControlCampanas } = await import('@/modules/campanas-control/hooks/useControlCampanas');
const { default: Boton } = await import('@/modules/campanas-control/components/BotonEstadoCampana');
const { default: Panel } = await import('@/modules/campanas-control/components/ControlCampanasPanel');

const campana = (estado) => ({ campaign_id: '123456', nombre: 'Máster de otoño', estado });
function Pantalla() {
  const e = useControlCampanas(7, 'meta');
  return (<><Panel projectId={7} plataforma="meta" estado={e} />{e.activo && <Boton projectId={7} plataforma="meta" campana={campana('ACTIVE')} onCambiada={() => {}} />}</>);
}

afterEach(cleanup);
beforeEach(() => { permisos.clear(); vi.clearAllMocks(); });

describe('control de campañas', () => {
  it('sin el permiso no se pide ni se enseña nada', () => {
    const { container } = render(<Pantalla />);
    expect(container).toBeEmptyDOMElement();
    expect(api.ver).not.toHaveBeenCalled();
  });

  it('apagado en el campus: el panel sí, los botones no; encenderlo es otro permiso', async () => {
    permisos.add('campanas_control.cambiar');
    api.ver.mockResolvedValue({ activo: { meta: false }, cambios: [] });
    render(<Pantalla />);
    await waitFor(() => expect(api.ver).toHaveBeenCalledWith(7));
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.queryByRole('button', { name: /pausar la campaña/i })).toBeNull();
  });

  it('encendido: el botón pregunta antes, y solo al confirmar se envía', async () => {
    api.cambiar.mockResolvedValue({ cambiada: true, estado: 'pausada', mensaje: 'Campaña pausada.' });
    const onCambiada = vi.fn();
    render(<Boton projectId={7} plataforma="meta" campana={campana('ACTIVE')} onCambiada={onCambiada} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pausar la campaña Máster de otoño' }));
    expect(await screen.findByText('¿Pausar esta campaña?')).toBeInTheDocument();
    expect(api.cambiar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    await waitFor(() => expect(onCambiada).toHaveBeenCalledTimes(1));
    expect(api.cambiar).toHaveBeenCalledWith(7, { plataforma: 'meta', campaign_id: '123456', accion: 'pausar', estado_visto: 'activa', motivo: '' });
  });

  it('si falla, lo dice y vuelve a leer la lista', async () => {
    api.cambiar.mockRejectedValue({ data: { error: 'El token solo deja leer.' } });
    const onCambiada = vi.fn();
    render(<Boton projectId={7} plataforma="google" campana={campana('PAUSED')} onCambiada={onCambiada} />);
    fireEvent.click(screen.getByRole('button', { name: /activar la campaña/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Activar' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'No se ha activado', description: 'El token solo deja leer.' })));
    expect(onCambiada).toHaveBeenCalled();
  });

  it('una campaña archivada no tiene botón', () => {
    const { container } = render(<Boton projectId={7} plataforma="meta" campana={campana('ARCHIVED')} onCambiada={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
