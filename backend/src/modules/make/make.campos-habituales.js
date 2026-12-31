/**
 * Los campos de un envío de Make reconocidos por su nombre habitual (#627).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * POR QUE EXISTE
 *
 * Un webhook de Make en modo «active» y sin `field_mapping` rechazaba el envío
 * entero con «field_mapping vacío en modo active». Pasa cada vez que alguien
 * crea el conector, lo pone en activo y no llega a guardar el mapeo: en el CRM
 * del 360, entre el 16/10 y el 02/11, se rechazaron así 27 envíos de cinco campus, y todos
 * traían el correo, el nombre y el teléfono con los nombres de siempre
 * (`email`, `full_name`, `phone_complete`, `course`…).
 *
 * Esa vez no se perdió nadie: esos formularios mandan también al webhook de
 * formularios del CRM, y la ficha ya había entrado por ahí. Pero un campus que
 * solo tenga Make lo habría perdido todo, sin que nadie se enterase.
 *
 * Rechazar no protege nada: el envío ya está aquí y Make no reintenta. Así que,
 * sin mapeo, el CRM busca los campos por su nombre habitual, crea el prospecto
 * y avisa al admin de que falta el mapeo. Si no reconoce ni el correo ni el
 * nombre, sí rechaza, como antes: no hay con qué crear la ficha.
 *
 * QUE NO SE RECONOCE A PROPOSITO
 *
 * `source`: en los formularios de Make es el NOMBRE DE LA WEB («PRO Elements»,
 * «Isslogg»), no el `utm_source`. Tomarlo como UTM pondría el canal mal a cada
 * prospecto. Tampoco `id`, `date`, `time`, `ip` ni `privacy_accepted`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { traeRastro } from '../leads/canal.js';

// Por orden de preferencia: el primero que venga CON VALOR gana. Por eso
// `landing_url` va antes que `page_url` (la de Make suele llegar vacía y
// entonces se usa la página).
export const NOMBRES_HABITUALES = {
  email: ['email', 'e_mail', 'mail', 'correo', 'correo_electronico', 'email_address',
    'your_email', 'tu_email', 'user_email', 'contact_email'],
  nombre: ['full_name', 'fullname', 'nombre_completo', 'nombre_y_apellidos',
    'nombres_y_apellidos', 'nombre', 'name', 'your_name', 'tu_nombre', 'first_name', 'nombres'],
  telefono: ['phone_complete', 'telefono_completo', 'phone', 'telefono', 'phone_number',
    'tel', 'movil', 'celular', 'mobile', 'whatsapp'],
  producto_interes: ['course', 'curso', 'course_name', 'producto_interes', 'producto',
    'product', 'programa', 'formacion', 'master', 'diplomado'],
  notas: ['message', 'mensaje', 'notas', 'notes', 'comentarios', 'comentario',
    'comments', 'consulta', 'observaciones'],
  // La página del formulario. Elementor la manda como «Page URL» (→ `page_url`);
  // de ella salen el canal, el producto y el país de entrada (#221).
  landing_url: ['landing_url', 'page_url', 'pageurl', 'url_de_la_pagina', 'url_pagina', 'pagina_url',
    'landing_page', 'landing', 'source_url', 'form_url', 'current_url', 'url', 'pagina', 'page'],
  referrer: ['referrer', 'referer'],
  // Los identificadores de clic, si el formulario los manda sueltos (#48).
  gclid: ['gclid'],
  fbclid: ['fbclid'],
  ttclid: ['ttclid'],
  utm_source: ['utm_source'],
  utm_medium: ['utm_medium'],
  utm_campaign: ['utm_campaign'],
  utm_content: ['utm_content'],
  utm_term: ['utm_term'],
  // Los ids de Meta de un formulario instantáneo, como los da el módulo de Lead
  // Ads de Make (puerta 8, #487; gemela de CRM#806).
  meta_campaign_id: ['meta_campaign_id', 'campaign_id'],
  meta_adset_id: ['meta_adset_id', 'adset_id', 'ad_set_id'],
  meta_ad_id: ['meta_ad_id', 'ad_id'],
  meta_lead_id: ['meta_lead_id', 'leadgen_id'],
  responsable_email: ['responsable_email', 'asesora_email', 'gestora_email'],
  responsable_nombre: ['responsable_nombre', 'asesora_nombre', 'gestora_nombre', 'asesora', 'gestora'],
};

/** `Correo Electrónico` → `correo_electronico`. */
export function normalizarNombre(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function tieneValor(v) {
  if (v === undefined || v === null) return false;
  if (typeof v === 'object') return false;   // un objeto entero no es un correo ni un nombre
  return String(v).trim() !== '';
}

/**
 * Las rutas del envío que tienen valor: las de primer nivel y las de un objeto
 * anidado una vez (`data.email`), que es como lo mandan algunos escenarios.
 * Las de primer nivel van antes.
 */
function rutasConValor(payload) {
  const directas = [];
  const anidadas = [];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
  for (const [k, v] of Object.entries(payload)) {
    if (tieneValor(v)) directas.push({ ruta: k, nombre: normalizarNombre(k) });
    else if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [k2, v2] of Object.entries(v)) {
        if (tieneValor(v2)) anidadas.push({ ruta: `${k}.${k2}`, nombre: normalizarNombre(k2) });
      }
    }
  }
  return [...directas, ...anidadas];
}

/**
 * El `field_mapping` que se deduce de un envío por los nombres de sus campos.
 * Devuelve `{ destino: 'ruta' }`, el mismo formato que guarda el webhook, para
 * aplicarlo con `applyMapping` igual que uno escrito a mano.
 */
export function deducirMapeo(payload) {
  const rutas = rutasConValor(payload);
  const mapeo = {};
  for (const [destino, nombres] of Object.entries(NOMBRES_HABITUALES)) {
    for (const n of nombres) {
      const hit = rutas.find((r) => r.nombre === n);
      if (hit) { mapeo[destino] = hit.ruta; break; }
    }
  }
  return mapeo;
}

/** Lo que dice de dónde viene el prospecto. Nada de esto es un dato suyo ni decide a quién va. */
const CAMPOS_DE_ORIGEN = [
  'referrer', 'gclid', 'fbclid', 'ttclid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
  'meta_campaign_id', 'meta_adset_id', 'meta_ad_id', 'meta_lead_id', 'meta_form_id',
];

/** Todos los valores sueltos del envío, a cualquier nivel: `fields.utm_term.value` cuenta como `utm_term`. */
function valoresSueltos(nodo, nombre = '', nivel = 0, out = []) {
  if (nodo === null || nodo === undefined || nivel > 4) return out;
  if (typeof nodo === 'object') {
    if (Array.isArray(nodo)) return out;
    for (const [k, v] of Object.entries(nodo)) {
      const propio = normalizarNombre(k);
      valoresSueltos(v, ['value', 'raw_value'].includes(propio) && nombre ? nombre : propio, nivel + 1, out);
    }
    return out;
  }
  const v = String(nodo).trim();
  // «{{ad.id}}» sin sustituir no es un dato.
  if (v && !/\{\{.*\}\}/.test(v)) out.push({ nombre, valor: v, nivel });
  return out;
}

/**
 * El origen que trae un envío, esté o no en su mapeo. Un mapeo hecho a mano suele tener
 * el nombre, el correo y el curso, y todo lo demás se tiraba: el prospecto entraba como
 * de Meta (porque el escenario pone el canal) y sin campaña, conjunto ni anuncio.
 * Incluye la dirección que lleve UTM o clics, venga con el nombre de página que venga.
 */
export function origenDelEnvio(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
  const valores = valoresSueltos(payload).sort((a, b) => a.nivel - b.nivel);
  const buscar = (nombres, vale = () => true) => {
    for (const n of nombres) {
      const hit = valores.find((x) => x.nombre === n && vale(x.valor));
      if (hit) return hit.valor;
    }
    return null;
  };
  const out = {};
  for (const c of CAMPOS_DE_ORIGEN) {
    const v = buscar(NOMBRES_HABITUALES[c] || [c]);
    if (v) out[c] = v;
  }
  // `form_id` a secas es el formulario de la web, salvo que venga con el envío de Meta.
  if (!out.meta_form_id && out.meta_lead_id) {
    const form = buscar(['form_id']);
    if (form) out.meta_form_id = form;
  }
  const conRastro = buscar([...NOMBRES_HABITUALES.landing_url, ...NOMBRES_HABITUALES.referrer], traeRastro);
  if (conRastro) out.entrada = conRastro;
  return out;
}

/** ¿Parece una dirección web? («https://cl.fonoaprende.com/…» o «cl.fonoaprende.com/…»). */
function pareceUrl(v) {
  if (typeof v !== 'string') return false;
  const t = v.trim();
  if (!t || /\s/.test(t)) return false;
  return /^https?:\/\//i.test(t) || /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(t);
}

/**
 * La página del formulario dentro de un envío de Make, venga con el nombre que
 * venga (#221). Se usa cuando el mapeo del webhook no trae `landing_url`: así,
 * en cuanto Make mande la página, el prospecto entra con su país aunque nadie
 * toque el mapeo. Busca:
 *   · los nombres habituales (`landing_url`, `page_url`, «Page URL»…) en el
 *     primer nivel o en un objeto anidado una vez (`data.page_url`);
 *   · el formato de Elementor con «datos avanzados»: `meta.page_url.value`.
 * Solo devuelve algo que parezca una dirección web; si no, null.
 */
export function urlDeLaPagina(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const rutas = rutasConValor(payload);
  for (const n of NOMBRES_HABITUALES.landing_url) {
    for (const { ruta } of rutas.filter((r) => r.nombre === n)) {
      const valor = ruta.split('.').reduce((o, k) => (o == null ? o : o[k]), payload);
      if (pareceUrl(valor)) return String(valor).trim();
    }
  }
  const meta = payload.meta;
  if (meta && typeof meta === 'object') {
    for (const [k, v] of Object.entries(meta)) {
      if (normalizarNombre(k) !== 'page_url' || !v || typeof v !== 'object') continue;
      if (pareceUrl(v.value)) return String(v.value).trim();
    }
  }
  return null;
}

/** `true` si con este mapeo se puede crear un prospecto (correo o nombre). */
export function alcanzaParaCrear(mapeo) {
  return Boolean(mapeo && (mapeo.email || mapeo.nombre));
}
