// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import fs from 'fs';
import path from 'path';

/*
  UX del 28/11 (CRM-ISEIE#885, gemela de CRM#1266): dos pantallas nuevas que no se
  entendían solas.

   · «Supervisión de tutores», la pestaña de Mi campus: su propio recorrido, que
     la pestaña ofrece en su «Ver recorrido» (el de «Mi campus» no la explica), y
     el menú le pone «Supervisar tutores» en vez de «Mi campus» a quien solo supervisa (aquí el menú no lleva subtítulo), con la misma
     regla con la que la pantalla le abre esa pestaña.
   · La ficha de una formación: su recorrido, y que el paso de «Se desbloquea a
     los X días» dice de qué inicio cuentan (el del curso en Moodle, que es el
     «Inicio» de la ficha; no la matrícula) y cómo llega a Moodle.

  Se pintan las pantallas de verdad y se recorren enteras. Que cada anclaje sigue
  en el código y que los permisos existen lo comprueba `recorridosCobros.test.jsx`
  (estos se suman a `RECORRIDOS_COBROS`).
*/

const { permisos, yo, get } = vi.hoisted(() => ({
  permisos: new Set(),
  yo: { current: { id: 41, role: 'tutor' } },
  get: vi.fn(),
}));

vi.mock('@/shared/api/client', () => ({
  default: { get: (...a) => get(...a), post: vi.fn(async () => ({ success: true })), put: vi.fn(async () => ({ success: true })), patch: vi.fn(), delete: vi.fn() },
  API_BASE_URL: '/api', getAccessToken: () => null, setAccessToken: () => {},
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: yo.current, permissions: null }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ({ activeProject: null, projects: [] }) }));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({}), useOptionalTheme: () => 'dark' }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => permisos.has(k) }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/hooks/useCampusDeLaPantalla', () => ({ useCampusDeLaPantalla: () => ({ id: 1 }) }));
vi.mock('@/modules/products/components/AlumnosDeFormacion', () => ({ default: () => null }));

const { RECORRIDOS_COBROS, claveRecorrido } = await import('@/shared/lib/recorridosCobros');
const { RECORRIDOS_ACADEMICO } = await import('@/shared/lib/recorridosAcademico');
const { recorridosDeLaRuta } = await import('@/shared/lib/recorridosPorRuta');
const { soloSupervisaTutores } = await import('@/shared/lib/soloSupervisaTutores');
const { NAV_SECTIONS, entradasDeSeccion } = await import('@/shared/components/layout/Sidebar');
const { default: MiCampusPage } = await import('@/modules/tutores/pages/MiCampusPage');
const { default: FormacionEditorPage } = await import('@/modules/products/pages/FormacionEditorPage');

const SRC = path.resolve(__dirname, '..');

const TUTORES = [
  {
    id: 11, nombre: 'Tutora Uno', email: 't1@campus.test', campus: ['Fono'], disponible: true, motivo_no_disponible: null,
    carga: null, carga_desactualizada: false, alumnos_activos: 4, consultas_abiertas: 1, alumnos_sin_mensajes: 0,
    es_redactora: false, tareas_abiertas: 2, por_desarrollar: 1,
  },
];
const SU_CAMPUS = { leidoAt: '2026-11-28T09:00:00Z', campus: [], pendientes: [], sinConectar: [] };
const formacion = (disponible = true) => ({
  id: 55, project_id: 1, nombre: 'Máster en Voz', tipo_formacion: 'master', tipo_por_nombre: null,
  horas_totales: 1500, horas_texto: null, precio: null, moneda: 'EUR', modalidad: 'Online',
  fecha_inicio: '2027-02-01', fecha_fin: null, fecha_inicio_texto: null, activa: true, de_la_web: false, url_info: null,
  horas_de_los_modulos: 0, tutoras: [], cursos_moodle: [],
  modulos: [
    { id: 1, orden: 0, titulo: 'Fundamentos', descripcion: null, horas: null, dias_desbloqueo: null },
    { id: 2, orden: 1, titulo: 'Práctica', descripcion: null, horas: null, dias_desbloqueo: 7 },
  ],
  moodle: { disponible, conectado: true },
});
let laFormacion = formacion();

async function responder(url) {
  const u = String(url);
  if (u === '/tutores/supervision') return { success: true, data: { tutores: TUTORES } };
  if (/\/mi-campus/.test(u)) return { success: true, data: SU_CAMPUS };
  if (/\/tareas$/.test(u)) return { success: true, data: [] };
  if (u.startsWith('/products/55/formacion?')) return { success: true, data: laFormacion };
  if (u.startsWith('/products/55/formacion/moodle')) {
    return { success: true, data: { accion: 'crear', nombre: 'Máster en Voz', inicio: '2027-02-01', fin: null, secciones: ['Fundamentos', 'Práctica'], desbloqueo: [null, 7], cursos_unidos: [] } };
  }
  return { success: true, data: [] };
}

/** Recorre el recorrido abierto pulsando «Siguiente» y devuelve los títulos vistos. */
function recorrer(n) {
  const vistos = [];
  for (let i = 0; i < n + 2; i++) {
    const titulo = document.getElementById('recorrido-titulo');
    vistos.push(titulo.textContent);
    const sig = within(titulo.closest('[role="dialog"]')).queryByRole('button', { name: /Siguiente/ });
    if (!sig) break;
    fireEvent.click(sig);
  }
  return vistos;
}
const titulos = (id, fuera = []) => RECORRIDOS_ACADEMICO[id].pasos.map((p) => p.titulo).filter((t) => !fuera.includes(t));
async function abrir(id) {
  fireEvent.click(await screen.findByRole('button', { name: `Ver recorrido: ${RECORRIDOS_ACADEMICO[id].titulo}` }, { timeout: 5000 }));
  await screen.findByRole('dialog', { name: titulos(id)[0] }, { timeout: 3000 });
}

beforeEach(() => {
  localStorage.clear();
  permisos.clear();
  yo.current = { id: 41, role: 'tutor' };
  laFormacion = formacion();
  get.mockReset();
  get.mockImplementation(responder);
});
afterEach(() => cleanup());

describe('en el modelo', () => {
  it('son dos, registrados con los demás (VerRecorrido, la cabecera y la prueba a 375 los ven)', () => {
    expect(Object.keys(RECORRIDOS_ACADEMICO)).toEqual(['supervision-tutores', 'ficha-formacion']);
    for (const id of Object.keys(RECORRIDOS_ACADEMICO)) expect(RECORRIDOS_COBROS[id]).toBe(RECORRIDOS_ACADEMICO[id]);
  });

  it('cada uno con el permiso de su pantalla, y de 5 a 8 pasos', () => {
    expect(RECORRIDOS_ACADEMICO['supervision-tutores'].permiso).toBe('tutores.supervisar');
    expect(RECORRIDOS_ACADEMICO['ficha-formacion'].permiso).toEqual(['products.edit', 'products.create']);
    for (const r of Object.values(RECORRIDOS_ACADEMICO)) {
      expect(r.pasos.length).toBeGreaterThanOrEqual(5);
      expect(r.pasos.length).toBeLessThanOrEqual(8);
      const codigo = r.pantalla.map((f) => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n');
      expect(codigo).toMatch(new RegExp(`<VerRecorrido id="${r.id}"`));
    }
  });

  it('la cabecera ofrece el de supervisión en Mi campus (junto al de Mi campus) y el de la ficha en cada formación', () => {
    expect(recorridosDeLaRuta('/mis-cursos/campus')).toEqual(expect.arrayContaining(['mi-campus', 'supervision-tutores']));
    expect(recorridosDeLaRuta('/products/formaciones/55')).toEqual(['ficha-formacion']);
    // La lista de formaciones y la ficha nueva no son esta ficha.
    expect(recorridosDeLaRuta('/products/formaciones')).not.toContain('ficha-formacion');
    expect(recorridosDeLaRuta('/products/formaciones/nueva')).toEqual([]);
  });

  it('el paso del desbloqueo dice de qué inicio cuentan los días y cómo llegan a Moodle', () => {
    const paso = RECORRIDOS_ACADEMICO['ficha-formacion'].pasos.find((p) => p.donde === '[data-recorrido="formacion-desbloqueo"]');
    expect(paso.texto).toMatch(/desde el inicio del curso en Moodle/);
    expect(paso.texto).toMatch(/«Inicio»/);
    expect(paso.texto).toMatch(/no desde la matrícula/);
    expect(paso.texto).toMatch(/Actualizar en Moodle/);
  });
});

describe('el menú, para quien solo supervisa', () => {
  const miCampus = (can) => NAV_SECTIONS
    .flatMap((s) => entradasDeSeccion(s, { user: yo.current, can, soloColab: false }))
    // Con el menú corto (gemela de CRM#1441) «Mi campus» puede ir dentro de una entrada que agrupa.
    .flatMap((it) => [it, ...(it.children || [])])
    .find((it) => it.to === '/mis-cursos/campus');

  it('la regla: supervisar sin cursos propios ni administración', () => {
    const con = (...k) => (p) => k.includes(p);
    expect(soloSupervisaTutores(con('tutores.supervisar'))).toBe(true);
    expect(soloSupervisaTutores(con('tutores.supervisar', 'tutores.mis_cursos'))).toBe(false);
    expect(soloSupervisaTutores(con('tutores.supervisar', 'tutores.campus_administracion'))).toBe(false);
    expect(soloSupervisaTutores(con('tutores.mis_cursos'))).toBe(false);
    expect(soloSupervisaTutores(undefined)).toBe(false);
  });

  it('«Supervisar tutores» en vez de «Mi campus» (aquí el menú no lleva subtítulo)', () => {
    expect(miCampus((k) => k === 'tutores.supervisar').label).toBe('Supervisar tutores');
  });

  it('quien además tiene sus cursos, o la administración, sigue viendo «Mi campus»', () => {
    expect(miCampus((k) => ['tutores.supervisar', 'tutores.mis_cursos'].includes(k)).label).toBe('Mi campus');
    expect(miCampus((k) => ['tutores.supervisar', 'tutores.campus_administracion'].includes(k)).label).toBe('Mi campus');
    expect(miCampus((k) => k === 'tutores.mis_cursos').label).toBe('Mi campus');
  });
});

describe('Supervisión de tutores, la pestaña de verdad', () => {
  const pintar = (ruta) => render(<MemoryRouter initialEntries={[ruta]}><MiCampusPage /></MemoryRouter>);

  it('quien solo supervisa: la pestaña ofrece su recorrido (no el de Mi campus) y se recorre entero', async () => {
    permisos.add('tutores.supervisar');
    pintar('/mis-cursos/campus?tutor=11');
    await screen.findByRole('tablist', { name: 'Lo que hace Tutora Uno' }, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: 'Ver recorrido: Mi campus' })).toBeNull();
    // Nunca sale solo (CRM#1012).
    expect(screen.queryByRole('dialog', { name: titulos('supervision-tutores')[0] })).toBeNull();
    await abrir('supervision-tutores');
    expect(localStorage.getItem(claveRecorrido('supervision-tutores', 41))).toBe('1');
    expect(recorrer(8)).toEqual(titulos('supervision-tutores'));
  });

  it('sin nadie elegido, se salta «Su campus y sus tareas»', async () => {
    permisos.add('tutores.supervisar');
    pintar('/mis-cursos/campus');
    await screen.findByText('Elige un tutor para ver su campus y sus tareas.', {}, { timeout: 5000 });
    await abrir('supervision-tutores');
    expect(recorrer(8)).toEqual(titulos('supervision-tutores', ['Su campus y sus tareas']));
  });

  it('tutora que también supervisa: en su pestaña, el de Mi campus; en la de supervisión, el suyo', async () => {
    permisos.add('tutores.supervisar');
    permisos.add('tutores.mis_cursos');
    const { unmount } = pintar('/mis-cursos/campus?vista=supervision');
    await screen.findByText('Tutora Uno', {}, { timeout: 5000 });
    expect(await screen.findByRole('button', { name: 'Ver recorrido: Supervisión de tutores' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ver recorrido: Mi campus' })).toBeNull();
    unmount();
    pintar('/mis-cursos/campus');
    // En su pestaña, el recorrido va en el «⋮» (rediseño #1441).
    expect(await screen.findByRole('menuitem', { name: 'Ver recorrido: Mi campus' }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ver recorrido: Supervisión de tutores' })).toBeNull();
  });
});

describe('la ficha de la formación, de verdad', () => {
  const abrirFicha = () => render(
    <MemoryRouter initialEntries={['/products/formaciones/55?campus=1']}>
      <Routes><Route path="/products/formaciones/:id" element={<FormacionEditorPage />} /></Routes>
    </MemoryRouter>,
  );

  it('con Moodle: pasa por todo, también por «Se desbloquea a los X días»', async () => {
    permisos.add('products.edit');
    permisos.add('moodle.crear_cursos');
    abrirFicha();
    await screen.findByLabelText('Se desbloquea a los … días, módulo 1', {}, { timeout: 5000 });
    expect(screen.queryByRole('dialog', { name: titulos('ficha-formacion')[0] })).toBeNull();
    await abrir('ficha-formacion');
    expect(recorrer(8)).toEqual(titulos('ficha-formacion'));
  });

  it('sin la fase 2 de Moodle no hay días: se salta ese paso', async () => {
    permisos.add('products.edit');
    laFormacion = formacion(false);
    abrirFicha();
    await screen.findByLabelText('Título del módulo 1', {}, { timeout: 5000 });
    await abrir('ficha-formacion');
    expect(recorrer(8)).toEqual(titulos('ficha-formacion', ['Se desbloquea a los X días']));
  });

  it('sin editar ni crear productos, ni botón', async () => {
    abrirFicha();
    await screen.findByLabelText('Título del módulo 1', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /Ver recorrido/ })).toBeNull();
  });
});
