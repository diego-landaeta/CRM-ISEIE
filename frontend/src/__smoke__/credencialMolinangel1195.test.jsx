// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  PR #1195 (CRM-ISEIE#894) · punto #1 de la revisión de molinangel (30/12):
  el diálogo «Cambiar la clave» de una credencial de CAMPUS mandaba siempre
  `project_id: null` — la clave del campus quedaba igual (sin tocar) y se
  creaba una global nueva por encima. Ahora manda el `project_id` de la fila
  que se está editando, lo avisa en el diálogo («Del campus…») y lo nombra
  también al borrar.

  Los puntos 2-6 (todos de backend, con la base real) están en
  backend/tests/credencialesMolinangel1195.test.js.
*/

const { api, toast, confirmMock } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
  toast: vi.fn(),
  confirmMock: vi.fn(),
}));
vi.mock('@/shared/api/client', () => ({
  default: { get: (...a) => api.get(...a), post: (...a) => api.post(...a), patch: vi.fn(), delete: (...a) => api.delete(...a) },
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: (...a) => toast(...a) }));
vi.mock('@/shared/components/ui/useConfirm', () => ({ useConfirm: () => confirmMock }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, role: 'superadmin' }, permissions: {}, projects: [] }) }));

const { IntegrationsSection } = await import('@/shared/pages/SettingsPage');

const CAMPUS = {
  id: 186, service: 'google_ads', project_id: 777, project_nombre: 'Campus Molinangel',
  entorno: 'produccion', masked_value: '••••abcd', last_used_at: null,
};

function servidor() {
  api.get.mockImplementation(async (url) => {
    if (url === '/credentials') return { success: true, data: [CAMPUS] };
    if (url === '/credentials/paridad') return { success: true, data: [] };
    if (url === '/credentials/ia') return { success: true, data: { origen: null, texto: '' } };
    return { success: true, data: null };
  });
}

const abrir = () => render(<MemoryRouter><IntegrationsSection /></MemoryRouter>);

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.delete.mockReset();
  toast.mockReset();
  confirmMock.mockReset();
  servidor();
});
afterEach(() => cleanup());

describe('Claves y variables · punto #1 (molinangel): "Cambiar" en una clave de campus no la vuelve global', () => {
  it('el diálogo avisa de qué campus es, y «Cambiar» manda el project_id de esa fila, no null', async () => {
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar la clave de Google Ads' }));

    // Avisa de qué campus es (antes del fix el diálogo no decía nada: se
    // veía igual para una clave global que para una de campus).
    expect(await screen.findByText('Del campus Campus Molinangel')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Pega aquí la clave'), { target: { value: 'nuevo-valor-del-campus' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }));

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    // Antes del fix esto mandaba `project_id: null` siempre (SettingsPage.jsx):
    // la clave del campus quedaba igual y se creaba una global nueva.
    expect(api.post).toHaveBeenCalledWith('/credentials', expect.objectContaining({
      service: 'google_ads', project_id: 777, value: 'nuevo-valor-del-campus',
    }));
  });

  it('al borrar, el mensaje de confirmación nombra el campus', async () => {
    confirmMock.mockResolvedValue(false); // no hace falta seguir hasta el DELETE real para este punto.
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar la clave de Google Ads' }));

    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    const [{ message }] = confirmMock.mock.calls[0];
    expect(message).toContain('Campus Molinangel');
  });
});
