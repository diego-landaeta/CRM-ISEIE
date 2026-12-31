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
  // CRM-ISEIE#894 (Diego, revisión del 16/12): el controller ya no descifra por su
  // cuenta — llama a esto, como pasaba con `model.revelar` desde el principio y nadie usaba.
  revelar: vi.fn(async () => null),
  recordTestResult: vi.fn(async () => {}),
}));
vi.mock('../src/modules/credentials/credentials.registro.js', () => ({
  ACCIONES: { VER: 'credencial.ver', CREAR: 'credencial.crear', CAMBIAR: 'credencial.cambiar', BORRAR: 'credencial.borrar', PROBAR: 'credencial.probar' },
  anotar: vi.fn(async (req, accion, datos) => { anotadas.push({ accion, datos }); }),
  historial: vi.fn(async () => []),
}));
vi.mock('../src/shared/utils/ambito.js', () => ({
  // `vi.fn(...)` y no una función a secas: así las pruebas de registro pueden pisar
  // el valor con `mockReturnValueOnce(false)` para simular un admin de campus.
  // `vi.clearAllMocks()` del beforeEach no borra esta implementación por defecto.
  veTodoElCrm: vi.fn(() => true),
  campusDeLaPersona: vi.fn(async () => []),
}));

const ctrl = await import('../src/modules/credentials/credentials.controller.js');
const db = await import('../src/shared/config/db.js');
const model = await import('../src/modules/credentials/credentials.model.js');
const registroMod = await import('../src/modules/credentials/credentials.registro.js');
const ambito = await import('../src/shared/utils/ambito.js');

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
    model.revelar.mockResolvedValueOnce({ id: 5, project_id: 7, service: 'brevo', entorno: 'produccion', value: 'descifrada:e' });
    const resultado = await llamar(ctrl.revelar, { params: { id: '5' }, user: { userId: 1 } });
    expect(resultado.data.value).toBe('descifrada:e');
    expect(resultado.data.service).toBe('brevo');
    expect(anotadas).toHaveLength(1);
    expect(anotadas[0]).toEqual({ accion: 'credencial.ver', datos: { servicio: 'brevo', projectId: 7, entorno: 'produccion', id: 5 } });
  });

  it('google_ads nunca se revela: 403, y no se anota (nunca llega a descifrar)', async () => {
    model.revelar.mockResolvedValueOnce({ id: 6, project_id: null, service: 'google_ads', entorno: 'produccion', value: 'descifrada:e' });
    await expect(llamar(ctrl.revelar, { params: { id: '6' }, user: { userId: 1 } }))
      .rejects.toMatchObject({ statusCode: 403, code: 'NO_SE_REVELA' });
    expect(anotadas).toHaveLength(0);
  });

  it('credencial que no existe: 404', async () => {
    model.revelar.mockResolvedValueOnce(null);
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

describe('registro: recortado por campus, como la lista', () => {
  // molinangel, revisión del 30/12: el recorte por campus se movió dentro de
  // `historial()` (SQL, antes del LIMIT) — antes se post-filtraba aquí, en JS,
  // después de que la base ya hubiera aplicado el LIMIT, y eso podía dejar el
  // registro vacío aunque hubiera apuntes reales más allá del recorte. Ahora
  // el controller no filtra nada: solo le pasa a `historial()` los campus
  // correctos y confía en que la consulta ya viene recortada.
  it('un admin de un campus solo pide sus propios campus a `historial`', async () => {
    ambito.veTodoElCrm.mockReturnValueOnce(false);
    ambito.campusDeLaPersona.mockResolvedValueOnce([1]);
    registroMod.historial.mockResolvedValueOnce([
      { id: 1, action: 'credencial.ver', usuario: 'Ana', created_at: new Date(), details: { servicio: 'brevo', project_id: 1 } },
    ]);
    const resultado = await llamar(ctrl.registro, { query: {}, user: { userId: 1 } });
    expect(registroMod.historial).toHaveBeenCalledWith(expect.objectContaining({ soloProyectos: [1] }));
    expect(resultado.data.map((f) => f.id)).toEqual([1]);
    expect(resultado.data[0]).not.toHaveProperty('project_id');
  });

  it('quien ve todo el CRM pide sin restricción (soloProyectos: null)', async () => {
    registroMod.historial.mockResolvedValueOnce([
      { id: 1, action: 'credencial.ver', usuario: 'Ana', created_at: new Date(), details: { servicio: 'brevo', project_id: 1 } },
      { id: 3, action: 'credencial.ver', usuario: 'Ana', created_at: new Date(), details: { servicio: 'claude', project_id: null } },
    ]);
    const resultado = await llamar(ctrl.registro, { query: {}, user: { userId: 1 } });
    expect(registroMod.historial).toHaveBeenCalledWith(expect.objectContaining({ soloProyectos: null }));
    expect(resultado.data.map((f) => f.id)).toEqual([1, 3]);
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