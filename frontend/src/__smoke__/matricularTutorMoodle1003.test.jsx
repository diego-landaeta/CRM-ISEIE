// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';

/**
 * CRM-ISEIE#1003 (gemela de CRM#1395) · «Matricular en cursos» desde «Cursos en Moodle» de la
 * ficha del tutor. CRM-ISEIE#1017 (gemela de CRM#1425) · «Quitarle los cursos en Moodle» a un
 * tutor retirado.
 *   · el botón solo sale con el permiso, a un tutor activo y en un campus con cuenta vinculada;
 *   · nada se manda a Moodle antes de la vista previa; los cursos donde ya está no se eligen;
 *   · el resultado curso a curso y «Reintentar los que faltan» solo con los que fallaron;
 *   · si al plugin del campus le falta la función, se dice y no se deja seguir;
 *   · retirado: el aviso, sin «Matricular»; la vista previa por campus dice qué se quita y qué
 *     no, un campus caído se reintenta solo, y lo que no se pudo quitar se dice y se reintenta.
 *
 *   npx vitest run src/__smoke__/matricularTutorMoodle1003.test.jsx
 */
const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get, post }, API_BASE_URL: '/api', getAccessToken: () => null, setAccessToken: () => {} }));

const { default: CursosMoodleDelTutor } = await import('@/modules/tutores/components/CursosMoodleDelTutor');

const CAMPUS = [
  { project_id: 3, campus: 'Campus Norte', estado: 'activa', campus_conectado: true, con_cuenta: true },
  { project_id: 4, campus: 'Campus Sur', estado: 'activa', campus_conectado: true, con_cuenta: true },
  { project_id: 5, campus: 'Campus sin cuenta', estado: 'pendiente', campus_conectado: true, con_cuenta: false },
];
const pagina = (pid) => ({
  project_id: pid, campus: 'x', estado: 'activa', total: 0, pagina: 1, paginas: 1, por_pagina: 20, leido_at: null, cursos: [],
});
const vistaMatricula = (o = {}) => ({
  project_id: 3, campus: 'Campus Norte', activo: true, rol_de_serie: 'editingteacher', falta: null, max_cursos: 30,
  roles: [{ rol: 'editingteacher', nombre: 'Profesor' }, { rol: 'teacher', nombre: 'Profesor sin permiso de edición' }],
  cursos: [
    { id: 12, nombre: 'Atención temprana', visible: true, ya_esta: false, enlace: 'https://norte.test/user/index.php?id=12' },
    { id: 11, nombre: 'Logopedia infantil', visible: true, ya_esta: true, enlace: null },
    { id: 14, nombre: 'Voz y habla', visible: false, ya_esta: false, enlace: 'https://norte.test/user/index.php?id=14' },
  ],
  ...o,
});

function responder(porRuta) {
  get.mockImplementation(async (url) => {
    for (const [patron, r] of porRuta) if (patron.test(url)) return typeof r === 'function' ? r(url) : r;
    throw new Error(`sin respuesta para ${url}`);
  });
}
const base = (activo = true) => [
  [/\/tutores\/9\/cursos-moodle$/, { success: true, data: { campus: CAMPUS, activo } }],
  [/campus\/(\d)\/cursos-moodle/, (url) => ({ success: true, data: pagina(Number(url.match(/campus\/(\d)/)[1])) })],
];

beforeEach(() => { get.mockReset(); post.mockReset(); });
afterEach(cleanup);

describe('CRM-ISEIE#1003 · Matricular en cursos', () => {
  it('sin el permiso no sale el botón; con él, solo en los campus con cuenta vinculada', async () => {
    responder(base());
    const { unmount } = render(<CursosMoodleDelTutor tutorId={9} tutorNombre="Laura Méndez" />);
    await screen.findByTestId('cursos-campus-3');
    expect(screen.queryByRole('button', { name: /Matricular en cursos/ })).toBeNull();
    unmount();
    render(<CursosMoodleDelTutor tutorId={9} tutorNombre="Laura Méndez" puedeMatricular />);
    await screen.findByTestId('cursos-campus-3');
    expect(within(screen.getByTestId('cursos-campus-3')).getByRole('button', { name: /Matricular en cursos/ })).toBeInTheDocument();
    expect(within(screen.getByTestId('cursos-campus-5')).queryByRole('button', { name: /Matricular en cursos/ })).toBeNull();
  });

  it('elegir, vista previa, matricular y reintentar solo lo que falló', async () => {
    responder([...base(), [/campus\/3\/matricular-moodle/, { success: true, data: vistaMatricula() }]]);
    post.mockResolvedValueOnce({
      success: true,
      data: {
        project_id: 3, campus: 'Campus Norte', rol: 'editingteacher', rol_nombre: 'Profesor', matriculados: 1, ya_estaban: 0, fallidos: 1,
        resultados: [
          { id: 12, nombre: 'Atención temprana', enlace: null, resultado: 'matriculado', motivo: null },
          { id: 14, nombre: 'Voz y habla', enlace: 'https://norte.test/user/index.php?id=14', resultado: 'error', motivo: 'El campus ha contestado con un error HTTP 503. Puede estar caído o saturado un momento: pulsa «Reintentar» en unos minutos.' },
        ],
      },
    }).mockResolvedValueOnce({
      success: true,
      data: {
        project_id: 3, campus: 'Campus Norte', rol: 'editingteacher', rol_nombre: 'Profesor', matriculados: 1, ya_estaban: 0, fallidos: 0,
        resultados: [{ id: 14, nombre: 'Voz y habla', enlace: null, resultado: 'matriculado', motivo: null }],
      },
    });
    render(<CursosMoodleDelTutor tutorId={9} tutorNombre="Laura Méndez" puedeMatricular />);
    fireEvent.click(await within(await screen.findByTestId('cursos-campus-3')).findByRole('button', { name: /Matricular en cursos/ }));
    const dialogo = await screen.findByTestId('matricular-en-cursos');
    await within(dialogo).findByText('Atención temprana');
    expect(get).toHaveBeenCalledWith('/tutores/9/campus/3/matricular-moodle');

    // Donde ya está: marcado y sin poder elegirlo.
    const ya = within(dialogo).getByLabelText(/Logopedia infantil/);
    expect(ya).toBeChecked();
    expect(ya).toBeDisabled();
    expect(within(dialogo).getByLabelText('Rol en los cursos')).toHaveValue('editingteacher');
    expect(within(dialogo).getByLabelText('Rol en los cursos').className).toMatch(/h-8 .*rounded-\[7px\] border border-border bg-card .*text-\[13px\]/);

    fireEvent.click(within(dialogo).getByLabelText(/Atención temprana/));
    fireEvent.click(within(dialogo).getByLabelText(/Voz y habla/));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Ver vista previa (2)' }));
    const previa = within(dialogo).getByTestId('vista-previa-matricula');
    expect(previa).toHaveTextContent('Se matriculará a Laura Méndez como Profesor en estos 2 cursos de Campus Norte');
    expect(previa).toHaveTextContent('Atención temprana');
    expect(post).not.toHaveBeenCalled();

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Matricular en 2 cursos' }));
    await within(dialogo).findByTestId('resultado-matricula');
    expect(post).toHaveBeenCalledWith('/tutores/9/campus/3/matricular-moodle', { rol: 'editingteacher', cursos: [12, 14] });
    expect(within(dialogo).getByTestId('resultado-12')).toHaveTextContent('Matriculado');
    expect(within(dialogo).getByTestId('resultado-14')).toHaveTextContent('Sin hacer');
    expect(within(dialogo).getByTestId('resultado-14')).toHaveTextContent('pulsa «Reintentar» en unos minutos');

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Reintentar los que faltan (1)' }));
    await waitFor(() => expect(within(dialogo).getByTestId('resultado-14')).toHaveTextContent('Matriculado'));
    expect(post).toHaveBeenLastCalledWith('/tutores/9/campus/3/matricular-moodle', { rol: 'editingteacher', cursos: [14] });
    expect(within(dialogo).getByTestId('resultado-12')).toHaveTextContent('Matriculado');
    expect(within(dialogo).queryByRole('button', { name: /Reintentar los que faltan/ })).toBeNull();
  });

  it('si al plugin del campus le falta la función, se dice y no se deja seguir', async () => {
    const falta = 'El plugin del CRM de este campus aún no deja matricular tutores (falta «enrol_manual_enrol_users» en su servicio): hay que actualizar el plugin local_crm del campus.';
    responder([...base(), [/campus\/3\/matricular-moodle/, { success: true, data: vistaMatricula({ falta }) }]]);
    render(<CursosMoodleDelTutor tutorId={9} tutorNombre="Laura Méndez" puedeMatricular />);
    fireEvent.click(await within(await screen.findByTestId('cursos-campus-3')).findByRole('button', { name: /Matricular en cursos/ }));
    const dialogo = await screen.findByTestId('matricular-en-cursos');
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent('enrol_manual_enrol_users');
    expect(within(dialogo).getByRole('button', { name: 'Elige algún curso' })).toBeDisabled();
  });
});

describe('CRM-ISEIE#1017 · Quitarle los cursos en Moodle', () => {
  const vistaNorte = {
    project_id: 3, campus: 'Campus Norte', activo: false, falta: null,
    cursos: [
      { id: 12, nombre: 'Atención temprana', enlace: null, por: ['crm'], formaciones: null, roles: ['Profesor'], estado: 'se_quita', motivo: null },
      { id: 13, nombre: 'Bienestar', enlace: null, por: ['formacion'], formaciones: 'Bienestar emocional', roles: ['Profesor sin permiso de edición'], estado: 'se_quita', motivo: null },
      { id: 14, nombre: 'Curso de verano', enlace: 'https://norte.test/user/index.php?id=14', por: ['crm'], formaciones: null, roles: ['Profesor', 'Estudiante'], estado: 'no_se_toca', motivo: 'También es Estudiante en este curso y Moodle quitaría su matrícula entera: quítale el rol de profesor a mano en Moodle.' },
      { id: 15, nombre: 'Voz y habla', enlace: null, por: [], formaciones: null, roles: null, estado: 'no_se_toca', motivo: 'No lo matriculó el CRM ni es de sus formaciones: no se toca.' },
    ],
  };

  it('retirado: el aviso con el botón, y ya no se ofrece matricular', async () => {
    responder(base(false));
    render(<CursosMoodleDelTutor tutorId={9} tutorNombre="Laura Méndez" puedeMatricular />);
    const aviso = await screen.findByTestId('aviso-retirado-moodle');
    expect(aviso).toHaveTextContent('Está retirado');
    expect(within(aviso).getByRole('button', { name: /Quitarle los cursos en Moodle/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Matricular en cursos/ })).toBeNull();
  });

  it('vista previa por campus, un campus caído se reintenta solo, y lo que falla se dice y se reintenta', async () => {
    let surCaido = true;
    responder([
      ...base(false),
      [/campus\/3\/quitar-moodle/, { success: true, data: vistaNorte }],
      [/campus\/4\/quitar-moodle/, () => (surCaido
        ? { success: true, data: { project_id: 4, campus: 'Campus Sur', activo: false, falta: null, cursos: [], error: 'El campus ha contestado con un error HTTP 503. Puede estar caído o saturado un momento: pulsa «Reintentar» en unos minutos.' } }
        : { success: true, data: { project_id: 4, campus: 'Campus Sur', activo: false, falta: null, cursos: [] } })],
    ]);
    post.mockResolvedValueOnce({
      success: true,
      data: {
        project_id: 3, campus: 'Campus Norte', quitados: 1, no_se_tocan: 0, fallidos: 1,
        resultados: [
          { id: 12, nombre: 'Atención temprana', enlace: null, resultado: 'quitado', motivo: null },
          { id: 13, nombre: 'Bienestar', enlace: null, resultado: 'error', motivo: 'El campus ha contestado con un error HTTP 503. Puede estar caído o saturado un momento: pulsa «Reintentar» en unos minutos.' },
        ],
      },
    }).mockResolvedValueOnce({
      success: true,
      data: { project_id: 3, campus: 'Campus Norte', quitados: 1, no_se_tocan: 0, fallidos: 0, resultados: [{ id: 13, nombre: 'Bienestar', enlace: null, resultado: 'quitado', motivo: null }] },
    });

    render(<CursosMoodleDelTutor tutorId={9} tutorNombre="Laura Méndez" puedeMatricular />);
    fireEvent.click(within(await screen.findByTestId('aviso-retirado-moodle')).getByRole('button', { name: /Quitarle los cursos en Moodle/ }));
    const dialogo = await screen.findByTestId('quitar-cursos-moodle');
    expect(dialogo).toHaveTextContent('su cuenta de Moodle no se borra');

    const norte = await within(dialogo).findByTestId('quitar-campus-3');
    await within(norte).findByText('Atención temprana');
    expect(within(norte).getByLabelText(/Atención temprana/)).toBeChecked();
    expect(within(norte).getByLabelText(/Bienestar/)).toBeChecked();
    expect(within(norte).getByTestId('quitar-curso-13')).toHaveTextContent('de su formación Bienestar emocional');
    expect(within(norte).getByTestId('quitar-curso-14')).toHaveTextContent('no se toca');
    expect(within(norte).getByTestId('quitar-curso-14')).toHaveTextContent('quítale el rol de profesor a mano');
    expect(within(norte).queryByLabelText(/Curso de verano/)).toBeNull();
    // El campus sin cuenta vinculada ni se pide.
    expect(get.mock.calls.map(([u]) => u).filter((u) => u.includes('/campus/5/quitar-moodle'))).toEqual([]);

    // Sur, caído: lo dice y se reintenta solo ese.
    const sur = within(dialogo).getByTestId('quitar-campus-4');
    expect(await within(sur).findByRole('alert')).toHaveTextContent('pulsa «Reintentar»');
    surCaido = false;
    fireEvent.click(within(sur).getByRole('button', { name: 'Reintentar' }));
    await within(sur).findByText('No está matriculado en ningún curso de este campus.');

    expect(post).not.toHaveBeenCalled();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Quitar en 2 cursos' }));
    await waitFor(() => expect(within(dialogo).getByTestId('resultado-12')).toHaveTextContent('Quitado'));
    expect(post).toHaveBeenCalledWith('/tutores/9/campus/3/quitar-moodle', { cursos: [12, 13] });
    expect(post).toHaveBeenCalledTimes(1);
    expect(within(dialogo).getByTestId('resultado-13')).toHaveTextContent('Sin hacer');
    expect(dialogo).toHaveTextContent('Falta 1 curso por quitar');

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Reintentar los que faltan (1)' }));
    await waitFor(() => expect(within(dialogo).getByTestId('resultado-13')).toHaveTextContent('Quitado'));
    expect(post).toHaveBeenLastCalledWith('/tutores/9/campus/3/quitar-moodle', { cursos: [13] });
    expect(dialogo).not.toHaveTextContent('por quitar');
  });
});
