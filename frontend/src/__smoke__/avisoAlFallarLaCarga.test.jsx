// @vitest-environment jsdom
// Si la carga falla (servidor caído o sin red), la pantalla lo dice y deja
// reintentar. Antes se veía «Nada por aquí», que no era verdad.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const listar = vi.fn();
vi.mock('@/modules/certifex/api/certifex.api', async (original) => {
  const m = await original();
  return { ...m, certifexApi: { ...m.certifexApi, listar: (...a) => listar(...a) } };
});

import CertifexConsultasPage from '@/modules/certifex/pages/CertifexConsultasPage';

beforeEach(() => listar.mockReset());

describe('Una lista que no se ha podido leer', () => {
  it('lo avisa en vez de decir que está vacía, y «Reintentar» la vuelve a pedir', async () => {
    listar.mockRejectedValueOnce(new Error('Failed to fetch'));
    listar.mockResolvedValue({ success: true, data: { filas: [], total: 0, nuevas: 0 } });
    render(<MemoryRouter><CertifexConsultasPage embebida /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Nada por aquí')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(await screen.findByText('Nada por aquí')).toBeTruthy();
    expect(listar).toHaveBeenCalledTimes(2);
  });
});
