// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * La tutora redactora no ve «Mis cursos y comisiones» (Diego, 24/11/2026): cobra por su
 * factura del mes, no por comisiones. La tutora, sí.
 */
const sesion = { user: { id: 7, role: 'tutor_redactor' } };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => sesion }));
vi.mock('@/modules/tutores/api/tutores.api', async (orig) => ({
  ...(await orig()),
  tutoresApi: { miCampus: vi.fn().mockResolvedValue({ success: true, data: { campus: [], elegidos: null } }) },
}));
vi.mock('@/modules/consultas/api/consultas.api', async (orig) => ({
  ...(await orig()),
  consultasApi: { mias: vi.fn().mockResolvedValue({ data: { consultas: [], plazoHoras: 24 } }) },
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/modules/tutores/pages/MisCursosPage', () => ({ default: () => <p>LISTA DE COMISIONES</p> }));

const { default: MiCampusPage } = await import('@/modules/tutores/pages/MiCampusPage');
const { soloEsTutorRedactor } = await import('@/shared/lib/roles');
const { nombreDeSeccion, NAV_SECTIONS } = await import('@/shared/components/layout/Sidebar');

afterEach(() => cleanup());

describe('Mi campus sin comisiones para la redactora', () => {
  // Desde la #1392 es una pestaña, como en el 360.
  it('solo redactora: ni la pestaña ni la lista, aunque llegue con ?vista=cursos', () => {
    sesion.user = { id: 7, role: 'tutor_redactor' };
    render(<MemoryRouter initialEntries={['/mis-cursos/campus?vista=cursos']}><MiCampusPage /></MemoryRouter>);
    expect(screen.queryByRole('tab', { name: /Mis cursos y comisiones/ })).toBeNull();
    expect(screen.queryByText('LISTA DE COMISIONES')).toBeNull();
  });

  it('la tutora sigue con su pestaña', () => {
    sesion.user = { id: 8, role: 'tutor' };
    render(<MemoryRouter><MiCampusPage /></MemoryRouter>);
    expect(screen.getByRole('tab', { name: /Mis cursos y comisiones/ })).toBeTruthy();
  });

  it('quién es «solo redactora»', () => {
    expect(soloEsTutorRedactor({ role: 'tutor_redactor' })).toBe(true);
    expect(soloEsTutorRedactor({ role: 'tutor_redactor', roles_extra: ['tutor'] })).toBe(false);
    expect(soloEsTutorRedactor({ role: 'tutor' })).toBe(false);
    expect(soloEsTutorRedactor(null)).toBe(false);
  });

  it('su tablero se llama «Mis tareas», no «Equipo de desarrollo»', () => {
    const seccion = { label: 'Equipo de Desarrollo', labelRedactora: 'Mis tareas' };
    expect(nombreDeSeccion(seccion, { role: 'tutor_redactor' })).toBe('Mis tareas');
    expect(nombreDeSeccion(seccion, { role: 'admin' })).toBe('Equipo de Desarrollo');
    expect(nombreDeSeccion({ label: 'Comercial' }, { role: 'tutor_redactor' })).toBe('Comercial');
  });

  // Rediseño (CRM-ISEIE#1030, gemela de CRM#1441): el menú corto lleva el tablero a «Hoy › Tareas».
  it('y en el menú de verdad (el corto) su tablero es «Tareas», arriba: nunca «Equipo de desarrollo»', () => {
    expect(NAV_SECTIONS.map((x) => x.label)).not.toContain('Equipo de Desarrollo');
    const tareas = NAV_SECTIONS.find((x) => x.label === 'Hoy').items.find((i) => i.label === 'Tareas');
    expect(tareas.children.map((c) => c.to)).toContain('/tareas');
  });
});
