// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1064 (gemela CRM#1453, Diego 07/12/2026): Monitask, una cuenta por
  sociedad. La tarjeta enseña un bloque por cuenta, con su aplicación y sus
  botones, y «Conectar otra sociedad». Cada acción manda su `conexion_id`.
*/

const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
const put = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api/client', () => ({ default: { get, post, put, patch: vi.fn(), delete: vi.fn() } }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));
vi.mock('@/shared/lib/funcionesDelServidor', () => ({ useFuncionEncendida: () => true }));

const { default: MonitaskCard } = await import('./MonitaskCard');

const VACIA = {
  client_id: null, tiene_secreto: false, secreto_cola: null, conectada: false, conectada_at: null, conectada_por: null,
  renueva_sola: false, access_caduca_at: null, margen_pct: 10, redirect_uri: 'https://360crm.tech/crm/api/monitask/oauth/callback',
  ultima_sync_at: null, ultima_sync: null, ultimo_error: null, ultimo_error_at: null,
};
const UNO = { ...VACIA, id: 1, nombre: 'Sociedad A', issuer_id: 3, issuer_nombre: 'Sociedad A SL', client_id: 'app-a', tiene_secreto: true, secreto_cola: 'ab12', conectada: true };
const DOS = { ...VACIA, id: 2, nombre: 'Sociedad B', issuer_id: 4, issuer_nombre: 'Sociedad B SL' };
const estado = (conexiones: unknown[]) => ({ success: true, data: { activo: true, ...UNO, sincronizando: false, conexiones } });
const SOCIEDADES = { success: true, data: [{ id: 3, razon_social: 'Sociedad A SL' }, { id: 4, razon_social: 'Sociedad B SL' }, { id: 5, razon_social: 'Sociedad C SL' }] };

let conexiones: unknown[] = [];
afterEach(cleanup);
beforeEach(() => {
  get.mockReset(); post.mockReset(); put.mockReset();
  get.mockImplementation(async (url: string) => (url.includes('sociedades') ? SOCIEDADES : estado(conexiones)));
});

const pintar = () => render(<MemoryRouter><MonitaskCard /></MemoryRouter>);

describe('#1064 · Monitask, una cuenta por sociedad', () => {
  it('un bloque por cuenta, con su nombre y su estado; la cabecera cuenta las conectadas', async () => {
    conexiones = [UNO, DOS];
    pintar();
    const a = await screen.findByTestId('monitask-conexion-1');
    const b = screen.getByTestId('monitask-conexion-2');
    expect(within(a).getByText('Sociedad A')).toBeTruthy();
    expect(within(a).getByText('Conectado')).toBeTruthy();
    expect(within(b).getByText('Sociedad B')).toBeTruthy();
    expect(within(b).getByText('Sin conectar')).toBeTruthy();
    expect(screen.getByText('1 de 2 conectadas')).toBeTruthy();
    // El margen del cotejo solo está en la principal.
    expect(within(a).queryByText('Margen del cotejo (%)')).toBeTruthy();
    expect(within(b).queryByText('Margen del cotejo (%)')).toBeNull();
  });

  it('guardar la aplicación de la segunda manda su conexion_id y no el margen', async () => {
    conexiones = [UNO, DOS];
    put.mockResolvedValue(estado([UNO, DOS]));
    pintar();
    const b = await screen.findByTestId('monitask-conexion-2');
    fireEvent.change(within(b).getByLabelText('Client ID de Sociedad B'), { target: { value: 'app-b' } });
    fireEvent.change(within(b).getByLabelText('Client Secret de Sociedad B'), { target: { value: 'secreto-b-123' } });
    fireEvent.click(within(b).getByText('Guardar'));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put).toHaveBeenCalledWith('/monitask/conexion', { client_id: 'app-b', client_secret: 'secreto-b-123', conexion_id: 2 });
  });

  it('«Conectar otra sociedad»: elegir la sociedad rellena el nombre; la que ya tiene cuenta no se puede elegir', async () => {
    conexiones = [UNO, DOS];
    post.mockResolvedValue(estado([UNO, DOS, { ...VACIA, id: 3, nombre: 'Sociedad C SL', issuer_id: 5, issuer_nombre: 'Sociedad C SL' }]));
    pintar();
    fireEvent.click(await screen.findByTestId('monitask-otra-sociedad'));
    const form = screen.getByTestId('monitask-form-nombre');
    const select = within(form).getByRole('combobox');
    expect(within(select).getByText('Sociedad A SL (ya tiene la suya)')).toHaveProperty('disabled', true);
    fireEvent.change(select, { target: { value: '5' } });
    expect(within(form).getByPlaceholderText('Por ejemplo, el de la sociedad')).toHaveValue('Sociedad C SL');
    fireEvent.click(within(form).getByText('Crear'));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/monitask/conexiones', { nombre: 'Sociedad C SL', issuer_id: 5 }));
    expect(await screen.findByTestId('monitask-conexion-3')).toBeTruthy();
  });

  it('sin ninguna guardada sale la principal vacía, como antes', async () => {
    conexiones = [];
    get.mockImplementation(async (url: string) => (url.includes('sociedades') ? SOCIEDADES
      : { success: true, data: { activo: true, ...VACIA, id: 1, nombre: null, issuer_id: null, issuer_nombre: null, sincronizando: false, conexiones: [] } }));
    pintar();
    const a = await screen.findByTestId('monitask-conexion-1');
    expect(within(a).getByText('Cuenta principal')).toBeTruthy();
    expect(screen.getAllByText('Sin conectar')).toHaveLength(2);   // la cabecera y el bloque
  });
});
