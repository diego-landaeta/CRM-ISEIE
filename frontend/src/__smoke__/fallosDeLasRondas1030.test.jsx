// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  Lo que salió en las 10 rondas del rediseño (#1030):
   · si falla la carga se dice, y «Reintentar» vuelve a pedirla (no «no hay nada»);
   · Escape cierra las ventanas de formularios y secuencias, sin guardar;
   · Comisiones de tutores no enseña «undefined» si los ajustes llegan sin fecha.
*/

const h = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/api/client', () => ({ default: { get: h.get, post: h.post, patch: h.patch, delete: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 1, role: 'superadmin', roles: ['superadmin'], email: 'a@ejemplo.test' }, activeProject: { id: 1, nombre: 'Campus Uno' }, projects: [{ id: 1, nombre: 'Campus Uno' }] }),
}));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1, nombre: 'Campus Uno' }, projects: [{ id: 1, nombre: 'Campus Uno' }], isAllProjects: false, activeIssuer: null, activeIssuerId: null }),
}));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/hooks/useAmbito', () => ({ useProyectosDelAmbito: () => [] }));
vi.mock('@/modules/messages/hooks/useOnlineUsers', () => ({ default: () => new Set() }));
vi.mock('@/modules/messages/hooks/useMessages', () => ({
  default: () => ({ messages: [], loading: false, typingUsers: [], send: vi.fn(), notifyTyping: vi.fn(), removeMessage: vi.fn() }),
}));
vi.mock('@/modules/messages/components/ChatPanel', () => ({ default: () => null }));
vi.mock('@/modules/messages/components/NewConversationDialog', () => ({ default: () => null }));
vi.mock('@/shared/components/ui/VerRecorrido', () => ({ default: () => null }));
vi.mock('@/modules/tutores/components/RemitenteDelAviso', () => ({ default: () => null }));

import MessagesPage from '@/modules/messages/pages/MessagesPage';
import ChangeRequestsPage from '@/modules/change-requests/pages/ChangeRequestsPage';
import IncidenciasPage from '@/modules/incidencias/pages/IncidenciasPage';
import NovedadesPage from '@/modules/novedades/pages/NovedadesPage';
import FormsPage from '@/modules/forms/pages/FormsPage';
import EmailSequencesPage from '@/modules/email-sequences/pages/EmailSequencesPage';
import ComisionesTutoresPage from '@/modules/tutores/pages/ComisionesTutoresPage';

const pintar = (Pagina) => render(<MemoryRouter><Pagina /></MemoryRouter>);

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  h.get.mockResolvedValue({ success: true, data: [] });
});

describe('Si falla la carga, se dice', () => {
  it.each([
    ['Mensajes', MessagesPage, 'No se han podido cargar los chats', 'Sin conversaciones'],
    ['Solicitudes de cambio', ChangeRequestsPage, 'No se han podido cargar las solicitudes', /Sin solicitudes todavía/],
    ['Incidencias', IncidenciasPage, 'No se han podido cargar las incidencias', 'No hay incidencias'],
    ['Novedades', NovedadesPage, 'No se han podido cargar las novedades', 'Cargando…'],
    ['Comisiones de tutores', ComisionesTutoresPage, 'No se han podido cargar las comisiones de los tutores', /Ninguna comisión/],
  ])('%s', async (_nombre, Pagina, aviso, vacio) => {
    h.get.mockRejectedValue(new Error('Error 500'));
    pintar(Pagina);
    expect(await screen.findByText(aviso)).toBeTruthy();
    expect(screen.queryByText(vacio)).toBeNull();
    const antes = h.get.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(h.get.mock.calls.length).toBeGreaterThan(antes));
  });

  it('una respuesta sin éxito también es un fallo', async () => {
    h.get.mockResolvedValue({ success: false, error: 'Sin conexión con la base' });
    pintar(ChangeRequestsPage);
    expect(await screen.findByText('Sin conexión con la base')).toBeTruthy();
  });

  it('sin fallo, lo vacío sigue diciendo que está vacío', async () => {
    pintar(ChangeRequestsPage);
    expect(await screen.findByText(/Sin solicitudes todavía/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Escape y Cancelar cierran sin guardar', () => {
  it.each([
    ['Nuevo form', FormsPage],
    ['Nueva secuencia', EmailSequencesPage],
  ])('%s', async (boton, Pagina) => {
    pintar(Pagina);
    const abrir = async () => fireEvent.click((await screen.findAllByRole('button', { name: boton }))[0]);
    await abrir();
    expect(await screen.findByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await abrir();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(h.post).not.toHaveBeenCalled();
    expect(h.patch).not.toHaveBeenCalled();
  });
});

describe('Comisiones de tutores', () => {
  it('sin fecha en los ajustes no enseña «undefined»', async () => {
    h.get.mockImplementation(async (url) => ({ success: true, data: /\/ajustes$/.test(url) ? {} : [] }));
    const { container } = pintar(ComisionesTutoresPage);
    await screen.findByText(/Ninguna comisión/);
    expect(container.textContent).not.toMatch(/undefined|desde el/);
  });
});
