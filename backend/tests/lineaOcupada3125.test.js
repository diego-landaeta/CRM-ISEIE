import { describe, it, expect, beforeEach, vi } from 'vitest';

/** Una llamada a la vez por extensión (Diego, 23/12/2026). La base, simulada. */
const base = vi.hoisted(() => ({ cuenta: 'CUENTA-1', extension: '100', apuntadas: [] }));
vi.mock('../src/modules/zadarma/zadarma.model.js', async (original) => ({
  ...(await original()),
  credencialesDelCampus: async () => ({ projectId: 1, clave: base.cuenta, secreto: 's' }),
  extensionDe: async () => base.extension,
  nombreDe: async (id) => `Persona ${id}`,
  apuntarPedida: async (p) => { base.apuntadas.push(p); },
}));
const { marcar, linea, seguirLinea } = await import('../src/modules/zadarma/zadarma.service.js');
const { SIN_NOTICIAS_MS } = await import('../src/modules/zadarma/zadarma.linea.js');
const ANA = { userId: 1, role: 'superadmin' };
const EVA = { userId: 2, role: 'superadmin' };
const llama = (quien, projectId = 3) => marcar(quien, { projectId, numero: '+34600112233' });

beforeEach(async () => {
  vi.useRealTimers();
  Object.assign(base, { cuenta: 'CUENTA-1', extension: '100', apuntadas: [] });
  for (const u of [ANA, EVA]) await seguirLinea(u, 3, false);
});

describe('una llamada a la vez', () => {
  it('mientras Ana llama, Eva no puede: se le dice quién y no se apunta nada', async () => {
    await llama(ANA);
    await expect(llama(EVA)).rejects.toMatchObject({ statusCode: 409, code: 'LINEA_OCUPADA', message: expect.stringMatching(/llamada en proceso.*Persona 1.*Espera/) });
    expect(base.apuntadas).toHaveLength(1);
    expect(await linea(EVA, 3)).toMatchObject({ nombre: 'Persona 1' });
    expect(await linea(ANA, 3)).toBeNull();
  });
  it('dos a la vez: solo pasa una', async () => {
    const r = await Promise.allSettled([llama(ANA), llama(EVA)]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  });
  it('al colgar queda libre, y nadie puede soltar la llamada de otra', async () => {
    await llama(ANA);
    await seguirLinea(EVA, 3, false);
    await expect(llama(EVA)).rejects.toMatchObject({ code: 'LINEA_OCUPADA' });
    await seguirLinea(ANA, 3, false);
    await expect(llama(EVA)).resolves.toBeTruthy();
  });
  it('otra extensión u otra empresa no esperan', async () => {
    await llama(ANA);
    base.extension = '101';
    await expect(llama(EVA)).resolves.toBeTruthy();
    base.extension = '100'; base.cuenta = 'CUENTA-2';
    await expect(llama(EVA)).resolves.toBeTruthy();
    await seguirLinea(EVA, 3, false);
  });
  it('en una llamada larga sigue siendo suya; si deja de avisar, se libera sola', async () => {
    vi.useFakeTimers();
    await llama(ANA);
    for (let i = 0; i < 9; i++) { vi.advanceTimersByTime(20_000); await seguirLinea(ANA, 3, true); }
    expect(await linea(EVA, 3)).toEqual({ nombre: 'Persona 1', segundos: 180 });
    vi.advanceTimersByTime(SIN_NOTICIAS_MS + 1);
    expect(await linea(EVA, 3)).toBeNull();
    await expect(llama(EVA)).resolves.toBeTruthy();
  });
  it('un número mal escrito no ocupa la línea', async () => {
    await expect(marcar(ANA, { projectId: 3, numero: '958123456' })).rejects.toMatchObject({ code: 'FALTA_PREFIJO' });
    expect(await linea(EVA, 3)).toBeNull();
  });
});
