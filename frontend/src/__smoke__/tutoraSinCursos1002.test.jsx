// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';

/*
  CRM-ISEIE#1002 (gemela de CRM#1394) · «Activa» no sale si la cuenta no da clase en ningún curso.

   · Ficha de Tutores: con la cuenta activa y 0 cursos como profesora, «Sin cursos» (no
     «Matriculado») con el aviso de qué hacer; con cursos, cuántos.
   · Ficha de Usuarios («Cuenta de Moodle por campus»): lo mismo, junto a la cuenta enlazada.
   · Sin contar (null), ni «Sin cursos» ni número: como antes.

   npx vitest run src/__smoke__/tutoraSinCursos1002.test.jsx
*/

const { campusApi, consultas, usuarios } = vi.hoisted(() => ({
  campusApi: { ver: vi.fn() },
  consultas: { tokensDelTutor: vi.fn() },
  usuarios: { getCuentasMoodle: vi.fn() },
}));
vi.mock('@/modules/tutores/api/campusTutor.api', () => ({ campusTutorApi: campusApi }));
vi.mock('@/modules/consultas/api/consultas.api', async (orig) => ({ ...(await orig()), consultasApi: consultas }));
vi.mock('@/modules/moodle/api/cuentaMoodle.api', async (orig) => ({ ...(await orig()), getCuentasMoodle: (...a) => usuarios.getCuentasMoodle(...a) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ projects: [] }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/VerRecorrido', () => ({ default: () => null }));

const { default: ConsultasDelTutor } = await import('@/modules/tutores/components/ConsultasDelTutor');
const { default: CuentaMoodlePorCampus } = await import('@/modules/moodle/components/CuentaMoodlePorCampus');
const { AVISO_SIN_CURSOS, textoDeCursos } = await import('@/modules/tutores/lib/cursosDelCampus');

const ahora = new Date().toISOString();
const campusTutor = (project_id, campus, extra) => ({
  project_id, campus, via: 'campus', issuer_id: null, empresa: null, campus_conectado: true,
  estado: 'activa', comprobado_at: ahora, error: null, gestionable: true,
  cursos_tutora: null, cursos_matriculada: null, sin_cursos: false, ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  consultas.tokensDelTutor.mockResolvedValue({ success: true, data: [] });
});
afterEach(() => cleanup());

describe('#1394 · el texto de sus cursos', () => {
  it('dice cuántos, de cuántos, o nada si no se sabe', () => {
    expect(textoDeCursos({ cursos_tutora: 1, cursos_matriculada: 1 })).toBe('Da clase en 1 curso');
    expect(textoDeCursos({ cursos_tutora: 3, cursos_matriculada: 4 })).toBe('Da clase en 3 cursos (de 4)');
    expect(textoDeCursos({ cursos_tutora: 0, cursos_matriculada: 0 })).toBe('Ningún curso en el campus');
    expect(textoDeCursos({ cursos_tutora: 0, cursos_matriculada: 51 })).toBe('Ningún curso como profesora (está en 51 cursos con otro rol)');
    expect(textoDeCursos({ cursos_tutora: null, cursos_matriculada: 316 })).toMatch(/^Matriculada en 316 cursos/);
    expect(textoDeCursos({ cursos_tutora: null, cursos_matriculada: null })).toBeNull();
  });
});

describe('#1394 · ficha de Tutores', () => {
  it('cuenta activa sin cursos: «Sin cursos» con el aviso; con cursos: «Matriculado» y cuántos', async () => {
    campusApi.ver.mockResolvedValue({ success: true, data: {
      campus: [
        campusTutor(3, 'Campus Norte', { cursos_tutora: 0, cursos_matriculada: 2, sin_cursos: true }),
        campusTutor(4, 'Campus Sur', { cursos_tutora: 3, cursos_matriculada: 3 }),
        campusTutor(5, 'Campus Este', {}),
      ],
      empresas: [], disponible: true, motivo_no_disponible: null, no_disponible_desde: null, avisos: [],
    } });
    render(<ConsultasDelTutor tutorId={67} puedeGestionar />);
    const lista = await screen.findByRole('list', { name: 'Campus en los que atiende consultas' });
    const [norte, sur, este] = within(lista).getAllByRole('listitem');

    expect(within(norte).getByText('Sin cursos')).toBeInTheDocument();
    expect(within(norte).queryByText('Matriculado')).toBeNull();
    expect(within(norte).getByTestId('sin-cursos-3')).toHaveTextContent(AVISO_SIN_CURSOS);
    expect(within(norte).getByTestId('cursos-3')).toHaveTextContent('Ningún curso como profesora (está en 2 cursos con otro rol)');

    expect(within(sur).getByText('Matriculado')).toBeInTheDocument();
    expect(within(sur).getByTestId('cursos-4')).toHaveTextContent('Da clase en 3 cursos');
    expect(within(sur).queryByTestId('sin-cursos-4')).toBeNull();

    // Sin contar todavía: como antes.
    expect(within(este).getByText('Matriculado')).toBeInTheDocument();
    expect(within(este).queryByTestId('cursos-5')).toBeNull();
  });
});

describe('#1394 · ficha de Usuarios', () => {
  const campusUsuario = (project_id, campus, extra) => ({
    project_id, campus, gestionable: true, estado: 'enlazada', moodle_user_id: 70 + project_id,
    cuenta: { id: 70 + project_id, nombre: 'Laura Prueba', usuario: null, email: 'laura@prueba.test', suspendido: false },
    aviso: null, error: null, admin_sitio_excepcion: false, admin_sitio_excepcion_at: null, admin_sitio_excepcion_por: null,
    cursos_tutora: null, cursos_matriculada: null, sin_cursos: false, ...extra,
  });

  it('enlazada sin cursos: «Sin cursos» y el aviso; con cursos: «Enlazada» y cuántos', async () => {
    usuarios.getCuentasMoodle.mockResolvedValue({ aplica: true, campus: [
      campusUsuario(3, 'Campus Norte', { cursos_tutora: 0, cursos_matriculada: 0, sin_cursos: true }),
      campusUsuario(4, 'Campus Sur', { cursos_tutora: 2, cursos_matriculada: 2 }),
    ] });
    render(<CuentaMoodlePorCampus userId={9} nombre="Laura" />);
    const norte = await screen.findByTestId('campus-moodle-3');
    expect(within(norte).getByText('Sin cursos')).toBeInTheDocument();
    expect(within(norte).queryByText('Enlazada')).toBeNull();
    expect(within(norte).getByTestId('sin-cursos-3')).toHaveTextContent(AVISO_SIN_CURSOS);
    expect(within(norte).getByTestId('cursos-3')).toHaveTextContent('Ningún curso en el campus');

    const sur = screen.getByTestId('campus-moodle-4');
    expect(within(sur).getByText('Enlazada')).toBeInTheDocument();
    expect(within(sur).getByTestId('cursos-4')).toHaveTextContent('Da clase en 2 cursos');
    expect(within(sur).queryByTestId('sin-cursos-4')).toBeNull();
  });
});
