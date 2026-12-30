// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import fs from 'fs';
import path from 'path';

/*
  #619, tanda M; gemela de CRM#941 (tanda M): las últimas del menú sin «Ver
  recorrido»: el Manual, «Cómo se usa» de WhatsApp y Pregunta a tus datos, como
  en MultiCRM, y dos que solo tiene ISEIE: el Árbol de productos y Actividad.
  Chat IA y Análisis IA aquí no existen (sus direcciones llevan al inicio).

  PREGUNTA A TUS DATOS ESTÁ APAGADA (`VITE_PANTALLAS_IA`, Diego 10/11), como en
  MultiCRM. Aquí se enciende la bandera antes de cargar nada, como haría el
  `.env` del frontal: así se comprueba que, el día que se encienda, sale en el
  menú y su recorrido funciona sobre la pantalla de verdad.

  Se pinta cada pantalla, con datos en los que sale todo, y se recorre entera:
  cada paso encuentra su sitio y ninguno se salta. Lo que no está en ese
  momento (la respuesta antes de preguntar, la tabla del árbol sin productos,
  la lista de Actividad vacía) se salta solo. Aquí siempre hay un campus
  elegido arriba: ningún texto habla de «Todos» ni de una empresa. Que cada
  anclaje sigue en el código y que los permisos existen lo comprueba
  `recorridosCobros.test.jsx` (estos se suman a `RECORRIDOS_COBROS`); que el
  cartel cabe a 375 px, paso a paso, `recorridoEnMovil.test.jsx`.
*/

// ISEIE no tiene un setup común de pruebas: el índice del Manual mira qué sección se ve.
globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} };

const { permisos, api, yo, ambito } = vi.hoisted(() => {
  // La bandera, encendida antes de que nada lea `pantallasIA`.
  vi.stubEnv('VITE_PANTALLAS_IA', '1');
  return {
    permisos: new Set(),
    api: { get: vi.fn(), post: vi.fn() },
    yo: { current: { id: 41, role: 'admin' } },
    ambito: { current: null },
  };
});

vi.mock('@/shared/api/client', () => ({
  default: {
    get: (...a) => api.get(...a),
    post: (...a) => api.post(...a),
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

const { PANTALLAS_IA } = await import('@/shared/lib/pantallasIA');
const { RECORRIDOS_COBROS, claveRecorrido } = await import('@/shared/lib/recorridosCobros');
const { RECORRIDOS_GESTORA_K } = await import('@/shared/lib/recorridosGestoraK');
const { recorridosDeLaRuta } = await import('@/shared/lib/recorridosPorRuta');
const { default: ManualPage } = await import('@/modules/manual/pages/ManualPage');
const { default: AyudaPage } = await import('@/modules/whatsapp/pages/AyudaPage');
const { default: PreguntarPage } = await import('@/modules/ia-analisis/pages/PreguntarPage');
const { default: ProductsTreePage } = await import('@/modules/products/pages/ProductsTreePage');
const { default: ActivityPage } = await import('@/shared/pages/ActivityPage');

const SRC = path.resolve(__dirname, '..');
const BACKEND = path.resolve(__dirname, '../../../backend/src');
const CAMPUS = [
  { id: 1, nombre: 'Campus Uno', sociedad_emisora_id: 3 },
  { id: 2, nombre: 'Campus Dos', sociedad_emisora_id: 3 },
];
// En ISEIE el contexto da el campus de arriba y la lista; nada de «Todos» ni empresa.
const UN_CAMPUS = { activeProject: CAMPUS[0], projects: CAMPUS, activeIssuerId: null };

const RESPUESTA_IA = {
  respuesta: 'En noviembre se cobraron 1200 €.',
  sinDatos: false,
  verificada: true,
  cifrasSinComprobar: [],
  desglose: [{ consulta: 'resumen_general', parametros: { desde: '2026-11-01' }, datos: [{ cobrado: 1200 }] }],
};
const ARBOL = [{
  id: 5, parent_id: null, nombre: 'Másteres', orden: 1, source: 'wc', external_url: null, external_id: null, active: true, productos_count: 1,
  children: [{
    id: 6, parent_id: 5, nombre: 'Educación', orden: 1, source: 'wc', external_url: null, external_id: null, active: true, productos_count: 1, children: [],
  }],
}];
const PRODUCTO = {
  id: 70, nombre: 'Máster de prueba', precio: 1500, moneda: 'EUR', sku: 'MP-1', categoria_id: 6, categoria_nombre: 'Educación', active: true,
};
const ACCION = {
  id: 1, action: 'lead.created', user_nombre: 'Laura Admin', user_email: 'laura@ejemplo.com',
  details: { lead: 12 }, ip_address: '10.0.0.1', created_at: '2026-12-14T10:00:00Z',
};

/** La respuesta por la ruta, sin la parte de los parámetros. */
async function responder(url) {
  const [ruta] = String(url).split('?');
  if (ruta === '/product-categories/tree') return { success: true, data: ARBOL };
  if (ruta === '/products') return { success: true, data: [PRODUCTO] };
  if (ruta === '/users/activity-log') return { success: true, data: [ACCION] };
  return { success: true, data: [] };
}

const conRouter = (el, ruta = '/') => <MemoryRouter initialEntries={[ruta]}>{el}</MemoryRouter>;
const PANTALLAS = {
  manual: { pintar: () => conRouter(<ManualPage />, '/manual'), cargada: 'Manual del CRM' },
  'whatsapp-ayuda': { pintar: () => conRouter(<AyudaPage />, '/whatsapp/ayuda'), cargada: 'Cómo se usa el WhatsApp del CRM' },
  // Con una pregunta hecha: la respuesta y de dónde sale (se preparan en `antes`).
  preguntar: { pintar: () => conRouter(<PreguntarPage />, '/informes/preguntar'), cargada: 'De dónde sale', antes: preguntarAlgo },
  'productos-arbol': { pintar: () => conRouter(<ProductsTreePage />, '/products/tree'), cargada: 'Máster de prueba' },
  actividad: { pintar: () => conRouter(<ActivityPage />, '/activity'), cargada: 'lead.created' },
};
const IDS = Object.keys(PANTALLAS);
const boton = (id) => `Ver recorrido: ${RECORRIDOS_GESTORA_K[id].titulo}`;
const titulos = (id, fuera = []) => RECORRIDOS_GESTORA_K[id].pasos.map((p) => p.titulo).filter((t) => !fuera.includes(t));

async function preguntarAlgo() {
  const caja = await screen.findByLabelText('Tu pregunta');
  fireEvent.change(caja, { target: { value: '¿Cuánto se cobró en noviembre?' } });
  fireEvent.click(screen.getByRole('button', { name: /Preguntar/ }));
}

async function pintar(id) {
  const p = PANTALLAS[id];
  render(p.pintar());
  if (p.antes) await p.antes();
  await screen.findAllByText(p.cargada, { exact: false }, { timeout: 5000 });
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

async function abrirYRecorrer(id, n = 8) {
  fireEvent.click(await screen.findByRole('button', { name: boton(id) }, { timeout: 3000 }));
  await screen.findByRole('dialog', { name: titulos(id)[0] }, { timeout: 3000 });
  return recorrer(n);
}

beforeEach(() => {
  localStorage.clear();
  permisos.clear();
  ['reports_ia.generar', 'products.view', 'users.view', 'whatsapp.usar'].forEach((k) => permisos.add(k));
  yo.current = { id: 41, role: 'admin', nombre: 'Laura Admin' };
  ambito.current = UN_CAMPUS;
  api.get.mockReset();
  api.get.mockImplementation(responder);
  api.post.mockReset();
  api.post.mockImplementation(async (url) => (url === '/ia-analisis/preguntar' ? { success: true, data: RESPUESTA_IA } : { success: true }));
});
afterEach(() => cleanup());

describe('el Manual, «Cómo se usa» de WhatsApp, Pregunta a tus datos, el Árbol y Actividad, en el modelo (#619, tanda M)', () => {
  it('son cinco: las tres del 360 que hay aquí y las dos de ISEIE, registradas con las demás (VerRecorrido y la prueba a 375 los ven)', () => {
    expect(Object.keys(RECORRIDOS_GESTORA_K)).toEqual(['manual', 'whatsapp-ayuda', 'preguntar', 'productos-arbol', 'actividad']);
    for (const id of IDS) expect(RECORRIDOS_COBROS[id]).toBe(RECORRIDOS_GESTORA_K[id]);
    // Chat IA y Análisis IA solo existen en MultiCRM.
    expect(RECORRIDOS_COBROS['chat-ia']).toBeUndefined();
    expect(RECORRIDOS_COBROS['analisis-ia']).toBeUndefined();
  });

  it('cada uno con el permiso con el que el menú y el servidor dejan ver su pantalla', () => {
    expect(Object.fromEntries(Object.values(RECORRIDOS_GESTORA_K).map((r) => [r.id, r.permiso]))).toEqual({
      // Las dos guías son de todos, como en el menú.
      manual: undefined,
      'whatsapp-ayuda': undefined,
      preguntar: 'reports_ia.generar',
      'productos-arbol': 'products.view',
      actividad: 'users.view',
    });
  });

  it('el servidor pide justo esos permisos', () => {
    const leer = (f) => fs.readFileSync(path.join(BACKEND, f), 'utf8');
    expect(leer('modules/ia-analisis/ia-analisis.routes.js')).toContain("router.post('/preguntar', puede('reports_ia.generar')");
    expect(leer('modules/product-categories/category.routes.js')).toContain("router.get('/tree', puede('products.view')");
    expect(leer('modules/products/product.routes.js')).toContain("router.get('/', puede('products.view')");
    expect(leer('modules/users/user.routes.js')).toContain("router.get('/activity-log', puede('users.view')");
  });

  it.each(IDS)('%s: de 5 a 8 pasos, y su pantalla lo ofrece con el margen de scroll', (id) => {
    const r = RECORRIDOS_GESTORA_K[id];
    expect(r.pasos.length).toBeGreaterThanOrEqual(5);
    expect(r.pasos.length).toBeLessThanOrEqual(8);
    const codigo = r.pantalla.map((f) => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n');
    expect(codigo).toMatch(new RegExp(`<VerRecorrido id="${id}"`));
    // Con el diseño nuevo, el margen lo trae la pieza `Pantalla`.
    expect(codigo).toMatch(/\[&_\[data-recorrido\]\]:scroll-mt-40|<Pantalla[\s>]/);
  });

  it('el botón «Recorrido» de la cabecera ofrece el de cada pantalla', () => {
    expect(recorridosDeLaRuta('/manual')).toEqual(['manual']);
    expect(recorridosDeLaRuta('/whatsapp/ayuda')).toEqual(['whatsapp-ayuda']);
    expect(recorridosDeLaRuta('/informes/preguntar')).toEqual(['preguntar']);
    expect(recorridosDeLaRuta('/products/tree')).toEqual(['productos-arbol']);
    expect(recorridosDeLaRuta('/activity')).toEqual(['actividad']);
    // El catálogo sigue con el suyo.
    expect(recorridosDeLaRuta('/products')).toEqual(['productos']);
  });

  it('ningún texto habla de «Todos» o de una empresa elegida arriba, que aquí no existen', () => {
    for (const r of Object.values(RECORRIDOS_GESTORA_K)) {
      for (const p of r.pasos) expect(`${r.id}: ${p.texto}`).not.toMatch(/«Todos» arriba|empresa (elegida )?arriba|campus o la empresa/);
    }
  });

  it('el Manual no dice que un módulo se apaga por campus (aquí no pasa)', () => {
    const textos = RECORRIDOS_GESTORA_K.manual.pasos.map((p) => p.texto).join(' ');
    expect(textos).not.toMatch(/apagado en el campus/);
  });
});

describe('Pregunta a tus datos, con la bandera encendida (`VITE_PANTALLAS_IA=1`)', () => {
  it('la bandera está encendida en esta prueba', () => {
    expect(PANTALLAS_IA).toBe(true);
  });

  it('vuelve al menú con el permiso de su recorrido; las guías, para todos; el Árbol, en las pestañas de Productos', async () => {
    const { NAV_SECTIONS } = await import('@/shared/components/layout/Sidebar');
    const entradas = NAV_SECTIONS.flatMap((s) => s.items.flatMap((it) => (it.children ? [it, ...it.children] : [it])));
    const de = (to) => entradas.find((e) => e.to === to);
    expect(de('/informes/preguntar')?.permiso).toBe(RECORRIDOS_GESTORA_K.preguntar.permiso);
    expect(de('/manual')).toBeTruthy();
    expect(de('/manual').permiso).toBeUndefined();
    expect(de('/whatsapp/ayuda')).toBeTruthy();
    expect(de('/whatsapp/ayuda').permiso).toBeUndefined();
    const { SECTIONS } = await import('@/shared/lib/sections');
    const pestanas = SECTIONS.find((s) => s.id === 'productos').tabs;
    expect(pestanas.map((t) => t.to)).toContain('/products/tree');
  }, 60000);

  it('en App.jsx su dirección depende de la bandera; Chat IA y Análisis IA llevan al inicio', () => {
    const app = fs.readFileSync(path.join(SRC, 'App.jsx'), 'utf8');
    expect(app).toMatch(/path="\/informes\/preguntar"\s+element=\{PANTALLAS_IA && SOLO_EN_PRUEBAS/);
    expect(app).toContain('<Route path="/chat-ia" element={<Navigate to="/dashboard" replace />} />');
    expect(app).toContain('<Route path="/informes/ia" element={<Navigate to="/dashboard" replace />} />');
    expect(app).toContain('<Route path="/products/tree" element={<ProductsTreePage />} />');
    expect(app).toContain('<Route path="/activity" element={<ActivityPage />} />');
  });
});

describe.each(IDS)('%s: la pantalla de verdad, recorrida entera', (id) => {
  it('nunca sale solo (#681), ni la primera vez; con su botón se recorre sin saltarse nada', async () => {
    await pintar(id);
    await new Promise((r) => setTimeout(r, 1200));
    expect(screen.queryByRole('dialog', { name: titulos(id)[0] })).toBeNull();
    expect(localStorage.getItem(claveRecorrido(id, 41))).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: boton(id) }));
    await screen.findByRole('dialog', { name: titulos(id)[0] }, { timeout: 3000 });
    // Se marca como visto al abrirse (en un efecto: puede llegar justo después del cartel).
    await waitFor(() => expect(localStorage.getItem(claveRecorrido(id, 41))).toBe('1'));
    const esperados = titulos(id);
    expect(recorrer(esperados.length)).toEqual(esperados);
    fireEvent.click(screen.getByRole('button', { name: 'Entendido' }));
    expect(screen.queryByRole('dialog', { name: /./ })).toBeNull();
  });

  it('ya visto, tampoco sale; el botón lo repite', async () => {
    localStorage.setItem(claveRecorrido(id, 41), '1');
    await pintar(id);
    await new Promise((r) => setTimeout(r, 1200));
    expect(screen.queryByRole('dialog', { name: titulos(id)[0] })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: boton(id) }));
    expect(screen.getByRole('dialog', { name: titulos(id)[0] })).toBeInTheDocument();
  });
});

describe('lo que no está, se salta solo', () => {
  it('Pregunta a tus datos antes de preguntar: sin la respuesta ni de dónde sale', async () => {
    render(PANTALLAS.preguntar.pintar());
    await screen.findByLabelText('Tu pregunta');
    expect(await abrirYRecorrer('preguntar')).toEqual(titulos('preguntar', ['La respuesta', 'De dónde sale']));
  });

  it('el Árbol sin productos en la categoría: sin la tabla', async () => {
    api.get.mockImplementation(async (url) => (String(url).startsWith('/products?')
      ? { success: true, data: [] } : responder(url)));
    render(PANTALLAS['productos-arbol'].pintar());
    await screen.findByText('Sin productos', {}, { timeout: 5000 });
    expect(await abrirYRecorrer('productos-arbol')).toEqual(titulos('productos-arbol', ['Los productos']));
  });

  it('Actividad sin nada que enseñar: sin la lista', async () => {
    api.get.mockImplementation(async (url) => (String(url).startsWith('/users/activity-log')
      ? { success: true, data: [] } : responder(url)));
    render(PANTALLAS.actividad.pintar());
    await screen.findByText('Sin actividad reciente', {}, { timeout: 5000 });
    expect(await abrirYRecorrer('actividad')).toEqual(titulos('actividad', ['Cada acción']));
  });

  it('sin su permiso, ni el Árbol, ni Actividad, ni Pregunta a tus datos ofrecen recorrido', async () => {
    permisos.clear();
    render(PANTALLAS['productos-arbol'].pintar());
    await screen.findByText('Máster de prueba', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /Ver recorrido/ })).toBeNull();
    cleanup();
    render(PANTALLAS.actividad.pintar());
    await screen.findAllByText('lead.created', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /Ver recorrido/ })).toBeNull();
    cleanup();
    render(PANTALLAS.preguntar.pintar());
    await screen.findByLabelText('Tu pregunta');
    expect(screen.queryByRole('button', { name: /Ver recorrido/ })).toBeNull();
  }, 20000);

  it('las guías, en cambio, son de todos: sin ningún permiso, el Manual sigue ofreciendo el suyo', async () => {
    permisos.clear();
    render(PANTALLAS.manual.pintar());
    await screen.findByText('Manual del CRM', {}, { timeout: 5000 });
    expect(screen.getByRole('button', { name: boton('manual') })).toBeInTheDocument();
  });
});
