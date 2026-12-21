import crypto from 'node:crypto';

/**
 * La firma del webhook de Meta (X-Hub-Signature-256).
 *
 * Meta firma CADA webhook con un HMAC-SHA256 del cuerpo EN CRUDO usando el
 * App Secret. Sin esto, esta ruta —que va antes del verifyToken, porque la
 * llama Meta, no un navegador— dejaría que cualquiera que supiera la dirección
 * metiera mensajes inventados en la conversación de una gestora. Es el mismo
 * agujero que ya cuidamos en el webhook de Stripe y en el de Evolution.
 *
 * La comparación es en tiempo constante, para no filtrar la firma byte a byte.
 */
export function firmaValida(cuerpoCrudo, cabecera, appSecret) {
  if (!appSecret) return false;
  const recibida = String(cabecera || '');
  if (!recibida.startsWith('sha256=')) return false;
  const buf = Buffer.isBuffer(cuerpoCrudo) ? cuerpoCrudo : Buffer.from(String(cuerpoCrudo || ''), 'utf8');
  const esperada = 'sha256=' + crypto.createHmac('sha256', appSecret).update(buf).digest('hex');
  const a = Buffer.from(recibida);
  const b = Buffer.from(esperada);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
