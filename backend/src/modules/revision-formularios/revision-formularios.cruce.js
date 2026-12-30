import crypto from 'node:crypto';
import { comprobarDestino } from '../webhooks-salientes/webhooks-salientes.red.js';
import { normalizarCorreo } from './revision-formularios.reglas.js';

/**
 * EL CRUCE CON LA WEB. El CRM pregunta y la web contesta solo cuántos envíos tuvo y la
 * huella de cada correo; nunca un correo, un nombre ni un teléfono.
 *
 *   Petición   POST, JSON { version, desde, hasta, formularios } (segundos).
 *              X-Crm-Fecha, X-Crm-Nonce y X-Crm-Firma = HMAC(clave, "peticion.fecha.nonce.cuerpo").
 *              La web la rechaza pasados 5 minutos o si el nonce se repite.
 *   Respuesta  JSON { version, recuento, sin_correo, huellas, firma }, con
 *              firma = HMAC(clave, "respuesta.nonce.recuento.sin_correo.huellas,con,comas").
 *   Huella     HMAC(clave, "correo.<correo en minúsculas y sin espacios>").
 *
 * Todo HMAC-SHA256 en hexadecimal. El otro lado: docs/ejemplos/crm-revision-formularios.php.
 */
const LIMITE_MS = 15_000;
const MAX_BYTES = 1_000_000;

const hmac = (clave, texto) => crypto.createHmac('sha256', clave).update(texto, 'utf8').digest('hex');
export const huellaDe = (clave, correo) => hmac(clave, `correo.${normalizarCorreo(correo)}`);
export const firmarPeticion = (clave, { fecha, nonce, cuerpo }) => hmac(clave, `peticion.${fecha}.${nonce}.${cuerpo}`);
export const firmarRespuesta = (clave, { nonce, recuento, sin_correo: sinCorreo, huellas }) =>
  hmac(clave, `respuesta.${nonce}.${recuento}.${sinCorreo}.${huellas.join(',')}`);

/** Un fallo con una frase que sí se puede enseñar. */
export class ErrorDeCruce extends Error {}

const MOTIVOS = {
  401: 'la web no acepta la firma (revisa la clave y la hora del servidor)',
  403: 'la web ha rechazado la petición',
  404: 'la web no tiene puesto el complemento, o la dirección no es esa',
  503: 'la web no puede leer sus envíos (falta la clave o Elementor)',
};
const cuenta = (n) => Number.isInteger(n) && n >= 0;

export async function preguntarALaWeb({ url, clave, desde, hasta, formularios = [] }) {
  try { await comprobarDestino(url); } catch { throw new ErrorDeCruce('la dirección de la web no vale o no se encuentra'); }
  const fecha = Math.floor(Date.now() / 1000);
  const nonce = crypto.randomBytes(16).toString('hex');
  const cuerpo = JSON.stringify({
    version: 1, desde: Math.floor(desde / 1000), hasta: Math.floor(hasta / 1000), formularios,
  });
  let texto;
  try {
    const res = await fetch(url, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(LIMITE_MS), body: cuerpo,
      headers: {
        'Content-Type': 'application/json', Accept: 'application/json',
        'X-Crm-Fecha': String(fecha), 'X-Crm-Nonce': nonce, 'X-Crm-Firma': firmarPeticion(clave, { fecha, nonce, cuerpo }),
      },
    });
    if (res.status !== 200) throw new ErrorDeCruce(MOTIVOS[res.status] || `la web ha contestado con un error (${res.status})`);
    texto = await res.text();
  } catch (err) {
    if (err instanceof ErrorDeCruce) throw err;
    throw new ErrorDeCruce(err?.name === 'TimeoutError' ? 'la web ha tardado demasiado en contestar' : 'no se ha podido conectar con la web');
  }
  let r = null;
  try { if (texto.length <= MAX_BYTES) r = JSON.parse(texto); } catch { /* se dice abajo */ }
  const bien = r && r.version === 1 && cuenta(r.recuento) && cuenta(r.sin_correo)
    && Array.isArray(r.huellas) && r.huellas.every((h) => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h))
    && typeof r.firma === 'string' && /^[0-9a-f]{64}$/.test(r.firma);
  if (!bien) throw new ErrorDeCruce('la respuesta de la web no se entiende');
  if (!crypto.timingSafeEqual(Buffer.from(r.firma, 'hex'), Buffer.from(firmarRespuesta(clave, { ...r, nonce }), 'hex'))) {
    throw new ErrorDeCruce('la respuesta de la web no viene bien firmada');
  }
  return { recuento: r.recuento, huellas: [...new Set(r.huellas)] };
}
