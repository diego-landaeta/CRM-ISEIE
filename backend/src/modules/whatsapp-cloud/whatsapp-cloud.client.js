import { config } from './whatsapp-cloud.config.js';
import { logger } from '../../shared/utils/logger.js';

/**
 * El cliente de Graph (la API de Meta). Dos cosas:
 *   - bajar un adjunto a partir de su id (los mensajes con foto/pdf/audio solo
 *     traen un id; el fichero se pide aparte, con el token);
 *   - enviar un texto (listo para cuando la gestora conteste desde el CRM por la
 *     API oficial; de momento el envío sigue por el camino actual).
 */

async function pedir(url, opciones) {
  const res = await fetch(url, opciones);
  if (!res.ok) {
    const cuerpo = await res.text().catch(() => '');
    throw new Error(`Graph ${res.status}: ${cuerpo.slice(0, 300)}`);
  }
  return res;
}

/**
 * Baja un adjunto por su id de Meta. Dos pasos: primero se pide la URL temporal,
 * luego se baja de ella (las dos con el token).
 * @returns {Promise<{buffer: Buffer, mime: string} | null>}
 */
export async function descargarMedia(mediaId, cfg = config()) {
  if (!mediaId) return null;
  if (!cfg.token) { logger.warn('WhatsApp Cloud: falta WA_CLOUD_TOKEN, no se baja el adjunto'); return null; }
  try {
    const metaRes = await pedir(`${cfg.graph}/${mediaId}`, {
      headers: { Authorization: `Bearer ${cfg.token}` },
    });
    const meta = await metaRes.json();
    if (!meta?.url) return null;
    const binRes = await pedir(meta.url, { headers: { Authorization: `Bearer ${cfg.token}` } });
    const buffer = Buffer.from(await binRes.arrayBuffer());
    return { buffer, mime: meta.mime_type || 'application/octet-stream' };
  } catch (err) {
    logger.error({ err: err.message, mediaId }, 'WhatsApp Cloud: fallo bajando el adjunto');
    return null;
  }
}

/**
 * Envía un texto por la API oficial. `phoneNumberId` es la línea del CRM desde
 * la que se escribe; `to`, el número del cliente en dígitos.
 */
export async function enviarTexto({ phoneNumberId, to, texto }, cfg = config()) {
  if (!cfg.token) throw new Error('WhatsApp Cloud: falta WA_CLOUD_TOKEN');
  const res = await pedir(`${cfg.graph}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: texto } }),
  });
  const r = await res.json();
  return { waId: r?.messages?.[0]?.id || null };
}
