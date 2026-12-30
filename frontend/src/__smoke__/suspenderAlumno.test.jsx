// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

/** «Suspender su acceso» en la ficha y su interruptor por campus. */
const p = vi.hoisted(() => ({ permisos: [], api: null }));
vi.mock('@/shared/hooks/usePermission', () => {
  const usar = () => ({ can: (k) => p.permisos.includes(k) });
  return { default: usar, usePermission: usar };
});
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
p.api = { ver: vi.fn(), suspender: vi.fn(), reactivar: vi.fn(), ajustes: vi.fn(), guardarAjuste: vi.fn() };
vi.mock('@/modules/clients/api/suspenderAlumno.api', () => ({ suspenderAlumnoApi: p.api }));

const { default: SuspenderAlumno } = await import('@/modules/clients/components/SuspenderAlumno');
const { default: SuspensionManualAjustes } = await import('@/modules/impagos/components/SuspensionManualAjustes');

const campus = (extra) => ({ projectId: 3, campus: 'Campus Inventado', encendido: true, suspension: null, ...extra });
const ultimo = (nombre) => screen.getAllByRole('button', { name: nombre }).at(-1);

afterEach(cleanup);
beforeEach(() => {
  p.permisos = ['moodle.suspender', 'moodle.suspender_ajustes'];
  Object.values(p.api).forEach((f) => f.mockReset());
});

describe('Suspender su acceso', () => {
  it('sin permiso, o apagado en el campus, no sale', async () => {
    p.permisos = [];
    const { container, unmount } = render(<SuspenderAlumno leadId={1} />);
    expect(container).toBeEmptyDOMElement();
    expect(p.api.ver).not.toHaveBeenCalled();
    unmount();
    p.permisos = ['moodle.suspender'];
    p.api.ver.mockResolvedValue([campus({ encendido: false })]);
    const r = render(<SuspenderAlumno leadId={1} />);
    await waitFor(() => expect(p.api.ver).toHaveBeenCalled());
    expect(r.container).toBeEmptyDOMElement();
  });

  it('pide un motivo antes de suspender', async () => {
    p.api.ver.mockResolvedValue([campus()]);
    p.api.suspender.mockResolvedValue({ estado: 'suspendida' });
    render(<SuspenderAlumno leadId={1} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Suspender' }));
    expect(ultimo('Suspender')).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: 'Lo pide el alumno' } });
    fireEvent.click(ultimo('Suspender'));
    await waitFor(() => expect(p.api.suspender).toHaveBeenCalledWith(1, 3, 'Lo pide el alumno'));
  });

  it('la suspendida desde aquí se reactiva, aunque el campus esté apagado', async () => {
    p.api.ver.mockResolvedValue([campus({ encendido: false, suspension: { motivo: 'Lo pide el alumno', desde: '2026-12-30T10:00:00Z', por: null } })]);
    p.api.reactivar.mockResolvedValue({ estado: 'reactivada' });
    const onSuspendida = vi.fn();
    render(<SuspenderAlumno leadId={1} onSuspendida={onSuspendida} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reactivar' }));
    expect(onSuspendida).toHaveBeenLastCalledWith(true);
    fireEvent.click(ultimo('Reactivar'));
    await waitFor(() => expect(p.api.reactivar).toHaveBeenCalledWith(1, 3));
  });
});

describe('interruptor por campus', () => {
  it('sale apagado y se enciende', async () => {
    p.api.ajustes.mockResolvedValue([{ project_id: 3, campus: 'Campus Inventado', activo: false }]);
    p.api.guardarAjuste.mockResolvedValue([{ project_id: 3, campus: 'Campus Inventado', activo: true }]);
    render(<SuspensionManualAjustes />);
    const casilla = await screen.findByLabelText('Campus Inventado');
    expect(casilla).not.toBeChecked();
    fireEvent.click(casilla);
    await waitFor(() => expect(casilla).toBeChecked());
    expect(p.api.guardarAjuste).toHaveBeenCalledWith(3, true);
  });
});
