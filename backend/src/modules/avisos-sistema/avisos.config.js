import { query, getClient } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';

/**
 * Lectura de los avisos del sistema, en UN sitio (gemela de CRM#1275).
 *
 * `textoAviso(nombre, porDefecto, { env })` → el texto tal cual (listas de correos).
 * `avisoActivo(nombre, porDefecto, { env })` → el sí/no de un aviso de tipo 'booleano'.
 *
 * DE DÓNDE SALE CADA VALOR: primero lo puesto en la pantalla (Configuración →
 * «Avisos del sistema», tabla `avisos_sistema`); si no, el `.env` (o el `env`
 * que pase quien llama, para las pruebas), que queda de reserva; y si
 * tampoco, `porDefecto` (normalmente vacío: «no sale nada», como hoy).
 *
 * Lo de la pantalla vive aquí en memoria (`ponerAjustesDePantalla`, que llama
 * `avisos.ajustes.js` al arrancar, cada minuto y al guardar), así que esta
 * función sigue siendo síncrona: quien la usa (Brevo, suscripciones, el freno
 * de correos) no tiene que esperar a la base en cada correo.
 */

let deLaPantalla = new Map();

/** Lo llama `avisos.ajustes.js` con lo que hay en `avisos_sistema`. */
export function ponerAjustesDePantalla(filas) {
  deLaPantalla = new Map(Object.entries(filas || {}).map(([k, v]) => [k, String(v)]));
}

/** El texto de un aviso en la pantalla, o undefined. */
export const enLaPantalla = (nombre) => deLaPantalla.get(nombre);

/** El texto que vale: el de la pantalla, el del `.env`/`env`, o `porDefecto`. */
export function textoAviso(nombre, porDefecto = '', { env = process.env } = {}) {
  const p = deLaPantalla.get(nombre);
  if (p !== undefined && p !== '') return p;
  const v = env[nombre];
  return v === undefined || v === '' ? porDefecto : String(v);
}

/**
 * El sí/no de un aviso de tipo 'booleano' (avisos.ajustes.js lo guarda como
 * texto 'true'/'false'): pantalla, `.env`/`env`, o `porDefecto`.
 */
export function avisoActivo(nombre, porDefecto = false, { env = process.env } = {}) {
  const p = deLaPantalla.get(nombre);
  if (p !== undefined && p !== '') return p === 'true';
  const v = env[nombre];
  return v === undefined || v === '' ? porDefecto : String(v) === 'true';
}
