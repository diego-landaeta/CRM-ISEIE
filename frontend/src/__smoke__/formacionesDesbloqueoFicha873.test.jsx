// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

/**
 * CRM#873 · Formaciones: el aviso de «se desbloquea» distinto en Moodle, también en la ficha de la
 * formación y en el listado (antes solo salía en la vista previa de «Actualizar en Moodle», CRM#1198).
 *   · en cada módulo con otros días en Moodle, la misma línea de `textoDelDesbloqueoDistinto`, con
 *     «Llevar a Moodle» (abre la misma pregunta de «Actualizar en Moodle») y «Traer lo de Moodle»
 *     (copia esos días aquí y el aviso se va);
 *   · «Comprobar ahora» vuelve a leer Moodle; se dice cuándo se comprobó;
 *   · sin el plugin 1.16.0 (no se puede saber), no sale nada; lo que cuenta desde la matrícula no
 *     se puede traer; con cambios sin guardar, los botones esperan;
 *   · el listado marca las formaciones con alguna diferencia.
 *
 *   npx vitest run src/test/formacionesDesbloqueoFicha873.test.jsx
 */
const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
const put = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => vi.fn());
const permisos = vi.hoisted(() => ({ todos: true }));
vi.mock('@/shared/api/client', () => ({ default: { get, post, put }, API_BASE_URL: '/api', getAccessToken: () => null, setAccessToken: () => {} }));
vi.mock('@/shared/hooks/useToast', () => ({ toast }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => permisos.todos }) }));
vi.mock('@/shared/hooks/useCampusDeLaPantalla', () => ({ useCampusDeLaPantalla: () => ({ id: 1 }) }));
vi.mock('@/modules/products/components/AlumnosDeFormacion', () => ({ default: () => null }));
vi.mock('@/shared/components/ui/ElegirCampus', () => ({ default: () => null }));

const { default: FormacionEditorPage } = await import('@/modules/products/pages/FormacionEditorPage');
const { default: FormacionesPage } = await import('@/modules/products/pages/FormacionesPage');
const { cuandoSeComprobo, distintoDelModulo, textoDeLaMarca } = await import('@/modules/products/lib/moodleFormacion');

beforeEach(() => { get.mockReset(); post.mockReset(); put.mockReset(); toast.mockReset(); permisos.todos = true; });
afterEach(cleanup);

const AHORA = new Date().toISOString();
const PRACTICA = { posicion: 1, modulo: 'Práctica', en_moodle: 15, desde_moodle: 1, aqui: 7, modulo_id: 2 };
const desbloqueo = (distintos, extra = {}) => ({ comprobado_at: AHORA, se_sabe: true, distintos, ...extra });
const formacion = (d, dias = [null, 7, 30]) => ({
  id: 55, project_id: 1, nombre: 'Máster en Voz', tipo_formacion: 'master', tipo_por_nombre: null,
  horas_totales: 1500, horas_texto: '1500 horas', precio: null, moneda: 'EUR', modalidad: 'Online',
  fecha_inicio: '2027-02-01', fecha_fin: null, fecha_inicio_texto: null, activa: true, de_la_web: false, url_info: null,
  horas_de_los_modulos: 0, tutoras: [],
  cursos_moodle: [{ curso_moodle_id: 9, curso_nombre: 'Máster en Voz', dias_secciones: [null, 7, 30] }],
  modulos: [
    { id: 1, orden: 1, titulo: 'Fundamentos', descripcion: null, horas: null, dias_desbloqueo: dias[0] },
    { id: 2, orden: 2, titulo: 'Práctica', descripcion: null, horas: null, dias_desbloqueo: dias[1] },
    { id: 3, orden: 3, titulo: 'Final', descripcion: null, horas: null, dias_desbloqueo: dias[2] },
  ],
  moodle: { disponible: true, conectado: true },
  desbloqueo_moodle: d,
});
const vista = (d) => ({
  success: true,
  data: {
    accion: 'actualizar', nombre: 'Máster en Voz', tipo: 'master', inicio: null, fin: null,
    secciones: ['Fundamentos', 'Práctica', 'Final'], desbloqueo: [null, 7, 30], quitar_desbloqueo: [null, null, null],
    desbloqueo_distinto: d?.distintos ?? [], desbloqueo_moodle: d, cursos_unidos: [{ id: 9, nombre: 'Máster en Voz', url: null }],
  },
});
/** La ficha y la vista previa contestan con lo mismo (lo normal: la vista previa acaba de leerlo). */
const respuestas = (f, v = f.desbloqueo_moodle) => (url) => {
  if (url.startsWith('/products/55/formacion?')) return Promise.resolve({ success: true, data: f });
  if (url.startsWith('/products/55/formacion/moodle')) return Promise.resolve(vista(v));
  return Promise.resolve({ success: true, data: [] });
};
const abrirFicha = () => render(
  <MemoryRouter initialEntries={['/productos/formaciones/55?campus=1']}>
    <Routes><Route path="/productos/formaciones/:id" element={<FormacionEditorPage />} /></Routes>
  </MemoryRouter>,
);
const moduloDe = (titulo) => screen.getByDisplayValue(titulo).closest('li');

describe('las piezas', () => {
  it('cuándo se comprobó', () => {
    const ahora = new Date('2026-12-11T10:30:00Z');
    expect(cuandoSeComprobo('2026-12-11T10:29:40Z', ahora)).toBe('hace un momento');
    expect(cuandoSeComprobo('2026-12-11T10:05:00Z', ahora)).toBe('hace 25 min');
    expect(cuandoSeComprobo('2026-12-11T08:15:00Z', ahora)).toBe('hoy a las 09:15');
    expect(cuandoSeComprobo('2026-12-09T17:05:00Z', ahora)).toBe('el 9 dic a las 18:05');
    expect(cuandoSeComprobo(null, ahora)).toBeNull();
  });

  it('el aviso de cada módulo: por su id; sin poder saberlo, ninguno', () => {
    const d = desbloqueo([PRACTICA]);
    expect(distintoDelModulo(d, 2, 0)).toBe(PRACTICA);
    expect(distintoDelModulo(d, 1, 1)).toBeNull();
    expect(distintoDelModulo({ ...d, se_sabe: false }, 2, 1)).toBeNull();
    expect(distintoDelModulo(null, 2, 1)).toBeNull();
  });

  it('la marca del listado', () => {
    expect(textoDeLaMarca(1)).toBe('Un módulo tiene otros días de «se desbloquea» en Moodle');
    expect(textoDeLaMarca(3)).toBe('3 módulos tienen otros días de «se desbloquea» en Moodle');
  });
});

describe('la ficha de la formación', () => {
  it('avisa en el módulo con otros días en Moodle, con las dos acciones', async () => {
    get.mockImplementation(respuestas(formacion(desbloqueo([PRACTICA]))));
    abrirFicha();
    const aviso = await screen.findByText('En Moodle tiene 15 días; aquí, 7. Al llevarlo a Moodle se pondrán 7.', { selector: '[data-testid="modulo-desbloqueo-distinto"] p' }, { timeout: 5000 });
    expect(aviso).toHaveClass('text-warning');
    const practica = moduloDe('Práctica');
    expect(within(practica).getByTestId('modulo-desbloqueo-distinto')).toBeInTheDocument();
    expect(within(practica).getByRole('button', { name: /Llevar a Moodle/ })).toBeEnabled();
    expect(within(practica).getByRole('button', { name: /Traer lo de Moodle/ })).toBeEnabled();
    // Los otros módulos, sin aviso.
    expect(within(moduloDe('Fundamentos')).queryByTestId('modulo-desbloqueo-distinto')).toBeNull();
    expect(within(moduloDe('Final')).queryByTestId('modulo-desbloqueo-distinto')).toBeNull();
    expect(screen.getByTestId('desbloqueo-comprobado')).toHaveTextContent('En Moodle, un módulo tiene otros días de «se desbloquea» que aquí.');
    expect(screen.getByTestId('desbloqueo-comprobado')).toHaveTextContent('Comprobado hace un momento.');
    // Abrir la ficha no cambia nada.
    expect(post).not.toHaveBeenCalled();
  });

  it('«Traer lo de Moodle» copia esos días aquí y el aviso se va', async () => {
    get.mockImplementation(respuestas(formacion(desbloqueo([PRACTICA]))));
    const traida = formacion(desbloqueo([]), [null, 15, 30]);
    post.mockResolvedValue({ success: true, data: { traidos: [{ modulo_id: 2, modulo: 'Práctica', dias: 15 }], formacion: traida } });
    abrirFicha();
    await screen.findAllByTestId('modulo-desbloqueo-distinto');
    get.mockImplementation(respuestas(traida));
    fireEvent.click(within(moduloDe('Práctica')).getByRole('button', { name: /Traer lo de Moodle/ }));
    await waitFor(() => expect(screen.queryByTestId('modulo-desbloqueo-distinto')).toBeNull());
    expect(post).toHaveBeenCalledWith('/products/55/formacion/moodle/desbloqueo/traer', { projectId: 1, modulo_ids: [2] });
    expect(screen.getByLabelText('Se desbloquea a los … días, módulo 2')).toHaveValue(15);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Días traídos de Moodle', description: 'Práctica: a los 15 días' }));
    expect(screen.getByTestId('desbloqueo-comprobado')).toHaveTextContent('Los días de «se desbloquea» coinciden con Moodle.');
  });

  it('«Llevar a Moodle» abre la misma pregunta que «Actualizar en Moodle»', async () => {
    get.mockImplementation(respuestas(formacion(desbloqueo([PRACTICA]))));
    abrirFicha();
    await screen.findAllByTestId('modulo-desbloqueo-distinto');
    await screen.findByRole('button', { name: /Actualizar en Moodle/ });
    fireEvent.click(within(moduloDe('Práctica')).getByRole('button', { name: /Llevar a Moodle/ }));
    expect(await screen.findByText('Actualizar el curso en Moodle')).toBeInTheDocument();
    // Solo pregunta: no se lleva nada hasta confirmar.
    expect(post).not.toHaveBeenCalled();
  });

  it('«Comprobar ahora» vuelve a leer Moodle', async () => {
    get.mockImplementation(respuestas(formacion(desbloqueo([]))));
    post.mockResolvedValue({ success: true, data: desbloqueo([PRACTICA]) });
    abrirFicha();
    const boton = await screen.findByRole('button', { name: /Comprobar ahora/ });
    expect(screen.queryByTestId('modulo-desbloqueo-distinto')).toBeNull();
    fireEvent.click(boton);
    expect(await screen.findByTestId('modulo-desbloqueo-distinto')).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith('/products/55/formacion/moodle/desbloqueo', { projectId: 1 });
  });

  it('sin el plugin 1.16.0 (no se puede saber): no sale nada', async () => {
    const nada = { comprobado_at: AHORA, se_sabe: false, distintos: [] };
    get.mockImplementation(respuestas(formacion(nada)));
    abrirFicha();
    await screen.findByRole('button', { name: /Actualizar en Moodle/ });
    expect(screen.queryByTestId('desbloqueo-comprobado')).toBeNull();
    expect(screen.queryByTestId('modulo-desbloqueo-distinto')).toBeNull();
    expect(screen.queryByRole('button', { name: /Comprobar ahora/ })).toBeNull();
  });

  it('lo leído al abrir la vista previa manda sobre lo guardado', async () => {
    get.mockImplementation(respuestas(formacion(desbloqueo([])), desbloqueo([PRACTICA])));
    abrirFicha();
    expect(await screen.findByTestId('modulo-desbloqueo-distinto')).toBeInTheDocument();
  });

  it('desde la matrícula: se avisa, pero no se puede traer', async () => {
    const matricula = { ...PRACTICA, en_moodle: 7, desde_moodle: 3 };
    get.mockImplementation(respuestas(formacion(desbloqueo([matricula]))));
    abrirFicha();
    const practica = (await screen.findByTestId('modulo-desbloqueo-distinto')).closest('li');
    expect(practica).toHaveTextContent('En Moodle tiene 7 días desde la matrícula');
    expect(within(practica).getByRole('button', { name: /Llevar a Moodle/ })).toBeInTheDocument();
    expect(within(practica).queryByRole('button', { name: /Traer lo de Moodle/ })).toBeNull();
  });

  it('con cambios sin guardar, los botones esperan', async () => {
    get.mockImplementation(respuestas(formacion(desbloqueo([PRACTICA]))));
    abrirFicha();
    await screen.findByTestId('modulo-desbloqueo-distinto');
    fireEvent.change(screen.getByDisplayValue('Fundamentos'), { target: { value: 'Fundamentos de la voz' } });
    const practica = moduloDe('Práctica');
    expect(within(practica).getByRole('button', { name: /Llevar a Moodle/ })).toBeDisabled();
    expect(within(practica).getByRole('button', { name: /Traer lo de Moodle/ })).toBeDisabled();
    expect(within(practica).getByText('Guarda antes los cambios.')).toBeInTheDocument();
  });

  it('el aviso va con el módulo aunque se reordene', async () => {
    get.mockImplementation(respuestas(formacion(desbloqueo([PRACTICA]))));
    abrirFicha();
    await screen.findByTestId('modulo-desbloqueo-distinto');
    fireEvent.click(screen.getByRole('button', { name: 'Subir el módulo 2' }));
    expect(within(moduloDe('Práctica')).getByTestId('modulo-desbloqueo-distinto')).toBeInTheDocument();
    expect(within(moduloDe('Fundamentos')).queryByTestId('modulo-desbloqueo-distinto')).toBeNull();
  });
});

describe('el listado de formaciones', () => {
  const listado = (url) => {
    if (url === '/products') return Promise.resolve({ success: true, data: [{ id: 55, nombre: 'Máster en Voz' }, { id: 56, nombre: 'Curso de Canto' }] });
    if (url.startsWith('/products/formaciones/desbloqueo')) return Promise.resolve({ success: true, data: { 55: 2 } });
    return Promise.reject(new Error('no'));
  };
  const abrirListado = () => render(<MemoryRouter><FormacionesPage /></MemoryRouter>);

  it('marca las que tienen alguna diferencia', async () => {
    get.mockImplementation(listado);
    abrirListado();
    const marca = await screen.findByTestId('marca-desbloqueo');
    expect(marca).toHaveAttribute('aria-label', '2 módulos tienen otros días de «se desbloquea» en Moodle');
    expect(marca.closest('a')).toHaveTextContent('Máster en Voz');
    expect(screen.getAllByTestId('marca-desbloqueo')).toHaveLength(1);
  });

  it('sin el permiso de Moodle, ni se pregunta', async () => {
    permisos.todos = false;
    get.mockImplementation(listado);
    abrirListado();
    await screen.findByText('Curso de Canto');
    expect(screen.queryByTestId('marca-desbloqueo')).toBeNull();
    expect(get.mock.calls.some(([url]) => url.startsWith('/products/formaciones/desbloqueo'))).toBe(false);
  });
});
