/*
  UNA LLAMADA A LA VEZ POR EXTENSIÓN (Diego, 23/12/2026).

  La extensión (la 100) es de todo el equipo. Mientras una persona llama, la línea es suya
  y a las demás el teléfono les dice que esperen.

  En memoria a propósito: la API es un solo proceso, así dos personas que pulsan a la vez
  no se cuelan, y si se reinicia a mitad de una llamada, el siguiente «sigo» la recupera.
  Quien llama avisa cada 20 s; si deja de avisar (cerró el navegador, se fue la luz), la
  línea queda libre sola.
*/
export const SIN_NOTICIAS_MS = 75_000;
const lineas = new Map(); // «cuenta|extensión» → { userId, nombre, desde, visto }

const viva = (clave, ahora) => {
  const l = lineas.get(clave);
  if (l && ahora - l.visto > SIN_NOTICIAS_MS) { lineas.delete(clave); return null; }
  return l || null;
};

/** Quién está llamando por esa línea y cuántos segundos lleva; null si está libre o es la propia persona. */
export function quienLlama(clave, userId, ahora = Date.now()) {
  const l = viva(clave, ahora);
  return l && l.userId !== userId ? { nombre: l.nombre, segundos: Math.floor((ahora - l.desde) / 1000) } : null;
}

/** Coge la línea, o la mantiene si ya era suya. Devuelve quién la tiene si es de otra persona. */
export function cogerLinea(clave, { userId, nombre, nueva = false }, ahora = Date.now()) {
  const otra = quienLlama(clave, userId, ahora);
  if (otra) return otra;
  const mia = lineas.get(clave);
  lineas.set(clave, { userId, nombre, desde: mia && !nueva ? mia.desde : ahora, visto: ahora });
  return null;
}

/** La suelta quien la tiene; la de otra persona no se toca. */
export function soltarLinea(clave, userId) {
  if (lineas.get(clave)?.userId === userId) lineas.delete(clave);
}
