// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno, los matchers de jest-dom y la
// limpieza entre pruebas se ponen aquí.
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

if (typeof window !== 'undefined') {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
}

/**
 * CRM-ISEIE#962 (gemela de CRM#1349) · «Tutor redactor» (`tutorredactor`) de serie, solo para
 * la redacción:
 *   · en «Sus cursos en Moodle» (redacción) está lista y se llama «Tutor redactor», con la
 *     aclaración de que no corrige ni recibe las dudas; sin enlace para cambiarle el rol;
 *   · en «Cursos en Moodle» de la ficha, «Cuenta para redactar» en vez de «No cuenta como tutora».
 *
 *   npx vitest run src/__smoke__/tutorRedactorDeSerie962.test.tsx
 */
const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get }, API_BASE_URL: '/api', getAccessToken: () => null, setAccessToken: () => {} }));

const { default: RedaccionEnMoodle } = await import('@/modules/tutores/components/RedaccionEnMoodle');
const { default: CursosMoodleDelTutor } = await import('@/modules/tutores/components/CursosMoodleDelTutor');

const cursoRedaccion = (id: number, estado: string, roles: string[] = []) => ({
  product_id: id, producto: `Producto ${id}`, producto_activo: true, por: ['responsable'],
  curso_moodle_id: id, curso_nombre: `Curso ${id}`, estado, roles, enlace: `https://campus.test/user/index.php?id=${id}`,
});
const redaccion = (cursos: ReturnType<typeof cursoRedaccion>[], lista: boolean) => ({
  es_redactora: true, rol_moodle: 'editingteacher', lista, sin_curso: [],
  campus: [{
    project_id: 3, campus: 'Fono', tiene_campus: true, campus_conectado: true, vinculada_en_crm: true,
    cuenta: { id: 9, nombre: 'Yaibeth', suspendida: false, vinculada: true }, problemas: [], cursos,
  }],
});

beforeEach(() => { get.mockReset(); });
afterEach(() => { cleanup(); });

describe('#962 · «Tutor redactor» en la redacción en Moodle', () => {
  it('en la ficha: lista, se llama «Tutor redactor», no corrige ni recibe dudas, y sin enlace para cambiarle el rol', async () => {
    get.mockResolvedValue({ success: true, data: redaccion([cursoRedaccion(1, 'profesora', ['editingteacher']), cursoRedaccion(2, 'profesora', ['tutorredactor'])], true) });
    render(<MemoryRouter><RedaccionEnMoodle tutorId={5} /></MemoryRouter>);
    expect(await screen.findByText('Tutor redactor')).toBeInTheDocument();
    expect(screen.getByText('(tutorredactor)')).toBeInTheDocument();
    expect(screen.getByText('· redacta; no corrige ni recibe las dudas del curso')).toBeInTheDocument();
    expect(screen.getByText('Profesor')).toBeInTheDocument();
    expect(screen.queryByText('Rol de tutora')).toBeNull();
    expect(screen.getByText('Lista: es «Profesor» o «Tutor redactor» en todos sus cursos de los campus que llevas.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Moodle/ })).toBeNull();
  });

  it('«Gestor» por MOODLE_ROLES_TUTORA sigue siendo «Rol de tutora», sin la aclaración de redactora', async () => {
    get.mockResolvedValue({ success: true, data: redaccion([cursoRedaccion(4, 'profesora', ['manager'])], true) });
    render(<MemoryRouter><RedaccionEnMoodle tutorId={5} /></MemoryRouter>);
    expect(await screen.findByText('Rol de tutora')).toBeInTheDocument();
    expect(screen.queryByText('Tutor redactor')).toBeNull();
    expect(screen.queryByText(/no corrige ni recibe las dudas del curso/)).toBeNull();
  });

  it('si además atiende el curso (otro rol, o su campus lo cuenta como tutora), no dice que no corrige', async () => {
    const c = { ...cursoRedaccion(3, 'profesora', ['teacher', 'tutorredactor']), atiende: true };
    get.mockResolvedValue({ success: true, data: redaccion([c], true) });
    render(<MemoryRouter><RedaccionEnMoodle tutorId={5} /></MemoryRouter>);
    expect(await screen.findByText('Rol de tutora')).toBeInTheDocument();
    expect(screen.getByText('(teacher, tutorredactor)')).toBeInTheDocument();
    expect(screen.queryByText(/no corrige ni recibe las dudas del curso/)).toBeNull();
  });

  it('en «Mi campus», ella lee que «Tutor redactor» le deja redactar pero no recibir dudas', async () => {
    get.mockResolvedValue({ success: true, data: redaccion([cursoRedaccion(2, 'profesora', ['tutorredactor'])], true) });
    render(<MemoryRouter><RedaccionEnMoodle propia /></MemoryRouter>);
    expect(await screen.findByText('Lista: eres «Profesor» o «Tutor redactor» en todos los cursos que redactas.')).toBeInTheDocument();
    expect(screen.getByText(/«Tutor redactor» te deja redactar, pero\s+no recibir sus dudas/)).toBeInTheDocument();
  });
});

describe('#962 · «Tutor redactor» en «Cursos en Moodle» de la ficha', () => {
  it('solo «Tutor redactor»: «Cuenta para redactar», no «No cuenta como tutora»', async () => {
    const REDACTOR = { rol: 'tutorredactor', nombre: 'Tutor redactor', cuenta: false, anadido: false, redacta: true };
    const ALUMNA = { rol: 'student', nombre: 'Estudiante', cuenta: false, anadido: false, redacta: false };
    const curso = (id: number, nombre: string, o = {}) => ({
      id, nombre, nombre_corto: null, visible: true, enlace: `https://campus.test/user/index.php?id=${id}`,
      activa: true, roles: [REDACTOR], cuenta_como_tutora: false, solo_redacta: true, error: null, ...o,
    });
    get.mockImplementation(async (url: string) => {
      if (/\/cursos-moodle$/.test(url)) {
        return { success: true, data: { campus: [{ project_id: 3, campus: 'Campus Inventado', estado: 'activa', campus_conectado: true, con_cuenta: true }] } };
      }
      return {
        success: true,
        data: {
          project_id: 3, campus: 'Campus Inventado', estado: 'activa', total: 2, pagina: 1, paginas: 1, por_pagina: 20,
          leido_at: '2026-12-14T10:00:00Z',
          cursos: [curso(21, 'Redacción de logopedia'), curso(22, 'Bienestar', { roles: [ALUMNA], solo_redacta: false })],
        },
      };
    });
    render(<CursosMoodleDelTutor tutorId={9} />);
    const c21 = await screen.findByTestId('curso-moodle-21');
    expect(within(c21).getByText('Tutor redactor')).toBeInTheDocument();
    expect(within(c21).getByText('Cuenta para redactar')).toBeInTheDocument();
    expect(within(c21).queryByText('No cuenta como tutora')).toBeNull();
    // Una alumna sigue sin contar.
    expect(within(screen.getByTestId('curso-moodle-22')).getByText('No cuenta como tutora')).toBeInTheDocument();
  });
});
