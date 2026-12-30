import { autoMap } from '../forms/field-aliases.js';

/** Las reglas de la revisión, sin base ni red. */
export const normalizarCorreo = (v) => String(v ?? '').trim().toLowerCase();

const aplanar = (payload) => {
  const p = payload && typeof payload === 'object' ? payload : {};
  if (!p.fields || typeof p.fields !== 'object' || Array.isArray(p.fields)) return p;
  return { ...p, ...Object.fromEntries(Object.entries(p.fields).map(([k, v]) => [k, v?.value ?? v])) };
};
const enRuta = (obj, ruta) => String(ruta).split('.').reduce((a, k) => (a == null ? undefined : a[k]), obj);

/** El correo de un envío, buscado como lo busca la entrada del formulario; '' si no trae. */
export function correoDelEnvio(payload, mapping = {}) {
  const p = aplanar(payload);
  const def = mapping?.email;
  const rutas = typeof def === 'string' ? [def] : Array.isArray(def) ? def : (def?.sources || []);
  const puesto = rutas.map((r) => enRuta(p, r)).find((v) => v !== undefined && v !== null && v !== '');
  return normalizarCorreo(puesto ?? autoMap(p).email);
}

/** «https://web/ruta/?x=1» o «/Ruta/» → «/ruta». '' si no se entiende. */
export function rutaDePagina(valor) {
  const texto = String(valor ?? '').trim();
  if (!texto) return '';
  try {
    const { pathname } = new URL(texto, 'https://x.invalid');
    return decodeURIComponent(pathname).toLowerCase().replace(/\/+$/, '') || '/';
  } catch { return ''; }
}

const DE_PAGINA = /page|landing|url|p[aá]gina/i;
const DE_PROCEDENCIA = /referr?er/i;

/**
 * La página del envío. La procedencia (`referrer`) solo si no viene otra cosa: es la
 * página anterior, y quitaría el envío de un alumno que venía de una página excluida.
 */
export function paginaDelEnvio(payload) {
  const p = aplanar(payload);
  const urls = Object.entries({ ...p, ...(p.meta && typeof p.meta === 'object' ? aplanar({ fields: p.meta }) : {}) })
    .filter(([k, v]) => k !== 'fields' && typeof v === 'string' && /^(https?:\/\/|\/)/i.test(v));
  const de = (si) => urls.find(([k]) => si(k))?.[1];
  return rutaDePagina(de((k) => DE_PAGINA.test(k) && !DE_PROCEDENCIA.test(k)) ?? de((k) => DE_PROCEDENCIA.test(k)));
}

/** Los nombres con los que la web llama a su formulario. */
export function formulariosWeb(payload) {
  const p = payload && typeof payload === 'object' ? payload : {};
  return [p._form_name, p._form_id, p.form_name, p.form_id].filter((v) => typeof v === 'string' || typeof v === 'number').map(normalizarCorreo);
}

/** ¿Este envío está excluido por su página o por el formulario de la web? */
export function envioExcluido(payload, exclusiones = []) {
  if (!exclusiones.length) return false;
  const pagina = paginaDelEnvio(payload);
  const nombres = formulariosWeb(payload);
  return exclusiones.some((e) => (e.tipo === 'pagina' && pagina && (pagina === e.valor || pagina.startsWith(`${e.valor}/`)))
    || (e.tipo === 'formulario_web' && nombres.includes(e.valor)));
}

/**
 * Los errores que siguen siéndolo: sin un envío bueno posterior del mismo correo y sin
 * una ficha creada después con él. `entradas`: Map correo → fecha (ms) de lo último que entró.
 */
export const sinResolver = (errores, entradas) => errores.filter((e) => {
  const entro = e.correo ? entradas.get(e.correo) : undefined;
  return entro === undefined || entro < new Date(e.created_at).getTime();
});

/** Lo contado y lo nuevo desde la última marca: `items` son `{ id, created_at }`. */
export function resumir(items, marca) {
  const nuevos = items.filter((i) => Number(i.id) > Number(marca?.id || 0));
  const primera = (l) => (l.length ? new Date(Math.min(...l.map((i) => new Date(i.created_at).getTime()))).toISOString() : null);
  return {
    cuantas: items.length, desde: primera(items), nuevas: nuevos.length, desde_nuevas: primera(nuevos),
    marca: { id: Math.max(...items.map((i) => Number(i.id))) },
  };
}
