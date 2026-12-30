// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CLICK-PATH-011 (auditoría de botones, QA ronda 1 de CRM#1523, gemela en ISEIE): «Marcar todo
  como leído» no dejaba la campana a cero. El globo contaba como sin leer todo lo
  que no tenía `notifId`, o sea, lo de «Equipo» (recordatorios vencidos, cobros,
  prospectos por contactar), que no se puede marcar. Ahora el globo, el «Más» del
  móvil y la pestaña «Para mí» cuentan lo mismo: los avisos sin leer.
*/

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 1, role: 'admin' }, activeProject: { id: 4 } }),
}));
const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: api }));

const { default: NotificationsBell } = await import('@/shared/components/layout/NotificationsBell');
const { cuentaPublicada } = await import('@/shared/lib/cuentasDelMenu');

beforeEach(() => {
  api.patch.mockReset();
  api.patch.mockResolvedValue({ success: true });
  api.get.mockReset();
  api.get.mockImplementation(async (url) => {
    if (url === '/notifications') {
      return { success: true, data: [
        { id: 11, title: 'Te han asignado un prospecto', message: 'Persona Uno', is_read: false, sin_leer: 1, type: 'lead_assigned', created_at: new Date().toISOString() },
        { id: 12, title: 'Recordatorio', message: 'Persona Dos', is_read: true, sin_leer: 0, type: 'lead_reminder', created_at: new Date().toISOString() },
      ] };
    }
    if (url === '/leads/today') {
      return { success: true, data: { reminders_pendientes: [{ id: 5, lead_id: 9, lead_nombre: 'Persona Tres', nota: 'x', vencido: true, fecha_recordatorio: '2026-12-01' }], cobros_vencidos: 2 } };
    }
    if (url === '/leads') return { success: true, data: [{ id: 9, nombre: 'Persona Cuatro', email: null, created_at: new Date().toISOString() }] };
    return { success: true, data: [] };
  });
});

afterEach(cleanup);

describe('CLICK-PATH-011 · la campana cuenta lo que se puede leer', () => {
  it('lo del equipo no suma al globo, y «Marcar todo como leído» lo deja a cero', async () => {
    render(<MemoryRouter><NotificationsBell enMovil /></MemoryRouter>);
    const campana = await screen.findByRole('button', { name: 'Notificaciones (1 sin leer)' });
    await waitFor(() => expect(cuentaPublicada('avisos')).toBe(1));
    fireEvent.click(campana);
    // Lo del equipo sigue ahí, en su pestaña.
    expect(screen.getByRole('tab', { name: /Equipo/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Marcar todo como leído' }));
    expect(api.patch).toHaveBeenCalledWith('/notifications/mark-all-read');
    expect(screen.getByRole('button', { name: 'Notificaciones' })).toBeInTheDocument();
    await waitFor(() => expect(cuentaPublicada('avisos')).toBe(0));
  });
});
