// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';

/*
  «Subir al campus» (Diego, 11/12/2026: «subir archivos, crear tareas, vídeos y todo eso para
  el Moodle desde el CRM»). La tutora redactora elige campus, curso y módulo, y sube lo que ha
  hecho; queda oculto a los alumnos salvo que marque «visible». API simulada, datos inventados.
*/
const h = vi.hoisted(() => ({
  toasts: [],
  subir: vi.fn(async (_p, _c, seccion, d) => ({ data: { cmid: 90, nombre: d.nombre, visible: !!d.visible, url: 'https://campus.test/mod/url/view.php?id=90', tipo: d.tipo, seccion } })),
  curso: vi.fn(async () => ({ data: {
    secciones: [
      { id: 10, numero: 0, nombre: null, visible: true, actividades: [{ cmid: 1, tipo: 'forum', nombre: 'Avisos', url: null, visible: true }] },
      { id: 11, numero: 1, nombre: 'Módulo 1. Fundamentos', visible: true, actividades: [] },
      { id: 12, numero: 2, nombre: 'Módulo 2. Evaluación', visible: true, actividades: [{ cmid: 2, tipo: 'resource', nombre: 'Guía', url: null, visible: false }] },
    ],
    subidos: [],
  } })),
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: (t) => h.toasts.push(t), useToast: () => ({ toasts: [], addListener: () => () => {} }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContextOpcional: () => ({ activeProject: null }) }));
vi.mock('@/modules/moodle/api/contenido.api', () => ({
  contenidoApi: {
    campus: async () => ({ data: { campus: [
      { id: 2, nombre: 'Campus de ejemplo', conectado: true },
      { id: 7, nombre: 'Campus sin Moodle', conectado: false },
    ], tope_mb: 500 } }),
    cursos: async () => ({ data: { total: 2, cursos: [
      { id: 31, nombre: 'Diplomado de ejemplo', visible: true },
      { id: 32, nombre: 'Curso en preparación', visible: false },
    ] } }),
    curso: h.curso,
    subir: h.subir,
  },
}));

const { default: SubirContenidoPage, textoAHtml } = await import('@/modules/moodle/pages/SubirContenidoPage');

afterEach(() => { cleanup(); h.toasts.length = 0; h.subir.mockClear(); h.curso.mockClear(); });

async function abrirModulo2() {
  render(<SubirContenidoPage />);
  fireEvent.click(await screen.findByRole('button', { name: /Diplomado de ejemplo/ }));
  const modulos = await screen.findByRole('list', { name: 'Módulos del curso' });
  const fila = within(modulos).getByText(/Módulo 2\. Evaluación/).closest('li');
  fireEvent.click(within(fila).getByRole('button', { name: /Añadir/ }));
  return screen.findByRole('form', { name: 'Subir al módulo' });
}

describe('Subir al campus', () => {
  it('con un solo campus conectado, entra directo a sus cursos; el que no tiene Moodle se dice', async () => {
    render(<SubirContenidoPage />);
    expect(await screen.findByRole('button', { name: /Diplomado de ejemplo/ })).toBeTruthy();
    expect(screen.getByText(/oculto/)).toBeTruthy();
    expect(screen.getByText(/Sin Moodle conectado \(no salen\): Campus sin Moodle/)).toBeTruthy();
  });

  it('el curso enseña sus módulos y lo que ya tienen', async () => {
    render(<SubirContenidoPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Diplomado de ejemplo/ }));
    expect(await screen.findByText('Módulo 1. Fundamentos')).toBeTruthy();
    expect(screen.getByText(/Archivo: Guía \(oculto\)/)).toBeTruthy();
    expect(screen.getByText('Vacío')).toBeTruthy();
    expect(h.curso).toHaveBeenCalledWith(2, 31);
  });

  it('sin nombre ni dirección no sube, y dice qué falta', async () => {
    const form = await abrirModulo2();
    fireEvent.click(within(form).getByRole('button', { name: /^Enlace$/ }));
    fireEvent.click(within(form).getByRole('button', { name: /Subir al campus/ }));
    expect(await within(form).findByText(/Ponle un nombre/)).toBeTruthy();
    expect(within(form).getByText(/empezando por https/)).toBeTruthy();
    expect(h.subir).not.toHaveBeenCalled();
  });

  it('un vídeo de YouTube va como enlace, al módulo 2 y oculto', async () => {
    const form = await abrirModulo2();
    fireEvent.click(within(form).getByRole('button', { name: /^Vídeo$/ }));
    fireEvent.click(within(form).getByRole('button', { name: /Enlace de YouTube o Vimeo/ }));
    fireEvent.change(within(form).getAllByRole('textbox')[0], { target: { value: 'Clase grabada' } });
    fireEvent.change(within(form).getByPlaceholderText('https://'), { target: { value: 'https://www.youtube.com/watch?v=ejemplo' } });
    fireEvent.click(within(form).getByRole('button', { name: /Subir al campus/ }));
    await waitFor(() => expect(h.subir).toHaveBeenCalledTimes(1));
    const [proyecto, curso, seccion, datos] = h.subir.mock.calls[0];
    expect([proyecto, curso, seccion]).toEqual([2, 31, 2]);
    expect(datos).toMatchObject({ tipo: 'enlace', nombre: 'Clase grabada', url: 'https://www.youtube.com/watch?v=ejemplo', visible: false, archivo: null });
    await waitFor(() => expect(h.toasts[0]?.title).toBe('Subido al campus'));
    expect(h.toasts[0].description).toMatch(/oculto a los alumnos/);
  });

  it('una tarea lleva su fecha con zona y sus instrucciones en HTML', async () => {
    const form = await abrirModulo2();
    fireEvent.click(within(form).getByRole('button', { name: /^Tarea$/ }));
    const [nombre, instrucciones] = within(form).getAllByRole('textbox');
    fireEvent.change(nombre, { target: { value: 'Caso práctico' } });
    fireEvent.change(instrucciones, { target: { value: 'Lee el caso.\n\nEntrega <tu> informe.' } });
    fireEvent.change(form.querySelector('input[type="datetime-local"]'), { target: { value: '2026-12-20T18:00' } });
    fireEvent.click(within(form).getByLabelText(/Visible para los alumnos ya/));
    fireEvent.click(within(form).getByRole('button', { name: /Subir al campus/ }));
    await waitFor(() => expect(h.subir).toHaveBeenCalledTimes(1));
    const datos = h.subir.mock.calls[0][3];
    expect(datos.tipo).toBe('tarea');
    expect(datos.visible).toBe(true);
    expect(datos.fechaEntrega).toBe(new Date('2026-12-20T18:00').toISOString());
    expect(datos.descripcion).toBe('<p>Lee el caso.</p><p>Entrega &lt;tu&gt; informe.</p>');
  });

  it('un H5P exige un .h5p', async () => {
    const form = await abrirModulo2();
    fireEvent.click(within(form).getByRole('button', { name: /^H5P$/ }));
    const archivo = new File(['x'], 'actividad.zip', { type: 'application/zip' });
    fireEvent.change(form.querySelector('input[type="file"]'), { target: { files: [archivo] } });
    fireEvent.click(within(form).getByRole('button', { name: /Subir al campus/ }));
    expect(await within(form).findByText(/Un H5P es un archivo \.h5p/)).toBeTruthy();
    expect(h.subir).not.toHaveBeenCalled();
  });

  it('textoAHtml: párrafos y saltos, sin dejar pasar etiquetas', () => {
    expect(textoAHtml('Uno\nsigue\n\n<script>x</script>')).toBe('<p>Uno<br>sigue</p><p>&lt;script&gt;x&lt;/script&gt;</p>');
    expect(textoAHtml('   ')).toBe('');
  });
});
