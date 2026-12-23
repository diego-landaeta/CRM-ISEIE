import { instanciaDe } from './whatsapp-cloud.config.js';

/**
 * Traduce un webhook de la API oficial de Meta al MISMO formato que ya entiende
 * `chat.service.recibir()` (el que manda Evolution). Así los mensajes de la API
 * oficial se guardan por el camino de siempre: antiduplicados, cruce con el
 * lead por teléfono, adjuntos, el doble tic… sin reescribir nada de eso.
 *
 * Es una función PURA: no toca ni la red ni la base. Por eso se puede probar
 * sola con cuerpos inventados, que es como está probada.
 *
 * Cada mensaje sale como un «messages.upsert»; cada estado (entregado/leído),
 * como un «messages.update». Los mensajes con adjunto llevan `_cloud` con el id
 * del fichero en Meta, para que el controlador lo baje por Graph después (la
 * cola de Evolution no sirve para la API oficial y no se toca).
 *
 * `origen: 'app'` hace que `recibir` NO llame a Evolution para la foto, el grupo
 * ni el adjunto: aquí no hay puente que preguntar.
 */

function textoDeInteractivo(m) {
  const i = m.interactive || {};
  return i.button_reply?.title || i.list_reply?.title || i.nfm_reply?.name || null;
}

/** Un mensaje de Meta → el envoltorio estilo Baileys que espera `recibir`. */
export function mensajeABaileys(m) {
  const tipo = m.type;
  switch (tipo) {
    case 'text':
      return { message: { conversation: m.text?.body || '' } };
    case 'button':
      return { message: { conversation: m.button?.text || '' } };
    case 'interactive':
      return { message: { conversation: textoDeInteractivo(m) || '[respuesta]' } };
    case 'image':
      return {
        message: { imageMessage: { caption: m.image?.caption || '', mimetype: m.image?.mime_type || 'image/jpeg' } },
        _cloud: { mediaId: m.image?.id, mime: m.image?.mime_type || 'image/jpeg', nombre: null, tipo: 'imagen' },
      };
    case 'document':
      return {
        message: { documentMessage: { caption: m.document?.caption || '', fileName: m.document?.filename || null, mimetype: m.document?.mime_type || 'application/octet-stream' } },
        _cloud: { mediaId: m.document?.id, mime: m.document?.mime_type || 'application/octet-stream', nombre: m.document?.filename || null, tipo: 'documento' },
      };
    case 'audio': {
      const a = m.audio || {};
      return {
        message: { audioMessage: { mimetype: a.mime_type || 'audio/ogg', ptt: Boolean(a.voice) } },
        _cloud: { mediaId: a.id, mime: a.mime_type || 'audio/ogg', nombre: null, tipo: 'audio' },
      };
    }
    case 'video':
      return {
        message: { videoMessage: { caption: m.video?.caption || '', mimetype: m.video?.mime_type || 'video/mp4' } },
        _cloud: { mediaId: m.video?.id, mime: m.video?.mime_type || 'video/mp4', nombre: null, tipo: 'video' },
      };
    case 'sticker':
      return {
        message: { stickerMessage: { mimetype: m.sticker?.mime_type || 'image/webp' } },
        _cloud: { mediaId: m.sticker?.id, mime: m.sticker?.mime_type || 'image/webp', nombre: null, tipo: 'sticker' },
      };
    case 'location': {
      const l = m.location || {};
      const donde = (l.latitude != null && l.longitude != null) ? `${l.latitude},${l.longitude}` : '';
      return { message: { conversation: `📍 Ubicación${l.name ? ` · ${l.name}` : ''}${donde ? ` (${donde})` : ''}` } };
    }
    case 'contacts':
      return { message: { conversation: '👤 Contacto compartido' } };
    case 'reaction':
      // Una reacción (emoji sobre un mensaje). Como en Evolution, es ruido para
      // la lista: no abre ni cambia una conversación. Se descarta.
      return null;
    default:
      return { message: { conversation: `[${tipo || 'mensaje'}]` } };
  }
}

/**
 * El webhook entero de Meta → lista de cuerpos estilo Evolution.
 * @returns {{cuerpos: object[], avisos: string[]}}
 */
export function traducir(webhook, cfg) {
  const cuerpos = [];
  const avisos = [];
  const entradas = Array.isArray(webhook?.entry) ? webhook.entry : [];

  for (const entrada of entradas) {
    const cambios = Array.isArray(entrada?.changes) ? entrada.changes : [];
    for (const cambio of cambios) {
      if (cambio?.field && cambio.field !== 'messages') continue;
      const value = cambio?.value || {};
      const phoneNumberId = value?.metadata?.phone_number_id || null;
      const instancia = instanciaDe(phoneNumberId, cfg);
      if (!instancia) {
        avisos.push(`sin instancia para phone_number_id ${phoneNumberId || '(ninguno)'}`);
      }

      // wa_id → nombre de perfil, para rellenar pushName.
      const nombres = {};
      for (const c of (value.contacts || [])) {
        if (c?.wa_id) nombres[String(c.wa_id)] = c.profile?.name || null;
      }

      for (const m of (value.messages || [])) {
        const env = mensajeABaileys(m);
        if (!env) continue;  // reacciones y demás ruido
        const de = String(m.from || '').replace(/[^0-9]/g, '');
        if (!de) { avisos.push('mensaje sin remitente'); continue; }
        cuerpos.push({
          instance: instancia,
          origen: 'app',            // no viene de Evolution: no se le pregunta nada al puente
          event: 'messages.upsert',
          _cloud: env._cloud || null,
          data: {
            key: { remoteJid: `${de}@s.whatsapp.net`, fromMe: false, id: m.id || null },
            pushName: nombres[de] || null,
            messageTimestamp: Number(m.timestamp) || Math.floor(Date.now() / 1000),
            message: env.message,
          },
        });
      }

      for (const s of (value.statuses || [])) {
        const estado = String(s?.status || '').toLowerCase();
        // Meta: sent, delivered, read, failed. Se traduce al texto que entiende
        // `acuse` (DELIVERY/READ/FAILED). «sent» no cambia nada: ya está «enviado».
        const comoEvolution = estado === 'delivered' ? 'DELIVERY_ACK'
          : estado === 'read' ? 'READ'
          : estado === 'failed' ? 'FAILED'
          : null;
        if (!comoEvolution) continue;
        cuerpos.push({
          instance: instancia,
          origen: 'app',
          event: 'messages.update',
          data: { key: { id: s.id || null }, status: comoEvolution },
        });
      }
    }
  }

  return { cuerpos, avisos };
}
