import { logger } from '../../shared/utils/logger.js';
import { config, listaParaRecibir } from './whatsapp-cloud.config.js';
import { firmaValida } from './whatsapp-cloud.firma.js';
import { traducir } from './whatsapp-cloud.traductor.js';
import { descargarMedia } from './whatsapp-cloud.client.js';
import { guardarAdjunto, adjuntarMedia } from './whatsapp-cloud.model.js';
import * as chat from '../whatsapp/chat.service.js';

/**
 * El webhook de la API oficial de WhatsApp (Cloud API de Meta).
 *
 * GET  = la verificación de alta: Meta manda un reto y hay que devolverlo tal
 *        cual, pero solo si el verify_token coincide.
 * POST = los mensajes y los acuses, firmados. Se traduce al formato de Evolution
 *        y se guardan por el camino de siempre (`chat.recibir`).
 */

// ── Alta del webhook (GET) ───────────────────────────────────────────────────
export function verificar(req, res) {
  const cfg = config();
  const modo = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const reto = req.query['hub.challenge'];
  if (modo === 'subscribe' && cfg.verifyToken && token === cfg.verifyToken) {
    logger.info('WhatsApp Cloud: webhook verificado');
    return res.status(200).type('text/plain').send(String(reto ?? ''));
  }
  logger.warn('WhatsApp Cloud: verificación rechazada (verify_token no coincide)');
  return res.sendStatus(403);
}

// ── Mensajes y acuses (POST) ─────────────────────────────────────────────────
export async function webhook(req, res) {
  const cfg = config();

  // La firma es OBLIGATORIA en producción, como en el webhook de Evolution. Sin
  // App Secret, cualquiera que supiera la dirección metería mensajes inventados
  // en la conversación de una gestora.
  if (!cfg.appSecret) {
    if (process.env.NODE_ENV === 'production') {
      logger.error('WhatsApp Cloud: falta WA_CLOUD_APP_SECRET — se rechaza el webhook');
      return res.status(503).json({ success: false, error: 'Webhook sin configurar' });
    }
    logger.warn('WhatsApp Cloud: webhook SIN App Secret (solo aceptable fuera de producción)');
  } else if (!firmaValida(req.body, req.get('x-hub-signature-256'), cfg.appSecret)) {
    logger.warn({ ip: req.ip }, 'WhatsApp Cloud: firma incorrecta');
    return res.sendStatus(401);
  }

  let cuerpo;
  try {
    cuerpo = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : (req.body || '{}'));
  } catch {
    return res.sendStatus(400);
  }

  const { cuerpos, avisos } = traducir(cuerpo, cfg);
  for (const a of avisos) logger.warn(`WhatsApp Cloud: ${a}`);

  // Se guardan los mensajes (es rápido, son escrituras en la base) y se anota
  // qué adjuntos hay que bajar después, para no hacer esperar a Meta.
  const adjuntosPendientes = [];
  for (const b of cuerpos) {
    try {
      const r = await chat.recibir(b);
      if (b._cloud?.mediaId && r?.guardado && !r?.duplicado) {
        adjuntosPendientes.push({ instancia: b.instance, waId: b.data?.key?.id, ...b._cloud });
      }
    } catch (err) {
      logger.error({ err: err.message }, 'WhatsApp Cloud: fallo guardando un mensaje');
    }
  }

  // A Meta se le contesta ya: si tarda, reintenta y duplica. Los adjuntos se
  // bajan después, sin bloquear la respuesta.
  res.json({ success: true });
  if (adjuntosPendientes.length) bajarAdjuntos(adjuntosPendientes);
}

async function bajarAdjuntos(lista) {
  for (const a of lista) {
    try {
      const bin = await descargarMedia(a.mediaId);
      if (!bin) continue;
      const { ruta } = await guardarAdjunto({
        instancia: a.instancia, buffer: bin.buffer, mime: bin.mime || a.mime, nombreOriginal: a.nombre,
      });
      await adjuntarMedia(a.waId, { ruta, mime: bin.mime || a.mime, nombreArchivo: a.nombre });
      logger.info({ waId: a.waId, tipo: a.tipo }, 'WhatsApp Cloud: adjunto guardado');
    } catch (err) {
      logger.error({ err: err.message, waId: a.waId }, 'WhatsApp Cloud: fallo con un adjunto');
    }
  }
}

// ── Estado para el panel (GET, con sesión) ───────────────────────────────────
export function estado(_req, res) {
  const cfg = config();
  // Nunca se devuelven los secretos. Solo si están puestos y la dirección que
  // hay que pegar en Meta.
  res.json({
    success: true,
    data: {
      listo: listaParaRecibir(cfg),
      verify_token_puesto: Boolean(cfg.verifyToken),
      app_secret_puesto: Boolean(cfg.appSecret),
      token_puesto: Boolean(cfg.token),
      lineas: Object.keys(cfg.mapaInstancias).length || (cfg.instanciaUnica ? 1 : 0),
      ruta_webhook: '/api/whatsapp-cloud/webhook',
    },
  });
}
