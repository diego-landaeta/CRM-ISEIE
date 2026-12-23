import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * Llamar desde el CRM (Diego, 23/12/2026): el servidor da una clave temporal para el
 * teléfono del navegador y, antes de marcar, apunta quién llama y a qué número.
 * Zadarma y la base, simuladas.
 */
const base = vi.hoisted(() => ({ consultas: [], lead: null, extension: '100', conectado: true }));
vi.mock('../src/shared/config/db.js', () => {
  const query = async (sql, p) => {
    base.consultas.push({ sql, p });
    return { rows: [], rowCount: 0 };
  };
  return { default: { query, connect: async () => ({ query, release() {} }) }, query };
});
vi.mock('../src/modules/zadarma/zadarma.model.js', async (original) => ({
  ...(await original()),
  credencialesDelCampus: async () => (base.conectado ? { projectId: 1, clave: 'k', secreto: 's' } : null),
  extensionDe: async () => base.extension,
  leadParaLlamar: async () => base.lead,
  nombreDe: async () => 'Yo',
}));

const { telefono, marcar, dominioDelCrm } = await import('../src/modules/zadarma/zadarma.service.js');
const { marcarSchema } = await import('../src/modules/zadarma/zadarma.validation.js');
const YO = { userId: 7, role: 'superadmin' };
let pedidas;
const zadarma = (dominios) => {
  pedidas = [];
  vi.stubGlobal('fetch', async (url, o) => {
    const u = new URL(url);
    pedidas.push(`${o.method} ${u.pathname} ${o.method === 'POST' ? o.body : u.searchParams.get('sip') || ''}`.trim());
    const datos = {
      '/v1/webrtc/': { is_exists: dominios !== null, domains: dominios || [] },
      '/v1/pbx/internal/': { pbx_id: 1234, numbers: [100] },
      '/v1/webrtc/get_key/': { key: 'CLAVE' },
    }[u.pathname] || {};
    return { ok: true, status: 200, json: async () => ({ status: 'success', ...datos }) };
  });
};
const pedidaApuntada = () => base.consultas.find((c) => /INSERT INTO llamadas_pedidas/.test(c.sql))?.p;

beforeEach(() => {
  Object.assign(base, { consultas: [], lead: null, extension: '100', conectado: true });
  vi.stubEnv('CRM_BASE_URL', 'https://crm.ejemplo.test/crm');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('la clave del teléfono', () => {
  it('con el dominio ya autorizado, solo pide la clave de SU extensión', async () => {
    zadarma(['crm.ejemplo.test']);
    expect(await telefono(YO, 1)).toEqual({ extension: '100', sip: '1234-100', clave: 'CLAVE' });
    expect(pedidas).toContain('GET /v1/webrtc/get_key/ 1234-100');
    expect(pedidas.some((p) => p.startsWith('POST'))).toBe(false);
  });
  it('sin nada en la cuenta la crea, y con otro dominio añade el del CRM', async () => {
    zadarma(null); await telefono(YO, 1);
    expect(pedidas.find((p) => p.startsWith('POST'))).toMatch(/\/v1\/webrtc\/create\/ domain=crm\.ejemplo\.test/);
    zadarma(['otra.test']); await telefono(YO, 1);
    expect(pedidas.find((p) => p.startsWith('POST'))).toMatch(/\/v1\/webrtc\/domain\/ domain=crm\.ejemplo\.test/);
  });
  it('sin extensión o sin cuenta no hay clave', async () => {
    zadarma([]);
    base.extension = null;
    await expect(telefono(YO, 1)).rejects.toMatchObject({ code: 'SIN_EXTENSION' });
    base.conectado = false;
    await expect(telefono(YO, 1)).rejects.toMatchObject({ code: 'ZADARMA_NO_CONECTADO' });
    expect(pedidas).toEqual([]);
  });
  it('el dominio sale de CRM_BASE_URL', () => {
    expect(dominioDelCrm({ CRM_BASE_URL: 'https://a.test/x' })).toBe('a.test');
    expect(dominioDelCrm({})).toBe(null);
  });
});

describe('marcar', () => {
  it('un número escrito se apunta a quien llama, sin ficha', async () => {
    expect(await marcar(YO, { projectId: 3, numero: '+34 600 11 22 33' })).toMatchObject({ numero: '+34600112233', extension: '100' });
    expect(pedidaApuntada()).toEqual([3, null, 7, '100', '34600112233']);
    // Un móvil de España sin prefijo se entiende; «0052…» también.
    expect((await marcar(YO, { projectId: 3, numero: '600112233' })).numero).toBe('+34600112233');
    expect((await marcar(YO, { projectId: 3, numero: '005215512345678' })).numero).toBe('+5215512345678');
  });
  it('sin prefijo del país no llama a otro sitio: lo pide', async () => {
    await expect(marcar(YO, { projectId: 3, numero: '958123456' })).rejects.toMatchObject({ code: 'FALTA_PREFIJO' });
    await expect(marcar(YO, { projectId: 3, numero: 'hola' })).rejects.toMatchObject({ code: 'SIN_TELEFONO' });
    expect(pedidaApuntada()).toBeUndefined();
  });
  it('de una ficha, su teléfono y su campus, mande lo que mande la petición', async () => {
    base.lead = { id: 9, project_id: 5, telefono: '+34 611 22 33 44', responsable_id: 7 };
    expect(marcarSchema.parse({ lead_id: 9, numero: '+1900', project_id: 2 })).toEqual({ lead_id: 9 });
    await marcar(YO, { leadId: 9 });
    expect(pedidaApuntada()).toEqual([5, 9, 7, '100', '34611223344']);
  });
});
