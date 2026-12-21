/**
 * LA FORMACIÓN DE UN PROSPECTO QUE ENTRA SIN ELLA (#1241, gemela de CRM#1625).
 *
 * El seguimiento comercial lo vio en el tablero: de cada cien prospectos, unos
 * once entraban con «Formación sin indicar». La formación NO se hace obligatoria:
 * se rellena sola cuando se puede saber, y lo que no se puede saber sigue sin
 * indicar. Nunca se pisa una formación que ya venga.
 *
 * El orden, de lo más fiable a lo menos:
 *
 *   1. `asociacion`   La asociación del conjunto o de la campaña de Meta con su
 *                     formación (`meta_adset_products` / `meta_campaign_products`,
 *                     a mano o automática por la URL). Solo si es UNA.
 *   2. `conjunto`     El NOMBRE del conjunto de anuncios (y si no, el de la
 *                     campaña): «EC - Maestría tratamiento del acné», «Máster en
 *                     Biotecnología Molecular - MX». Se le quita el país (código de
 *                     dos o tres letras o su nombre, delante o detrás de un guion)
 *                     y se busca la formación del MISMO campus con ese nombre.
 *   3. `pagina`       La ficha por la que entró (landing_url): su último tramo,
 *                     comparado con el de la dirección y con el nombre de cada
 *                     formación. Cubre las webs por país, que ponen otro nombre a
 *                     la misma ficha (`/maestria-en-…` frente a `/masters/…`).
 *   4. `whatsapp`     El primer mensaje de WhatsApp (y las notas del alta): el
 *                     enlace a una ficha que suele traer («Quiero información
 *                     sobre: https://…») o el nombre de la formación escrito tal
 *                     cual («el Diplomado en Fonoaudiología y …»).
 *
 * «Con ese nombre» quiere decir: sin mayúsculas, sin tildes ni signos, sin «de»,
 * «en», «y»…, y con «maestría», «máster» y «mestrado» como la misma palabra. El
 * tipo (curso, diplomado, máster) tiene que cuadrar si los dos lo dicen. Y solo
 * vale una coincidencia CLARA Y ÚNICA: con dos formaciones posibles («Curso» y
 * «Diplomado en Climaterio y Menopausia» para un «Climaterio y Menopausia») no
 * se elige ninguna. Entre el catálogo general y el de una web por país, manda el
 * general.
 *
 * Lo usan el alta de un prospecto (`createLeadWithRoundRobin`, por donde pasan
 * todas las puertas, y `_createLeadCore`, que lo necesita antes para saber si es
 * reincidente) y el guion que lo aplica hacia atrás
 * (`scripts/rellenar-formacion.mjs`).
 */
import { query } from '../../shared/config/db.js';
import { decodificarEntidades } from '../../shared/utils/entidadesHtml.js';
import { codigoDePais } from './pais.js';
import { formacionDeLaPublicidad, resolverOrigenMeta } from './origen-meta.js';

// ───────────────────────── Nombres comparables ─────────────────────────

/** Palabras que nombran el tipo de formación, a su forma única. */
const TIPOS = {
  master: 'master', maestria: 'master', mestrado: 'master', magister: 'master',
  diplomado: 'diplomado', diploma: 'diplomado',
  curso: 'curso',
  experto: 'experto',
  especializacion: 'especializacion',
};
// Las que no distinguen una formación de otra (castellano y portugués).
const VACIAS = new Set(['de', 'del', 'en', 'la', 'el', 'los', 'las', 'y', 'e', 'para', 'con', 'a', 'al', 'o',
  'sobre', 'em', 'do', 'da', 'dos', 'das', 'no', 'na', 'of', 'in', 'and', 'the']);

/** Palabras sueltas, sin tildes, mayúsculas, signos ni vacías. */
function palabras(texto) {
  if (texto === null || texto === undefined) return [];
  return decodificarEntidades(String(texto))
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((p) => p && !VACIAS.has(p));
}

/**
 * El nombre partido en { tipo, resto }: «Máster en Biotecnología Molecular» →
 * { tipo: 'master', resto: 'biotecnologia molecular' }. El tipo solo cuenta si
 * es la PRIMERA palabra (y en singular: «cursos de farmacia» es una categoría,
 * no un curso).
 */
export function nombreComparable(texto) {
  const ps = palabras(texto);
  if (!ps.length) return null;
  const tipo = TIPOS[ps[0]] || null;
  const resto = (tipo ? ps.slice(1) : ps).join(' ');
  return { tipo, resto };
}

// ───────────────────────── El país del nombre ─────────────────────────

// Los de tres letras que se ven en los nombres de los conjuntos (ISO 3166-1 alfa-3
// de los países con los que se trabaja, y «mxn», el subdominio de México de ISEIE).
const CODIGOS_3 = new Set(['esp', 'mex', 'mxn', 'col', 'chl', 'per', 'arg', 'ecu', 'bra', 'pan', 'cri', 'ury',
  'pry', 'bol', 'ven', 'gtm', 'hnd', 'slv', 'nic', 'dom', 'pri', 'usa', 'can', 'prt', 'ita', 'fra', 'deu',
  'gbr', 'irl', 'latam']);

function esPais(trozo) {
  const t = String(trozo || '').trim();
  if (!t || t.length > 40) return false;
  if (/^[A-Za-z]{3}$/.test(t) && CODIGOS_3.has(t.toLowerCase())) return true;
  if (t.toLowerCase() === 'latam') return true;
  return Boolean(codigoDePais(t));
}

/**
 * El nombre del conjunto sin el país: «EC - Maestría tratamiento del acné» →
 * «Maestría tratamiento del acné»; «Curso Podología - MX» → «Curso Podología»;
 * «CO- Máster…», «…Crónico- PA», «… - México». Lo que no es un país se queda.
 */
export function quitarPais(nombre) {
  let n = String(nombre || '').trim();
  for (let vuelta = 0; vuelta < 3; vuelta += 1) {
    const delante = n.match(/^([^-–—|:/]{2,40}?)\s*[-–—|:/]\s*(.+)$/);
    if (delante && esPais(delante[1])) { n = delante[2].trim(); continue; }
    const detras = n.match(/^(.+?)\s*[-–—|:/]\s*([^-–—|:/]{2,40})$/);
    if (detras && esPais(detras[2])) { n = detras[1].trim(); continue; }
    const parentesis = n.match(/^(.+?)\s*\(([^()]{2,40})\)\s*$/);
    if (parentesis && esPais(parentesis[2])) { n = parentesis[1].trim(); continue; }
    break;
  }
  return n;
}

// ───────────────────────── Direcciones ─────────────────────────

/** El último tramo de una dirección, como texto: «maestria en climaterio y menopausia». */
export function tramoDeLaDireccion(url) {
  if (!url || typeof url !== 'string') return null;
  try {
    const partes = new URL(url.trim()).pathname.split('/').filter(Boolean);
    const ultimo = partes.length ? decodeURIComponent(partes[partes.length - 1]) : null;
    return ultimo ? ultimo.replace(/[-_+]+/g, ' ') : null;
  } catch { return null; }
}

/** Las direcciones web de un texto, sin la puntuación de detrás. */
export function direccionesDelTexto(texto) {
  if (!texto) return [];
  const hallado = String(texto).match(/https?:\/\/[^\s<>"'«»]+/gi) || [];
  return [...new Set(hallado.map((u) => u.replace(/[.,;:!?)\]]+$/, '')))];
}

// Tras el nombre de la formación suele venir otra cosa («…Mayores mantiene su
// fecha…»): solo se recorta el nombre justo antes de una de estas palabras.
const CORTES = new Set(['que', 'mantiene', 'tiene', 'quisiera', 'quiero', 'queria', 'me', 'nos', 'por', 'porque',
  'pero', 'si', 'cuando', 'cual', 'cuanto', 'cuanta', 'precio', 'costo', 'coste', 'informacion', 'info', 'gracias',
  'hola', 'esta', 'es', 'son', 'hay', 'inicia', 'empieza', 'comienza', 'tambien', 'online', 'virtual']);
const TIPO_EN_TEXTO = /\b(curso|diplomado|m[aá]ster|maestr[ií]a|mestrado)\b/gi;

/**
 * Los nombres de formación escritos en un texto: cada «curso|diplomado|máster…»
 * con lo que le sigue hasta un punto, en todas sus longitudes válidas, de la más
 * larga a la más corta. Solo se recorta tras una coma o justo antes de una
 * palabra de `CORTES`: así «el Diplomado en X mantiene su fecha» da «Diplomado en
 * X», pero «Máster en Psicología Clínica Infantil» no se queda en «Máster en
 * Psicología Clínica».
 */
export function nombresDelTexto(texto) {
  if (!texto) return [];
  const limpio = String(texto).replace(/https?:\/\/\S+/gi, ' ');
  const salida = [];
  for (const m of limpio.matchAll(TIPO_EN_TEXTO)) {
    const cola = limpio.slice(m.index).split(/[.;!?¿¡\n"«»()]/)[0];
    const crudas = cola.trim().split(/\s+/).slice(0, 25);
    const llanas = crudas.map((p) => palabras(p).join(' '));
    const finales = [crudas.length];
    for (let i = 2; i < crudas.length; i += 1) {
      if (CORTES.has(llanas[i]) || /,$/.test(crudas[i - 1])) finales.push(i);
    }
    for (const fin of [...new Set(finales)].sort((a, b) => b - a)) {
      salida.push(crudas.slice(0, fin).join(' ').replace(/,+$/, ''));
    }
  }
  return [...new Set(salida)];
}

// ───────────────────────── Elegir la formación ─────────────────────────

/**
 * Prepara el catálogo una vez: para cada formación, su nombre comparable y el de
 * su dirección (el último tramo de `url_info`).
 */
export function prepararCatalogo(productos = []) {
  return productos.map((p) => {
    const porNombre = nombreComparable(p.nombre);
    const tramo = tramoDeLaDireccion(p.url_info);
    const porDireccion = tramo ? nombreComparable(tramo) : null;
    return {
      id: Number(p.id),
      general: !p.pais_catalogo,
      tipo: porNombre?.tipo || porDireccion?.tipo || null,
      restos: [...new Set([porNombre?.resto, porDireccion?.resto].filter(Boolean))],
    };
  });
}

/**
 * La formación de un nombre: su id si hay UNA clara, o null.
 *
 * Casa si el resto del nombre (sin el tipo) es igual al de la formación o al de
 * su dirección, y el tipo no se contradice. Sin tipo en la entrada hacen falta al
 * menos dos palabras (una sola, «farmacia», es una categoría).
 */
export function elegirFormacion(texto, catalogo) {
  const entrada = nombreComparable(texto);
  if (!entrada || !entrada.resto) return null;
  const nPalabras = entrada.resto.split(' ').length;
  if (!entrada.tipo && nPalabras < 2) return null;
  const casan = catalogo.filter((p) => p.restos.includes(entrada.resto)
    && (!entrada.tipo || !p.tipo || p.tipo === entrada.tipo));
  if (!casan.length) return null;
  const generales = casan.filter((p) => p.general);
  const ids = [...new Set((generales.length ? generales : casan).map((p) => p.id))];
  return ids.length === 1 ? ids[0] : null;
}

/** La de una dirección: por su último tramo. */
export function formacionDeLaDireccion(url, catalogo) {
  const tramo = tramoDeLaDireccion(url);
  return tramo ? elegirFormacion(tramo, catalogo) : null;
}

/**
 * La de unos textos (primer WhatsApp, notas): primero los enlaces a fichas, luego
 * los nombres escritos. Si dos enlaces o dos nombres dan formaciones distintas,
 * ninguna.
 */
export function formacionDeLosTextos(textos, catalogo) {
  const lista = (textos || []).filter(Boolean);
  const porEnlace = new Set();
  for (const t of lista) for (const u of direccionesDelTexto(t)) {
    const id = formacionDeLaDireccion(u, catalogo);
    if (id) porEnlace.add(id);
  }
  if (porEnlace.size === 1) return [...porEnlace][0];
  if (porEnlace.size > 1) return null;
  const porNombre = new Set();
  for (const t of lista) {
    // De cada mención, la versión más larga que casa.
    let actual = null;
    for (const n of nombresDelTexto(t)) {
      const id = elegirFormacion(n, catalogo);
      if (id) { actual = id; break; }
    }
    if (actual) porNombre.add(actual);
  }
  return porNombre.size === 1 ? [...porNombre][0] : null;
}

/**
 * Las reglas 2 a 4 sobre datos ya cargados, sin base: para el alta y para el
 * guion de relleno. `datos`: { conjunto, campana, landingUrl, textos }.
 */
export function deducirDeLosDatos(datos, catalogo) {
  for (const nombre of [datos.conjunto, datos.campana]) {
    if (!nombre) continue;
    const id = elegirFormacion(quitarPais(nombre), catalogo);
    if (id) return { productId: id, regla: 'conjunto' };
  }
  for (const url of [datos.landingUrl].flat().filter(Boolean)) {
    const id = formacionDeLaDireccion(url, catalogo);
    if (id) return { productId: id, regla: 'pagina' };
  }
  const id = formacionDeLosTextos(datos.textos, catalogo);
  if (id) return { productId: id, regla: 'whatsapp' };
  return null;
}

// ───────────────────────── Con la base ─────────────────────────

/** El catálogo activo del campus, preparado. */
export async function catalogoDelCampus(projectId, { q = query } = {}) {
  const { rows } = await q(
    `SELECT p.id, p.nombre, p.url_info, to_jsonb(p) ->> 'pais_catalogo' AS pais_catalogo
       FROM products p WHERE p.project_id = $1 AND p.active = true`,
    [projectId]
  );
  return prepararCatalogo(rows);
}

/** Los nueve últimos dígitos de un teléfono (como cruza el chat con el prospecto). */
export function colaDelTelefono(telefono) {
  const cola = String(telefono || '').replace(/[^0-9]/g, '').slice(-9);
  return cola.length === 9 ? cola : null;
}

/**
 * Los primeros mensajes que escribió la persona por WhatsApp a este campus (por
 * el prospecto, si ya está enlazado, o por su teléfono). Sin la tabla, ninguno.
 */
export async function primerosMensajes(projectId, { leadId = null, telefono = null, q = query } = {}) {
  const cola = colaDelTelefono(telefono);
  if (!leadId && !cola) return [];
  try {
    const { rows } = await q(
      `SELECT m.texto
         FROM wa_conversaciones c
         JOIN LATERAL (
           SELECT texto, ts FROM wa_mensajes
            WHERE conversacion_id = c.id AND direccion = 'entrante' AND texto IS NOT NULL AND btrim(texto) <> ''
            ORDER BY ts LIMIT 3
         ) m ON true
        WHERE (c.project_id = $1 OR c.project_id IS NULL)
          AND (($2::int IS NOT NULL AND c.lead_id = $2::int)
               OR ($3::text IS NOT NULL AND right(regexp_replace(c.telefono, '[^0-9]', '', 'g'), 9) = $3::text))
        ORDER BY m.ts
        LIMIT 6`,
      [projectId, leadId, cola]
    );
    return rows.map((r) => r.texto);
  } catch {
    return [];   // sin el módulo de WhatsApp
  }
}

/** Los nombres del conjunto y de la campaña de Meta. */
async function nombresDeLaPublicidad(projectId, origen, q) {
  if (!origen?.meta_adset_id && !origen?.meta_campaign_id) return {};
  const { rows } = await q(
    `SELECT (SELECT nombre FROM meta_adsets WHERE adset_id = $2 AND project_id = $1) AS conjunto,
            (SELECT nombre FROM meta_campaigns WHERE campaign_id = $3 AND project_id = $1) AS campana`,
    [projectId, origen.meta_adset_id || null, origen.meta_campaign_id || null]
  );
  return rows[0] || {};
}

/**
 * La formación de un prospecto que entra sin ella: { productId, regla } o null.
 *
 * `datos`: { origenMeta, landingUrl, utms, customFields, notas, telefono, leadId }.
 * Si no llega `origenMeta`, se busca con lo que haya (UTM, ids de Make). Solo lee.
 */
export async function deducirFormacion(projectId, datos = {}, { q = query } = {}) {
  if (!projectId) return null;
  let origen = datos.origenMeta || null;
  if (!origen) {
    try {
      origen = await resolverOrigenMeta(projectId, {
        landing_url: datos.landingUrl || datos.utms?.landing_url || null,
        utm_campaign: datos.utms?.utm_campaign, utm_term: datos.utms?.utm_term, utm_content: datos.utms?.utm_content,
        custom_fields: datos.customFields || null,
      }, { q });
    } catch { origen = null; }
  }

  // 1) La asociación del conjunto o de la campaña.
  if (origen) {
    const id = await formacionDeLaPublicidad(projectId, origen, { q });
    if (id) return { productId: Number(id), regla: 'asociacion' };
  }

  // 2 a 4) Por nombre: conjunto, página, WhatsApp.
  const { conjunto, campana } = await nombresDeLaPublicidad(projectId, origen, q);
  const catalogo = await catalogoDelCampus(projectId, { q });
  if (!catalogo.length) return null;
  const sinTextos = deducirDeLosDatos({
    conjunto, campana,
    landingUrl: [datos.landingUrl, datos.utms?.landing_url],
    textos: [],
  }, catalogo);
  if (sinTextos) return sinTextos;
  const mensajes = await primerosMensajes(projectId, { leadId: datos.leadId, telefono: datos.telefono, q });
  const id = formacionDeLosTextos([...mensajes, datos.notas], catalogo);
  return id ? { productId: id, regla: 'whatsapp' } : null;
}

/** Cómo se cuenta en el historial del prospecto. */
export const NOTA_REGLA = {
  asociacion: 'la formación asociada a su anuncio de Meta',
  conjunto: 'el nombre de su conjunto de anuncios de Meta',
  pagina: 'la ficha de la web por la que entró',
  whatsapp: 'su primer mensaje de WhatsApp',
};
export const PREFIJO_NOTA = '🎓 Formación deducida';
export const notaDeLaFormacion = (regla, productId, { relleno = false } = {}) =>
  `${PREFIJO_NOTA}${relleno ? ' (relleno)' : ''}: #${productId}, por ${NOTA_REGLA[regla] || regla}.`;
