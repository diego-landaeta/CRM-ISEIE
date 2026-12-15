import { describe, it, expect, vi, beforeEach } from 'vitest';

// Gemela de CRM#1211 / #843 — Ajustes de la IA desde la pantalla: tope,
// preguntas por minuto, análisis semanal, modelo y tope del chat. Antes solo
// en el .env; ahora la pantalla manda si hay algo guardado en
// `metadata.ajustes` de la clave global de Claude, y si no, el .env de siempre.

const filas = [];
vi.mock('../src/shared/config/db.js', () => ({
  query: vi.fn(async (sql, params) => {
    filas.push({ sql, params });
    return { rows: [] };
  }),
}));

const { ajustesDeIAConDb } = await import('../src/modules/credentials/clave-ia.js');
const modelo = await import('../src/modules/credentials/credentials.model.js');
const { ajustarIaSchema } = await import('../src/modules/credentials/credentials.validation.js');

beforeEach(() => { filas.length = 0; });

describe('ajustesDeIAConDb · DB manda, el .env es la reserva', () => {
  it('sin fila guardada, usa el .env (o el valor de serie si falta)', async () => {
    const r = await ajustesDeIAConDb({
      listar: async () => [],
      env: { IA_TOPE_MENSUAL_USD: '50', IA_PREGUNTAS_POR_MINUTO: '5', CLAUDE_MODEL: 'claude-opus-5' },
    });
    expect(r).toEqual({
      tope_mensual_usd: 50,
      preguntas_por_minuto: 5,
      analisis_semanal: false,
      modelo: 'claude-opus-5',
      chat_max_mensajes_hora: 20, // de serie: no vino en el .env de prueba
    });
  });

  it('con fila guardada, manda ella, campo por campo', async () => {
    const r = await ajustesDeIAConDb({
      listar: async () => [{ metadata: { ajustes: { tope_mensual_usd: 100, modelo: 'claude-haiku-4-5' } } }],
      env: { IA_TOPE_MENSUAL_USD: '20', CLAUDE_MODEL: 'claude-sonnet-4-5', IA_PREGUNTAS_POR_MINUTO: '8' },
    });
    expect(r.tope_mensual_usd).toBe(100);
    expect(r.modelo).toBe('claude-haiku-4-5');
    expect(r.preguntas_por_minuto).toBe(8);
  });

  it('si leer la fila falla, no lanza: usa el .env igual que si no hubiera nada', async () => {
    const r = await ajustesDeIAConDb({
      listar: async () => { throw new Error('base caída'); },
      env: {},
    });
    expect(r.tope_mensual_usd).toBe(20);
    expect(r.modelo).toBe('claude-sonnet-4-5');
  });
});

describe('ajustarMetadata · guarda solo los ajustes, nunca el secreto', () => {
  it('hace UPDATE de metadata.ajustes y no toca encrypted_value', async () => {
    const r = await modelo.ajustarMetadata({
      service: 'claude', ajustes: { tope_mensual_usd: 30 }, userId: 9,
    });
    const [{ sql, params }] = filas;
    expect(sql).toMatch(/UPDATE api_credentials/);
    expect(sql).not.toMatch(/encrypted_value/);
    expect(sql).toMatch(/jsonb_build_object\('ajustes'/);
    expect(params[0]).toBe('claude');
    expect(params[1]).toBeNull();
    expect(JSON.parse(params[2])).toEqual({ tope_mensual_usd: 30 });
    expect(params[3]).toBe(9);
    expect(r).toBeNull();
  });
});

describe('ajustarIaSchema · límites cerrados', () => {
  const base = {
    tope_mensual_usd: 20, preguntas_por_minuto: 8, analisis_semanal: false,
    modelo: 'claude-sonnet-4-5', chat_max_mensajes_hora: 20,
  };

  it('acepta unos ajustes válidos', () => {
    expect(ajustarIaSchema.safeParse(base).success).toBe(true);
  });

  it('rechaza un modelo que no está en la lista cerrada', () => {
    const r = ajustarIaSchema.safeParse({ ...base, modelo: 'gpt-4' });
    expect(r.success).toBe(false);
  });

  it('rechaza preguntas por minuto fuera de 1-60', () => {
    expect(ajustarIaSchema.safeParse({ ...base, preguntas_por_minuto: 0 }).success).toBe(false);
    expect(ajustarIaSchema.safeParse({ ...base, preguntas_por_minuto: 61 }).success).toBe(false);
  });
});