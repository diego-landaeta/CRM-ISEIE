// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno, los matchers de jest-dom y la
// limpieza entre pruebas se ponen aquí.
import '@testing-library/jest-dom/vitest';
import { afterEach as despuesDeCada } from 'vitest';
import { cleanup as limpiar } from '@testing-library/react';

despuesDeCada(limpiar);
if (typeof window !== 'undefined') {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  window.matchMedia ??= () => ({ matches: false, media: '', onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; } });
}

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1057 (gemela de CRM#1360): «Avisos del campus» en Consultas. La tutora ve sus
  notificaciones de Moodle (entregas, foros, cuestionarios) con «Abrir en Moodle» y las marca
  leídas; administración ve las de sus campus y cuántas no tienen tutora enlazada.
*/

const api = vi.hoisted(() => ({
  avisosCampus: vi.fn(), marcarAvisosLeidos: vi.fn(),
  toast: vi.fn(),
  user: { role: 'tutor' },
}));
vi.mock('@/modules/consultas/api/consultas.api', async (original) => {
  const real = await original();
  return { ...real, consultasApi: api };
});
vi.mock('@/shared/hooks/useToast', () => ({ toast: api.toast }));
// El mapa de permisos del servidor (#423): los de serie de sus roles.
vi.mock('@/contexts/AuthContext', async () => {
  const { resolverPermisos } = await import('../../../backend/src/modules/permissions/resolver.js');
  const mapa = (u) => (u ? resolverPermisos({ role: u.role, roles_extra: u.roles_extra || [], excepciones: {} }).mapa : null);
  return { useAuth: () => ({ user: api.user, permissions: mapa(api.user) }) };
});
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1, nombre: 'ISEIE' }, activeIssuerId: null }),
}));

import AvisosCampusPage from '@/modules/consultas/pages/AvisosCampusPage';
import ConsultasNav from '@/modules/consultas/components/ConsultasNav';

const aviso = (extra = {}) => ({
  id: 1, project_id: 1, campus: 'ISEIE', user_id: 7, tutora: 'Laura', destinatario_nombre: 'Laura',
  componente: 'mod_assign', tipo: 'assign_notification', asunto: 'Ana ha enviado la tarea 1', texto: 'Ana ha enviado la tarea 1',
  curso_moodle_id: 7, curso_nombre: 'Psicología infantil', url: 'https://campus.test/mod/assign/view.php?id=3',
  creada_en_moodle_at: '2026-12-14T10:00:00Z', leida_at: null, ...extra,
});
const enRuta = (el) => render(<MemoryRouter>{el}</MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  api.user = { role: 'tutor' };
  api.avisosCampus.mockResolvedValue({ success: true, data: {
    avisos: [aviso(), aviso({ id: 2, componente: 'mod_forum', asunto: 'Nuevo mensaje en el foro', texto: 'Hola, tengo una duda', url: null })],
    total: 2, sinAsignar: 0, preparada: true,
  } });
  api.marcarAvisosLeidos.mockResolvedValue({ success: true, data: { marcadas: 1 } });
});

describe('#1057 · Avisos del campus', () => {
  it('la tutora tiene la pestaña en Consultas', () => {
    enRuta(<ConsultasNav />);
    expect(screen.getAllByRole('link', { name: /Avisos del campus/ })[0]).toHaveAttribute('href', '/consultas/avisos');
  });

  it('una gestora sin consultas no la tiene', () => {
    api.user = { role: 'gestor' };
    enRuta(<ConsultasNav />);
    expect(screen.queryByRole('link', { name: /Avisos del campus/ })).not.toBeInTheDocument();
  });

  it('la tutora ve las suyas con su curso, qué es y «Abrir en Moodle»', async () => {
    enRuta(<AvisosCampusPage />);
    expect(await screen.findByText('Ana ha enviado la tarea 1')).toBeInTheDocument();
    // Las suyas: sin ámbito (no pide las de todos).
    expect(api.avisosCampus).toHaveBeenCalledWith({ estado: 'nuevas', sinAsignar: false }, undefined);
    expect(screen.getByText('Entrega')).toBeInTheDocument();
    expect(screen.getByText('Foro')).toBeInTheDocument();
    expect(screen.getAllByText('Psicología infantil').length).toBeGreaterThan(0);
    const abrir = screen.getAllByRole('link', { name: /Abrir en Moodle/ });
    // Solo la que trae enlace.
    expect(abrir).toHaveLength(1);
    expect(abrir[0]).toHaveAttribute('href', 'https://campus.test/mod/assign/view.php?id=3');
    expect(abrir[0]).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('marca una o todas como leídas y vuelve a cargar', async () => {
    enRuta(<AvisosCampusPage />);
    await screen.findByText('Ana ha enviado la tarea 1');
    fireEvent.click(screen.getAllByRole('button', { name: 'Marcar leído' })[0]);
    await waitFor(() => expect(api.marcarAvisosLeidos).toHaveBeenCalledWith({ ids: [1] }));
    fireEvent.click(await screen.findByRole('button', { name: /Marcar todas como leídas/ }));
    await waitFor(() => expect(api.marcarAvisosLeidos).toHaveBeenCalledWith({ todas: true }));
    expect(api.avisosCampus.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('«Todas» pide también las leídas', async () => {
    enRuta(<AvisosCampusPage />);
    await screen.findByText('Ana ha enviado la tarea 1');
    fireEvent.change(screen.getByLabelText('Cuáles'), { target: { value: 'todas' } });
    await waitFor(() => expect(api.avisosCampus).toHaveBeenLastCalledWith({ estado: 'todas', sinAsignar: false }, undefined));
  });

  it('sin avisos, lo dice', async () => {
    api.avisosCampus.mockResolvedValue({ success: true, data: { avisos: [], total: 0, sinAsignar: 0, preparada: true } });
    enRuta(<AvisosCampusPage />);
    expect(await screen.findByText('Nada sin leer')).toBeInTheDocument();
  });

  it('si falla la carga lo dice, y no «Nada sin leer»; «Reintentar» vuelve a pedirlas', async () => {
    api.avisosCampus.mockRejectedValueOnce(new Error('Sin conexión'));
    enRuta(<AvisosCampusPage />);
    expect(await screen.findByText('No se han podido cargar los avisos del campus')).toBeInTheDocument();
    expect(screen.queryByText('Nada sin leer')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Reintentar/ }));
    expect(await screen.findByText('Ana ha enviado la tarea 1')).toBeInTheDocument();
  });

  it('administración ve las de sus campus, quién es la tutora y cuántas no tienen tutora', async () => {
    api.user = { role: 'admin' };
    api.avisosCampus.mockResolvedValue({ success: true, data: {
      avisos: [aviso({ user_id: null, tutora: null, destinatario_nombre: 'Eva Moodle' })], total: 1, sinAsignar: 1, preparada: true,
    } });
    enRuta(<AvisosCampusPage />);
    expect(await screen.findByText(/Sin tutora en el CRM \(en Moodle: Eva Moodle\)/)).toBeInTheDocument();
    expect(api.avisosCampus).toHaveBeenCalledWith({ estado: 'nuevas', sinAsignar: false }, { projectId: 1, issuerId: null });
    expect(screen.getByText(/Hay 1 aviso de tutoras sin su cuenta de Moodle enlazada/)).toBeInTheDocument();
    // Administración no marca leídas las de otra persona.
    expect(screen.queryByRole('button', { name: 'Marcar leído' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Solo sin tutora'));
    await waitFor(() => expect(api.avisosCampus).toHaveBeenLastCalledWith({ estado: 'nuevas', sinAsignar: true }, { projectId: 1, issuerId: null }));
  });
});
