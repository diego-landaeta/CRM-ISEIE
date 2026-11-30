// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';

/*
  Otras webs del catálogo, cada una con su país (migración 355): la sección de la
  pantalla de WooCommerce donde se dan de alta ie.iseie.com → IE y fr.iseie.com
  → FR, y la etiqueta «IE»/«FR» de sus productos en los listados en español.
*/

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();
const del = vi.fn();
let permisos: Record<string, boolean> = { 'woocommerce.edit': true, 'woocommerce.sync': true };
vi.mock('@/shared/api/client', () => ({
  default: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
    patch: (...a: unknown[]) => patch(...a),
    delete: (...a: unknown[]) => del(...a),
  },
}));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: (k: string) => Boolean(permisos[k]) }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { default: WebsDelCatalogo, avisoPaisDeEntrada } = await import('../modules/woocommerce/components/WebsDelCatalogo');
const { nombreConCatalogo, pasaFiltroCatalogo, CATALOGO_GENERAL } = await import('../shared/lib/catalogoPorPais');

const web = (extra = {}) => ({
  id: 3, store_url: 'https://ie.iseie.com', host: 'ie.iseie.com', pais: 'IE', nombre: 'ISEIE Irlanda', active: true,
  ultimo_estado: 'ok', ultimo_error: null, ultima_importacion_at: '2026-11-30T10:00:00Z',
  total_leidos: 96, total_creados: 96, total_actualizados: 0, total_retirados: 0, productos: 96, pais_por_subdominio: 'IE',
  ...extra,
});

beforeEach(() => {
  permisos = { 'woocommerce.edit': true, 'woocommerce.sync': true };
  get.mockReset(); post.mockReset(); patch.mockReset(); del.mockReset();
  get.mockResolvedValue({ success: true, data: { web_principal: 'https://iseie.com', webs: [web()] } });
  post.mockResolvedValue({ success: true, data: {} });
});
afterEach(() => cleanup());

describe('WebsDelCatalogo', () => {
  it('enseña cada web con su país, sus programas y la última importación', async () => {
    render(<WebsDelCatalogo projectId={10} />);
    expect(await screen.findByText('ie.iseie.com')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/woocommerce/webs-catalogo', { params: { projectId: 10 } });
    expect(screen.getByText(/IE · Irlanda/)).toBeInTheDocument();
    expect(screen.getByText('96 programa(s)')).toBeInTheDocument();
    expect(screen.getByText(/96 leídos/)).toBeInTheDocument();
    // El paso a paso, en la propia pantalla.
    expect(screen.getByText(/Países por subdominio/, { selector: 'strong' })).toBeInTheDocument();
  });

  it('añade una web con su país (en mayúsculas) y pide importarla', async () => {
    render(<WebsDelCatalogo projectId={10} />);
    await screen.findByText('ie.iseie.com');
    fireEvent.change(screen.getByLabelText('Dirección de la web'), { target: { value: 'https://fr.iseie.com' } });
    fireEvent.change(screen.getByLabelText('País (dos letras)'), { target: { value: 'fr' } });
    fireEvent.click(screen.getByRole('button', { name: /Añadir web/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/woocommerce/webs-catalogo?projectId=10',
      { store_url: 'https://fr.iseie.com', pais: 'FR', nombre: null }));

    fireEvent.click(screen.getByRole('button', { name: /Importar ahora/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/woocommerce/webs-catalogo/3/importar?projectId=10', {}));
  });

  it('avisa si «País por subdominio» no da a la web su país', async () => {
    get.mockResolvedValue({ success: true, data: { web_principal: null, webs: [web({ pais_por_subdominio: null })] } });
    render(<WebsDelCatalogo projectId={10} />);
    expect(await screen.findByText(/falta «ie → IE»/)).toBeInTheDocument();
    expect(avisoPaisDeEntrada({ pais: 'IE', pais_por_subdominio: 'IE', host: 'ie.iseie.com' })).toBeNull();
    expect(avisoPaisDeEntrada({ pais: null, pais_por_subdominio: null, host: 'ie.iseie.com' })).toBeNull();
  });

  it('sin permiso de edición ni de importación, solo se ve', async () => {
    permisos = {};
    render(<WebsDelCatalogo projectId={10} />);
    await screen.findByText('ie.iseie.com');
    expect(screen.queryByRole('button', { name: /Importar ahora/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Añadir web/ })).toBeNull();
  });
});

describe('la etiqueta del catálogo en los listados', () => {
  it('«Nombre · IE» solo para los de otra web; el filtro separa la principal de cada país', () => {
    expect(nombreConCatalogo('Diploma in Dermocosmetics', 'IE')).toBe('Diploma in Dermocosmetics · IE');
    expect(nombreConCatalogo('Diplomado en Dermocosmética', null)).toBe('Diplomado en Dermocosmética');
    expect(pasaFiltroCatalogo('IE', '')).toBe(true);
    expect(pasaFiltroCatalogo('IE', CATALOGO_GENERAL)).toBe(false);
    expect(pasaFiltroCatalogo(null, CATALOGO_GENERAL)).toBe(true);
    expect(pasaFiltroCatalogo('FR', 'FR')).toBe(true);
    expect(pasaFiltroCatalogo('IE', 'FR')).toBe(false);
  });
});
