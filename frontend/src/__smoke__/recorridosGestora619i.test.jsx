// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import fs from 'fs';
import path from 'path';

/*
  #619, tanda K; gemela de CRM#941 (tanda K): las del menú que seguían sin
  «Ver recorrido»: Feedback, Mensajes, Solicitudes de cambio, Notificaciones,
  Registro y Status.

  Se pinta cada pantalla de verdad, con datos en los que sale todo, y se recorre
  entera: cada paso encuentra su sitio y ninguno se salta, salvo lo que no está
  en ese momento (los reportes de spam a quien no es superadmin). Lo que no está
  (no hay chat abierto, nada sin leer, ninguna incidencia abierta, quien no
  tiene `status.view`) se salta solo. En Mensajes, los ganchos que preguntan al
  servidor cada pocos segundos se sustituyen por unos quietos: aquí se prueba la
  pantalla y sus anclajes. Que cada anclaje sigue en el código y que los
  permisos existen lo comprueba `recorridosCobros.test.jsx` (estos se suman a
  `RECORRIDOS_COBROS`); que el cartel cabe a 375 px, paso a paso,
  `recorridoEnMovil.test.jsx`.
*/

const { permisos, api, yo, ambito, chats, avisosNavegador } = vi.hoisted(() => ({
  permisos: new Set(),
  api: { get: vi.fn() },
  yo: { current: { id: 41, role: 'admin' } },
  ambito: { current: null },
  chats: { current: [] },
  avisosNavegador: { current: 'granted' },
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
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: yo.current, permissions: { '*': true }, ...ambito.current }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => ambito.current }));
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ({ can: (k) => permisos.has(k), tieneRol: (...r) => r.includes(yo.current.role) }),
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

// Mensajes: los ganchos que preguntan cada pocos segundos, quietos.
const MENSAJES = [
  {
    id: 900, conversation_id: 5, sender_id: 7, body: 'Te paso el prospecto de Mindfulness', content_type: 'text',
    referenced_lead_id: null, sender_nombre: 'Marta Gestora', sender_avatar: null, created_at: '2026-12-14T10:00:00Z',
  },
];
vi.mock('@/modules/messages/hooks/useConversations', () => ({
  default: () => ({ conversations: chats.current, loading: false, refetch: vi.fn() }),
}));
vi.mock('@/modules/messages/hooks/useMessages', () => ({
  default: (id) => ({
    messages: id ? MENSAJES : [], loading: false, typingUsers: [],
    send: vi.fn(), notifyTyping: vi.fn(), removeMessage: vi.fn(),
  }),
}));
vi.mock('@/modules/messages/hooks/useOnlineUsers', () => ({ default: () => new Set([7]) }));

// Notificaciones: lo del navegador, sin el navegador.
vi.mock('@/modules/notificaciones/hooks/useNotifications', async () => {
  const { defaultPreferences } = await import('@/modules/notificaciones/lib/preferences');
  return {
    useNotifications: () => ({
      permission: avisosNavegador.current, isSupported: true, isPushSupported: true,
      isSubscribed: avisosNavegador.current === 'granted', prefs: defaultPreferences(),
      requestPermission: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn(), showLocal: vi.fn(), updatePrefs: vi.fn(),
    }),
  };
});

const { RECORRIDOS_COBROS, claveRecorrido, pasosPara } = await import('@/shared/lib/recorridosCobros');
const { RECORRIDOS_GESTORA_I } = await import('@/shared/lib/recorridosGestoraI');
const { recorridosDeLaRuta } = await import('@/shared/lib/recorridosPorRuta');
const { default: FeedbackPanelPage } = await import('@/modules/feedback/pages/FeedbackPanelPage');
const { default: MessagesPage } = await import('@/modules/messages/pages/MessagesPage');
const { default: ChangeRequestsPage } = await import('@/modules/change-requests/pages/ChangeRequestsPage');
const { default: NotificacionesPage } = await import('@/modules/notificaciones/pages/NotificacionesPage');
const { default: RegistroPage } = await import('@/modules/registro/pages/RegistroPage');
const { default: StatusPage } = await import('@/shared/pages/StatusPage');

const SRC = path.resolve(__dirname, '..');
const CAMPUS = [
  { id: 1, nombre: 'Campus Uno', sociedad_emisora_id: 3 },
  { id: 2, nombre: 'Campus Dos', sociedad_emisora_id: 3 },
];
const UN_CAMPUS = { activeProject: CAMPUS[0], projects: [CAMPUS[0]], isAllProjects: false, activeIssuer: null, activeIssuerId: null };

const FEEDBACK = {
  totales: { enviados: 283, respondidos: 10, tasa: 3.5, en_revision: 0, bloqueados: 0, sin_correo: 0, fallidos: 0 },
  porMotivo: [{ clave: 'precio', n: 3 }],
  porDisparador: [{ clave: 'perdido', enviados: 283, respondidos: 10 }],
  porCampus: [{ project_id: 1, nombre: 'Campus Uno', enviados: 283, respondidos: 10 }],
  porEmpresa: [],
  porGestora: [{ gestora_id: 7, nombre: 'Marta Gestora', enviados: 283, respondidos: 10, no_le_contestaron: 1, nota_atencion: 4, notas: 3 }],
  porMes: [{ mes: '2026-11', enviados: 283, respondidos: 10 }],
  motivos: [{ clave: 'precio', texto: 'El precio' }],
  disparadores: {},
  preguntas: [{
    clave: 'como_nos_conociste', tipo: 'unica', texto: '¿Cómo nos conociste?', respondieron: 4,
    opciones: [{ clave: 'redes', texto: 'Redes sociales', n: 4 }], escritos: [],
  }],
};
const CHAT = {
  id: 5, type: 'direct', title: null, lead_id: null,
  other_user: { id: 7, nombre: 'Marta Gestora', email: 'marta@ejemplo.com', avatar_url: null },
  last_message: { body: 'Te paso el prospecto de Mindfulness', sender_id: 7, created_at: '2026-12-14T10:00:00Z' },
  unread_count: 1, updated_at: '2026-12-14T10:00:00Z',
};
const RFC = {
  id: 12, codigo_rfc: 'RFC-0012', titulo: 'Añadir el país a la ficha', estado: 'propuesto', created_at: '2026-12-10T09:00:00Z',
  fecha_solicitud: '2026-12-10', project_id: 1, proyecto_nombre: 'Campus Uno', solicitante_nombre: 'Laura Admin', n_attachments: 0,
};
const AVISO = {
  id: 3, type: 'lead_asignado', etiqueta: 'Prospecto asignado', clase: 'accion', title: 'Tienes un prospecto nuevo',
  message: 'Ana Pérez, de Campus Uno', link_path: null, is_read: false, created_at: '2026-12-14T09:00:00Z',
  grupo: 'id:3', veces: 1, sin_leer: 1, desde: '2026-12-14T09:00:00Z',
};
const PREFERENCIAS = {
  tipos: [{ tipo: 'lead_asignado', clase: 'accion', etiqueta: 'Prospecto asignado', descripcion: null }],
  apagados: [], guardable: true, aviso: null,
};
const SUCESO = {
  id: 'a', fuente: 'ficha', cuando: '2026-12-14T10:00:00Z', usuario_id: 41, usuario: 'Laura Admin', project_id: 1,
  accion: 'x', resumen: 'Cambió las notas de Ana Pérez', entidad: null, entidad_id: null, entidad_nombre: null, enlace: null, ok: true, detalle: null,
};
// Status: lo de siempre (público) y una incidencia abierta, para que salga todo.
const ESTADO = {
  components: [{ id: 1, name: 'API del CRM', slug: 'api', status: 'operational' }],
  active_incidents: [{ id: 4, title: 'Los correos tardan en salir', description: 'Se está mirando.', severity: 'minor', status: 'investigating' }],
};

const RESPUESTAS = {
  '/feedback/panel': { success: true, data: FEEDBACK },
  '/change-requests': { success: true, data: [RFC] },
  '/notifications': { success: true, data: [AVISO] },
  '/notifications/preferences': { success: true, data: PREFERENCIAS },
  '/leads/spam-reports': { success: true, data: [] },
  '/registro/fuentes': { success: true, data: [{ nombre: 'ficha', titulo: 'Fichas', sistema: false, disponible: true }] },
  '/registro': { success: true, data: { filas: [SUCESO], sinTabla: [], fallaron: [] } },
  '/status': { success: true, data: ESTADO },
  '/status/piezas': { success: true, data: { global: 'bien', comprobado: new Date().toISOString(), arribaDesdeMs: 60000, piezas: [] } },
  '/status/correos': { success: true, data: { envios: [], resumen: { enviado: 0, fallido: 0, bloqueado: 0 } } },
};
/** La respuesta por la ruta, sin la parte de los parámetros. */
const responder = async (url) => RESPUESTAS[String(url).split('?')[0]] ?? { success: true, data: [] };

const PANTALLAS = {
  feedback: { pintar: () => <FeedbackPanelPage />, cargada: 'Redes sociales' },
  // Con el chat abierto (se pulsa en la conversación antes de abrir el recorrido).
  mensajes: { pintar: () => <MessagesPage />, cargada: 'Marta Gestora', antes: () => fireEvent.click(screen.getAllByText('Marta Gestora')[0]) },
  'solicitudes-cambio': { pintar: () => <ChangeRequestsPage />, cargada: 'Añadir el país a la ficha' },
  // Los reportes de spam son del superadmin: quien es admin no los ve.
  notificaciones: { pintar: () => <NotificacionesPage />, cargada: 'Tienes un prospecto nuevo', fuera: ['Reportes de spam'] },
  registro: { pintar: () => <RegistroPage />, cargada: 'Cambió las notas de Ana Pérez' },
  status: { pintar: () => <StatusPage />, cargada: 'Los correos tardan en salir' },
};
const IDS = Object.keys(PANTALLAS);
const boton = (id) => `Ver recorrido: ${RECORRIDOS_GESTORA_I[id].titulo}`;
const pintar = (id) => render(<MemoryRouter>{PANTALLAS[id].pintar()}</MemoryRouter>);
const titulos = (id, fuera = []) => RECORRIDOS_GESTORA_I[id].pasos.map((p) => p.titulo).filter((t) => !fuera.includes(t));
const cargada = (id) => screen.findAllByText(PANTALLAS[id].cargada, {}, { timeout: 5000 });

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
  // jsdom no tiene scrollIntoView (el chat baja al último mensaje).
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
  permisos.clear();
  ['feedback.view', 'mensajes.usar', 'change_requests.view', 'registro.view', 'status.view'].forEach((k) => permisos.add(k));
  yo.current = { id: 41, role: 'admin', nombre: 'Laura Admin' };
  ambito.current = UN_CAMPUS;
  chats.current = [CHAT];
  avisosNavegador.current = 'granted';
  api.get.mockReset();
  api.get.mockImplementation(responder);
});
afterEach(() => cleanup());

describe('las del menú que seguían sin recorrido, en el modelo (#619, tanda K)', () => {
  it('son seis, las mismas que en MultiCRM, y están registradas con las demás (VerRecorrido y la prueba a 375 los ven)', () => {
    expect(Object.keys(RECORRIDOS_GESTORA_I)).toEqual(['feedback', 'mensajes', 'solicitudes-cambio', 'notificaciones', 'registro', 'status']);
    for (const id of IDS) expect(RECORRIDOS_COBROS[id]).toBe(RECORRIDOS_GESTORA_I[id]);
  });

  it('cada uno con el permiso con el que el menú y el servidor dejan ver su pantalla', () => {
    expect(Object.fromEntries(Object.values(RECORRIDOS_GESTORA_I).map((r) => [r.id, r.permiso]))).toEqual({
      feedback: 'feedback.view',
      mensajes: 'mensajes.usar',
      'solicitudes-cambio': 'change_requests.view',
      // Notificaciones es de todos, como en el menú.
      notificaciones: undefined,
      registro: 'registro.view',
      // Status también: el resumen, los componentes y las incidencias no tienen
      // candado; las piezas y los correos piden `status.view` en su paso.
      status: undefined,
    });
  });

  it.each(IDS)('%s: de 5 a 8 pasos, y su pantalla lo ofrece con el margen de scroll', (id) => {
    const r = RECORRIDOS_GESTORA_I[id];
    expect(r.pasos.length).toBeGreaterThanOrEqual(5);
    expect(r.pasos.length).toBeLessThanOrEqual(8);
    const codigo = r.pantalla.map((f) => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n');
    expect(codigo).toMatch(new RegExp(`<VerRecorrido id="${id}"`));
    expect(codigo).toMatch(/\[&_\[data-recorrido\]\]:scroll-mt-40|<Pantalla[\s>]/);
  });

  it('el botón «Recorrido» de la cabecera ofrece el de cada pantalla', () => {
    expect(recorridosDeLaRuta('/informes/feedback')).toEqual(['feedback']);
    expect(recorridosDeLaRuta('/mensajes')).toEqual(['mensajes']);
    expect(recorridosDeLaRuta('/solicitudes-cambio')).toEqual(['solicitudes-cambio']);
    expect(recorridosDeLaRuta('/notificaciones')).toEqual(['notificaciones']);
    expect(recorridosDeLaRuta('/registro')).toEqual(['registro']);
    expect(recorridosDeLaRuta('/status')).toEqual(['status']);
    // La ficha de una solicitud es otra pantalla, sin recorrido todavía.
    expect(recorridosDeLaRuta('/solicitudes-cambio/12')).toEqual([]);
  });

  it('Status para quien no tiene «status.view»: ni las piezas ni los correos', () => {
    const sinEstado = pasosPara(RECORRIDOS_GESTORA_I.status, () => false).map((p) => p.titulo);
    expect(sinEstado).toEqual(['Si algo está caído', 'De un vistazo', 'Los componentes', 'Incidencias activas', 'Y listo']);
  });
});

describe.each(IDS)('%s: la pantalla de verdad, recorrida entera', (id) => {
  it('nunca sale solo (#681), ni la primera vez; con su botón se recorre sin saltarse nada', async () => {
    pintar(id);
    await cargada(id);
    PANTALLAS[id].antes?.();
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
  it('Mensajes sin un chat abierto: sin la conversación ni dónde escribir', async () => {
    pintar('mensajes');
    await cargada('mensajes');
    expect(await abrirYRecorrer('mensajes')).toEqual(titulos('mensajes', ['La conversación', 'Escribir']));
  });

  it('Feedback sin respuestas a las demás preguntas ni meses: sin esos dos', async () => {
    api.get.mockImplementation(async (url) => (String(url).startsWith('/feedback/panel')
      ? { success: true, data: { ...FEEDBACK, preguntas: [], porMes: [] } } : responder(url)));
    pintar('feedback');
    await screen.findAllByText('283', {}, { timeout: 5000 });
    expect(await abrirYRecorrer('feedback')).toEqual(titulos('feedback', ['Pregunta a pregunta', 'Mes a mes']));
  });

  it('Solicitudes de cambio sin ninguna: sin la lista', async () => {
    api.get.mockImplementation(async (url) => (String(url).startsWith('/change-requests')
      ? { success: true, data: [] } : responder(url)));
    pintar('solicitudes-cambio');
    await screen.findByText(/Sin solicitudes todavía/, {}, { timeout: 5000 });
    expect(await abrirYRecorrer('solicitudes-cambio')).toEqual(titulos('solicitudes-cambio', ['Cada solicitud']));
  });

  it('Notificaciones del superadmin: también los reportes de spam', async () => {
    yo.current = { id: 41, role: 'superadmin', nombre: 'Laura Admin' };
    permisos.add('leads.spam');
    pintar('notificaciones');
    await cargada('notificaciones');
    await screen.findByText('Reportes de spam pendientes', {}, { timeout: 5000 });
    expect(await abrirYRecorrer('notificaciones')).toEqual(titulos('notificaciones'));
  });

  it('Notificaciones con todo leído: sin «Marcar como leídas»', async () => {
    api.get.mockImplementation(async (url) => (String(url).split('?')[0] === '/notifications'
      ? { success: true, data: [{ ...AVISO, is_read: true, sin_leer: 0 }] } : responder(url)));
    pintar('notificaciones');
    await cargada('notificaciones');
    expect(await abrirYRecorrer('notificaciones')).toEqual(titulos('notificaciones', ['Reportes de spam', 'Marcar como leídas']));
  });

  it('Status sin incidencias abiertas: sin ese paso', async () => {
    api.get.mockImplementation(async (url) => (String(url).split('?')[0] === '/status'
      ? { success: true, data: { ...ESTADO, active_incidents: [] } } : responder(url)));
    pintar('status');
    await screen.findByText('Todos los sistemas operativos', {}, { timeout: 5000 });
    expect(await abrirYRecorrer('status')).toEqual(titulos('status', ['Incidencias activas']));
  });

  it('Status de quien no tiene «status.view»: sin las piezas ni los correos, pero con el botón', async () => {
    permisos.delete('status.view');
    pintar('status');
    await cargada('status');
    expect(await abrirYRecorrer('status')).toEqual(titulos('status', ['Cómo está ahora mismo', 'Los correos']));
  });

  it('sin «registro.view», el Registro no ofrece recorrido', async () => {
    permisos.delete('registro.view');
    pintar('registro');
    await cargada('registro');
    expect(screen.queryByRole('button', { name: /Ver recorrido/ })).toBeNull();
  });
});
