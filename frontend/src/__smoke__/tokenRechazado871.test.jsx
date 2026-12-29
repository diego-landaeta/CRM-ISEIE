// @vitest-environment jsdom
// Gemela de la de MultiCRM (CRM#1253). ISEIE no tiene un setup común de pruebas: el
// entorno y la limpieza entre pruebas se ponen aquí.
import { afterEach as despuesDeCada } from 'vitest';
import { cleanup as limpiar } from '@testing-library/react';

despuesDeCada(limpiar);
if (typeof window !== 'undefined') {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
}
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';

/**
 * CRM-ISEIE#871 (gemela de CRM#1253) · Integraciones › Campus (Moodle): el campus ya no acepta el token del CRM.
 *
 *   · con dos fallos seguidos, la tarjeta pasa a «Sin conexión: el token no vale» y dice desde
 *     cuándo, el último error y el paso a paso para renovarlo (el plugin o el token a mano);
 *   · con un solo fallo (puede ser un tropiezo) o sin fallos, nada de eso;
 *   · el token nunca se pinta: ni en el aviso ni en el campo;
 *   · el enlace del aviso de la campana (`?campus=N&seccion=moodle`) lleva a esa tarjeta;
 *   · al guardar un token nuevo, el aviso se va con lo que devuelve el servidor.
 *
 *   npx vitest run src/__smoke__/tokenRechazado871.test.jsx
 */

vi.mock('@/shared/lib/enPruebas', () => ({ SOLO_EN_PRUEBAS: false, PROCESO_EN_PRUEBAS: false }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, role: 'superadmin' }, permissions: null }) }));
const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), moodle: null }));
vi.mock('@/shared/api/client', () => ({ default: { get: api.get, put: api.put, post: api.post, delete: vi.fn() } }));
const toast = vi.hoisted(() => vi.fn());
vi.mock('@/shared/hooks/useToast', () => ({ toast }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => false }) }));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 3, nombre: 'FONO', type: 'crm' }, isAllProjects: false, activeIssuerId: null }),
}));

const { default: IntegrationsPage } = await import('@/modules/accounting/pages/IntegrationsPage');

const TOKEN = 'tok_secretisimo_no_debe_salir';

const moodle = (config = {}, extra = {}) => ({
  provider: 'moodle', active: true, has_secret: true, secret_preview: 'abcd…wxyz',
  config_public: { url: 'https://campus.fono.example', ...config },
  last_test_status: 'success', last_test_message: 'Conexión OK con Campus FONO.', last_test_at: '2026-11-19T10:00:00Z',
  ...extra,
});
const RECHAZADO = { desde: '2026-11-28T09:00:00.000Z', fallos: 3, ultimo_at: '2026-11-28T10:00:00.000Z', codigo: 'invalidtoken', proximo_at: '2026-11-28T11:00:00.000Z', avisado_at: '2026-11-28T09:05:00.000Z' };

beforeEach(() => {
  toast.mockReset();
  api.get.mockReset();
  api.put.mockReset();
  api.get.mockImplementation(async (url) => {
    if (url.startsWith('/integrations/moodle')) return { success: true, data: api.moodle };
    return { success: true, data: null };
  });
});
afterEach(() => { window.history.pushState({}, '', '/'); });

async function tarjetaMoodle() {
  render(<IntegrationsPage />);
  const titulo = await screen.findByText('Campus (Moodle)');
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/integrations/moodle?projectId=3'));
  return titulo.closest('.rounded-lg');
}

describe('#871 · «Sin conexión: el token no vale»', () => {
  it('con el campus rechazando el token: etiqueta, desde cuándo, último error y cómo renovarlo', async () => {
    api.moodle = moodle({ token_rechazado: RECHAZADO });
    const tarjeta = await tarjetaMoodle();
    await waitFor(() => expect(within(tarjeta).getAllByText('Sin conexión: el token no vale').length).toBeGreaterThan(0));
    // La etiqueta de la cabecera deja de decir «Conectado» aunque la última prueba fuese bien.
    expect(within(tarjeta).queryByText('Conectado')).toBeNull();
    const aviso = within(tarjeta).getByTestId('token-rechazado');
    expect(aviso.getAttribute('role')).toBe('alert');
    expect(aviso.textContent).toMatch(/Desde/);
    expect(aviso.textContent).toMatch(/28/);
    expect(aviso.textContent).toMatch(/El token no es válido/);
    expect(aviso.textContent).not.toContain('invalidtoken');
    expect(aviso.textContent).toMatch(/Último intento/);
    expect(aviso.textContent).toMatch(/Próximo intento/);
    // El paso a paso: el token a mano, con «Guardar» y «Probar conexión».
    expect(aviso.textContent).toMatch(/Administrar tokens/);
    expect(aviso.textContent).toMatch(/Guardar/);
    expect(aviso.textContent).toMatch(/Probar conexión/);
    expect(aviso.textContent).toMatch(/se retiran solos/);
  });

  it('«ver el tutorial» abre el de siempre (el de las 12 funciones), no otro flujo', async () => {
    api.moodle = moodle({ token_rechazado: RECHAZADO });
    const tarjeta = await tarjetaMoodle();
    fireEvent.click(await within(tarjeta).findByRole('button', { name: 'ver el tutorial' }));
    expect(await screen.findByTestId('moodle-funciones-tutorial')).toBeTruthy();
  });

  it('un solo fallo (aún un tropiezo) o ninguno: sigue como estaba', async () => {
    api.moodle = moodle({ token_rechazado: { ...RECHAZADO, fallos: 1, proximo_at: null } });
    const tarjeta = await tarjetaMoodle();
    expect(within(tarjeta).getByText('Conectado')).toBeTruthy();
    expect(within(tarjeta).queryByTestId('token-rechazado')).toBeNull();
    expect(tarjeta.textContent).not.toContain('Sin conexión');
  });

  it('el token no se pinta: ni en el aviso ni en el campo del token', async () => {
    api.moodle = moodle({ token_rechazado: RECHAZADO });
    const tarjeta = await tarjetaMoodle();
    const aviso = within(tarjeta).getByTestId('token-rechazado');
    expect(aviso.textContent).not.toContain(api.moodle.secret_preview);
    expect(document.body.textContent).not.toContain(TOKEN);
    const campo = tarjeta.querySelector('input[type="password"]');
    expect(campo.value).toBe('');
  });

  it('al guardar un token nuevo, el servidor devuelve el campus sin el estado y el aviso desaparece', async () => {
    api.moodle = moodle({ token_rechazado: RECHAZADO });
    api.put.mockResolvedValue({ success: true, data: moodle({}) });
    const tarjeta = await tarjetaMoodle();
    fireEvent.change(tarjeta.querySelector('input[type="password"]'), { target: { value: TOKEN } });
    // El «Guardar» del campus (no «Guardar roles», CRM-ISEIE#1001, que va dentro de la misma tarjeta).
    fireEvent.click(within(tarjeta).getByRole('button', { name: /^\s*Guardar\s*$/ }));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    // Manda el token nuevo, y no reenvía el estado que apunta el servidor.
    const cuerpo = api.put.mock.calls[0][1];
    expect(cuerpo.api_key).toBe(TOKEN);
    expect(JSON.stringify(cuerpo.config_public)).not.toContain('token_rechazado');
    await waitFor(() => expect(within(tarjeta).queryByTestId('token-rechazado')).toBeNull());
    // Y lo escrito no se queda pintado.
    expect(document.body.textContent).not.toContain(TOKEN);
  });

  it('al guardar y al probar, «Tus conexiones» se vuelve a leer sin recargar la página', async () => {
    const lecturas = () => api.get.mock.calls.filter(([u]) => String(u).startsWith('/integrations/conexiones')).length;
    api.moodle = moodle({ token_rechazado: RECHAZADO });
    api.put.mockResolvedValue({ success: true, data: moodle({}) });
    api.post.mockResolvedValue({ success: true, data: { ok: true, message: 'Conexión OK' } });
    const tarjeta = await tarjetaMoodle();
    await waitFor(() => expect(lecturas()).toBe(1));
    fireEvent.change(tarjeta.querySelector('input[type="password"]'), { target: { value: TOKEN } });
    fireEvent.click(within(tarjeta).getByRole('button', { name: /^\s*Guardar\s*$/ }));
    await waitFor(() => expect(lecturas()).toBe(2));
    fireEvent.click(within(tarjeta).getByRole('button', { name: /Probar conexión/ }));
    await waitFor(() => expect(lecturas()).toBe(3));
  });
});

describe('#871 · el enlace del aviso lleva a Integraciones › Moodle', () => {
  it('?campus=3&seccion=moodle baja a la tarjeta Moodle de ese campus y la marca', async () => {
    const scroll = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function aqui(...a) { scroll(this.id, ...a); };
    window.history.pushState({}, '', '/accounting/integrations?campus=3&seccion=moodle');
    api.moodle = moodle({ token_rechazado: RECHAZADO });
    try {
      await tarjetaMoodle();
      const envoltorio = await screen.findByTestId('integracion-moodle');
      expect(envoltorio.className).toContain('ring-2');
      await waitFor(() => expect(scroll).toHaveBeenCalledWith('integracion-moodle', expect.anything()));
      // Y dentro, el aviso con el paso a paso: se llega y se sabe qué hacer.
      expect(within(envoltorio).getByTestId('token-rechazado')).toBeTruthy();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});
