// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno y la limpieza entre pruebas se ponen aquí.
import { afterEach as despuesDeCada } from 'vitest';
import { cleanup as limpiar } from '@testing-library/react';
despuesDeCada(() => limpiar());
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * CRM-ISEIE#1030 (gemela de CRM#1441) · Ajustes: el submenú por bloques
 * (Trabajo, Equipo, Sistema, Personal), sin quitar ninguna entrada, y la página
 * «Conexiones», cuyo estado sale solo de lo que ya contesta el servidor.
 * Diferencias con el CRM: aquí no hay «Proyectos» ni «Claves y variables»; sin
 * ninguna conexión que ver se entra en Usuarios (y sin users.view, en Seguridad);
 * y «Proceso comercial» solo sale con PROCESO_EN_PRUEBAS.
 */

const permisos = vi.hoisted(() => ({ mapa: {} }));
const respuestas = vi.hoisted(() => ({ mapa: {} }));
const proyecto = vi.hoisted(() => ({ valor: { activeProject: { id: 7 }, activeIssuerId: null, isAllProjects: false } }));
const enPruebas = vi.hoisted(() => ({ proceso: true }));

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, nombre: 'Prueba', role: 'admin' }, projects: [] }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k) => permisos.mapa[k] === true }) }));
vi.mock('@/contexts/ProjectContext', () => ({ useProjectContext: () => proyecto.valor }));
vi.mock('@/shared/lib/enPruebas', async (original) => ({
  ...(await original()),
  get PROCESO_EN_PRUEBAS() { return enPruebas.proceso; },
}));
vi.mock('@/shared/api/client', () => ({
  default: {
    get: vi.fn((url) => (url in respuestas.mapa
      ? Promise.resolve({ success: true, data: respuestas.mapa[url] })
      : Promise.reject(new Error('sin respuesta')))),
    post: vi.fn(), patch: vi.fn(), delete: vi.fn(),
  },
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/components/ui/useConfirm', () => ({ useConfirm: () => vi.fn() }));
vi.mock('@/shared/pages/MarcaSection', () => ({ default: () => <p>contenido-marca</p> }));
vi.mock('@/modules/settings/components/PaisesPorCampus', () => ({ default: () => <p>contenido-paises</p> }));

const { default: SettingsPage } = await import('@/shared/pages/SettingsPage');
const { pastillaDe, detalleDe } = await import('@/modules/settings/components/settings/ConexionesTab');

const TODOS = [
  'integrations.view', 'meta_ads.view', 'woocommerce.view', 'make.view', 'webhooks.view', 'webhooks_salientes.view',
  'whatsapp.usar', 'users.view', 'roles.view', 'credentials.view', 'correos.view', 'tareas_programadas.view',
  'registro.view', 'change_requests.view', 'proceso.view',
];

function abrir() {
  return render(<MemoryRouter initialEntries={['/configuracion']}><SettingsPage /></MemoryRouter>);
}
const nav = () => screen.getByRole('navigation', { name: 'Secciones de los ajustes' });

const campus = (id, integraciones) => ({ id, nombre: `Campus ${id}`, type: 'crm', integraciones });
const ok = (provider) => ({ provider, has_secret: true, last_test_status: 'success', last_test_at: null });

beforeEach(() => {
  permisos.mapa = Object.fromEntries(TODOS.map((k) => [k, true]));
  respuestas.mapa = {};
  proyecto.valor = { activeProject: { id: 7 }, activeIssuerId: null, isAllProjects: false };
  enPruebas.proceso = true;
});

describe('Ajustes · el submenú por bloques', () => {
  it('cada bloque empieza por las entradas de la propuesta, en su orden', () => {
    abrir();
    const textos = within(nav()).getAllByText(/./).map((n) => n.textContent);
    const orden = (lista) => lista.map((t) => textos.indexOf(t));
    const trabajo = orden(['Trabajo', 'Conexiones', 'Reparto de prospectos', 'WhatsApp', 'Campus Moodle']);
    const equipo = orden(['Equipo', 'Usuarios', 'Roles y permisos']);
    const sistema = orden(['Sistema', 'Correos', 'Tareas programadas', 'Registro y estado', 'Solicitudes de cambio']);
    const personal = orden(['Personal', 'Mi cuenta y preferencias']);
    for (const g of [trabajo, equipo, sistema, personal]) {
      expect(g.every((i) => i >= 0)).toBe(true);
      // Seguidas y en su orden: la propuesta va primero dentro de su bloque.
      expect(g).toEqual(g.map((_, k) => g[0] + k));
    }
  });

  it('no se quita ninguna de las entradas de antes', () => {
    abrir();
    const texto = nav().textContent;
    for (const n of ['Usuarios', 'Disponibilidad', 'Roles y permisos', 'Campos personalizados', 'Árbol de categorías',
      'Canales', 'Formularios', 'Webhooks', 'Email seguimiento', 'Plantillas email', 'Atajos rápidos', 'Numeración docs',
      'Marca', 'Países por subdominio', 'APIs globales', 'Seguridad']) {
      expect(texto).toContain(n);
    }
  });

  it('«Proceso comercial», con el proceso encendido (PROCESO_EN_PRUEBAS) y su permiso', () => {
    abrir();
    expect(within(nav()).getByRole('link', { name: 'Proceso comercial' }).getAttribute('href')).toBe('/leads/proceso');
  });

  it('sin permiso de ninguna conexión, no sale Conexiones y se entra en Usuarios', () => {
    permisos.mapa = { 'users.view': true };
    abrir();
    expect(screen.queryByRole('button', { name: 'Conexiones' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Usuarios' }).getAttribute('aria-current')).toBe('page');
  });

  it('sin ningún permiso: se entra en Seguridad y las entradas que llevan a otra pantalla no salen', () => {
    permisos.mapa = {};
    abrir();
    expect(screen.getByRole('heading', { name: 'Seguridad' })).toBeTruthy();
    for (const n of ['Reparto de prospectos', 'WhatsApp', 'Campus Moodle', 'Correos', 'Registro y estado', 'Solicitudes de cambio', 'Proceso comercial']) {
      expect(screen.queryByRole('link', { name: n })).toBeNull();
    }
  });

  it('«Registro y estado» lleva al estado a quien no ve el registro', () => {
    permisos.mapa = { 'status.view': true };
    abrir();
    expect(screen.getByRole('link', { name: 'Registro y estado' }).getAttribute('href')).toBe('/status');
  });

  it('el buscador deja solo las entradas que coinciden, sin tildes ni mayúsculas', async () => {
    const { fireEvent } = await import('@testing-library/react');
    abrir();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar un ajuste' }), { target: { value: 'categorias' } });
    expect(nav().textContent).toContain('Árbol de categorías');
    expect(nav().textContent).not.toContain('Usuarios');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar un ajuste' }), { target: { value: 'zzz' } });
    expect(within(nav()).getByText('Ningún ajuste con ese nombre.')).toBeTruthy();
  });

  it('el título de la página es «Ajustes»', () => {
    abrir();
    expect(screen.getByRole('heading', { name: 'Ajustes' })).toBeTruthy();
  });
});

describe('Ajustes · Conexiones', () => {
  it('se abre de entrada, con el estado que da el servidor', async () => {
    respuestas.mapa = {
      '/integrations/conexiones': {
        campus: [
          campus(1, [ok('stripe'), ok('moodle')]),
          campus(2, [ok('stripe'), ok('moodle')]),
          campus(3, [ok('stripe'), ok('moodle'), ok('ga4')]),
        ],
        disponibles: { stripe_links: false, paypal: false, supabase: false, google_ads: true },
        globales: { monitask: null },
      },
      '/meta-ads/accounts': [],
      '/woocommerce/estado': [{ id: 1, nombre: 'Campus 1', conectado: false, activo: false }],
      '/make-webhooks': [{ id: 1, active: true }, { id: 2, active: true }, { id: 3, active: false }],
    };
    abrir();
    const lista = screen.getByTestId('ajustes-conexiones');
    expect(await within(lista).findByText('3 de 3 conectados')).toBeTruthy();
    expect(within(lista).getByText('3 campus · matrículas, cursos y consultas')).toBeTruthy();
    expect(within(lista).getByText('Pagos, links de pago y disputas · 3 cuentas')).toBeTruthy();
    expect(await within(lista).findByText('2 activas')).toBeTruthy();
    // Meta sin cuentas y WooCommerce sin tienda: «Sin conectar» y «Conectar».
    expect(within(lista).getAllByText('Sin conectar').length).toBeGreaterThanOrEqual(2);
    expect(within(lista).getByRole('link', { name: 'Conectar WooCommerce' }).getAttribute('href')).toBe('/woocommerce');
    expect(within(lista).getByRole('link', { name: 'Configurar Stripe' }).getAttribute('href')).toBe('/accounting/integrations?seccion=stripe');
  });

  it('lo que el servidor no contesta se queda sin estado, con «Configurar»', async () => {
    abrir();
    const lista = screen.getByTestId('ajustes-conexiones');
    await new Promise((r) => setTimeout(r, 0));
    expect(within(lista).queryByText(/Conectado|Sin conectar|Apagado|activas/)).toBeNull();
    expect(within(lista).getAllByRole('link', { name: /^Configurar / })).toHaveLength(7);
  });

  it('con «Todos» no se piden Meta Ads ni Make, que son de un campus', async () => {
    proyecto.valor = { activeProject: { id: -1 }, activeIssuerId: null, isAllProjects: true };
    const { default: client } = await import('@/shared/api/client');
    client.get.mockClear();
    abrir();
    const pedidas = client.get.mock.calls.map((c) => c[0]);
    expect(pedidas).toContain('/integrations/conexiones');
    expect(pedidas).not.toContain('/meta-ads/accounts');
    expect(pedidas).not.toContain('/make-webhooks');
  });

  it('cada fila, solo con el permiso de su pantalla', () => {
    permisos.mapa = { 'woocommerce.view': true };
    abrir();
    const lista = screen.getByTestId('ajustes-conexiones');
    expect(within(lista).getByText('WooCommerce')).toBeTruthy();
    expect(within(lista).queryByText('Stripe')).toBeNull();
    expect(within(lista).queryByText('Meta Ads')).toBeNull();
    expect(within(lista).queryByText('Make, webhooks y MCP')).toBeNull();
  });
});

describe('Conexiones · la píldora', () => {
  it('dice lo que hay, sin inventar', () => {
    expect(pastillaDe([])).toBeNull();
    expect(pastillaDe(['ok'])).toMatchObject({ texto: 'Conectado', variante: 'exito' });
    expect(pastillaDe(['ok', 'ok'], true)).toMatchObject({ texto: '2 de 2 conectados' });
    expect(pastillaDe(['ok', 'sin'])).toMatchObject({ texto: '1 de 2 conectados', variante: 'aviso' });
    expect(pastillaDe(['sin', 'sin'])).toMatchObject({ texto: 'Sin conectar', sinConectar: true });
    expect(pastillaDe(['ok', 'error'])).toMatchObject({ texto: 'Con error en 1 de 2', variante: 'destructive' });
    expect(pastillaDe(['sin_probar'])).toMatchObject({ texto: 'Sin probar' });
    expect(pastillaDe(['apagado'])).toMatchObject({ texto: 'Apagado' });
    expect(detalleDe('Matrículas y cursos', { pastilla: null, antes: '9 campus' })).toBe('9 campus · matrículas y cursos');
  });
});
