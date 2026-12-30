/**
 * Las OTRAS webs del catálogo de un campus, cada una con su país (migración 355).
 *
 * ISEIE tiene iseie.com (la web principal, la de `wc_credentials`, en español) y
 * dos webs más en otros idiomas: ie.iseie.com (Irlanda, inglés) y fr.iseie.com
 * (Francia, francés). Sus formularios entran en el mismo campus y traen el
 * programa en su idioma («Digital Law and Artificial Intelligence Course»), que
 * no casaba con el catálogo en español.
 *
 * Aquí se dan de alta esas webs (dirección + país) y se importa su catálogo por
 * la Store API PÚBLICA de WooCommerce (`/wp-json/wc/store/v1/products`): sin
 * claves. Cada producto queda marcado con su web, su id en ella y su país
 * (`products.catalogo_web_id`, `catalogo_externo_id`, `pais_catalogo`).
 *
 * El cruce del programa de un prospecto con estos productos está en
 * `leads/programa.js`.
 */
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { decodificarEntidades } from '../../shared/utils/entidadesHtml.js';
import { hostDe } from '../leads/canal.js';
import { deducirPais } from '../leads/pais.js';

const POR_PAGINA = 100;
const MAX_PAGINAS = 60;            // 6.000 productos: de sobra (fr.iseie.com tiene ~760)
const ESPERA_MS = 30_000;          // por página
// Una importación que lleva más de esto «importando» se dio por muerta (un
// reinicio a medias): se deja empezar otra.
const IMPORTACION_COLGADA_MIN = 30;

const CODIGO_PAIS = /^[A-Z]{2}$/;

// Un precio por encima de esto en el catálogo de una web se avisa: es casi seguro un error.
export const PRECIO_SOSPECHOSO = 6000;
// La importación automática no retira nada si la web trae menos de esta parte
// de lo que había: una web a medias dejaría el catálogo vacío sin que nadie mire.
const PARTE_MINIMA = 0.7;

/**
 * La dirección de una web, limpia: solo protocolo y dominio.
 * `ie.iseie.com/algo` → { store_url: 'https://ie.iseie.com', host: 'ie.iseie.com' }.
 * Nada de direcciones internas: ni IP, ni localhost, ni puertos.
 */
export function normalizarWeb(valor) {
  const v = String(valor || '').trim();
  if (!v) throw new AppError('Falta la dirección de la web', 400, 'VALIDATION_ERROR');
  let u;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`);
  } catch {
    throw new AppError('La dirección de la web no es válida', 400, 'VALIDATION_ERROR');
  }
  const hostname = u.hostname.toLowerCase();
  const esIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':') || hostname.startsWith('[');
  if (!['http:', 'https:'].includes(u.protocol) || u.port || esIp
      || !hostname.includes('.') || hostname === 'localhost' || hostname.endsWith('.local')) {
    throw new AppError('La dirección de la web no es válida (https://dominio.com)', 400, 'VALIDATION_ERROR');
  }
  return { store_url: `${u.protocol}//${hostname}`, host: hostname.replace(/^www\./, '') };
}

function leerPais(pais) {
  if (pais === null || pais === undefined || pais === '') return null;
  const c = String(pais).trim().toUpperCase();
  if (!CODIGO_PAIS.test(c)) throw new AppError('País: código de dos letras (IE, FR…)', 400, 'VALIDATION_ERROR');
  return c;
}

async function webDelCampus(projectId, id) {
  const { rows } = await query('SELECT * FROM catalogo_webs WHERE id = $1 AND project_id = $2', [id, projectId]);
  if (!rows[0]) throw new AppError('Esa web no es de este campus', 404, 'NOT_FOUND');
  return rows[0];
}

/**
 * Las webs de un campus, con cuántos productos tiene cada una y el país que le
 * da la tabla «país por subdominio» del campus (#221). Si no coinciden, la
 * pantalla avisa: el país de entrada del prospecto sale de esa tabla.
 */
export async function listar(projectId) {
  const { rows } = await query(
    `SELECT w.*,
            (SELECT COUNT(*)::int FROM products p WHERE p.catalogo_web_id = w.id AND p.active) AS productos
       FROM catalogo_webs w
      WHERE w.project_id = $1
      ORDER BY w.created_at, w.id`,
    [projectId]
  );
  const { rows: [pr] } = await query(
    `SELECT to_jsonb(p) -> 'paises_por_subdominio' AS mapa,
            (SELECT store_url FROM wc_credentials c WHERE c.project_id = p.id) AS web_principal
       FROM projects p WHERE p.id = $1`,
    [projectId]
  );
  return {
    web_principal: pr?.web_principal || null,
    webs: rows.map((w) => ({ ...w, pais_por_subdominio: deducirPais(w.store_url, pr?.mapa) })),
  };
}

export async function crear(projectId, datos, userId = null) {
  const { store_url, host } = normalizarWeb(datos.store_url);
  const pais = leerPais(datos.pais);
  const { rows: [principal] } = await query('SELECT store_url FROM wc_credentials WHERE project_id = $1', [projectId]);
  if (principal?.store_url && hostDe(principal.store_url) === host) {
    throw new AppError('Esa es la web principal del campus: ya se importa arriba', 409, 'WEB_PRINCIPAL');
  }
  try {
    const { rows } = await query(
      `INSERT INTO catalogo_webs (project_id, store_url, host, pais, nombre, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [projectId, store_url, host, pais, (datos.nombre || '').trim().slice(0, 120) || null, userId]
    );
    return rows[0];
  } catch (err) {
    if (err.code === '23505') throw new AppError('Esa web ya está dada de alta en este campus', 409, 'WEB_REPETIDA');
    throw err;
  }
}

/** Cambiar el país, el nombre o si está activa. El país pasa también a sus productos. */
export async function cambiar(projectId, id, datos) {
  const web = await webDelCampus(projectId, id);
  const pais = 'pais' in datos ? leerPais(datos.pais) : web.pais;
  const nombre = 'nombre' in datos ? ((datos.nombre || '').trim().slice(0, 120) || null) : web.nombre;
  const active = typeof datos.active === 'boolean' ? datos.active : web.active;
  const { rows } = await query(
    `UPDATE catalogo_webs SET pais = $3, nombre = $4, active = $5, updated_at = NOW()
      WHERE id = $1 AND project_id = $2 RETURNING *`,
    [id, projectId, pais, nombre, active]
  );
  if (pais !== web.pais) {
    await query('UPDATE products SET pais_catalogo = $2, updated_at = NOW() WHERE catalogo_web_id = $1', [id, pais]);
  }
  return rows[0];
}

/**
 * Quitar una web: sus productos se retiran (inactivos, nunca se borran: puede
 * haber prospectos y ventas que los apunten) y conservan su país.
 */
export async function borrar(projectId, id) {
  await webDelCampus(projectId, id);
  const { rowCount } = await query(
    'UPDATE products SET active = false, updated_at = NOW() WHERE catalogo_web_id = $1 AND active',
    [id]
  );
  await query('DELETE FROM catalogo_webs WHERE id = $1 AND project_id = $2', [id, projectId]);
  return { retirados: rowCount };
}

// ─────────────────────────────────────────────────────────────
// Importación
// ─────────────────────────────────────────────────────────────

function textoPlano(html) {
  if (!html || typeof html !== 'string') return null;
  const t = decodificarEntidades(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  return t || null;
}

/** Un producto de la Store API, tal como se guarda en el CRM. */
export function mapearProducto(item) {
  const precios = item?.prices || {};
  const decimales = Number.isInteger(Number(precios.currency_minor_unit)) ? Number(precios.currency_minor_unit) : 0;
  const bruto = Number(precios.price);
  const precio = Number.isFinite(bruto) && bruto > 0 ? Math.round(bruto) / 10 ** decimales : 0;
  const moneda = /^[A-Z]{3}$/.test(precios.currency_code || '') ? precios.currency_code : 'EUR';
  const nombre = (decodificarEntidades(String(item?.name || '')) || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return {
    externo_id: Number(item?.id),
    nombre,
    precio,
    moneda,
    sku: item?.sku ? String(item.sku).trim().slice(0, 100) || null : null,
    url_info: item?.permalink ? String(item.permalink).slice(0, 500) : null,
    image_url: item?.images?.[0]?.src ? String(item.images[0].src).slice(0, 500) : null,
    descripcion: (textoPlano(item?.short_description) || textoPlano(item?.description) || '').slice(0, 2000) || null,
  };
}

/** Todo el catálogo de una web, página a página, por la Store API pública. */
export async function leerCatalogo(storeUrl, fetchFn = fetch) {
  const todos = [];
  let totalPaginas = null;
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const url = `${storeUrl.replace(/\/$/, '')}/wp-json/wc/store/v1/products?per_page=${POR_PAGINA}&page=${pagina}`;
    const res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(ESPERA_MS) });
    if (!res.ok) {
      throw new Error(res.status === 404
        ? 'La web no tiene la Store API de WooCommerce (/wp-json/wc/store/v1/products da 404)'
        : `La web respondió ${res.status} en la página ${pagina}`);
    }
    const items = await res.json();
    if (!Array.isArray(items)) throw new Error('La web no devolvió una lista de productos');
    todos.push(...items);
    if (totalPaginas === null) {
      const t = Number(res.headers?.get?.('x-wp-totalpages'));
      totalPaginas = Number.isFinite(t) && t > 0 ? t : null;
    }
    if (items.length < POR_PAGINA || (totalPaginas && pagina >= totalPaginas)) break;
  }
  return todos;
}

const esNombreRepetido = (err) => err?.code === '23505' && err?.constraint === 'uq_products_project_nombre';

/**
 * Guarda un producto de la web. Si su nombre ya lo tiene otro producto activo
 * del campus (el índice único es por campus y nombre), se le añade la etiqueta
 * del país —«Coaching (FR)»— en vez de pisar al otro.
 */
async function guardarProducto(web, m) {
  const etiqueta = web.pais || web.host;
  const nombres = [m.nombre, `${m.nombre} (${etiqueta})`.slice(0, 200), `${m.nombre} (${etiqueta} ${m.externo_id})`.slice(0, 200)];
  const { rows: [ya] } = await query(
    'SELECT id FROM products WHERE catalogo_web_id = $1 AND catalogo_externo_id = $2',
    [web.id, m.externo_id]
  );
  for (const nombre of nombres) {
    try {
      if (ya) {
        await query(
          `UPDATE products
              SET nombre = $2, precio = COALESCE(NULLIF($3::numeric, 0), precio), moneda = $4,
                  descripcion = COALESCE($5, descripcion), sku = COALESCE($6, sku),
                  url_info = $7, image_url = COALESCE($8, image_url),
                  pais_catalogo = $9, active = true, updated_at = NOW()
            WHERE id = $1`,
          [ya.id, nombre, m.precio, m.moneda, m.descripcion, m.sku, m.url_info, m.image_url, web.pais]
        );
        return 'actualizado';
      }
      await query(
        `INSERT INTO products (project_id, nombre, precio, moneda, descripcion, sku, url_info, image_url,
                               catalogo_web_id, catalogo_externo_id, pais_catalogo, source_type, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'web_pais', true)`,
        [web.project_id, nombre, m.precio, m.moneda, m.descripcion, m.sku, m.url_info, m.image_url,
          web.id, m.externo_id, web.pais]
      );
      return 'creado';
    } catch (err) {
      if (!esNombreRepetido(err)) throw err;
    }
  }
  throw new Error(`No se pudo guardar «${m.nombre}»: el nombre ya está en el campus`);
}

/**
 * Marca la web como «importando». Devuelve la web, o null si ya había una
 * importación en marcha (y no está colgada).
 */
export async function empezarImportacion(projectId, id) {
  await webDelCampus(projectId, id);
  const { rows } = await query(
    `UPDATE catalogo_webs SET ultimo_estado = 'importando', ultimo_error = NULL, updated_at = NOW()
      WHERE id = $1 AND project_id = $2
        AND (ultimo_estado IS DISTINCT FROM 'importando'
             OR updated_at < NOW() - make_interval(mins => $3))
      RETURNING *`,
    [id, projectId, IMPORTACION_COLGADA_MIN]
  );
  return rows[0] || null;
}

/** Lo que hay que mirar a mano tras importar, en una frase, o null si todo está bien. */
export function avisoDeImportacion({ fallidos = 0, sinPrecio = 0, precioAlto = 0, sinRetirar = 0 }) {
  const partes = [];
  if (fallidos) partes.push(`${fallidos} producto(s) sin guardar`);
  if (sinPrecio) partes.push(`${sinPrecio} sin precio`);
  if (precioAlto) partes.push(`${precioAlto} por encima de ${PRECIO_SOSPECHOSO.toLocaleString('es-ES', { useGrouping: 'always' })}`);
  if (sinRetirar) partes.push('la web trajo muchos menos programas de los que había: no se ha retirado ninguno');
  return partes.length ? partes.join(' · ') : null;
}

/**
 * Importa el catálogo de una web ya marcada como «importando». Crea y actualiza
 * sus productos y retira (inactivos) los que la web ya no tiene, solo si la
 * lectura fue completa. Nunca lanza: el resultado queda en la propia web.
 * `automatica`: la de cada noche, que además no retira si la web viene a medias.
 */
export async function ejecutarImportacion(web, { fetchFn = fetch, automatica = false } = {}) {
  const cuenta = { leidos: 0, creados: 0, actualizados: 0, retirados: 0, fallidos: 0, sinPrecio: 0, precioAlto: 0, sinRetirar: 0 };
  try {
    const items = await leerCatalogo(web.store_url, fetchFn);
    cuenta.leidos = items.length;
    const vistos = [];
    for (const item of items) {
      const m = mapearProducto(item);
      if (!Number.isFinite(m.externo_id) || !m.nombre) { cuenta.fallidos += 1; continue; }
      vistos.push(m.externo_id);
      if (!m.precio) cuenta.sinPrecio += 1;
      else if (m.precio > PRECIO_SOSPECHOSO) cuenta.precioAlto += 1;
      try {
        const r = await guardarProducto(web, m);
        if (r === 'creado') cuenta.creados += 1; else cuenta.actualizados += 1;
      } catch (err) {
        cuenta.fallidos += 1;
        logger.warn({ err: err.message, webId: web.id, externoId: m.externo_id }, 'catálogo por país: producto sin guardar');
      }
    }
    if (automatica && vistos.length > 0) {
      const { rows: [{ habia }] } = await query(
        'SELECT COUNT(*)::int AS habia FROM products WHERE catalogo_web_id = $1 AND active', [web.id]);
      // Lo recién creado ya cuenta en `habia`: se compara con lo que había antes.
      if (vistos.length < (habia - cuenta.creados) * PARTE_MINIMA) cuenta.sinRetirar = 1;
    }
    if (vistos.length > 0 && !cuenta.sinRetirar) {
      const { rowCount } = await query(
        `UPDATE products SET active = false, updated_at = NOW()
          WHERE catalogo_web_id = $1 AND active AND NOT (catalogo_externo_id = ANY($2::bigint[]))`,
        [web.id, vistos]
      );
      cuenta.retirados = rowCount;
    }
    await query(
      `UPDATE catalogo_webs
          SET ultimo_estado = 'ok', ultimo_error = $2, ultima_importacion_at = NOW(),
              total_leidos = $3, total_creados = $4, total_actualizados = $5, total_retirados = $6,
              updated_at = NOW()
        WHERE id = $1`,
      [web.id, avisoDeImportacion(cuenta),
        cuenta.leidos, cuenta.creados, cuenta.actualizados, cuenta.retirados]
    );
    return { ok: true, ...cuenta };
  } catch (err) {
    logger.warn({ err: err.message, webId: web.id }, 'catálogo por país: importación fallida');
    await query(
      `UPDATE catalogo_webs SET ultimo_estado = 'error', ultimo_error = $2, ultima_importacion_at = NOW(), updated_at = NOW()
        WHERE id = $1`,
      [web.id, String(err.message || err).slice(0, 500)]
    ).catch(() => {});
    return { ok: false, error: err.message, ...cuenta };
  }
}

/**
 * La vuelta diaria: importa las webs activas que llevan más de 20 horas sin
 * importarse, de madrugada (hora de Madrid) y de una en una. Un fallo queda
 * escrito en su web y se reintenta al día siguiente.
 */
export async function importarLasDelDia({ hora, fetchFn = fetch, projectId = null } = {}) {
  if (process.env.CATALOGO_WEBS_SYNC_DISABLED === 'true' || hora < 3 || hora > 6) return [];
  const { rows } = await query(
    `SELECT id, project_id FROM catalogo_webs
      WHERE active AND (ultima_importacion_at IS NULL OR ultima_importacion_at < NOW() - INTERVAL '20 hours')
        AND ($1::int IS NULL OR project_id = $1)
      ORDER BY id`, [projectId]);
  const hechas = [];
  for (const w of rows) {
    const web = await empezarImportacion(w.project_id, w.id);
    if (!web) continue; // alguien la está importando a mano
    const r = await ejecutarImportacion(web, { fetchFn, automatica: true });
    logger.info({ webId: w.id, ...r }, 'catálogo por país: importación diaria');
    hechas.push({ webId: w.id, ...r });
  }
  return hechas;
}
