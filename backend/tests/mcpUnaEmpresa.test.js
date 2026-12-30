import { describe, it, expect, vi, beforeEach } from 'vitest';

// Diego, 23/12/2026: el Claude de una empresa no lee ni escribe los chats de otra.
const porEvaluar = vi.fn(async () => ({ total: 0, chats: [] }));
const guardarEvaluaciones = vi.fn(async () => ({ guardadas: 1, fuera: [] }));
vi.mock('../src/modules/whatsapp/seguimiento.ia.js', async (orig) => ({
  ...(await orig()),
  porEvaluar: (...a) => porEvaluar(...a),
  guardarEvaluaciones: (...a) => guardarEvaluaciones(...a),
}));
const { HERRAMIENTAS_IA } = await import('../src/modules/mcp/mcp.seguimiento.js');
const { construirAmbito } = await import('../src/modules/mcp/mcp.acceso.js');

const [leer, guardar] = HERRAMIENTAS_IA;
const campus = (id, sociedad_id) => ({ id, nombre: `Campus ${id}`, sociedad_id });
const ambito = (...proyectos) => construirAmbito({ id: 1, nombre: 'IA', role: 'admin' }, proyectos);
const intenta = (h, a, p = {}) => Promise.resolve().then(() => h.ejecutar(a, p));
const EV = { evaluaciones: [{ seguimiento_id: 1, punto: 'punto', mensaje: 'mensaje' }] };

beforeEach(() => vi.clearAllMocks());

describe('un Claude, una empresa', () => {
  it('con una sola empresa lee y guarda, solo en sus campus', async () => {
    const a = ambito(campus(1, 10), campus(2, 10));
    await intenta(leer, a);
    await intenta(guardar, a, EV);
    expect(porEvaluar.mock.calls[0][0].projectIds).toEqual([1, 2]);
    expect(guardarEvaluaciones.mock.calls[0][0].projectIds).toEqual([1, 2]);
  });
  it('si alcanza dos empresas no hace nada, aunque pida solo una', async () => {
    const a = ambito(campus(1, 10), campus(2, 20));
    for (const p of [{}, { sociedad_id: 10 }, { proyecto_id: 1 }]) {
      await expect(intenta(leer, a, p)).rejects.toMatchObject({ statusCode: 403, code: 'MCP_UNA_EMPRESA' });
    }
    await expect(intenta(guardar, a, EV)).rejects.toMatchObject({ code: 'MCP_UNA_EMPRESA' });
    expect(porEvaluar).not.toHaveBeenCalled();
    expect(guardarEvaluaciones).not.toHaveBeenCalled();
  });
  it('las prioridades de la Cola llevan el mismo candado', async () => {
    const dos = ambito(campus(1, 10), campus(2, 20));
    for (const n of ['cola_por_priorizar', 'guardar_prioridades']) {
      const h = HERRAMIENTAS_IA.find((x) => x.nombre === n);
      await expect(intenta(h, dos, { prioridades: [{ lead_id: 1, nivel: 'alta', puesto: 1, motivo: 'x' }] })).rejects.toMatchObject({ code: 'MCP_UNA_EMPRESA' });
    }
  });
  it('un campus sin empresa no se cuela', async () => {
    await expect(intenta(leer, ambito(campus(1, 10), campus(3, null)))).rejects.toMatchObject({ code: 'MCP_UNA_EMPRESA' });
  });
  it('pedir otra empresa desde la suya se rechaza', async () => {
    await expect(intenta(leer, ambito(campus(1, 10)), { sociedad_id: 20 })).rejects.toMatchObject({ code: 'MCP_FUERA_DE_AMBITO' });
  });
});
