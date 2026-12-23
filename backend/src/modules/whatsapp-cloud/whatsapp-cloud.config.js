/**
 * La configuración de la API oficial de WhatsApp (WhatsApp Business Platform,
 * la «Cloud API» de Meta).
 *
 * Por qué esta vía y no leer el WhatsApp del ordenador de la gestora: esa otra
 * forma obliga a descifrar el almacén local de WhatsApp —saltándose su cifrado—
 * y a copiar a un servidor los mensajes que los clientes le escriben, sin que
 * ellos lo consientan. Eso va contra las condiciones de WhatsApp y contra el
 * RGPD, y además se rompe en cuanto WhatsApp cambia el formato. Con la API
 * oficial es el propio WhatsApp quien nos entrega los mensajes del número de
 * empresa por un webhook, con base legal y sin descifrar nada.
 *
 * Se configura por variables de entorno, igual que el webhook de Evolution
 * (EVOLUTION_WEBHOOK_SECRET). Son secretos de infraestructura, no datos que
 * toque una gestora. Un panel en el frontal queda como mejora posterior.
 *
 *   WA_CLOUD_VERIFY_TOKEN  El texto que Meta devuelve al dar de alta el webhook.
 *   WA_CLOUD_APP_SECRET    El «App Secret» de la app de Meta. Con él se firma
 *                          cada webhook (cabecera X-Hub-Signature-256).
 *   WA_CLOUD_TOKEN         El token de acceso para bajar los adjuntos por Graph
 *                          y (más adelante) enviar.
 *   WA_CLOUD_GRAPH         La base de Graph. Por defecto graph.facebook.com/v21.0
 *   WA_CLOUD_INSTANCIAS    De qué número del CRM es cada línea de Meta. Es un
 *                          JSON { "<phone_number_id>": "<instancia>" }. Si solo
 *                          hay una línea, vale WA_CLOUD_INSTANCIA a secas.
 */

export function config(env = process.env) {
  let mapa = {};
  if (env.WA_CLOUD_INSTANCIAS) {
    try { mapa = JSON.parse(env.WA_CLOUD_INSTANCIAS); } catch { mapa = {}; }
  }
  return {
    verifyToken: env.WA_CLOUD_VERIFY_TOKEN || '',
    appSecret: env.WA_CLOUD_APP_SECRET || '',
    token: env.WA_CLOUD_TOKEN || '',
    graph: (env.WA_CLOUD_GRAPH || 'https://graph.facebook.com/v21.0').replace(/\/+$/, ''),
    instanciaUnica: env.WA_CLOUD_INSTANCIA || '',
    mapaInstancias: mapa,
  };
}

/** De qué número del CRM (instancia) es un phone_number_id de Meta. */
export function instanciaDe(phoneNumberId, cfg = config()) {
  if (phoneNumberId && cfg.mapaInstancias[phoneNumberId]) return cfg.mapaInstancias[phoneNumberId];
  return cfg.instanciaUnica || null;
}

/** ¿Está lo mínimo para atender el webhook? (verificación + firma) */
export function listaParaRecibir(cfg = config()) {
  return Boolean(cfg.verifyToken && cfg.appSecret);
}
