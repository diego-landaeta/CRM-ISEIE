// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import fs from 'fs';
import path from 'path';

/*
  #619, tanda O; gemela de CRM#941 (tanda O del plan de CRM#1584): Diplomas,
  Certificaciones, Corregir tarea y Curso completo de las tutoras, la lista de
  Formaciones (con «Otros días en Moodle») y la ficha de un producto.

  Se pinta cada pantalla de verdad, con datos en los que sale todo, y se recorre
  entera: cada paso encuentra su sitio. Lo que no está en ese momento (las
  consultas de la web mientras se ven las emisiones, «Corregir en Moodle» con la
  nota a mano, lo que pide un permiso que no se tiene) se salta solo. Que cada
  anclaje sigue en el código y que los permisos existen lo comprueba
  `recorridosCobros.test.jsx` (estos se suman a `RECORRIDOS_COBROS`); que el
  cartel cabe a 375 px, paso a paso, `recorridoEnMovil.test.jsx`.

  Los datos son inventados: ningún nombre de alumno, cliente ni del equipo.
*/

// ISEIE no tiene un setup común de pruebas: Corregir tarea mira si cabe la nota a la derecha.
window.matchMedia ??= (q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });

const { permisos, api, yo, ambito, datos } = vi.hoisted(() => ({
  permisos: new Set(),
  api: { get: vi.fn() },
  yo: { current: null },
  ambito: { current: null },
  datos: { tarea: null, curso: null },
}));

// Certificaciones y Diplomas se encienden por configuración: aquí, encendidas.
vi.mock('@/shared/lib/certifexPanel', () => ({ CERTIFEX_PANEL: true }));
vi.mock('@/shared/api/client', () => ({
  default: {
    get: (...a) => api.get(...a),
    post: vi.fn(async () => ({ success: true })),
    put: vi.fn(async () => ({ success: true })),
    patch: vi.fn(async () => ({ success: true })),
    delete: vi.fn(async () => ({ success: true })),
  },
  API_BASE_URL: '/api',
  getAccessToken: () => null,
  setAccessToken: () => {},
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: yo.current, permissions: {}, refreshUser: vi.fn(), ...ambito.current }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContextOpcional: () => null, useProjectContext: () => ambito.current }));
vi.mock('@/shared/hooks/useAmbito', () => ({
  useIdsDelAmbito: () => ambito.current.projects.map((p) => p.id),
  useProyectosDelAmbito: () => ambito.current.projects,
}));
vi.mock('@/shared/hooks/useCampusDeLaPantalla', () => ({
  useCampusDeLaPantalla: () => ({ id: 1, fijo: true, opciones: [], elegir: () => {} }),
}));
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ({ can: (k) => permisos.has(k), tieneRol: (...r) => r.includes(yo.current?.role) }),
}));
// Poner la nota desde el CRM: lo dice el servidor (`funciones.plugin_moodle` de /auth/me).
vi.mock('@/shared/lib/pluginMoodle', () => ({
  PLUGIN_MOODLE_AL_COMPILAR: false,
  pluginMoodleEncendido: (v) => v === true,
  usePluginMoodle: () => yo.current?.funciones?.plugin_moodle === true,
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn(), useToast: () => ({ toasts: [], addListener: () => () => {} }) }));

const SOLICITUD = (id, nombre, extra = {}) => ({
  matriculaId: id, centro: 'CAMPUSUNO', titular: { nombre, email: `alumno${id}@ejemplo.test`, dni: '00000000T' },
  curso: { ref: 12, nombre: 'Curso de Ejemplo' }, notaFinal: 8, umbral: 5, completado: true,
  actividades: { total: 4, calificadas: 4 }, propuesto: true, nexpediente: null,
  solicitud: { en: '2026-12-01T09:00:00Z', nombre }, decision: null, crm: null, edicion: null, firma: null,
  programaCrm: { programa: { horas: 100, modulos: [{ titulo: 'Módulo uno' }] }, formacion: null, motivo: null, editado: false, elegida: false },
  ...extra,
});
const APROBADA = { decision: { decision: 'aprobada', motivo: null, decididoPor: 'x', decididoEn: '2026-12-02T10:00:00Z', refExterna: null } };
const DIPLOMA = (nexpediente, alumno) => ({
  nexpediente, centro: 'CAMPUSUNO', alumno, titulacion: 'Curso de Ejemplo', cursoRef: 12, emitidoEn: '2026-12-02T10:00:00Z',
  emitidaPor: 'gestion@ejemplo.test (CRM)', revocada: false, revocacion: null, verificarUrl: `https://certifex.test/c/${nexpediente}`,
  diplomaUrl: null, aviso: null, emitidoEnCrm: true, imprenta: true,
});
const CENTRO = {
  codigo: 'CAMPUSUNO', nombre: 'Campus Uno', moodleUrl: 'https://campus.ejemplo.test', logo: null, activo: true,
  cursos: 1, matriculados: 3, porDecidir: 1, aprobadasSinEmitir: 1, rechazadas: 0, emitidas: 1,
};

vi.mock('@/modules/certifex/api/certifex.api', () => ({
  emisionesApi: {
    estado: async () => ({ data: { conectado: true, nombre: 'CRM de prueba' } }),
    centros: async () => ({ data: [CENTRO] }),
    cursos: async () => ({ data: [] }),
    diploma: async () => new Blob(['%PDF'], { type: 'application/pdf' }),
    listar: async () => ({ data: { filas: [SOLICITUD(9, 'Alumno Por Decidir')], total: 1, pagina: 1, tam: 50 } }),
  },
  diplomasApi: {
    resumen: async () => ({ data: { pendientes: 1, rechazadas: 0, vigentes: 1, revocados: 0, terminados: 0, porAvisar: 1, sinEmitir: 0, porEnviar: 1 } }),
    solicitudes: async () => ({ data: { filas: [SOLICITUD(1, 'Alumna Por Decidir')], total: 1, pagina: 1, tam: 50 } }),
    porAvisar: async () => ({ data: {
      porAvisar: [SOLICITUD(5, 'Alumna Por Enviar', { ...APROBADA, nexpediente: 'CAMPUSUNO-2026-000005-AAAA', diploma: DIPLOMA('CAMPUSUNO-2026-000005-AAAA', 'Alumna Por Enviar') })],
      sinEmitir: [],
    } }),
    diplomas: async () => ({ data: { filas: [], total: 0, pagina: 1, tam: 50 } }),
    terminados: async () => ({ data: { filas: [], total: 0, pagina: 1, tam: 50 } }),
    formaciones: async () => ({ data: { proyecto: null, motivo: null, formaciones: [] } }),
    revertirDisponible: async () => ({ data: { disponible: true } }),
    firma: vi.fn(),
  },
  certifexApi: {
    listar: async () => ({ success: true, data: {
      filas: [{ id: 4, certifexId: 40, tipo: 'centro', estado: 'nueva', nombre: 'Persona de Contacto', email: 'contacto@ejemplo.test', organizacion: 'Academia de Ejemplo', mensaje: 'Queremos inscribir nuestro campus.', recibidaEn: '2026-12-10T10:00:00Z' }],
      total: 1, nuevas: 1,
    } }),
    actualizar: vi.fn(),
  },
}));

const { RECORRIDOS_COBROS, claveRecorrido, pasosPara } = await import('@/shared/lib/recorridosCobros');
const { RECORRIDOS_GESTORA_L } = await import('@/shared/lib/recorridosGestoraL');
const { recorridosDeLaRuta } = await import('@/shared/lib/recorridosPorRuta');
const { default: MatriculasPage } = await import('@/modules/matriculas/pages/MatriculasPage');
const { default: CorregirTareaPage } = await import('@/modules/tutores/pages/CorregirTareaPage');
const { default: CursoCompletoPage } = await import('@/modules/tutores/pages/CursoCompletoPage');
const { default: FormacionesPage } = await import('@/modules/products/pages/FormacionesPage');
const { default: ProductDetailPage } = await import('@/modules/products/pages/ProductDetailPage');

const SRC = path.resolve(__dirname, '..');
const BACKEND = path.resolve(__dirname, '../../../backend/src');
const CAMPUS = [{ id: 1, nombre: 'Campus Uno', sociedad_emisora_id: 3 }];
const UN_CAMPUS = { activeProject: CAMPUS[0], projects: CAMPUS, isAllProjects: false, activeIssuer: null, activeIssuerId: null };

const TAREA = {
  tarea: {
    id: 77, nombre: 'Tarea del módulo uno', notaMax: 10, entrega: null, enunciado: 'Escribe un ensayo corto.', comentarios: true,
    moodleUrl: 'https://campus.ejemplo.test/mod/assign/view.php?id=7', calificable: true, enGrupo: false,
  },
  entregas: [
    { alumnoId: 900, alumno: 'Alumna Uno', email: 'uno@ejemplo.test', estado: 'sin_corregir', entregadaAt: '2026-12-05T10:00:00Z', texto: 'Mi ensayo', archivos: [], nota: null, ultimoMensaje: null },
    { alumnoId: 901, alumno: 'Alumno Dos', email: 'dos@ejemplo.test', estado: 'calificada', entregadaAt: '2026-12-04T10:00:00Z', texto: 'Otro ensayo', archivos: [], nota: 7, ultimoMensaje: null },
  ],
};
const CURSO = {
  curso: { id: 30, nombre: 'Curso de Ejemplo', url: 'https://campus.ejemplo.test/course/view.php?id=30', alumnos: 12 },
  secciones: [
    { id: 1, numero: 0, nombre: null, visible: true, actividades: [
      { cmid: 10, instancia: 1, tipo: 'forum', nombre: 'Avisos', url: 'https://campus.ejemplo.test/mod/forum/view.php?id=10', visible: true, restringida: false, fechas: [], tarea: null },
    ] },
    { id: 2, numero: 1, nombre: 'Tema 1', visible: true, actividades: [
      { cmid: 11, instancia: 77, tipo: 'assign', nombre: 'Tarea del módulo uno', url: null, visible: true, restringida: false, fechas: [{ etiqueta: 'Due:', at: '2026-12-20T23:59:00Z' }], tarea: { id: 77, porCorregir: 1, corregibleEnElCrm: true } },
    ] },
  ],
};
const FORMACION = { id: 11, nombre: 'Máster de Ejemplo', precio: 1200, moneda: 'EUR', horas: '600 h', modalidad: 'Online', num_modulos: 6 };
const PRODUCTO = {
  id: 7, nombre: 'Curso de Ejemplo', sku: 'CUR-1', precio: 300, moneda: 'EUR', descripcion: 'Un curso inventado.',
  horas: '120 h', num_modulos: 4, modalidad: 'Online', fecha_inicio_texto: 'Enero',
  plazas_totales: 20, plazas_ocupadas: 5, plazas_libres: 15, fecha_cierre_convocatoria: '2027-01-10', dias_para_cierre: 24,
  url_info: 'https://web.ejemplo.test/curso', presentacion_texto: 'Presentación del curso.', categoria_nombre: 'Cursos',
};
const DOSSIER = {
  id: 3, product_id: 7, version: 2, active: true, filename_original: 'dossier.pdf', size_bytes: 102400,
  subido_por_nombre: 'Gestión', created_at: '2026-12-01T10:00:00Z',
};

const RESPUESTAS = {
  '/products': { success: true, data: [FORMACION, { id: 12, nombre: 'Curso Corto', precio: 90, moneda: 'EUR' }] },
  '/products/formaciones/desbloqueo': { success: true, data: { 11: 2 } },
  '/products/formaciones/orden-modulos': { success: true, data: { total: 1, modulos: 3, campus: [{ project_id: 1, campus: 'Campus Uno', formaciones: [{ id: 12, nombre: 'Curso Corto', activa: true, modulos: 3, fuera: 3, desde: 0, hasta: 2 }] }] } },
  '/products/formaciones/alumnos': { success: true, data: {
    hoy: '2026-12-17', regla: { curso: 3, diplomado: 6, master: 12, configurada: false }, solo_lo_suyo: false,
    por_producto: { 11: { activos: 8, impago: 1, baja: 0 } },
  } },
  '/products/7': { success: true, data: PRODUCTO },
  '/dossiers/product/7/history': { success: true, data: [DOSSIER] },
  '/tutores/mi-campus/tareas/1/30/77': { success: true, data: null },
  '/tutores/mi-campus/cursos/1/30': { success: true, data: null },
};
/** La respuesta por la ruta, sin la parte de los parámetros. */
async function responder(url) {
  const ruta = String(url).split('?')[0];
  if (ruta === '/tutores/mi-campus/tareas/1/30/77') return { success: true, data: datos.tarea };
  if (ruta === '/tutores/mi-campus/cursos/1/30') return { success: true, data: datos.curso };
  return RESPUESTAS[ruta] ?? { success: true, data: [], stats: { total: 0 } };
}

const enRuta = (ruta, patron, el) => (
  <MemoryRouter initialEntries={[ruta]}><Routes><Route path={patron} element={el} /></Routes></MemoryRouter>
);
const PANTALLAS = {
  diplomas: { pintar: () => enRuta('/matriculas/diplomas', '/matriculas/diplomas', <MatriculasPage />), cargada: 'Alumna Por Decidir' },
  // Con las emisiones a la vista, las consultas de la web no están: se salta.
  certificaciones: {
    pintar: () => enRuta('/matriculas/certificaciones', '/matriculas/certificaciones', <MatriculasPage />),
    cargada: 'Alumno Por Decidir', fuera: ['Consultas de la web'],
  },
  // Con la nota desde el CRM, «Corregir en Moodle» no está: se salta.
  'corregir-tarea': {
    pintar: () => enRuta('/mis-cursos/campus/tarea/1/30/77', '/mis-cursos/campus/tarea/:projectId/:cursoId/:tareaId', <CorregirTareaPage />),
    cargada: 'Mi ensayo', fuera: ['Esta se corrige en Moodle'],
  },
  'curso-completo': { pintar: () => enRuta('/mis-cursos/campus/curso/1/30', '/mis-cursos/campus/curso/:projectId/:cursoId', <CursoCompletoPage />), cargada: 'Tema 1' },
  formaciones: { pintar: () => enRuta('/products/formaciones', '/products/formaciones', <FormacionesPage />), cargada: 'Máster de Ejemplo' },
  'ficha-producto': { pintar: () => enRuta('/products/7', '/products/:id', <ProductDetailPage />), cargada: 'dossier.pdf' },
};
const IDS = Object.keys(PANTALLAS);
const boton = (id) => `Ver recorrido: ${RECORRIDOS_GESTORA_L[id].titulo}`;
const titulos = (id, fuera = []) => RECORRIDOS_GESTORA_L[id].pasos.map((p) => p.titulo).filter((t) => !fuera.includes(t));

async function pintar(id) {
  render(PANTALLAS[id].pintar());
  await screen.findAllByText(PANTALLAS[id].cargada, { exact: false }, { timeout: 5000 });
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

async function abrirYRecorrer(id, n = 9) {
  fireEvent.click(await screen.findByRole('button', { name: boton(id) }, { timeout: 3000 }));
  await screen.findByRole('dialog', { name: titulos(id)[0] }, { timeout: 3000 });
  return recorrer(n);
}

const TODOS_LOS_PERMISOS = [
  'diplomas.view', 'diplomas.emit', 'diplomas.view_emisiones', 'certifex_consultas.view',
  'tutores.mis_cursos', 'products.view', 'products.edit', 'products.create', 'products.alumnos',
  'products.ordenar_modulos', 'moodle.crear_cursos', 'dossiers.view', 'dossiers.upload',
];

beforeEach(() => {
  localStorage.clear();
  permisos.clear();
  TODOS_LOS_PERMISOS.forEach((k) => permisos.add(k));
  // Con la nota desde el CRM encendida (lo dice el servidor en /auth/me).
  yo.current = { id: 41, role: 'admin', funciones: { plugin_moodle: true } };
  ambito.current = UN_CAMPUS;
  datos.tarea = TAREA;
  datos.curso = CURSO;
  api.get.mockReset();
  api.get.mockImplementation(responder);
});
afterEach(() => cleanup());

describe('diplomas y tutoras, en el modelo (#619, tanda O)', () => {
  it('son seis y están registrados con los demás (VerRecorrido y la prueba a 375 los ven)', () => {
    expect(Object.keys(RECORRIDOS_GESTORA_L)).toEqual(['diplomas', 'certificaciones', 'corregir-tarea', 'curso-completo', 'formaciones', 'ficha-producto']);
    for (const id of IDS) expect(RECORRIDOS_COBROS[id]).toBe(RECORRIDOS_GESTORA_L[id]);
  });

  it('cada uno con el permiso con el que el menú y el servidor dejan ver su pantalla', () => {
    expect(Object.fromEntries(Object.values(RECORRIDOS_GESTORA_L).map((r) => [r.id, r.permiso]))).toEqual({
      diplomas: ['diplomas.view', 'diplomas.emit'],
      certificaciones: 'certifex_consultas.view',
      'corregir-tarea': ['tutores.mis_cursos', 'tutores.campus_administracion'],
      'curso-completo': ['tutores.mis_cursos', 'tutores.campus_administracion'],
      formaciones: ['products.edit', 'products.create'],
      'ficha-producto': 'products.view',
    });
  });

  it('el servidor pide justo esos permisos', () => {
    const leer = (f) => fs.readFileSync(path.join(BACKEND, f), 'utf8');
    const certifex = leer('modules/certifex/certifex.routes.js');
    expect(certifex).toContain("const verDiplomas = puede('diplomas.view', 'diplomas.emit');");
    expect(certifex).toContain("const emitirDiplomas = puede('diplomas.emit');");
    expect(certifex).toContain("router.post('/diplomas/nuevo', emitirDiplomas");
    expect(certifex).toContain("router.get('/consultas', puede('certifex_consultas.view')");
    expect(certifex).toContain("router.get('/emisiones', puede('diplomas.view_emisiones')");
    const tutores = fs.readdirSync(path.join(BACKEND, 'modules/tutores')).filter((f) => f.endsWith('.routes.js')).map((f) => leer(`modules/tutores/${f}`)).join('\n');
    expect(tutores).toContain("const MIS_CURSOS = ['tutores.mis_cursos', 'tutores.campus_administracion'];");
    expect(tutores).toContain("router.get('/mi-campus/tareas/:projectId/:cursoId/:tareaId', puede(...MIS_CURSOS)");
    expect(tutores).toContain("router.get('/mi-campus/cursos/:projectId/:cursoId', puede(...MIS_CURSOS)");
    const productos = leer('modules/products/product.routes.js');
    expect(productos).toContain("router.get('/:id', puede('products.view')");
    expect(productos).toContain("router.get('/formaciones/desbloqueo', puede('moodle.crear_cursos')");
    expect(productos).toContain("router.get('/formaciones/orden-modulos', puede('products.ordenar_modulos')");
    expect(productos).toContain("router.get('/formaciones/alumnos', puede('products.alumnos')");
    expect(productos).toContain("router.put('/formaciones/acceso', puede('products.edit')");
    const dossiers = leer('modules/dossiers/dossier.routes.js');
    expect(dossiers).toContain("router.get('/product/:productId/history', puede('dossiers.view')");
    expect(dossiers).toMatch(/router\.post\('\/upload',\s*puede\('dossiers\.upload'\)/);
  });

  it.each(IDS)('%s: de 5 a 9 pasos, y su pantalla lo ofrece con el margen de scroll', (id) => {
    const r = RECORRIDOS_GESTORA_L[id];
    expect(r.pasos.length).toBeGreaterThanOrEqual(5);
    expect(r.pasos.length).toBeLessThanOrEqual(9);
    const codigo = r.pantalla.map((f) => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n');
    expect(codigo).toMatch(new RegExp(`<VerRecorrido id="${id}"`));
    expect(codigo).toContain('[&_[data-recorrido]]:scroll-mt-40');
  });

  it('el botón «Recorrido» de la cabecera ofrece el de cada pantalla, y no el de otra', () => {
    expect(recorridosDeLaRuta('/matriculas/diplomas')).toEqual(['diplomas']);
    expect(recorridosDeLaRuta('/matriculas/certificaciones')).toEqual(['certificaciones']);
    expect(recorridosDeLaRuta('/matriculas')).toEqual(['solicitud-admision']);
    expect(recorridosDeLaRuta('/mis-cursos/campus/tarea/1/30/77')).toEqual(['corregir-tarea']);
    expect(recorridosDeLaRuta('/mis-cursos/campus/curso/1/30')).toEqual(['curso-completo']);
    expect(recorridosDeLaRuta('/products/formaciones')).toEqual(['formaciones']);
    expect(recorridosDeLaRuta('/products/7')).toEqual(['ficha-producto']);
    // «/products/formaciones/:id» sigue siendo la ficha de la formación, no la del producto.
    expect(recorridosDeLaRuta('/products/formaciones/11')).toEqual(['ficha-formacion']);
  });

  it('quien solo ve los diplomas no oye hablar de «Nuevo diploma»', () => {
    const soloVer = pasosPara(RECORRIDOS_GESTORA_L.diplomas, (k) => k === 'diplomas.view').map((p) => p.titulo);
    expect(soloVer).not.toContain('Nuevo diploma');
    expect(soloVer).toHaveLength(RECORRIDOS_GESTORA_L.diplomas.pasos.length - 1);
  });

  it('a quien solo atiende las consultas de la web, Certificaciones le explica solo eso', () => {
    const soporte = pasosPara(RECORRIDOS_GESTORA_L.certificaciones, (k) => k === 'certifex_consultas.view').map((p) => p.titulo);
    expect(soporte).toEqual(['Certificaciones', 'Consultas de la web', 'Y listo']);
  });
});

describe.each(IDS)('%s: la pantalla de verdad, recorrida entera', (id) => {
  it('nunca sale solo (CRM#1012), ni la primera vez; con su botón se recorre entero', async () => {
    await pintar(id);
    await new Promise((r) => setTimeout(r, 1200));
    expect(screen.queryByRole('dialog', { name: titulos(id)[0] })).toBeNull();
    expect(localStorage.getItem(claveRecorrido(id, 41))).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: boton(id) }));
    await screen.findByRole('dialog', { name: titulos(id)[0] }, { timeout: 3000 });
    await waitFor(() => expect(localStorage.getItem(claveRecorrido(id, 41))).toBe('1'));
    const esperados = titulos(id, PANTALLAS[id].fuera);
    expect(recorrer(esperados.length)).toEqual(esperados);
    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByRole('dialog', { name: /./ })).toBeNull();
  }, 20000);

  it('ya visto, tampoco sale; el botón lo repite', async () => {
    localStorage.setItem(claveRecorrido(id, 41), '1');
    await pintar(id);
    await new Promise((r) => setTimeout(r, 1200));
    expect(screen.queryByRole('dialog', { name: titulos(id)[0] })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: boton(id) }));
    expect(screen.getByRole('dialog', { name: titulos(id)[0] })).toBeInTheDocument();
  }, 20000);
});

describe('lo que no está, se salta solo', () => {
  it('Certificaciones en «Consultas de la web»: ni las cifras, ni los campus ni los alumnos', async () => {
    render(enRuta('/matriculas/certificaciones?vista=consultas', '/matriculas/certificaciones', <MatriculasPage />));
    await screen.findByText('Academia de Ejemplo', {}, { timeout: 5000 });
    expect(await abrirYRecorrer('certificaciones')).toEqual(['Certificaciones', 'Emisiones o consultas', 'Consultas de la web', 'Y listo']);
  });

  it('Diplomas en solo lectura: sin «Nuevo diploma»', async () => {
    permisos.delete('diplomas.emit');
    permisos.delete('diplomas.view_emisiones');
    await pintar('diplomas');
    expect(screen.queryByRole('button', { name: /Nuevo diploma/ })).toBeNull();
    expect(await abrirYRecorrer('diplomas')).toEqual(titulos('diplomas', ['Nuevo diploma']));
  });

  it('Corregir tarea sin la nota desde el CRM: «Corregir en Moodle» en vez de la nota', async () => {
    yo.current = { ...yo.current, funciones: { plugin_moodle: false } };
    await pintar('corregir-tarea');
    expect(screen.getByRole('link', { name: /Corregir en Moodle/ })).toBeInTheDocument();
    expect(await abrirYRecorrer('corregir-tarea')).toEqual(titulos('corregir-tarea', ['La nota']));
  });

  it('Curso completo sin nada por corregir: sin la marca', async () => {
    datos.curso = { ...CURSO, secciones: CURSO.secciones.map((s) => ({ ...s, actividades: s.actividades.map((a) => (a.tarea ? { ...a, tarea: { ...a.tarea, porCorregir: 0 } } : a)) })) };
    render(PANTALLAS['curso-completo'].pintar());
    await screen.findByText('Tema 1', {}, { timeout: 5000 });
    expect(await abrirYRecorrer('curso-completo')).toEqual(titulos('curso-completo', ['Por corregir']));
  });

  it('Formaciones de quien solo edita: ni nueva, ni el orden de los módulos, ni los alumnos, ni Moodle', async () => {
    ['products.create', 'products.ordenar_modulos', 'products.alumnos', 'moodle.crear_cursos'].forEach((k) => permisos.delete(k));
    await pintar('formaciones');
    expect(await abrirYRecorrer('formaciones')).toEqual(['Las formaciones', 'La lista', 'Y listo']);
  });

  it('la ficha de un producto sin convocatoria ni web, de quien no sube dossiers', async () => {
    permisos.delete('dossiers.upload');
    RESPUESTAS['/products/7'] = { success: true, data: { ...PRODUCTO, plazas_totales: null, fecha_cierre_convocatoria: null, url_info: null } };
    try {
      await pintar('ficha-producto');
      expect(await abrirYRecorrer('ficha-producto')).toEqual(titulos('ficha-producto', ['Convocatoria', 'La web del curso', 'Subir uno nuevo']));
    } finally {
      RESPUESTAS['/products/7'] = { success: true, data: PRODUCTO };
    }
  });

  it('sin su permiso, ni Formaciones ni la ficha ofrecen recorrido', async () => {
    permisos.clear();
    render(PANTALLAS.formaciones.pintar());
    await screen.findAllByText('Máster de Ejemplo', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /Ver recorrido/ })).toBeNull();
    cleanup();
    render(PANTALLAS['ficha-producto'].pintar());
    await screen.findByText('Curso de Ejemplo', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /Ver recorrido/ })).toBeNull();
  });
});
