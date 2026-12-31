/**
 * Lectura de los ajustes del MCP, en UN sitio.
 *
 * Antes cada módulo traía su copia (acceso, desbloqueo, alertas) y no
 * coincidían en si 0 valía o no. Ahora:
 *
 *   · enteroEnv(nombre, porDefecto)                → 0 o vacío = el valor por defecto
 *   · enteroEnv(nombre, porDefecto, { cero: true }) → 0 vale, y significa «apagado»
 *   · siNoEnv(nombre, porDefecto)                  → true/false, sí/no, 1/0
 *   · textoEnv(nombre, porDefecto)                 → el texto tal cual (correos, franjas)
 *
 * DE DÓNDE SALE CADA VALOR (#891, gemela de CRM#1277): primero lo puesto en la
 * pantalla (Conexión → MCP → Seguridad, tabla `mcp_ajustes`); si no, el `.env`,
 * que queda de reserva; y si tampoco, el valor de siempre. Lo de la pantalla
 * vive aquí en memoria (`ponerAjustesDePantalla`, que llama `mcp.ajustes.js` al
 * arrancar, cada minuto y al guardar), así que estas funciones siguen siendo
 * síncronas y nadie que las use ha tenido que cambiar.
 *
 * Se leen en cada llamada, no al arrancar: cambiar el .env y reiniciar basta, y
 * las pruebas pueden tocarlos.
 */

/** Lo puesto en la pantalla: nombre de la variable → texto. Vacío = nada. */
let deLaPantalla = new Map();

/** Lo llama `mcp.ajustes.js` con lo que hay en `mcp_ajustes`. */
export function ponerAjustesDePantalla(filas) {
  deLaPantalla = new Map(Object.entries(filas || {}).map(([k, v]) => [k, String(v)]));
}

/** El texto de un ajuste en la pantalla, o undefined. */
export const enLaPantalla = (nombre) => deLaPantalla.get(nombre);

/** El texto que vale: el de la pantalla o, si no hay, el del `.env`. */
function bruto(nombre) {
  const p = deLaPantalla.get(nombre);
  return p !== undefined ? p : process.env[nombre];
}

export function enteroEnv(nombre, porDefecto, { cero = false } = {}) {
  const v = bruto(nombre);
  if (v === undefined || String(v).trim() === '') return porDefecto;
  const n = parseInt(v, 10);
  if (!Number.isInteger(n) || n < 0) return porDefecto;
  if (n === 0 && !cero) return porDefecto;
  return n;
}

const SI = ['1', 'true', 'si', 'sí', 'yes', 'on'];
const NO = ['0', 'false', 'no', 'off'];

export function siNoEnv(nombre, porDefecto) {
  const v = String(bruto(nombre) ?? '').trim().toLowerCase();
  if (SI.includes(v)) return true;
  if (NO.includes(v)) return false;
  return porDefecto;
}

export function textoEnv(nombre, porDefecto = '') {
  const v = bruto(nombre);
  return v === undefined ? porDefecto : String(v);
}
