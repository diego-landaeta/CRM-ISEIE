import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * CRM-ISEIE#894 · Revelar el valor de una clave, y que cada operación quede
 * anotada en el Registro (sin el valor), con el permiso correcto.
 *
 * Modelo y base simulados: aquí se prueba el controller (quién puede, qué
 * pasa en cada camino, qué llega al Registro), no el SQL.
 *
 *   npx vitest run tests/credencialesRevelarRegistro894.test.js
 */

const anotadas = [];

vi.mock('../src/shared/config/db.js', () => ({ query: vi.fn(async () => ({ rows: [] })) }));
vi.mock('../src/shared/utils/crypto.js', () => ({
  decrypt: vi.fn((v) => `descifrada:${v}`),
  encrypt: vi.fn(),
  maskSecret: vi.fn((v) => `••••${String(v).slice(-4)}`),
}));
vi.mock('../src/modules/credentials/credentials.model.js', () => ({
  list: vi.fn(async () => []),
  paridad: vi.fn(async () => []),
  upsert: vi.fn(async (d) => ({
    id: 1, project_id: d.project_id ?? null, service: d.service,
    entorno: d.entorno || 'produccion', metadata: null, active: true,
    created_at: new Date(), updated_at: new Date(), creado: true,
  })),
  remove: vi.fn(async () => ({ id: 1, project_id: null, service: 'brevo', entorno: 'produccion' })),
  recordTestResult: vi.fn(async () => {}),
}));
vi.mock('../src/modules/credentials/credentials.registro.js', () => ({
  ACCIONES: { VER: 'credencial.ver', CREAR: 'credencial.crear', CAMBIAR: 'credencial.cambiar', BORRAR: 'credencial.borrar', PROBAR: 'credencial.probar' },
  anotar: vi.fn(async (req, accion, datos) => { anotadas.push({ accion, datos }); }),
  historial: vi.fn(async () => []),
}));
vi.mock('../src/shared/utils/ambito.js', () => ({
  veTodoElCrm: () => true,
  campusDeLaPersona: vi.fn(async () => []),
}));

const ctrl = await import('../src/modules/credentials/credentials.controller.js');
const db = await import('../src/shared/config/db.js');

beforeEach(() => { anotadas.length = 0; vi.clearAllMocks(); });

async function llamar(fn, req) {
  let cuerpo = null; let error = null;
  const res = { json: (b) => { cuerpo = b; }, status: () => res };
  await fn(req, res, (e) => { error = e; });
  if (error) throw error;
  return cuerpo;
}

describe('revelar: quién puede y qué queda anotado', () => {
  it('una credencial normal: descifra, contesta el valor, y queda anotado antes de responder', async () => {
    db.query.mockResolvedValueOnce({
      rows: [{ id: 5, project_id: 7, service: 'brevo', entorno: 'produccion', encrypted_value: 'e', iv: 'i', auth_tag: 't' }],
    });
    const resultado = await llamar(ctrl.revelar, { params: { id: '5' }, user: { userId: 1 } });
    expect(resultado.data.value).toBe('descifrada:e');
    expect(resultado.data.service).toBe('brevo');
    expect(anotadas).toHaveLength(1);
    expect(anotadas[0]).toEqual({ accion: 'credencial.ver', datos: { servicio: 'brevo', projectId: 7, entorno: 'produccion', id: 5 } });
  });

  it('google_ads nunca se revela: 403, y no se anota (nunca llega a descifrar)', async () => {
    db.query.mockResolvedValueOnce({
      rows: [{ id: 6, project_id: null, service: 'google_ads', entorno: 'produccion', encrypted_value: 'e', iv: 'i', auth_tag: 't' }],
    });
    await expect(llamar(ctrl.revelar, { params: { id: '6' }, user: { userId: 1 } }))
      .rejects.toMatchObject({ statusCode: 403, code: 'NO_SE_REVELA' });
    expect(anotadas).toHaveLength(0);
  });

  it('credencial que no existe: 404', async () => {
    db.query.mockResolvedValueOnce({ rows: [] });
    await expect(llamar(ctrl.revelar, { params: { id: '999' }, user: { userId: 1 } }))
      .rejects.toMatchObject({ statusCode: 404 });
  });

  it('el catálogo: revelar es de soporte, y exige antes poder ver', async () => {
    const { SECCIONES } = await import('../src/modules/permissions/catalogo.js');
    const recurso = SECCIONES.flatMap((s) => s.recursos).find((r) => r.clave === 'credentials');
    const revelar = recurso.acciones.find((x) => x.accion === 'revelar');
    expect(revelar.roles).toEqual(['soporte']);
    expect(revelar.requiere).toEqual(['credentials.view']);
  });
});

describe('el Registro: cada operación queda anotada, nunca el valor', () => {
  it('guardar una credencial nueva anota credencial.crear, sin el valor', async () => {
    await llamar(ctrl.upsert, { body: { service: 'brevo', value: 'xkey-nueva-de-verdad' }, user: { userId: 1 } });
    expect(anotadas).toHaveLength(1);
    expect(anotadas[0].accion).toBe('credencial.crear');
    expect(JSON.stringify(anotadas[0])).not.toMatch(/xkey-nueva/);
  });

  it('borrar una credencial anota credencial.borrar con lo que había, no con el valor', async () => {
    await llamar(ctrl.remove, { params: { id: '1' }, user: { userId: 1 } });
    expect(anotadas).toHaveLength(1);
    expect(anotadas[0]).toEqual({ accion: 'credencial.borrar', datos: { servicio: 'brevo', projectId: null, entorno: 'produccion', id: 1 } });
  });

  it('probar una credencial (stub) anota credencial.probar', async () => {
    db.query.mockResolvedValueOnce({
      rows: [{ service: 'brevo', project_id: null, entorno: 'produccion', encrypted_value: 'e', iv: 'i', auth_tag: 't', gsc_property: null }],
    });
    await llamar(ctrl.test, { params: { id: '2' }, user: { userId: 1 } });
    expect(anotadas.some((a) => a.accion === 'credencial.probar')).toBe(true);
  });
});