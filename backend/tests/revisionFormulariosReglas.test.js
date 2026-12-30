import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../src/modules/webhooks-salientes/webhooks-salientes.red.js', () => ({ comprobarDestino: vi.fn(async () => {}) }));
const R = await import('../src/modules/revision-formularios/revision-formularios.reglas.js');
const C = await import('../src/modules/revision-formularios/revision-formularios.cruce.js');
const { correoDeLaRevision, frase } = await import('../src/modules/revision-formularios/revision-formularios.correo.js');
const { cruceSchema, exclusionSchema } = await import('../src/modules/revision-formularios/revision-formularios.validation.js');

/** La revisión diaria de los formularios de las webs, sin base ni red. */
const CLAVE = 'k'.repeat(40);

describe('de qué envío se trata', () => {
  it('encuentra el correo por el mapeo, por el nombre del campo y en el formato de Elementor', () => {
    expect(R.correoDelEnvio({ campo_1: ' Ana@Cliente.test ' }, { email: 'campo_1' })).toBe('ana@cliente.test');
    expect(R.correoDelEnvio({ 'Correo electrónico': 'ana@cliente.test' })).toBe('ana@cliente.test');
    expect(R.correoDelEnvio({ fields: { email: { value: 'ana@cliente.test' } } })).toBe('ana@cliente.test');
    expect(R.correoDelEnvio(null)).toBe('');
  });

  it('excluye por página y por formulario de la web, sin llevarse otros', () => {
    const pagina = [{ tipo: 'pagina', valor: '/profesores' }];
    expect(R.envioExcluido({ page_url: 'https://web.test/Profesores/?a=1' }, pagina)).toBe(true);
    expect(R.envioExcluido({ page_url: 'https://web.test/profesores-de-yoga' }, pagina)).toBe(false);
    // El alumno que venía de la página de profesores sí cuenta.
    expect(R.envioExcluido({ page_url: 'https://web.test/curso', referrer: 'https://web.test/profesores' }, pagina)).toBe(false);
    expect(R.envioExcluido({ _form_name: 'Profesores' }, [{ tipo: 'formulario_web', valor: 'profesores' }])).toBe(true);
    expect(R.envioExcluido({ email: 'a@b.test' }, pagina)).toBe(false);
  });

  it('un error con un envío bueno después está resuelto; antes, no', () => {
    const error = { id: 1, correo: 'a@b.test', created_at: '2026-12-29T10:00:00Z' };
    const a = (iso) => new Map([['a@b.test', Date.parse(iso)]]);
    expect(R.sinResolver([error], a('2026-12-29T10:05:00Z'))).toEqual([]);
    expect(R.sinResolver([error], a('2026-12-29T09:00:00Z'))).toHaveLength(1);
    expect(R.sinResolver([{ ...error, correo: '' }], a('2026-12-29T10:05:00Z'))).toHaveLength(1);
  });

  it('cuenta aparte lo nuevo desde el último aviso', () => {
    const items = [{ id: '4', created_at: '2026-12-28T10:00:00Z' }, { id: '9', created_at: '2026-12-29T10:00:00Z' }];
    expect(R.resumir(items, { id: 4 })).toMatchObject({ cuantas: 2, nuevas: 1, desde_nuevas: '2026-12-29T10:00:00.000Z', marca: { id: 9 } });
    expect(R.resumir(items, { id: 9 }).nuevas).toBe(0);
  });
});

describe('el cruce con la web', () => {
  afterEach(() => vi.unstubAllGlobals());
  const web = (cambios = {}, { status = 200, clave = CLAVE } = {}) => {
    const f = vi.fn(async (_url, o) => {
      const d = { version: 1, recuento: 1, sin_correo: 0, huellas: [C.huellaDe(clave, 'ana@cliente.test')] };
      const firma = C.firmarRespuesta(clave, { ...d, nonce: o.headers['X-Crm-Nonce'] });
      return new Response(JSON.stringify({ ...d, firma, ...cambios }), { status });
    });
    vi.stubGlobal('fetch', f);
    return f;
  };
  const preguntar = () => C.preguntarALaWeb({ url: 'https://web.test/x', clave: CLAVE, desde: 1_000_000, hasta: 2_000_000 });

  it('va firmado, sin la clave y sin datos, y acepta la respuesta buena', async () => {
    const f = web();
    expect(await preguntar()).toEqual({ recuento: 1, huellas: [C.huellaDe(CLAVE, ' ANA@cliente.test')] });
    const { headers, body } = f.mock.calls[0][1];
    expect(headers['X-Crm-Firma']).toBe(C.firmarPeticion(CLAVE, { fecha: headers['X-Crm-Fecha'], nonce: headers['X-Crm-Nonce'], cuerpo: body }));
    expect(JSON.stringify({ headers, body })).not.toContain(CLAVE);
    expect(JSON.parse(body)).toEqual({ version: 1, desde: 1000, hasta: 2000, formularios: [] });
  });

  it('una respuesta cambiada, de otra clave, rara o con error es un fallo que se dice', async () => {
    web({ recuento: 0 }); await expect(preguntar()).rejects.toThrow(/bien firmada/);
    web({}, { clave: 'z'.repeat(40) }); await expect(preguntar()).rejects.toThrow(/bien firmada/);
    web({ huellas: ['ana@cliente.test'] }); await expect(preguntar()).rejects.toThrow(/no se entiende/);
    web({}, { status: 404 }); await expect(preguntar()).rejects.toThrow(/complemento/);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('red'); }));
    await expect(preguntar()).rejects.toThrow(C.ErrorDeCruce);
  });
});

describe('el correo y lo que se guarda', () => {
  const h = { tipo: 'errores', clave: 'errores:1', campus: 'Campus <b>', formulario: 'Web', cuantas: 3, nuevas: 2, desde: '2026-12-28T10:00:00Z', desde_nuevas: '2026-12-29T09:15:00Z' };
  it('dice campus, cuántas nuevas y desde cuándo, en hora de Madrid y escapado', () => {
    const c = correoDeLaRevision([h]);
    expect(c.asunto).toBe('Formularios de las webs · 1 aviso');
    expect(c.htmlContent).toContain('Campus &lt;b&gt;');
    expect(frase(h)).toBe('«Web»: 2 envíos han dado error y no han creado prospecto, desde el 29/12 a las 10:15.');
  });
  it('valida exclusiones y cruce', () => {
    expect(exclusionSchema.parse({ tipo: 'pagina', valor: 'https://web.test/Profesores/' }).valor).toBe('/profesores');
    expect(exclusionSchema.safeParse({ tipo: 'pagina', valor: 'https://web.test/' }).success).toBe(false);
    const cruce = { form_template_id: 1, url: 'https://web.test/x', activo: true, clave: CLAVE };
    expect(cruceSchema.safeParse(cruce).success).toBe(true);
    expect(cruceSchema.safeParse({ ...cruce, url: 'http://web.test/x' }).success).toBe(false);
    expect(cruceSchema.safeParse({ ...cruce, clave: 'corta' }).success).toBe(false);
  });
});
