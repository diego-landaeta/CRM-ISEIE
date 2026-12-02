/**
 * A dónde se vuelve después de entrar (CRM#1256 / CRM-ISEIE#874).
 *
 * Quien abre un enlace con filtros (`/ventas?gestora=3&desde=…#tabla`) sin
 * sesión pasa por el login. Antes solo se guardaba el `pathname`: al entrar
 * perdía `?…` y `#…`, es decir, los filtros. Ahora se vuelve a la dirección
 * entera.
 *
 * Solo direcciones del propio CRM, relativas a la raíz del router: empieza por
 * una sola `/` y, resuelta contra un origen inventado, se queda en él. Esto
 * descarta `https://otro.com`, `//otro.com`, `/<barra invertida>otro.com` y `javascript:…`, que
 * convertirían el login en una redirección abierta.
 */

const ORIGEN_FALSO = 'http://crm.invalid';
const BARRA_INVERTIDA = String.fromCharCode(92);

function tieneControl(texto: string): boolean {
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    if (c <= 0x1f || c === 0x7f) return true;
  }
  return false;
}

type Direccion = string | { pathname?: string; search?: string; hash?: string } | null | undefined;

/** `from` puede ser el `location` del router o una cadena (parámetro `?volver=`). */
function aCadena(from: Direccion): string | null {
  if (!from) return null;
  if (typeof from === 'string') return from;
  if (typeof from.pathname !== 'string') return null;
  return `${from.pathname}${from.search || ''}${from.hash || ''}`;
}

/**
 * La dirección completa a la que volver, o `porDefecto` si no es una dirección
 * interna segura (o si es el propio login, que dejaría al usuario dando vueltas).
 */
export function direccionDeVuelta(from: Direccion, porDefecto = '/'): string {
  const cadena = aCadena(from);
  if (!cadena) return porDefecto;
  // Una sola barra inicial; nada de `//host`, de barra invertida ni de
  // caracteres de control (los navegadores quitan tabuladores y saltos, y
  // `/<tab>/otro.com` acaba siendo `//otro.com`).
  if (cadena[0] !== '/' || cadena[1] === '/') return porDefecto;
  if (cadena.includes(BARRA_INVERTIDA) || tieneControl(cadena)) return porDefecto;
  let url: URL;
  try {
    url = new URL(cadena, ORIGEN_FALSO);
  } catch {
    return porDefecto;
  }
  if (url.origin !== ORIGEN_FALSO) return porDefecto;
  if (url.pathname === '/login' || url.pathname.startsWith('/login/')) return porDefecto;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Lo que lleva el login: el estado del router y, si se recarga, `?volver=`. */
export function volverDelLogin(
  state: { from?: Direccion } | null | undefined,
  search: string,
  porDefecto = '/',
): string {
  const delEstado = direccionDeVuelta(state?.from, '');
  if (delEstado) return delEstado;
  return direccionDeVuelta(new URLSearchParams(search).get('volver'), porDefecto);
}
