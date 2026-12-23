import crypto from 'node:crypto';
import { query } from '../../shared/config/db.js';
import { saveLocal } from '../../shared/services/localStorage.service.js';
import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';
import * as chat from '../whatsapp/chat.service.js';
import { guardarAdjunto } from '../whatsapp/chat.model.js';
import { instanciaDe } from '../whatsapp/evolution.client.js';
import * as evolution from '../whatsapp/evolution.client.js';
import * as politica from '../whatsapp/politica.js';
import { apuntarConsentimiento } from '../whatsapp/chat.model.js';
import { enUtf8, extensionDe } from '../whatsapp/media.service.js';
import { porQueNoUsa } from '../whatsapp/roles.js';
import { comprobarCredenciales } from '../auth/auth.service.js';
import { logActivity } from '../auth/auth.model.js';
import * as model from './whatsapp-app.model.js';

/**
 * Lo que hace el CRM con lo que manda la app de escritorio (CRM#1572).
 *
 * Los mensajes entran por `chat.recibir`, el mismo camino que el WhatsApp del
 * servidor: mismas reglas para grupos, canales, citas, anuncios y prospectos,
 * mismas tablas y la instancia de siempre de la persona (`crm-u<id>`). Con
 * `origen: 'app'` no se le pide nada a Evolution (esa instancia no está allí):
 * los archivos los sube la app después, uno a uno.
 */

/** Tipos que llevan archivo (los mismos nombres que `media.tipoDeMensaje`). */
const CON_ARCHIVO = new Set(['imagen', 'audio', 'video', 'documento', 'sticker']);

/**
 * Guarda un lote. Devuelve cuántos entraron y qué archivos faltan en el CRM,
 * para que la app los suba (los que ya estaban no se vuelven a pedir).
 */
export async function guardarLote(usuario, mensajes) {
  const instancia = instanciaDe(usuario.id);
  let guardados = 0;
  let ignorados = 0;
  const conArchivo = [];
  for (const m of mensajes) {
    try {
      const r = await chat.recibir({ event: 'messages.upsert', instance: instancia, origen: 'app', data: m });
      if (!r || r.ignorado || r.revocado !== undefined) { ignorados += 1; continue; }
      guardados += 1;
      if (r.mensajeId && CON_ARCHIVO.has(r.tipo)) {
        conArchivo.push({ id: r.mensajeId, waId: m.key.id, jid: m.key.remoteJid });
      }
    } catch (err) {
      // Un mensaje raro no puede llevarse por delante el lote entero.
      ignorados += 1;
      logger.warn({ err: err.message, instancia }, 'WhatsApp (app): un mensaje del lote no se pudo guardar');
    }
  }
  let faltanArchivos = [];
  if (conArchivo.length) {
    const { rows } = await query(
      `SELECT id FROM wa_mensajes
        WHERE id = ANY($1::int[]) AND media_url IS NULL AND NOT media_irrecuperable`,
      [conArchivo.map((c) => c.id)]);
    const faltan = new Set(rows.map((r) => r.id));
    faltanArchivos = conArchivo.filter((c) => faltan.has(c.id)).map(({ waId, jid }) => ({ waId, jid }));
  }
  return { guardados, ignorados, faltanArchivos };
}

/**
 * El archivo de un mensaje que ya está en el CRM. Solo de un mensaje de SU
 * instancia; si ya tenía archivo, no se pisa (la app puede reintentar).
 */
export async function guardarArchivo(usuario, { waId, jid, nombre, mime, buffer }) {
  if (!buffer?.length) throw new AppError('El archivo llegó vacío', 400, 'ARCHIVO_VACIO');
  const instancia = instanciaDe(usuario.id);
  const m = await model.mensajeDeLaInstancia(instancia, waId, jid);
  if (!m) throw new AppError('Ese mensaje no está en el CRM: manda antes el lote', 404, 'MENSAJE_NO_ENCONTRADO');
  if (m.media_url) return { yaEstaba: true, mensajeId: m.id };
  const tipoMime = String(mime || m.media_mime || 'application/octet-stream').split(';')[0].trim();
  const nombreLimpio = enUtf8(nombre) || m.nombre_archivo || null;
  // Nombre imprevisible, como los del servidor (media.service · bajarYGuardar).
  const fichero = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${extensionDe(tipoMime, nombreLimpio)}`;
  const ruta = `whatsapp/${instancia}/${fichero}`;
  await saveLocal(ruta, buffer);
  await guardarAdjunto(m.id, { ruta, mime: tipoMime, nombreArchivo: nombreLimpio || fichero });
  return { yaEstaba: false, mensajeId: m.id };
}

/** Un archivo que la app no puede mandar: el mensaje se queda, sin él. */
export async function sinArchivo(usuario, { waId, jid }) {
  const m = await model.mensajeDeLaInstancia(instanciaDe(usuario.id), waId, jid);
  if (!m) throw new AppError('Ese mensaje no está en el CRM', 404, 'MENSAJE_NO_ENCONTRADO');
  await model.marcarSinArchivo(m.id);
  return { mensajeId: m.id };
}

/**
 * La persona entra en la app con SU usuario del CRM y la app queda unida a su
 * perfil: se le da una clave propia (la de antes deja de valer) y con ella pide
 * todo lo demás. Ni la contraseña ni una sesión de la web se quedan en el equipo.
 */
export async function entrar({ email, password, ip }) {
  const u = await comprobarCredenciales(email, password);
  const noPuede = await porQueNoUsa(u);
  if (noPuede) throw new AppError(noPuede, 403, 'SIN_WHATSAPP');
  const c = await model.crearClave(u.id, u.id);
  await logActivity(u.id, 'login_app_whatsapp', null, ip || null);
  return { clave: c.clave, id: u.id, nombre: u.nombre, instancia: instanciaDe(u.id) };
}

// ── Conectar el WhatsApp de la gestora por QR (Evolution) ────────────────────
//
// Carlos, 21/12: la conexión se hace DESDE la app de escritorio. Pero la sesión
// de WhatsApp NO vive en el ordenador de la gestora: vive en el servidor, en
// Evolution, igual que cuando se conecta desde la web del CRM. La app solo
// enseña el QR y pregunta el estado. Así no se descifra el WhatsApp del equipo
// ni se mete WhatsApp Web en la app; es la misma vía que ya usa el CRM.
//
// El número es de una persona: antes de dar el QR se registra que aceptó el
// aviso (si WhatsApp le bloquea la línea, tiene que poder verse que se le avisó).
const VERSION_AVISO_NUMERO = 1;

export async function estadoWhatsapp(usuario) {
  const instancia = instanciaDe(usuario.id);
  const r = await evolution.estado(instancia);
  const estado = r?.datos?.instance?.state || r?.datos?.state || null;
  return { instancia, conectado: estado === 'open', estado, disponible: evolution.configurado() };
}

export async function conectarWhatsapp(usuario, { modo, acepto, ip, navegador } = {}) {
  if (!evolution.configurado()) {
    throw new AppError('WhatsApp no está disponible en este entorno', 503, 'WHATSAPP_NO_DISPONIBLE');
  }
  if (!acepto) {
    throw new AppError('Hay que aceptar el aviso antes de conectar el número', 400, 'FALTA_CONSENTIMIENTO');
  }
  const instancia = instanciaDe(usuario.id);
  const modoVal = ['cero', 'rapido', 'todo'].includes(modo) ? modo : 'rapido';
  politica.apuntarModo(instancia, modoVal);

  const apuntado = await apuntarConsentimiento({
    userId: usuario.id, aceptadoPor: usuario.id, instancia,
    versionAviso: VERSION_AVISO_NUMERO, ip: ip || null, navegador: navegador || 'app-escritorio',
  });
  if (!apuntado) logger.warn({ instancia }, 'WhatsApp app: no se pudo registrar el consentimiento');

  let r = null; let ultimo = '';
  for (let intento = 1; intento <= 3; intento++) {
    r = intento === 1 ? await evolution.crearInstancia(instancia, modoVal) : await evolution.qr(instancia);
    if (!r.ok) r = await evolution.qr(instancia);
    const d = r.datos || {};
    if (r.ok && (d.qrcode?.base64 || d.base64 || d.instance?.status === 'open')) break;
    ultimo = r.error || 'sin código todavía';
    if (intento < 3) await new Promise((e) => setTimeout(e, 2500));
  }
  if (!r?.ok) {
    logger.warn({ error: ultimo, instancia }, 'WhatsApp app: no se pudo obtener el QR');
    throw new AppError('WhatsApp no ha dado el código. Vuelve a probar en unos segundos.', 502, 'SIN_QR');
  }
  const d = r.datos || {};
  return { qr: d.qrcode?.base64 || d.base64 || null, estado: d.instance?.status || null, instancia };
}
