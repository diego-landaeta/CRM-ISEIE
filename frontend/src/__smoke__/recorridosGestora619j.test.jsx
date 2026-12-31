// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import fs from 'fs';
import path from 'path';

/*
  #619, tanda L; gemela de CRM#941 (tanda L): las del menú que seguían sin
  «Ver recorrido»: Conexión entera (MCP, Moodle, Conectores, Webhooks y
  Asignación de leads) y Mis preferencias. Claves y variables, la séptima del
  360, aquí no existe.

  Se pinta cada pantalla de verdad, con datos en los que sale todo, y se recorre
  entera: cada paso encuentra su sitio y ninguno se salta, salvo lo que no está
  en ese momento (en MCP, las URLs sueltas de quien administra). Lo que no está
  (nada que falle en Webhooks, ningún conector, quien no administra el MCP o no
  puede editar la asignación) se salta solo. Aquí siempre hay un campus elegido
  arriba: Moodle enseña sus cursos, y la lista de campus (sin campus) no ofrece
  recorrido. Que cada anclaje sigue en el código y que los permisos existen lo
  comprueba `recorridosCobros.test.jsx` (estos se suman a `RECORRIDOS_COBROS`);
  que el cartel cabe a 375 px, paso a paso, `recorridoEnMovil.test.jsx`.
*/

const { permisos, api, yo, ambito } = vi.hoisted(() => ({
  permisos: new Set(),
  api: { get: vi.fn() },
  yo: { current: { id: 41, role: 'admin' } },
  ambito: { current: null },
}));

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
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: yo.current, permissions: { '*': true }, refreshUser: vi.fn(), ...ambito.current }),
}));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ambito.current }));
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ({ can: (k) => permisos.has(k), tieneRol: (...r) => r.includes(yo.current.role) }),
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { RECORRIDOS_COBROS, claveRecorrido, pasosPara } = await import('@/shared/lib/recorridosCobros');
const { RECORRIDOS_GESTORA_J } = await import('@/shared/lib/recorridosGestoraJ');
const { recorridosDeLaRuta } = await import('@/shared/lib/recorridosPorRuta');
const { default: McpPage } = await import('@/modules/mcp/pages/McpPage');
const { default: MoodlePage } = await import('@/modules/moodle/pages/MoodlePage');
const { default: ConnectorsPage } = await import('@/modules/connectors/pages/ConnectorsPage');
const { default: WebhooksLayout } = await import('@/modules/webhooks/pages/WebhooksLayout');
const { default: WebhooksResumenPage } = await import('@/modules/webhooks/pages/WebhooksResumenPage');
const { default: AsignacionLeadsPage } = await import('@/modules/asignacion/pages/AsignacionLeadsPage');
const { default: PreferencesPage } = await import('@/modules/preferences/pages/PreferencesPage');

const SRC = path.resolve(__dirname, '..');
const CAMPUS = [
  { id: 1, nombre: 'Campus Uno', sociedad_emisora_id: 3 },
  { id: 2, nombre: 'Campus Dos', sociedad_emisora_id: 3 },
];
// En ISEIE el contexto da el campus de arriba y la lista; nada de «Todos» ni empresa.
const UN_CAMPUS = { activeProject: CAMPUS[0], projects: CAMPUS };
const SIN_CAMPUS = { activeProject: { id: null, nombre: 'Sin proyecto' }, projects: [] };

const MCP = {
  tieneAcceso: true, puedeAdministrar: true, soloLoSuyo: false, diasDeVida: null, diasSinUso: null,
  proyectos: [{ id: 1, nombre: 'Campus Uno', sociedad_id: 3, sociedad_nombre: 'Empresa Uno' }],
  herramientas: [{ nombre: 'buscar_prospectos', titulo: 'Buscar prospectos', descripcion: 'Por nombre o correo', grupo: 'Prospectos' }],
  tokens: [],
};
const PERSONA_MCP = {
  id: 7, nombre: 'Gestora Uno', email: 'gestora@ejemplo.com', role: 'gestor', usa_mcp: true, porRol: false, tieneAcceso: true, tokens_vivos: 1, ultimo_uso: null,
};
const CAMPUS_MOODLE = [
  { id: 1, nombre: 'Campus Uno', configurado: true, conexion: 'panel', cursos: { total: 3, activos: 2, proximos: 0, terminados: 1, ocultos: 0 } },
  { id: 2, nombre: 'Campus Dos', configurado: false, conexion: null },
];
const CURSO = {
  campus_id: 1, curso_id: 50, nombre: 'Curso de prueba', nombre_corto: 'CP', categoria: 'General', estado: 'activo',
  visible: true, inicio: null, fin: null, finalizacion_activada: false, alumnos: 12,
};
const CONECTOR = {
  id: 9, project_id: 1, proyecto: 'Campus Uno', alcance: 'campus', type: 'woocommerce', label: 'Tienda del campus', destination: 'products',
  config: { base_url: 'https://tienda.ejemplo.com' }, field_mapping: { name: 'nombre' }, active: true,
  last_sync_at: '2026-12-14T10:00:00Z', last_sync_status: 'success', last_sync_count: 12, sample_received_at: null, creado_por: 'Laura Admin',
};
const ASIGNACION = {
  id: 4, nombre: 'Formularios del campus', activo: true, ambito: 'campus', issuer_id: null, empresa: null, project_id: 1, proyecto: 'Campus Uno',
  ventana_min: 15, escenario1: { tipo: 'webhook', cola: 'ab12' }, escenario2: { tipo: 'webhook', cola: 'cd34' }, paises: [], paises_campus: [], sedes: [],
  clave_cola: 'ef56', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z', ultima_decision_at: null, fallidos_30_dias: 0,
};

const RESPUESTAS = {
  '/mcp/panel': { success: true, data: MCP },
  '/mcp/panel/personas': { success: true, data: [PERSONA_MCP] },
  '/mcp/panel/actividad': { success: true, data: { total: 0, pagina: 1, limite: 50, filas: [], opciones: { personas: [], conexiones: [], herramientas: [] } } },
  '/moodle/campus': { success: true, data: { campus: CAMPUS_MOODLE, funciones: [] } },
  '/moodle/campus/1/revision': {
    success: true,
    data: { total: 2, revisados: 2, no_leidos: 0, pendientes: 0, saturado: false, espera_s: 0, hallazgos: { sin_alumnos: [], dormidos: [], con_nunca_entraron: [] } },
  },
  '/moodle/categorias': { success: true, data: { categorias: [] } },
  '/moodle/cursos': { success: true, data: { total: 1, pagina: 1, limite: 25, cursos: [CURSO], resumen: { cursos_en_moodle: 1, de_cache: false, actualizado_hace_s: 0 } } },
  '/asignacion': { success: true, data: [ASIGNACION] },
  '/users/mis-avisos': { success: true, data: [] },
  '/users/41/views': { success: true, data: {} },
  // Webhooks: un webhook de prospectos con su último aviso fallido.
  '/forms': { success: true, data: [] },
  '/forms/11/events': { success: true, data: [{ status: 'error', error_message: 'Falta el correo', created_at: '2026-12-14T10:00:00Z' }] },
};
/** La respuesta por la ruta, sin la parte de los parámetros. */
async function responder(url) {
  const [ruta, q = ''] = String(url).split('?');
  const p = new URLSearchParams(q);
  // Los conectores: los de datos en Conectores; las conexiones de Claude (MCP), ninguna.
  if (ruta === '/connectors') return { success: true, data: p.get('tipo') === 'datos' ? [CONECTOR] : [] };
  if (ruta === '/forms' && p.get('kind') === 'webhook') return { success: true, data: [{ id: 11, nombre: 'Zapier ventas', active: true }] };
  return RESPUESTAS[ruta] ?? { success: true, data: [] };
}

const conRouter = (el, ruta = '/') => <MemoryRouter initialEntries={[ruta]}>{el}</MemoryRouter>;
const PANTALLAS = {
  mcp: { pintar: () => conRouter(<McpPage />), cargada: /Lo que Claude podrá consultar/, fuera: ['Tu URL personal'] },
  // Con el campus de arriba: sus cursos.
  moodle: { pintar: () => conRouter(<MoodlePage />, '/conexion/moodle'), cargada: 'Curso de prueba' },
  conectores: { pintar: () => conRouter(<ConnectorsPage />), cargada: 'Tienda del campus', fuera: ['Si buscabas otra cosa'] },
  // Con sus pestañas: el Resumen va dentro de su apartado, como en App.jsx.
  webhooks: {
    pintar: () => (
      <MemoryRouter initialEntries={['/conexion/webhooks']}>
        <Routes>
          <Route path="/conexion/webhooks" element={<WebhooksLayout />}>
            <Route index element={<WebhooksResumenPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    ),
    cargada: 'Zapier ventas',
  },
  'asignacion-leads': { pintar: () => conRouter(<AsignacionLeadsPage />), cargada: 'Formularios del campus' },
  preferencias: { pintar: () => conRouter(<PreferencesPage />), cargada: 'Tema preferido' },
};
const IDS = Object.keys(PANTALLAS);
const boton = (id) => `Ver recorrido: ${RECORRIDOS_GESTORA_J[id].titulo}`;
const pintar = (id) => render(PANTALLAS[id].pintar());
const titulos = (id, fuera = []) => RECORRIDOS_GESTORA_J[id].pasos.map((p) => p.titulo).filter((t) => !fuera.includes(t));
const cargada = (id) => screen.findAllByText(PANTALLAS[id].cargada, { exact: false }, { timeout: 5000 });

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

async function abrirYRecorrer(id, n = 8) {
  fireEvent.click(await screen.findByRole('button', { name: boton(id) }, { timeout: 3000 }));
  await screen.findByRole('dialog', { name: titulos(id)[0] }, { timeout: 3000 });
  return recorrer(n);
}

beforeEach(() => {
  localStorage.clear();
  permisos.clear();
  [
    'mcp.usar', 'mcp.administrar', 'moodle.view', 'connectors.view', 'webhooks.view', 'forms.view',
    'webhooks_salientes.view', 'webhooks_salientes.edit',
  ].forEach((k) => permisos.add(k));
  yo.current = { id: 41, role: 'admin', nombre: 'Laura Admin' };
  ambito.current = UN_CAMPUS;
  api.get.mockReset();
  api.get.mockImplementation(responder);
});
afterEach(() => cleanup());

describe('Conexión y Mis preferencias, en el modelo (#619, tanda L)', () => {
  it('son seis, las del 360 sin Claves y variables, y están registradas con las demás (VerRecorrido y la prueba a 375 los ven)', () => {
    expect(Object.keys(RECORRIDOS_GESTORA_J)).toEqual(['mcp', 'moodle', 'conectores', 'webhooks', 'asignacion-leads', 'preferencias']);
    for (const id of IDS) expect(RECORRIDOS_COBROS[id]).toBe(RECORRIDOS_GESTORA_J[id]);
    expect(RECORRIDOS_COBROS.claves).toBeUndefined();
  });

  it('cada uno con el permiso con el que el menú y el servidor dejan ver su pantalla', () => {
    expect(Object.fromEntries(Object.values(RECORRIDOS_GESTORA_J).map((r) => [r.id, r.permiso]))).toEqual({
      mcp: 'mcp.usar',
      moodle: 'moodle.view',
      conectores: 'connectors.view',
      // Los tres que pide la entrada del menú (PERMISOS_WEBHOOKS): basta uno.
      webhooks: ['webhooks.view', 'make.view', 'webhooks_salientes.view'],
      'asignacion-leads': 'webhooks_salientes.view',
      // Mis preferencias es de todos, como en el menú.
      preferencias: undefined,
    });
  });

  it('el de Webhooks pide justo lo que pide su entrada del menú, y los demás, lo de la suya', async () => {
    const { PERMISOS_WEBHOOKS, NAV_SECTIONS } = await import('@/shared/components/layout/Sidebar');
    expect(RECORRIDOS_GESTORA_J.webhooks.permiso).toEqual(PERMISOS_WEBHOOKS);
    // En el menú corto, lo que era una entrada suelta es ahora una pestaña de otra.
    const entradas = NAV_SECTIONS.flatMap((s) => (s.items || []).flatMap((it) => (it.children ? [it, ...it.children] : [it])));
    const permisoDe = (to) => entradas.find((i) => i.to === to)?.permiso;
    expect(permisoDe('/conexion/moodle')).toBe(RECORRIDOS_GESTORA_J.moodle.permiso);
    expect(permisoDe('/conexion/conectores')).toBe(RECORRIDOS_GESTORA_J.conectores.permiso);
    expect(permisoDe('/conexion/asignacion-leads')).toBe(RECORRIDOS_GESTORA_J['asignacion-leads'].permiso);
  });

  it.each(IDS)('%s: de 5 a 8 pasos, y su pantalla lo ofrece con el margen de scroll', (id) => {
    const r = RECORRIDOS_GESTORA_J[id];
    expect(r.pasos.length).toBeGreaterThanOrEqual(5);
    expect(r.pasos.length).toBeLessThanOrEqual(8);
    const codigo = r.pantalla.map((f) => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n');
    expect(codigo).toMatch(new RegExp(`<VerRecorrido id="${id}"`));
    // Con el diseño nuevo, el margen lo trae la pieza `Pantalla`.
    expect(codigo).toMatch(/\[&_\[data-recorrido\]\]:scroll-mt-40|<Pantalla[\s>]/);
  });

  it('el botón «Recorrido» de la cabecera ofrece el de cada pantalla', () => {
    expect(recorridosDeLaRuta('/conexion/mcp')).toEqual(['mcp']);
    expect(recorridosDeLaRuta('/conexion/moodle')).toEqual(['moodle']);
    expect(recorridosDeLaRuta('/conexion/moodle/3')).toEqual(['moodle']);
    expect(recorridosDeLaRuta('/conexion/conectores')).toEqual(['conectores']);
    expect(recorridosDeLaRuta('/conexion/webhooks')).toEqual(['webhooks']);
    expect(recorridosDeLaRuta('/conexion/asignacion-leads')).toEqual(['asignacion-leads']);
    expect(recorridosDeLaRuta('/preferencias')).toEqual(['preferencias']);
    // Las pestañas de Webhooks son otras pantallas, sin recorrido todavía.
    expect(recorridosDeLaRuta('/conexion/webhooks/prospectos')).toEqual([]);
    expect(recorridosDeLaRuta('/conexion/webhooks/make')).toEqual([]);
  });

  it('MCP para quien no lo administra: ni las conexiones, ni la actividad, ni quién tiene acceso', () => {
    const gestora = pasosPara(RECORRIDOS_GESTORA_J.mcp, (k) => k === 'mcp.usar').map((p) => p.titulo);
    expect(gestora).toEqual(['Claude y el CRM', 'Lo que verá Claude', 'Tu URL personal', 'Cómo conectarlo', 'Y listo']);
  });

  it('Mis preferencias no explica los bloques de relleno («Items de sidebar ocultos», «Filtros guardados»)', () => {
    const textos = RECORRIDOS_GESTORA_J.preferencias.pasos.map((p) => `${p.titulo} ${p.texto}`).join(' ');
    expect(textos).not.toMatch(/sidebar|menú|filtros guardados|dashboard/i);
  });

  it('ningún texto habla de «Todos» o de una empresa elegida arriba, que aquí no existen', () => {
    for (const r of Object.values(RECORRIDOS_GESTORA_J)) {
      for (const p of r.pasos) expect(`${r.id}: ${p.texto}`).not.toMatch(/«Todos» arriba|empresa (elegida )?arriba|campus o la empresa/);
    }
  });
});

describe.each(IDS)('%s: la pantalla de verdad, recorrida entera', (id) => {
  it('nunca sale solo (#681), ni la primera vez; con su botón se recorre sin saltarse nada', async () => {
    pintar(id);
    await cargada(id);
    await new Promise((r) => setTimeout(r, 1200));
    expect(screen.queryByRole('dialog', { name: titulos(id)[0] })).toBeNull();
    expect(localStorage.getItem(claveRecorrido(id, 41))).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: boton(id) }));
    await screen.findByRole('dialog', { name: titulos(id)[0] }, { timeout: 3000 });
    // Se marca como visto al abrirse (en un efecto: puede llegar justo después del cartel).
    await waitFor(() => expect(localStorage.getItem(claveRecorrido(id, 41))).toBe('1'));
    const esperados = titulos(id, PANTALLAS[id].fuera);
    expect(recorrer(esperados.length)).toEqual(esperados);
    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByRole('dialog', { name: /./ })).toBeNull();
  });

  it('ya visto, tampoco sale; el botón lo repite', async () => {
    localStorage.setItem(claveRecorrido(id, 41), '1');
    pintar(id);
    await cargada(id);
    await new Promise((r) => setTimeout(r, 1200));
    expect(screen.queryByRole('dialog', { name: titulos(id)[0] })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: boton(id) }));
    expect(screen.getByRole('dialog', { name: titulos(id)[0] })).toBeInTheDocument();
  });
});

describe('lo que no está, se salta solo', () => {
  it('MCP de quien no lo administra: su URL personal, sin conexiones, actividad ni accesos', async () => {
    permisos.delete('mcp.administrar');
    api.get.mockImplementation(async (url) => (String(url) === '/mcp/panel'
      ? { success: true, data: { ...MCP, puedeAdministrar: false } } : responder(url)));
    pintar('mcp');
    await cargada('mcp');
    expect(await abrirYRecorrer('mcp')).toEqual(['Claude y el CRM', 'Lo que verá Claude', 'Tu URL personal', 'Cómo conectarlo', 'Y listo']);
  });

  it('Moodle sin campus arriba: la lista de campus, sin recorrido (aquí no hay «Todos»)', async () => {
    ambito.current = SIN_CAMPUS;
    pintar('moodle');
    await screen.findByText('Campus conectados', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /Ver recorrido/ })).toBeNull();
  });

  it('Conectores sin ninguno: sin las tarjetas, y dice adónde ir si se buscaba otra cosa', async () => {
    api.get.mockImplementation(async (url) => (String(url).startsWith('/connectors') ? { success: true, data: [] } : responder(url)));
    pintar('conectores');
    await screen.findByText('Todavía no hay conectores', {}, { timeout: 5000 });
    expect(await abrirYRecorrer('conectores'))
      .toEqual(titulos('conectores', ['Cada conector', 'La última vez', 'Probar y mapear', 'Importar']));
  });

  it('Webhooks sin nada que falle: sin «Lo que falla»', async () => {
    api.get.mockImplementation(async (url) => (String(url).startsWith('/forms/11/events')
      ? { success: true, data: [{ status: 'ok', created_at: '2026-12-14T10:00:00Z' }] } : responder(url)));
    pintar('webhooks');
    await cargada('webhooks');
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByText(/con fallos/)).toBeNull();
    expect(await abrirYRecorrer('webhooks')).toEqual(titulos('webhooks', ['Lo que falla']));
  });

  it('Asignación de leads de quien solo la ve: sin «Nueva» ni los botones de cada una', async () => {
    permisos.delete('webhooks_salientes.edit');
    pintar('asignacion-leads');
    await cargada('asignacion-leads');
    expect(await abrirYRecorrer('asignacion-leads')).toEqual(titulos('asignacion-leads', ['Nueva', 'Probar y cambiar']));
  });

  it('sin «connectors.view», Conectores no ofrece recorrido', async () => {
    permisos.delete('connectors.view');
    pintar('conectores');
    await cargada('conectores');
    expect(screen.queryByRole('button', { name: /Ver recorrido/ })).toBeNull();
  });
});
