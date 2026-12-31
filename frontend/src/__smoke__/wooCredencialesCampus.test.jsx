// @vitest-environment jsdom
// Gemela de la prueba de CRM#1409 (frontend/src/test/wooCredencialesCampus.test.jsx).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
// Sin `globals` en vitest, Testing Library no limpia sola entre pruebas.
afterEach(cleanup);
import { MemoryRouter } from 'react-router-dom';
import { ConfirmProvider } from '@/shared/components/ui/useConfirm';

/**
 * WooCommerce · guardar las credenciales. Desde el repaso de seguridad del
 * 03/11 (#218) la ruta pide el campus en la dirección (`?projectId=`), que es
 * lo que comprueba projectAccess; la pantalla lo mandaba solo en el cuerpo
 * (`project_id`) y el servidor respondía 400 «projectId requerido». No se
 * podían guardar, ni tampoco «Auto-detectar CPTs» ni probar el scraper, que
 * guardan antes.
 */

const get = vi.hoisted(() => vi.fn());
const CAMPUS = vi.hoisted(() => ({ actual: { id: 10, nombre: 'Psiko' } }));
const put = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: CAMPUS.actual, isAllProjects: false, activeIssuerId: null, switchProject: vi.fn() }),
}));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 1, role: 'superadmin', roles_extra: [] }, permissions: {} }),
}));
vi.mock('@/shared/api/client', () => ({ default: { get, put, post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { default: WooCommercePage } = await import('@/modules/woocommerce/pages/WooCommercePage');
const { toast } = await import('@/shared/hooks/useToast');

beforeEach(() => {
  CAMPUS.actual = { id: 10, nombre: 'Psiko' };
  get.mockReset(); put.mockReset(); toast.mockReset();
  get.mockResolvedValue({ success: true, data: null });
  put.mockResolvedValue({ success: true, data: {} });
});

describe('WooCommerce · guardar las credenciales', () => {
  it('manda el campus en la dirección, que es lo que comprueba el servidor', async () => {
    render(<MemoryRouter><ConfirmProvider><WooCommercePage /></ConfirmProvider></MemoryRouter>);
    fireEvent.change(await screen.findByPlaceholderText('https://tu-tienda.com'), { target: { value: 'https://tienda.test' } });
    fireEvent.change(screen.getByPlaceholderText('Consumer key (ck_...)'), { target: { value: 'ck_x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    const [url, cuerpo] = put.mock.calls[0];
    expect(url).toBe('/woocommerce/credentials?projectId=10');
    expect(cuerpo).toMatchObject({ store_url: 'https://tienda.test', consumer_key: 'ck_x' });
  });

  // QA de la #1409, ronda 3: al pasar a un campus sin tienda, el formulario se
  // quedaba con la dirección y la clave del campus anterior, y «Guardar»
  // conectaba esa tienda al campus nuevo.
  it('al cambiar a un campus sin tienda, el formulario se vacía', async () => {
    get.mockImplementation(async (url) => (String(url).includes('credentials?projectId=10')
      ? { success: true, data: { store_url: 'https://psiko.test', consumer_key: 'ck_psiko', source_strategy: 'wc_only' } }
      : { success: true, data: url.includes('credentials') ? null : [] }));
    const { rerender } = render(<MemoryRouter><ConfirmProvider><WooCommercePage /></ConfirmProvider></MemoryRouter>);
    await waitFor(() => expect(screen.getByPlaceholderText('https://tu-tienda.com').value).toBe('https://psiko.test'));
    CAMPUS.actual = { id: 20, nombre: 'Fono' };
    rerender(<MemoryRouter><ConfirmProvider><WooCommercePage /></ConfirmProvider></MemoryRouter>);
    await waitFor(() => expect(get).toHaveBeenCalledWith('/woocommerce/credentials?projectId=20'));
    await waitFor(() => expect(screen.getByPlaceholderText('https://tu-tienda.com').value).toBe(''));
    expect(screen.getByPlaceholderText('Consumer key (ck_...)').value).toBe('');
  });

  // QA de la #1409, ronda 4: sin red el aviso decía solo «Error», y con el
  // servidor lento el doble clic mandaba dos veces lo mismo.
  it('sin red, el aviso dice qué ha pasado', async () => {
    put.mockRejectedValue(Object.assign(new Error('Network Error'), { data: undefined }));
    render(<MemoryRouter><ConfirmProvider><WooCommercePage /></ConfirmProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls.at(-1)[0]).toMatchObject({ title: 'No se han guardado las credenciales', description: expect.stringMatching(/conexión/) });
  });

  it('mientras guarda, «Guardar» no se puede volver a pulsar', async () => {
    let soltar;
    put.mockImplementation(() => new Promise((r) => { soltar = () => r({ success: true, data: {} }); }));
    render(<MemoryRouter><ConfirmProvider><WooCommercePage /></ConfirmProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar' }));
    const boton = await screen.findByRole('button', { name: 'Guardando…' });
    expect(boton.disabled).toBe(true);
    fireEvent.click(boton);
    expect(put).toHaveBeenCalledTimes(1);
    soltar();
    expect((await screen.findByRole('button', { name: 'Guardar' })).disabled).toBe(false);
  });

  // QA de la #1409, ronda 6: los campos de la conexión solo tenían el texto de
  // ejemplo, que desaparece al rellenarlos; nada decía qué era cada uno.
  it('cada campo de la conexión tiene su nombre', async () => {
    render(<MemoryRouter><ConfirmProvider><WooCommercePage /></ConfirmProvider></MemoryRouter>);
    for (const nombre of ['Dirección de la tienda', 'Clave de cliente', 'Clave secreta de cliente', 'Usuario de WordPress', 'Contraseña de aplicación']) {
      expect(await screen.findByLabelText(nombre)).toBeTruthy();
    }
  });
});
