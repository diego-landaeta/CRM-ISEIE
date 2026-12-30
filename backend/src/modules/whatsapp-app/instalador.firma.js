import crypto from 'node:crypto';

/**
 * Enlace firmado para bajar el instalador de la app de WhatsApp.
 *
 * La pantalla lo pedía con la sesión y juntaba los 120 MB en memoria antes de
 * guardar nada: durante un minuto el botón parecía muerto, la gente lo pulsaba
 * varias veces o recargaba, y la descarga se perdía (30/12). Lo tiene que bajar
 * el NAVEGADOR, con su barra de progreso, y el navegador no manda la cabecera
 * Authorization: el permiso viaja en la dirección, firmado y con caducidad.
 */
const VALIDEZ_SEGUNDOS = 15 * 60;

function calcular(exp) {
  const clave = process.env.JWT_SECRET;
  if (!clave) throw new Error('Falta JWT_SECRET: no se puede firmar la descarga');
  return crypto.createHmac('sha256', clave).update(`whatsapp-app:instalador:${exp}`).digest('base64url');
}

/** La parte de la dirección que lleva la firma: `exp=…&sig=…`. */
export function firmaDelInstalador(ahora = Date.now()) {
  const exp = Math.floor(ahora / 1000) + VALIDEZ_SEGUNDOS;
  return `exp=${exp}&sig=${calcular(exp)}`;
}

/** ¿Vale esta firma ahora? Comparación en tiempo constante. */
export function firmaDelInstaladorValida({ exp, sig } = {}, ahora = Date.now()) {
  const caduca = Number(exp);
  if (!sig || !Number.isInteger(caduca) || caduca * 1000 < ahora) return false;
  const esperada = Buffer.from(calcular(caduca), 'utf8');
  const recibida = Buffer.from(String(sig), 'utf8');
  return esperada.length === recibida.length && crypto.timingSafeEqual(esperada, recibida);
}
