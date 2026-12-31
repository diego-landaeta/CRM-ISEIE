import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * CRM-ISEIE#894 · El modelo: entorno (producción/pruebas), paridad y
 * revelar. Base simulada (sin Postgres real): lo que importa es el SQL que
 * se manda y cómo se interpreta lo que vuelve.
 *
 *   npx vitest run tests/credencialesEntornoModelo894.test.js
 */

vi.mock('../src/shared/config/db.js', () => ({ query: vi.fn(async () => ({ rows: [] })) }));
vi.mock('../src/shared/utils/crypto.js', () => ({
  encrypt: vi.fn(() => ({ encrypted: 'e', iv: 'i', authTag: 't' })),
  decrypt: vi.fn((v) => `descifrada:${v}`),
  maskSecret: vi.fn((v) => `••••${String(v).slice(-4)}`),
}));

const model = await import('../src/modules/credentials/credentials.model.js');
const db = await import('../src/shared/config/db.js');

beforeEach(() => { vi.clearAllMocks(); });

describe('el modelo: entorno, paridad y revelar', () => {
  it('upsert: sin entorno, guarda produccion por defecto, y pide el truco de «creado»', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ id: 9, project_id: null, service: 'brevo', entorno: 'produccion', metadata: null, active: true, created_at: new Date(), updated_at: new Date(), creado: true }] });
    const r = await model.upsert({ project_id: null, service: 'brevo', value: 'xkey-abc123' });
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toMatch(/ON CONFLICT \(COALESCE\(project_id, -1\), service, entorno\)/);
    expect(sql).toMatch(/\(xmax = 0\) AS creado/);
    expect(params[0]).toBeNull();
    expect(params[1]).toBe('brevo');
    expect(params[2]).toBe('produccion');
    expect(r.creado).toBe(true);
  });

  it('upsert: con entorno «pruebas», lo manda tal cual', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ id: 10, project_id: 3, service: 'stripe', entorno: 'pruebas', metadata: null, active: true, created_at: new Date(), updated_at: new Date(), creado: false }] });
    await model.upsert({ project_id: 3, service: 'stripe', entorno: 'pruebas', value: 'sk_test_abc' });
    const [, params] = db.query.mock.calls[0];
    expect(params[2]).toBe('pruebas');
  });

  it('upsert: con updatedBy, lo mete en metadata.updated_by sin perder lo que ya hubiera', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ id: 9, project_id: null, service: 'brevo', entorno: 'produccion', metadata: null, active: true, created_at: new Date(), updated_at: new Date(), creado: true }] });
    await model.upsert({ project_id: null, service: 'brevo', value: 'xkey-abc123', updatedBy: 7 });
    const [, params] = db.query.mock.calls[0];
    expect(JSON.parse(params[6])).toEqual({ updated_by: 7 });
  });

  it('upsert: el merge de metadata es con || (no pisa lo que ya había), no con COALESCE a secas', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ id: 9, project_id: null, service: 'brevo', entorno: 'produccion', metadata: null, active: true, created_at: new Date(), updated_at: new Date(), creado: true }] });
    await model.upsert({ project_id: null, service: 'brevo', value: 'xkey-abc123', updatedBy: 7 });
    const [sql] = db.query.mock.calls[0];
    expect(sql).toMatch(/metadata = COALESCE\(api_credentials\.metadata, '\{\}'::jsonb\) \|\| COALESCE\(EXCLUDED\.metadata, '\{\}'::jsonb\)/);
  });

  it('getDecryptedValue: soloProduccion filtra produccion de verdad', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ encrypted_value: 'e', iv: 'i', auth_tag: 't' }] });
    await model.getDecryptedValue('claude', null, { soloProduccion: true });
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toMatch(/entorno = 'produccion'/);
    expect(params[2]).toBe(true);
  });

  it('getDecryptedValue: sin soloProduccion, no exige entorno (pasa false)', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ encrypted_value: 'e', iv: 'i', auth_tag: 't' }] });
    await model.getDecryptedValue('claude', null, {});
    const [, params] = db.query.mock.calls[0];
    expect(params[2]).toBe(false);
  });

  it('getDecryptedValue: en producción, exige produccion aunque no venga soloProduccion', async () => {
    const antes = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      db.query.mockResolvedValueOnce({ rows: [{ encrypted_value: 'e', iv: 'i', auth_tag: 't' }] });
      await model.getDecryptedValue('claude', null, {});
      const [, params] = db.query.mock.calls[0];
      expect(params[2]).toBe(true);
    } finally { process.env.NODE_ENV = antes; }
  });

  it('getDecryptedValue: en producción, exige produccion aunque llegue soloProduccion: false', async () => {
    const antes = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      db.query.mockResolvedValueOnce({ rows: [{ encrypted_value: 'e', iv: 'i', auth_tag: 't' }] });
      await model.getDecryptedValue('claude', null, { soloProduccion: false });
      const [, params] = db.query.mock.calls[0];
      expect(params[2]).toBe(true);
    } finally { process.env.NODE_ENV = antes; }
  });

  it('getDecryptedValue: en staging, SÍ cae a pruebas sin soloProduccion', async () => {
    const antes = process.env.NODE_ENV;
    process.env.NODE_ENV = 'staging';
    try {
      db.query.mockResolvedValueOnce({ rows: [{ encrypted_value: 'e', iv: 'i', auth_tag: 't' }] });
      await model.getDecryptedValue('claude', null, {});
      const [, params] = db.query.mock.calls[0];
      expect(params[2]).toBe(false);
    } finally { process.env.NODE_ENV = antes; }
  });

  it('list: trae quién lo puso (JOIN a users) y cuándo se usó por última vez (de metadata)', async () => {
    const cuando = new Date().toISOString();
    db.query.mockResolvedValueOnce({
      rows: [{
        id: 1, project_id: null, service: 'brevo', entorno: 'produccion',
        metadata: { updated_by: 7, last_used_at: cuando }, active: true,
        last_tested_at: null, last_test_result: null, created_at: new Date(), updated_at: new Date(),
        encrypted_value: 'e', iv: 'i', auth_tag: 't', project_nombre: null, puesta_por: 'Ana Soporte',
      }],
    });
    const [r] = await model.list({});
    const [sql] = db.query.mock.calls[0];
    expect(sql).toMatch(/LEFT JOIN users quien ON quien\.id = \(ac\.metadata->>'updated_by'\)::int/);
    expect(r.puesta_por).toBe('Ana Soporte');
    expect(r.last_used_at).toBe(cuando);
  });

  it('paridad: falta_en y esta_en según qué entorno tiene', async () => {
    db.query.mockResolvedValueOnce({
      rows: [
        { project_id: 1, project_nombre: 'Campus A', service: 'brevo', tiene_produccion: true, tiene_pruebas: false },
        { project_id: null, project_nombre: null, service: 'stripe', tiene_produccion: false, tiene_pruebas: true },
      ],
    });
    const huecos = await model.paridad();
    expect(huecos[0]).toMatchObject({ service: 'brevo', falta_en: 'pruebas', esta_en: 'produccion' });
    expect(huecos[1]).toMatchObject({ service: 'stripe', falta_en: 'produccion', esta_en: 'pruebas' });
  });

  it('revelar: descifra y devuelve el valor entero; sin fila, null', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ id: 5, project_id: 7, service: 'brevo', entorno: 'produccion', encrypted_value: 'e', iv: 'i', auth_tag: 't' }] });
    const r = await model.revelar(5);
    expect(r).toEqual({ id: 5, project_id: 7, service: 'brevo', entorno: 'produccion', value: 'descifrada:e' });

    db.query.mockResolvedValueOnce({ rows: [] });
    expect(await model.revelar(999)).toBeNull();
  });

  it('remove: devuelve qué se borró (servicio, proyecto, entorno), para anotarlo sin segunda consulta', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ id: 1, project_id: null, service: 'brevo', entorno: 'produccion' }] });
    const r = await model.remove(1);
    expect(r).toEqual({ id: 1, project_id: null, service: 'brevo', entorno: 'produccion' });
    const [sql] = db.query.mock.calls[0];
    expect(sql).toMatch(/RETURNING id, project_id, service, entorno/);
  });
});