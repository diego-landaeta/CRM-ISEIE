import { describe, it, expect, vi, beforeEach } from 'vitest';

/*
  Al crear un producto se guarda todo lo que se escribe en el formulario (#234).

  El alta solo aceptaba nombre, precio y poco más: las secciones (Presentación,
  Módulos, Profesorado…), las horas, la modalidad y la convocatoria se perdían
  sin decir nada, y había que volver a escribirlas editando.

  Sin base de datos: `query` es un doble que apunta lo que se le manda.
*/
vi.mock('../src/shared/config/db.js', () => ({ getClient: vi.fn(), query: vi.fn() }));

const { query } = await import('../src/shared/config/db.js');
const { createProductSchema, updateProductSchema } = await import('../src/modules/products/product.validation.js');
const { create } = await import('../src/modules/products/product.model.js');

const SECCIONES = ['presentacion_texto', 'objetivos_texto', 'beneficios_texto', 'dirigido_a_texto', 'para_que_te_prepara_texto',
  'por_que_estudiar_texto', 'modulos_texto', 'metodologia_texto', 'faqs_texto', 'profesores_texto'];

/** Lo que llega a cada columna en el INSERT. */
async function columnas(cuerpo) {
  await create(createProductSchema.parse({ projectId: 1, nombre: 'Curso de Ejemplo', ...cuerpo }));
  const [sql, valores] = query.mock.calls.at(-1);
  const nombres = sql.match(/INSERT INTO products \(([^)]+)\)/)[1].split(',').map((c) => c.trim());
  const huecos = [...sql.split('VALUES')[1].matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
  expect(huecos).toEqual(nombres.map((_, i) => i + 1));
  expect(valores).toHaveLength(nombres.length);
  return Object.fromEntries(nombres.map((c, i) => [c, valores[i]]));
}

beforeEach(() => { query.mockReset(); query.mockResolvedValue({ rows: [{ id: 1 }] }); });

describe('crear un producto', () => {
  it('guarda las diez secciones', async () => {
    const escrito = Object.fromEntries(SECCIONES.map((c) => [c, `Texto de ${c}`]));
    expect(await columnas(escrito)).toMatchObject(escrito);
  });

  it('y los datos del programa y la convocatoria', async () => {
    const escrito = { horas: '60 horas', num_modulos: 4, modalidad: 'Online', fecha_inicio_texto: '01-02-2027', plazas_totales: 20, plazas_ocupadas_previas: 3, fecha_cierre_convocatoria: '2027-01-15' };
    expect(await columnas(escrito)).toMatchObject(escrito);
  });

  it('lo que va en blanco queda sin dato, no en «0 plazas» ni «0 módulos»', async () => {
    const c = await columnas({ profesores_texto: '', horas: '', num_modulos: '', plazas_totales: '', plazas_ocupadas_previas: '', fecha_cierre_convocatoria: '' });
    expect(c).toMatchObject({ profesores_texto: null, horas: null, num_modulos: null, plazas_totales: null, plazas_ocupadas_previas: 0, fecha_cierre_convocatoria: null });
  });

  it('con solo el nombre sigue valiendo', async () => {
    expect(await columnas({})).toMatchObject({ nombre: 'Curso de Ejemplo', modulos_texto: null, plazas_totales: null, plazas_ocupadas_previas: 0, sin_desarrollar: false });
  });
});

describe('editar un producto', () => {
  it('admite la descripción entera de los que vienen de la web', () => {
    expect(updateProductSchema.safeParse({ descripcion: 'x'.repeat(9000) }).success).toBe(true);
  });

  it('un «Nº módulos» en blanco es sin dato, y lo que no se manda no se toca', () => {
    expect(updateProductSchema.parse({ num_modulos: '' })).toEqual({ num_modulos: null });
    expect(updateProductSchema.parse({ precio: 10 })).toEqual({ precio: 10 });
  });
});
