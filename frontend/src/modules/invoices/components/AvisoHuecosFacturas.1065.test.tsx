// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  CRM-ISEIE#1065 (gemela CRM#1454, Diego 07/12/2026): aviso fijo en Facturación
  si falta un número de la serie («falta la 2026/0339»), con «Refrescar»; y,
  antes de emitir, se dice si la factura iría después de un hueco.
*/

const get = vi.fn();
vi.mock('@/shared/api/client', () => ({ default: { get: (...a: unknown[]) => get(...a) } }));
// El aviso solo se enseña con `facturas.view` (QA ronda 10): aquí se da por tenido.
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));

const { default: AvisoHuecosFacturas } = await import('./AvisoHuecosFacturas');
const { avisoHuecoAntes, huecoQueRellenar } = await import('../lib/numeroLoDaElCrm');

const respuesta = (huecos: number[]) => ({ success: true, data: { ano: 2026, serie: 'CEDIA', siguiente: 341, codigo: '2026/0341', huecos, anuladas: [] } });
const pinta = () => render(<MemoryRouter><AvisoHuecosFacturas projectId={7} /></MemoryRouter>);

beforeEach(() => { get.mockReset(); });
afterEach(() => { cleanup(); });

describe('#1454 · el aviso fijo de Facturación', () => {
  it('dice «Falta la 2026/0339» en el título', async () => {
    get.mockResolvedValue(respuesta([339]));
    pinta();
    const titulo = await screen.findByText(/en la serie CEDIA/);
    expect(titulo.textContent).toBe('Falta la 2026/0339 en la serie CEDIA');
  });

  it('«Refrescar» vuelve a mirar y, si ya no falta, el aviso se va', async () => {
    get.mockResolvedValueOnce(respuesta([339])).mockResolvedValueOnce(respuesta([]));
    pinta();
    fireEvent.click(await screen.findByRole('button', { name: 'Refrescar' }));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/Falta la/)).toBeNull());
  });

  it('con varios, los cuenta y el botón habla en plural', async () => {
    get.mockResolvedValue(respuesta([12, 339]));
    pinta();
    expect(await screen.findByText(/Faltan 2 facturas por emitir en la serie CEDIA/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Emitir las que faltan' })).toBeTruthy();
  });
});

describe('#1454 · antes de emitir: ¿queda después de un hueco?', () => {
  const serie = { ano: 2026, huecos: [339] };
  it('el número siguiente deja atrás el hueco: se dice y se propone el que falta', () => {
    expect(avisoHuecoAntes(serie, '341')).toBe(
      'En la serie falta la 2026/0339: con la 2026/0341, esta factura queda después del hueco. Si este cobro es el de la 2026/0339, pon 339.');
  });
  it('rellenar el hueco, o un número anterior, no avisa', () => {
    expect(avisoHuecoAntes(serie, 339)).toBeNull();
    expect(avisoHuecoAntes(serie, 300)).toBeNull();
  });
  it('sin huecos, sin número o sin serie, nada', () => {
    expect(avisoHuecoAntes({ ano: 2026, huecos: [] }, 341)).toBeNull();
    expect(avisoHuecoAntes(serie, '')).toBeNull();
    expect(avisoHuecoAntes(null, 341)).toBeNull();
  });
  it('con varios detrás, los cuenta y propone el primero', () => {
    expect(avisoHuecoAntes({ ano: 2026, huecos: [12, 339] }, 341)).toMatch(/faltan 2 números \(el primero, 2026\/0012\).*pon 12\./);
  });
  it('«Poner N» propone el primero que falta por detrás; sin aviso, nada', () => {
    expect(huecoQueRellenar({ ano: 2026, huecos: [12, 339] }, 341)).toBe(12);
    expect(huecoQueRellenar(serie, 339)).toBeNull();
  });
});
