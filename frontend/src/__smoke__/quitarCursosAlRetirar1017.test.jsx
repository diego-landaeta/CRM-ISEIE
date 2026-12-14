// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react';

/*
  CRM-ISEIE#1017 (gemela de CRM#1425) · Al retirar a un tutor en Tutores, se ofrece «Quitarle
  los cursos en Moodle» (con su vista previa, que tiene su propia prueba) a quien tiene
  `tutores.matricular_moodle`; quien no lo tiene, solo lo retira, como hasta ahora.

    npx vitest run src/__smoke__/quitarCursosAlRetirar1017.test.jsx
*/

const permisos = vi.hoisted(() => ({ valor: {} }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'superadmin' }, permissions: permisos.valor }) }));
const CAMPUS = vi.hoisted(() => [{ id: 1, nombre: 'ISEIE' }]);
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1 }, projects: CAMPUS, activeIssuer: null, activeIssuerId: null }),
}));
vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn(() => Promise.resolve({ success: true, data: [] })) } }));
vi.mock('@/modules/tutores/components/Entregables', () => ({ default: () => null }));
vi.mock('@/modules/tutores/components/ConsultasDelTutor', () => ({ default: () => null }));
vi.mock('@/modules/tutores/components/CursosMoodleDelTutor', () => ({ default: () => null }));
vi.mock('@/modules/tutores/components/QuitarCursosMoodle', () => ({
  default: ({ tutorId, tutorNombre }) => <div data-testid="quitar-cursos-moodle">Quitar a {tutorNombre} ({tutorId})</div>,
}));
vi.mock('@/modules/tutores/api/tutores.api', () => ({
  tutoresApi: {
    listar: vi.fn().mockResolvedValue({ success: true, data: [
      { id: 3, nombre: 'Tutora Prueba', email: 'tutora@prueba.local', iban: 'ES00', active: true, es_de_este_proyecto: true, formaciones: 0 },
    ] }),
    colaboraciones: vi.fn().mockResolvedValue({ success: true, data: [] }),
    ajustes: vi.fn().mockResolvedValue({ success: true, data: { aplica_desde: '2026-08-01', pct_por_defecto: 10 } }),
    retirar: vi.fn().mockResolvedValue({ success: true, data: { cursosCerrados: 0, pendienteDePagar: 0 } }),
  },
}));

import TutoresPage from '@/modules/tutores/pages/TutoresPage';
import { tutoresApi } from '@/modules/tutores/api/tutores.api';

afterEach(cleanup);
const esperar = () => act(async () => { await new Promise((ok) => setTimeout(ok, 0)); });

async function retirarATutora() {
  render(<TutoresPage />);
  await esperar();
  fireEvent.click(screen.getAllByText('Tutora Prueba')[0]);
  await esperar();
  fireEvent.click(screen.getAllByRole('button', { name: /^Retirar/ })[0]);
  const popup = screen.getByRole('heading', { name: 'Retirar a Tutora Prueba' }).closest('div.bg-card');
  return popup;
}

describe('Tutores › Retirar (#1017)', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('con el permiso: lo avisa en la ventana y, al retirarlo, ofrece quitarle los cursos en Moodle', async () => {
    permisos.valor = {};
    const popup = await retirarATutora();
    expect(popup).toHaveTextContent('Después podrás quitarle los cursos en Moodle, con vista previa');
    fireEvent.click(within(popup).getByRole('button', { name: 'Retirar' }));
    await esperar();
    expect(tutoresApi.retirar).toHaveBeenCalledWith(3);
    expect(screen.getByTestId('quitar-cursos-moodle')).toHaveTextContent('Quitar a Tutora Prueba (3)');
  });

  it('sin el permiso: solo se retira, como hasta ahora', async () => {
    permisos.valor = { 'tutores.matricular_moodle': false };
    const popup = await retirarATutora();
    expect(popup).not.toHaveTextContent('quitarle los cursos en Moodle');
    fireEvent.click(within(popup).getByRole('button', { name: 'Retirar' }));
    await esperar();
    expect(tutoresApi.retirar).toHaveBeenCalledWith(3);
    expect(screen.queryByTestId('quitar-cursos-moodle')).toBeNull();
  });
});
