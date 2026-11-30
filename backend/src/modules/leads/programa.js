/**
 * El programa de un prospecto que entra: con qué producto del catálogo casa.
 *
 * Orden de siempre: id > SKU > nombre > slug de la landing_url > nada.
 *
 * Desde la migración 355 un campus puede tener más webs de catálogo, cada una con
 * su país (ie.iseie.com → IE, fr.iseie.com → FR; `woocommerce/catalogo-webs.js`),
 * y sus formularios mandan el programa en su idioma. Por eso, ANTES del orden de
 * siempre, si el prospecto entra por una de esas webs se busca en SU catálogo:
 *
 *   · «su catálogo» = los productos de la web cuyo dominio es el de la
 *     landing_url, y los del país de entrada (#221: la landing_url y la tabla
 *     `paises_por_subdominio` del campus);
 *   · primero por la dirección: la URL exacta de la ficha del programa y, si no,
 *     el último tramo (slug). Es lo más fiable: el nombre puede venir traducido
 *     a mano, la ficha no;
 *   · después por el nombre, sin mirar mayúsculas, acentos, comillas ni espacios
 *     de más («Digital Law and Artificial Intelligence Course»).
 *
 * Si no casa en su catálogo, sigue el orden de siempre sobre el catálogo general,
 * que prefiere los productos sin país (los de la web principal). Un campus sin
 * webs extra (o un prospecto de iseie.com) hace exactamente lo de antes.
 */
import { query } from '../../shared/config/db.js';
import { decodificarEntidades } from '../../shared/utils/entidadesHtml.js';
import * as leadModel from './lead.model.js';
import { hostDe } from './canal.js';
import { paisDeEntrada } from './pais.js';

// Nombre comparable en SQL: sin mayúsculas, acentos, comillas tipográficas ni
// espacios de más. La misma expresión a los dos lados del «=».
const nombreComparable = (expr) =>
  `lower(unaccent(regexp_replace(translate(trim(${expr}), '’‘“”', '''''""'), '\\s+', ' ', 'g')))`;

/** host + ruta, sin protocolo, sin «www.», sin «?…» ni barra final: para comparar direcciones. */
export function direccionComparable(url) {
  if (!url || typeof url !== 'string') return null;
  try {
    const u = new URL(url.trim());
    const ruta = u.pathname.replace(/\/+$/, '').toLowerCase();
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${ruta}`;
  } catch { return null; }
}
const direccionComparableSql = (expr) =>
  `rtrim(lower(split_part(split_part(regexp_replace(${expr}, '^https?://(www\\.)?', '', 'i'), '?', 1), '#', 1)), '/')`;

function slugDe(url) {
  try {
    const partes = new URL(url).pathname.split('/').filter(Boolean);
    return partes.length ? partes[partes.length - 1].toLowerCase() : null;
  } catch { return null; }
}

/**
 * El catálogo propio de la entrada: las webs del campus cuyo dominio es el de la
 * landing_url y el país de entrada. null si no aplica (sin webs extra o sin
 * productos de esa web/país): entonces solo cuenta el orden de siempre.
 */
async function catalogoDeEntrada(projectId, url) {
  const host = hostDe(url);
  if (!host) return null;
  let webIds = [];
  try {
    const { rows } = await query(
      'SELECT id FROM catalogo_webs WHERE project_id = $1 AND host = $2 AND active',
      [projectId, host]
    );
    webIds = rows.map((r) => r.id);
  } catch {
    return null;   // sin la migración 355: como antes
  }
  const pais = await paisDeEntrada({ query }, projectId, url);
  if (!webIds.length && !pais) return null;
  const { rows: [hay] } = await query(
    `SELECT EXISTS (
       SELECT 1 FROM products
        WHERE project_id = $1 AND active
          AND (catalogo_web_id = ANY($2::int[]) OR ($3::text IS NOT NULL AND pais_catalogo = $3::text))
     ) AS si`,
    [projectId, webIds, pais]
  );
  return hay?.si ? { webIds, pais } : null;
}

const FILTRO_CATALOGO = `(p.catalogo_web_id = ANY($2::int[]) OR ($3::text IS NOT NULL AND p.pais_catalogo = $3::text))`;

async function enSuCatalogo(projectId, cat, { url, nombre, sku }) {
  const base = [projectId, cat.webIds, cat.pais];
  const uno = async (cond, extra) => {
    const { rows } = await query(
      `SELECT p.id FROM products p
        WHERE p.project_id = $1 AND p.active AND ${FILTRO_CATALOGO} AND ${cond}
        ORDER BY COALESCE(p.catalogo_web_id = ANY($2::int[]), false) DESC, p.id
        LIMIT 1`,
      [...base, extra]
    );
    return rows[0]?.id || null;
  };
  if (sku) {
    const id = await uno('LOWER(TRIM(p.sku)) = LOWER(TRIM($4::text))', sku);
    if (id) return { id, via: 'sku_pais' };
  }
  const dir = direccionComparable(url);
  if (dir) {
    const id = await uno(`${direccionComparableSql('p.url_info')} = $4::text`, dir);
    if (id) return { id, via: 'url_pais' };
  }
  const slug = slugDe(url);
  if (slug) {
    const id = await uno(`lower(rtrim(split_part(p.url_info, '?', 1), '/')) LIKE '%/' || $4::text`, slug);
    if (id) return { id, via: 'slug_pais' };
  }
  if (nombre) {
    const id = await uno(`${nombreComparable('p.nombre')} = ${nombreComparable('$4::text')}`, nombre);
    if (id) return { id, via: 'nombre_pais' };
  }
  return null;
}

/**
 * El producto del prospecto: { id, via } o null. `leadData` es lo que entra por
 * el alta (producto_interes_id, producto_interes_sku, producto_interes, landing_url).
 */
export async function resolverPrograma(projectId, leadData) {
  if (leadData.producto_interes_id) return { id: leadData.producto_interes_id, via: 'id' };
  const url = leadData.landing_url || null;
  const nombre = leadData.producto_interes ? decodificarEntidades(String(leadData.producto_interes)).trim() : null;
  const sku = leadData.producto_interes_sku || null;

  // 1) Su catálogo (la web o el país por el que entró), si lo tiene.
  if (url) {
    const cat = await catalogoDeEntrada(projectId, url);
    if (cat) {
      const hit = await enSuCatalogo(projectId, cat, { url, nombre, sku });
      if (hit) return hit;
    }
  }

  // 2) El orden de siempre, sobre el catálogo general.
  if (sku) {
    const p = await leadModel.findProductBySku(sku, projectId);
    if (p) return { id: p.id, via: 'sku' };
  }
  if (leadData.producto_interes) {
    const p = await leadModel.findProductByName(leadData.producto_interes, projectId);
    if (p) return { id: p.id, via: 'nombre' };
  }
  if (url) {
    const p = await leadModel.findProductByLandingSlug(url, projectId);
    if (p) return { id: p.id, via: p._via || 'slug' };
  }
  return null;
}
