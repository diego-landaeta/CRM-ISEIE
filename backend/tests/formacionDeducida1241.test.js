import { describe, it, expect } from 'vitest';
import {
  nombreComparable, quitarPais, tramoDeLaDireccion, direccionesDelTexto, nombresDelTexto,
  prepararCatalogo, elegirFormacion, formacionDeLosTextos, deducirDeLosDatos, deducirFormacion,
  colaDelTelefono, notaDeLaFormacion,
} from '../src/modules/leads/formacion-deducida.js';

/**
 * #1241 (gemela de CRM#1625): prospectos que entran sin formación. Se deduce, sin pisar
 * nunca la que venga, del anuncio de Meta (asociación y nombre del conjunto), de
 * la ficha de la web y del primer WhatsApp. Sin base: el catálogo es de mentira,
 * con nombres como los de producción.
 */
const CATALOGO = prepararCatalogo([
  { id: 1, nombre: 'Máster en Biotecnología Molecular', url_info: 'https://iseie.com/masters/biotecnologia-molecular/' },
  { id: 2, nombre: 'Máster en Tratamiento del Acné', url_info: 'https://iseie.com/masters/master-en-tratamiento-del-acne/' },
  { id: 3, nombre: 'Curso en Climaterio y Menopausia', url_info: 'https://iseie.com/cursos/curso-en-climaterio-y-menopausia/' },
  { id: 4, nombre: 'Diplomado Climaterio y Menopausia', url_info: 'https://iseie.com/diplomados/diplomado-climaterio-y-menopausia/' },
  { id: 5, nombre: 'Máster en Climaterio y Menopausia', url_info: 'https://iseie.com/masters/master-en-climaterio-y-menopausia/' },
  { id: 6, nombre: 'Máster en Avances en Reproducción Asistida', url_info: 'https://iseie.com/masters/avances-en-reproduccion-asistida/' },
  { id: 7, nombre: 'Máster en Reproducción Asistida Avanzada', url_info: 'https://iseie.com/masters/master-en-reproduccion-asistida-avanzada/' },
  { id: 8, nombre: 'Máster en Glaucoma y Neurooftalmología', url_info: 'https://iseie.com/masters/master-en-glaucoma-y-neurooftalmologia/' },
  { id: 9, nombre: 'Máster en Glaucoma y Neurooftalmología (IE)', url_info: 'https://ie.iseie.com/medicine/master-en-glaucoma-y-neurooftalmologia/', pais_catalogo: 'IE' },
  { id: 10, nombre: 'Curso de Farmacia Hospitalaria', url_info: 'https://iseie.com/cursos/curso-de-farmacia-hospitalaria/' },
  { id: 11, nombre: 'Diplomado en Fonoaudiología y Neurorehabilitación en Personas Mayores', url_info: null },
  { id: 12, nombre: 'Máster en Psicología Clínica', url_info: null },
  { id: 13, nombre: 'Curso de Estética', url_info: 'https://iseie.com/cursos/curso-de-estetica/' },
]);

describe('el nombre, comparable', () => {
  it('sin tildes, mayúsculas ni palabras vacías, y con el tipo a su forma única', () => {
    expect(nombreComparable('Máster en Biotecnología Molecular')).toEqual({ tipo: 'master', resto: 'biotecnologia molecular' });
    expect(nombreComparable('Maestría en biotecnologia MOLECULAR')).toEqual({ tipo: 'master', resto: 'biotecnologia molecular' });
    expect(nombreComparable('Mestrado em Biotecnologia Molecular')).toEqual({ tipo: 'master', resto: 'biotecnologia molecular' });
    expect(nombreComparable('Diplomado Medicina Hiperbárica')).toEqual({ tipo: 'diplomado', resto: 'medicina hiperbarica' });
  });

  it('«cursos de…» es una categoría, no un curso', () => {
    expect(nombreComparable('cursos de farmacia')).toEqual({ tipo: null, resto: 'cursos farmacia' });
  });
});

describe('el país del nombre del conjunto', () => {
  it.each([
    ['EC - Maestría tratamiento del acné', 'Maestría tratamiento del acné'],
    ['CO- Maestría tratamiento del ácne', 'Maestría tratamiento del ácne'],
    ['Máster en Biotecnología Molecular - MX', 'Máster en Biotecnología Molecular'],
    ['Diplomado en Terapia Manual y Ejercicio para el Dolor Crónico- PA', 'Diplomado en Terapia Manual y Ejercicio para el Dolor Crónico'],
    ['Diplomado en Medicina Estética - ESP', 'Diplomado en Medicina Estética'],
    ['Curso Podología - México', 'Curso Podología'],
    ['ES -Diplomado en Implantes Cocleares', 'Diplomado en Implantes Cocleares'],
    ['Máster en Glaucoma (IE)', 'Máster en Glaucoma'],
  ])('%s → %s', (entrada, salida) => {
    expect(quitarPais(entrada)).toBe(salida);
  });

  it('lo que no es un país se queda', () => {
    expect(quitarPais('ES - Diplomado en Mecánico Naval: Motores Náuticos y Componentes'))
      .toBe('Diplomado en Mecánico Naval: Motores Náuticos y Componentes');
    expect(quitarPais('Retargeting - Máster en Coaching')).toBe('Retargeting - Máster en Coaching');
  });
});

describe('elegir la formación: clara y única', () => {
  it('por el nombre del conjunto', () => {
    expect(elegirFormacion(quitarPais('EC - Maestría tratamiento del acné'), CATALOGO)).toBe(2);
    expect(elegirFormacion(quitarPais('Máster en Biotecnología Molecular - MX'), CATALOGO)).toBe(1);
  });

  it('el tipo tiene que cuadrar: con tipo, la de ese tipo; sin tipo y con varias, ninguna', () => {
    expect(elegirFormacion('Curso en Climaterio y Menopausia', CATALOGO)).toBe(3);
    expect(elegirFormacion('Diplomado en Climaterio y Menopausia', CATALOGO)).toBe(4);
    expect(elegirFormacion('Climaterio y Menopausia', CATALOGO)).toBeNull();
  });

  it('dos formaciones posibles, ninguna', () => {
    // «Reproducción Asistida» a secas no es ni la «de Avances» ni la «Avanzada».
    expect(elegirFormacion('Maestria en Reproducción Asistida', CATALOGO)).toBeNull();
  });

  it('entre el catálogo general y el de una web por país, manda el general', () => {
    expect(elegirFormacion('Máster en Glaucoma y Neurooftalmología', CATALOGO)).toBe(8);
  });

  it('una sola palabra sin tipo es una categoría: nada', () => {
    expect(elegirFormacion('farmacia', CATALOGO)).toBeNull();
    expect(elegirFormacion('Curso de Estética', CATALOGO)).toBe(13);
  });

  it('por la dirección de la ficha: el último tramo, también en las webs por país', () => {
    expect(tramoDeLaDireccion('https://ec.iseie.com/medicina/maestrias-medicina/maestria-en-climaterio-y-menopausia/?x=1'))
      .toBe('maestria en climaterio y menopausia');
    const r = (url) => deducirDeLosDatos({ landingUrl: url }, CATALOGO);
    expect(r('https://ec.iseie.com/medicina/maestrias-medicina/maestria-en-climaterio-y-menopausia/')).toEqual({ productId: 5, regla: 'pagina' });
    expect(r('https://cr.iseie.com/medicina/maestrias-medicina/maestria-en-avances-en-reproduccion-asistida/')).toEqual({ productId: 6, regla: 'pagina' });
    expect(r('https://mxn.iseie.com/medicina/maestrias-medicina/maestria-en-biotecnologia-molecular/')).toEqual({ productId: 1, regla: 'pagina' });
    // Portadas, categorías y la página de gracias no son una ficha.
    expect(r('https://iseie.com/')).toBeNull();
    expect(r('https://pa.iseie.com/farmacia/')).toBeNull();
    expect(r('https://iseie.com/cursos/cursos-de-farmacia/')).toBeNull();
    expect(r('https://iseie.com/gracias/')).toBeNull();
  });
});

describe('el primer WhatsApp y las notas', () => {
  it('el enlace a la ficha que trae el mensaje', () => {
    const msg = 'Hola. Quiero información sobre: https://iseie.com/masters/biotecnologia-molecular/?utm_medium=paid.';
    expect(direccionesDelTexto(msg)).toEqual(['https://iseie.com/masters/biotecnologia-molecular/?utm_medium=paid']);
    expect(formacionDeLosTextos([msg], CATALOGO)).toBe(1);
  });

  it('el nombre escrito: se corta antes de lo que sigue, no a mitad del nombre', () => {
    const msg = 'Quisiera consultar si el Diplomado en Fonoaudiología y Neurorehabilitación en Personas Mayores mantiene su fecha';
    expect(nombresDelTexto(msg)).toContain('Diplomado en Fonoaudiología y Neurorehabilitación en Personas Mayores');
    expect(formacionDeLosTextos([msg], CATALOGO)).toBe(11);
    // «…Clínica Infantil» no es «Máster en Psicología Clínica».
    expect(formacionDeLosTextos(['Me interesa el Máster en Psicología Clínica Infantil'], CATALOGO)).toBeNull();
  });

  it('dos enlaces a fichas distintas: ninguna', () => {
    expect(formacionDeLosTextos([
      'https://iseie.com/masters/biotecnologia-molecular/',
      'https://iseie.com/cursos/curso-de-estetica/',
    ], CATALOGO)).toBeNull();
  });

  it('sin nada que lo diga, sigue sin indicar', () => {
    expect(deducirDeLosDatos({ textos: ['Hola, me interesa la maestría'] }, CATALOGO)).toBeNull();
  });
});

describe('el orden de las reglas', () => {
  it('el conjunto va antes que la ficha, y la ficha antes que el WhatsApp', () => {
    const datos = {
      conjunto: 'MX - Curso de Estética',
      landingUrl: 'https://iseie.com/masters/biotecnologia-molecular/',
      textos: ['https://iseie.com/cursos/curso-de-farmacia-hospitalaria/'],
    };
    expect(deducirDeLosDatos(datos, CATALOGO)).toEqual({ productId: 13, regla: 'conjunto' });
    expect(deducirDeLosDatos({ ...datos, conjunto: 'Retargeting' }, CATALOGO)).toEqual({ productId: 1, regla: 'pagina' });
    expect(deducirDeLosDatos({ textos: datos.textos }, CATALOGO)).toEqual({ productId: 10, regla: 'whatsapp' });
  });
});

/**
 * `deducirFormacion` con una base de mentira: cada consulta se reconoce por su
 * tabla. Así se prueba el orden entero, empezando por la asociación.
 */
function baseFalsa({ asociadas = [], conjunto = null, mensajes = [], productos = [] } = {}) {
  const vistas = [];
  const q = async (sql, params) => {
    vistas.push(sql);
    if (/FROM meta_ads\b/.test(sql) && /ad_id = ANY/.test(sql)) return { rows: [] };
    if (/FROM meta_adsets WHERE project_id = \$1 AND adset_id = ANY/.test(sql)) {
      return { rows: params[1].includes('555000111') ? [{ adset_id: '555000111', campaign_id: '555000999' }] : [] };
    }
    if (/FROM meta_campaigns WHERE project_id = \$1 AND campaign_id = ANY/.test(sql)) return { rows: [] };
    if (/meta_adset_products/.test(sql)) return { rows: asociadas.map((id) => ({ product_id: id })) };
    if (/meta_campaign_products/.test(sql)) return { rows: [] };
    if (/AS conjunto/.test(sql)) return { rows: [{ conjunto, campana: 'Ventas' }] };
    if (/FROM products p/.test(sql)) return { rows: productos };
    if (/wa_conversaciones/.test(sql)) return { rows: mensajes.map((texto) => ({ texto })) };
    throw new Error(`consulta inesperada: ${sql.slice(0, 60)}`);
  };
  return { q, vistas };
}
const PRODUCTOS = [
  { id: 21, nombre: 'Máster en Tratamiento del Acné', url_info: 'https://iseie.com/masters/master-en-tratamiento-del-acne/' },
  { id: 22, nombre: 'Curso de Estética', url_info: 'https://iseie.com/cursos/curso-de-estetica/' },
];

describe('deducirFormacion, con la base', () => {
  it('1) la asociación del conjunto manda sobre su nombre', async () => {
    const { q } = baseFalsa({ asociadas: [22], conjunto: 'EC - Maestría tratamiento del acné', productos: PRODUCTOS });
    const r = await deducirFormacion(7, { customFields: { adset_id: '555000111' } }, { q });
    expect(r).toEqual({ productId: 22, regla: 'asociacion' });
  });

  it('2) sin asociación, el nombre del conjunto', async () => {
    const { q } = baseFalsa({ conjunto: 'EC - Maestría tratamiento del acné', productos: PRODUCTOS });
    const r = await deducirFormacion(7, { customFields: { adset_id: '555000111' } }, { q });
    expect(r).toEqual({ productId: 21, regla: 'conjunto' });
  });

  it('3) sin Meta, la ficha; y el WhatsApp solo se mira si hace falta', async () => {
    const { q, vistas } = baseFalsa({ productos: PRODUCTOS, mensajes: ['https://iseie.com/masters/master-en-tratamiento-del-acne/'] });
    const r = await deducirFormacion(7, { landingUrl: 'https://cr.iseie.com/medicina/cursos-medicina/curso-de-estetica/', telefono: '+34 600 123 456' }, { q });
    expect(r).toEqual({ productId: 22, regla: 'pagina' });
    expect(vistas.some((s) => /wa_conversaciones/.test(s))).toBe(false);
  });

  it('4) el primer WhatsApp, buscado por su teléfono', async () => {
    const { q } = baseFalsa({ productos: PRODUCTOS, mensajes: ['Hola. Quiero información sobre: https://iseie.com/masters/master-en-tratamiento-del-acne/?utm_source=ig'] });
    const r = await deducirFormacion(7, { telefono: '+34 600 123 456' }, { q });
    expect(r).toEqual({ productId: 21, regla: 'whatsapp' });
  });

  it('sin nada, null; y sin campus, ni mira', async () => {
    const { q } = baseFalsa({ productos: PRODUCTOS });
    expect(await deducirFormacion(7, { telefono: '123' }, { q })).toBeNull();
    expect(await deducirFormacion(null, {}, { q })).toBeNull();
  });
});

describe('lo pequeño', () => {
  it('el teléfono por sus nueve últimas cifras', () => {
    expect(colaDelTelefono('+34 600 123 456')).toBe('600123456');
    expect(colaDelTelefono('12345')).toBeNull();
  });
  it('la nota del historial dice de dónde salió', () => {
    expect(notaDeLaFormacion('conjunto', 21)).toBe('🎓 Formación deducida: #21, por el nombre de su conjunto de anuncios de Meta.');
    expect(notaDeLaFormacion('pagina', 3, { relleno: true })).toMatch(/^🎓 Formación deducida \(relleno\): #3,/);
  });
});
