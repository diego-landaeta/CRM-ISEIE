// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within, act } from '@testing-library/react';

/**
 * CRM-ISEIE#1018 (gemela de CRM#1426) · En la ficha del tutor, sus cursos de Moodle campus a campus,
 * con su rol y si cuenta como tutora.
 *   · cada curso dice su rol y, en texto, si cuenta como tutora (no solo el color);
 *   · un rol añadido en el campus se dice; matrícula no activa y rol sin leer, también;
 *   · con muchos cursos, «Ver N más» pide la página siguiente y la añade;
 *   · «Actualizar» vuelve a pedir con actualizar=1;
 *   · sin cuenta vinculada, el aviso; sin cursos, qué hacer; campus caído, «Reintentar»;
 *   · sin campus o sin permiso (la petición falla), la sección no sale;
 *   · QA: mientras vuelve a leer, «Actualizar» y «Reintentar» lo dicen y no se pulsan dos veces;
 *   · QA: si el campus tarda, se dice que seguimos intentándolo.
 *
 *   npx vitest run src/__smoke__/cursosMoodleDelTutor1018.test.jsx
 */
const get = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get }, API_BASE_URL: '/api', getAccessToken: () => null, setAccessToken: () => {} }));

const { default: CursosMoodleDelTutor } = await import('@/modules/tutores/components/CursosMoodleDelTutor');

const PROFESOR = { rol: 'editingteacher', nombre: 'Profesor', cuenta: true, anadido: false };
const GESTOR_SI = { rol: 'manager', nombre: 'Gestor', cuenta: true, anadido: true };
const ALUMNA = { rol: 'student', nombre: 'Estudiante', cuenta: false, anadido: false };
const curso = (id, nombre, o = {}) => ({
  id, nombre, nombre_corto: null, visible: true, enlace: `https://campus.test/user/index.php?id=${id}`,
  activa: true, roles: [PROFESOR], cuenta_como_tutora: true, error: null, ...o,
});
const pagina = (o = {}) => ({
  project_id: 3, campus: 'Campus Inventado', estado: 'activa', total: 4, pagina: 1, paginas: 1, por_pagina: 20,
  leido_at: '2026-12-07T10:00:00Z',
  cursos: [
    curso(11, 'Logopedia infantil'),
    curso(12, 'Atención temprana', { roles: [GESTOR_SI] }),
    curso(13, 'Bienestar', { roles: [ALUMNA], cuenta_como_tutora: false, visible: false }),
    curso(14, 'Curso de verano', { activa: false, roles: [], cuenta_como_tutora: false }),
  ],
  ...o,
});
const CAMPUS = [{ project_id: 3, campus: 'Campus Inventado', estado: 'activa', campus_conectado: true, con_cuenta: true }];

function responder(porRuta) {
  get.mockImplementation(async (url) => {
    for (const [patron, r] of porRuta) if (patron.test(url)) return typeof r === 'function' ? r(url) : r;
    throw new Error(`sin respuesta para ${url}`);
  });
}

beforeEach(() => { get.mockReset(); });
afterEach(cleanup);

describe('Ficha del tutor › Cursos en Moodle', () => {
  it('cada curso con su rol y, en texto, si cuenta como tutora', async () => {
    responder([[/\/cursos-moodle$/, { success: true, data: { campus: CAMPUS } }], [/campus\/3\/cursos-moodle/, { success: true, data: pagina() }]]);
    render(<CursosMoodleDelTutor tutorId={9} />);

    const c11 = await screen.findByTestId('curso-moodle-11');
    expect(get).toHaveBeenCalledWith('/tutores/9/cursos-moodle');
    expect(get).toHaveBeenCalledWith('/tutores/9/campus/3/cursos-moodle?pagina=1');
    expect(within(c11).getByText('Profesor')).toBeInTheDocument();
    expect(within(c11).getByText('Cuenta como tutora')).toBeInTheDocument();
    expect(within(c11).getByRole('link', { name: /Participantes en Moodle/ })).toHaveAttribute('href', 'https://campus.test/user/index.php?id=11');

    const c12 = screen.getByTestId('curso-moodle-12');
    expect(within(c12).getByText('Gestor')).toBeInTheDocument();
    expect(c12).toHaveTextContent('(añadido en este campus)');
    expect(within(c12).getByText('Cuenta como tutora')).toBeInTheDocument();

    const c13 = screen.getByTestId('curso-moodle-13');
    expect(within(c13).getByText('No cuenta como tutora')).toBeInTheDocument();
    expect(c13).toHaveTextContent('(oculto a los alumnos)');

    expect(within(screen.getByTestId('curso-moodle-14')).getByText('Matrícula no activa')).toBeInTheDocument();
    expect(screen.getByTestId('cursos-campus-3')).toHaveTextContent('4 cursos · 2 de 4 cuentan como tutora');
  });

  it('un curso cuyo rol no se pudo leer lo dice, sin inventar', async () => {
    responder([[/\/cursos-moodle$/, { success: true, data: { campus: CAMPUS } }], [/campus\/3\/cursos-moodle/, {
      success: true, data: pagina({ total: 1, cursos: [curso(20, 'Uno', { roles: null, cuenta_como_tutora: null, activa: null, error: 'Database connection failed' })] }),
    }]]);
    render(<CursosMoodleDelTutor tutorId={9} />);
    const c = await screen.findByTestId('curso-moodle-20');
    expect(within(c).getByText('Rol sin leer')).toBeInTheDocument();
    expect(c).toHaveTextContent('Database connection failed');
    expect(within(c).queryByText(/cuenta como tutora/i)).not.toBeInTheDocument();
  });

  it('con muchos cursos, «Ver N más» pide la página siguiente y la añade', async () => {
    responder([
      [/\/cursos-moodle$/, { success: true, data: { campus: CAMPUS } }],
      [/pagina=2/, { success: true, data: pagina({ total: 3, pagina: 2, paginas: 2, por_pagina: 2, cursos: [curso(33, 'Tercero')] }) }],
      [/pagina=1/, { success: true, data: pagina({ total: 3, pagina: 1, paginas: 2, por_pagina: 2, cursos: [curso(31, 'Primero'), curso(32, 'Segundo')] }) }],
    ]);
    render(<CursosMoodleDelTutor tutorId={9} />);
    const boton = await screen.findByRole('button', { name: 'Ver 1 más' });
    expect(screen.getByText('2 de 3')).toBeInTheDocument();
    fireEvent.click(boton);
    await screen.findByTestId('curso-moodle-33');
    expect(get).toHaveBeenCalledWith('/tutores/9/campus/3/cursos-moodle?pagina=2');
    expect(screen.getByTestId('curso-moodle-31')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /más$/ })).not.toBeInTheDocument();
  });

  it('«Actualizar» vuelve a leer de Moodle', async () => {
    responder([[/\/cursos-moodle$/, { success: true, data: { campus: CAMPUS } }], [/campus\/3\/cursos-moodle/, { success: true, data: pagina() }]]);
    render(<CursosMoodleDelTutor tutorId={9} />);
    await screen.findByTestId('curso-moodle-11');
    await waitFor(() => expect(screen.getByRole('button', { name: /Actualizar/ })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /Actualizar/ }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/tutores/9/campus/3/cursos-moodle?pagina=1&actualizar=1'));
  });

  it('sin cuenta, el aviso; sin cursos, qué hacer; campus caído, «Reintentar»', async () => {
    const tres = [
      { ...CAMPUS[0], project_id: 1, campus: 'Sin cuenta' },
      { ...CAMPUS[0], project_id: 2, campus: 'Vacío' },
      { ...CAMPUS[0], project_id: 3, campus: 'Caído' },
    ];
    responder([
      [/\/cursos-moodle$/, { success: true, data: { campus: tres } }],
      [/campus\/1\//, { success: true, data: pagina({ project_id: 1, total: 0, cursos: [], leido_at: null, aviso: 'Sin cuenta de Moodle vinculada en este campus.' }) }],
      [/campus\/2\//, { success: true, data: pagina({ project_id: 2, total: 0, cursos: [] }) }],
      [/campus\/3\//, { success: true, data: pagina({ total: 0, cursos: [], leido_at: null, error: 'El campus no ha contestado como un Moodle.' }) }],
    ]);
    render(<CursosMoodleDelTutor tutorId={9} />);
    expect(await within(await screen.findByTestId('cursos-campus-1')).findByText(/Sin cuenta de Moodle vinculada/)).toBeInTheDocument();
    expect(await within(screen.getByTestId('cursos-campus-2')).findByText(/No está matriculada en ningún curso/)).toBeInTheDocument();
    const caido = screen.getByTestId('cursos-campus-3');
    expect(await within(caido).findByRole('alert')).toHaveTextContent('no ha contestado');
    await waitFor(() => expect(within(caido).getByRole('button', { name: 'Reintentar' })).toBeEnabled());
    fireEvent.click(within(caido).getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/tutores/9/campus/3/cursos-moodle?pagina=1&actualizar=1'));
  });

  it('mientras vuelve a leer, «Actualizar» y «Reintentar» lo dicen y no se pulsan dos veces', async () => {
    let soltar = () => {};
    const lento = new Promise((ok) => { soltar = ok; });
    const dos = [{ ...CAMPUS[0] }, { ...CAMPUS[0], project_id: 4, campus: 'Caído' }];
    responder([
      [/\/cursos-moodle$/, { success: true, data: { campus: dos } }],
      [/campus\/3\/.*actualizar=1/, () => lento],
      [/campus\/3\//, { success: true, data: pagina() }],
      [/campus\/4\/.*actualizar=1/, () => lento],
      [/campus\/4\//, { success: true, data: pagina({ project_id: 4, total: 0, cursos: [], leido_at: null, error: 'El campus ha contestado con un error HTTP 503.' }) }],
    ]);
    render(<CursosMoodleDelTutor tutorId={9} />);
    await screen.findByTestId('curso-moodle-11');
    const actualizar = screen.getByRole('button', { name: /Actualizar/ });
    await waitFor(() => expect(actualizar).toBeEnabled());
    fireEvent.click(actualizar);
    // Mientras lee: el botón lo dice y no se pulsa otra vez; cada campus dice que vuelve a leer.
    const bloque = screen.getByTestId('cursos-moodle-del-tutor');
    await waitFor(() => expect(bloque.querySelector('button')).toHaveTextContent('Leyendo…'));
    const leyendo = bloque.querySelector('button');
    expect(leyendo).toBeDisabled();
    expect(within(screen.getByTestId('cursos-campus-3')).getByRole('status')).toHaveTextContent('Volviendo a leer de Moodle');
    const caido = screen.getByTestId('cursos-campus-4');
    expect(within(caido).getByRole('button', { name: 'Leyendo…' })).toBeDisabled();
    fireEvent.click(leyendo);
    expect(get.mock.calls.filter(([u]) => /actualizar=1/.test(u))).toHaveLength(2);
    soltar({ success: true, data: pagina() });
    await waitFor(() => expect(screen.getByRole('button', { name: /Actualizar/ })).toBeEnabled());
  });

  it('si el campus tarda en contestar, lo dice', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      responder([[/\/cursos-moodle$/, { success: true, data: { campus: CAMPUS } }], [/campus\/3\//, () => new Promise(() => {})]]);
      render(<CursosMoodleDelTutor tutorId={9} />);
      const leyendo = await screen.findByText(/Leyendo sus cursos en Moodle…/);
      expect(leyendo).not.toHaveTextContent('tarda en contestar');
      await act(async () => { vi.advanceTimersByTime(4100); });
      expect(screen.getByText(/Leyendo sus cursos en Moodle…/)).toHaveTextContent('El campus tarda en contestar; seguimos intentándolo.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('QA: sin conexión con el servidor, lo dice en español y no «Failed to fetch»', async () => {
    responder([
      [/\/cursos-moodle$/, { success: true, data: { campus: CAMPUS } }],
      [/campus\/3\//, () => { throw new TypeError('Failed to fetch'); }],
    ]);
    render(<CursosMoodleDelTutor tutorId={9} />);
    const alerta = await within(await screen.findByTestId('cursos-campus-3')).findByRole('alert');
    expect(alerta).toHaveTextContent('No hay conexión con el servidor');
    expect(alerta).not.toHaveTextContent(/failed to fetch/i);
  });

  it('sin campus, o si la petición falla (sin permiso, no es tutora), no sale', async () => {
    responder([[/\/cursos-moodle$/, { success: true, data: { campus: [] } }]]);
    const { container } = render(<CursosMoodleDelTutor tutorId={9} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    cleanup();
    get.mockReset();
    get.mockRejectedValue({ status: 404 });
    const otro = render(<CursosMoodleDelTutor tutorId={10} />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    expect(otro.container).toBeEmptyDOMElement();
  });
});
