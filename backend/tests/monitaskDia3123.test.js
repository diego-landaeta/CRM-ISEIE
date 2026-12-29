import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * El día de una persona en Monitask (Diego, 23/12/2026): sus tramos y sus capturas.
 * La dirección que da Monitask abre TODA la carpeta de capturas de la cuenta: no puede
 * llegar al navegador. Monitask y la base, simulados.
 */
const m = vi.hoisted(() => ({ persona: null }));
vi.mock('../src/modules/monitask/monitask.model.js', () => ({
  personaEnAmbito: async () => m.persona,
  conexion: async () => ({ access_cifrado: 'x', access_iv: 'x', access_tag: 'x', access_caduca_at: new Date(Date.now() + 3600_000) }),
}));
vi.mock('../src/shared/utils/crypto.js', () => ({ encrypt: () => ({}), decrypt: () => 'token' }));
vi.mock('../src/modules/notifications/notifications.service.js', () => ({ notifyUsers: async () => {} }));
vi.mock('../src/modules/facturas-colaborador/facturas.model.js', () => ({ avisarA: async () => [] }));

const { detalleDelDia, captura } = await import('../src/modules/monitask/monitask.service.js');
const CARPETA = 'https://deskcap.blob.core.windows.net/caps';
let red; let id = 100;
const pide = (extra = {}) => detalleDelDia({ monitaskId: id, dia: '2026-12-22', ambito: [1], conCapturas: true, ...extra });

beforeEach(() => {
  id += 1; red = [];
  m.persona = { monitask_id: id, nombre: 'P', conexion_id: 2 };
  vi.stubGlobal('fetch', async (url) => {
    red.push(String(url));
    if (String(url).startsWith(CARPETA)) return new Response('IMAGEN', { headers: { 'content-type': 'image/jpg' } });
    const cuerpo = String(url).includes('/screenshots/')
      ? [{ date: '2026-12-22T09:10:00.5', fileUrl: `${CARPETA}/b.jpg?sig=SECRETO` }, { date: '2026-12-22T09:00:00', fileUrl: `${CARPETA}/a.jpg?sig=SECRETO` },
        { date: '2026-12-22T09:20:00', fileUrl: 'https://otro-sitio.test/c.jpg' }]
      : [{ startedAt: '2026-12-22T09:00:00', endedAt: '2026-12-22T10:30:00', duration: 5400, project: { id: 1, name: 'Web' }, isManual: true },
        // Empieza el día 21 a las 23:30 de Madrid: aquí solo cuenta desde la medianoche.
        { startedAt: '2026-12-21T22:30:00', endedAt: '2026-12-21T23:30:00' },
        { startedAt: '2026-12-22T11:00:00', endedAt: '2026-12-22T12:00:00', isDeleted: true }];
    return new Response(JSON.stringify(cuerpo));
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('el día de una persona', () => {
  it('sus tramos con inicio, fin y duración, recortados al día de Madrid y sin los borrados', async () => {
    const { tramos } = await pide();
    expect(tramos.map((t) => [t.inicio, t.fin, t.segundos, t.proyecto, t.manual])).toEqual([
      ['2026-12-21T23:00:00.000Z', '2026-12-21T23:30:00.000Z', 1800, null, false],
      ['2026-12-22T09:00:00.000Z', '2026-12-22T10:30:00.000Z', 5400, 'Web', true],
    ]);
  });
  it('de las capturas solo sale la hora: ni la dirección ni la firma', async () => {
    const r = await pide();
    expect(r.capturas).toEqual([Date.parse('2026-12-22T09:00:00Z'), Date.parse('2026-12-22T09:10:00.5Z')]);
    expect(JSON.stringify(r)).not.toMatch(/blob\.core|SECRETO|http/);
  });
  it('sin permiso para verlas, ni se piden', async () => {
    expect((await pide({ conCapturas: false })).capturas).toBe(null);
    expect(red.some((u) => u.includes('/screenshots/'))).toBe(false);
  });
  it('la imagen la trae el servidor, y la lista no se vuelve a pedir', async () => {
    const { capturas: [ms] } = await pide();
    const r = await captura({ monitaskId: id, dia: '2026-12-22', ms, ambito: [1] });
    expect([r.tipo, r.imagen.toString()]).toEqual(['image/jpeg', 'IMAGEN']);
    expect(red.filter((u) => u.includes('/screenshots/'))).toHaveLength(1);
    expect(red.at(-1)).toContain('/a.jpg');
  });
  it('de otra empresa, o una hora que no existe: 404 sin pedir imágenes', async () => {
    await expect(captura({ monitaskId: id, dia: '2026-12-22', ms: 5, ambito: [1] })).rejects.toMatchObject({ statusCode: 404 });
    m.persona = null;
    await expect(pide()).rejects.toMatchObject({ statusCode: 404 });
    await expect(captura({ monitaskId: id, dia: '2026-12-22', ms: 5, ambito: [1] })).rejects.toMatchObject({ statusCode: 404 });
    expect(red.some((u) => u.startsWith(CARPETA))).toBe(false);
  });
});
