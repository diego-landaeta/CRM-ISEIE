// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

/** Las cuotas no esperan al campus: con Moodle lento, una cuota vencida se avisa igual (QA ronda 10). */
const m = vi.hoisted(() => ({ soltar: null as null | ((v: unknown) => void) }));
vi.mock('@/shared/hooks/usePermission', () => { const can = () => true; const r = { can }; return { default: () => r }; });
vi.mock('@/shared/api/client', () => ({ default: { get: vi.fn(async () => ({ data: [] })) } }));
vi.mock('@/modules/conversions/api/conversions.api', () => ({ conversionsApi: {
  byLead: vi.fn(async () => ({ data: [{ id: 3 }] })),
  listInstallments: vi.fn(async () => ({ data: [{ id: 2, numero: 2 }, { id: 1, numero: 1 }] })),
} }));
vi.mock('@/modules/clients/api/avanceMoodle.api', () => ({ avanceMoodleApi: {
  delAlumno: vi.fn(() => new Promise((ok) => { m.soltar = ok; })),
} }));

import { useResumenDeLaFicha } from '@/modules/leads/hooks/useResumenDeLaFicha';

describe('el resumen de la ficha', () => {
  it('enseña las cuotas aunque el campus no haya contestado', async () => {
    const { result } = renderHook(() => useResumenDeLaFicha(9001));
    await waitFor(() => expect(result.current.cuotas.map((c) => Number(c.numero))).toEqual([1, 2]));
    expect(result.current.campus).toBeNull();
    await act(async () => { m.soltar?.({ data: { conectado: true } }); });
    await waitFor(() => expect(result.current.campus).toEqual({ conectado: true }));
    expect(result.current.cargando).toBe(false);
  });
});
