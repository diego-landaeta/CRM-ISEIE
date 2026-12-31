import nodemailer from 'nodemailer';
import { logger } from '../utils/logger.js';
import { destinoSeguro, PUERTOS_SMTP, MOTIVO_PUERTO_SMTP } from './correo-destino.js';
import { dejaPasar, porQueSeParo } from './email-freno.service.js';
import { guardarEnEnviadosDelBuzon } from './copia-en-enviados.service.js';

/**
 * Envío por SMTP, por buzón (CRM-ISEIE#1056, gemela de CRM#1274).
 *
 * CRM#1274 manda siempre por UN buzón global leído del `.env`. Aquí se
 * generaliza: cada buzón de los que ya conecta el panel (migración 335/380)
 * puede tener su propio servidor de salida, configurado desde la pantalla.
 * Si no lo tiene, se usa el del `.env` como respaldo — igual que ya hace
 * Brevo (`brevo.service.js::getApiKey`) — y quien llame sabe de dónde salió
 * por el campo `origen` (`'pantalla'` o `'servidor'`) de la conexión
 * resuelta.
 *
 * `buzon` es siempre la conexión YA DESCIFRADA de un buzón
 * (`descifrarConexion`), o `null` si no hay ninguno en la base.
 */

function conexionSalidaDelEnv() {
  const usuario = process.env.SMTP_USER || '';
  const clave = process.env.SMTP_PASSWORD || '';
  if (!usuario || !clave) return null;
  return {
    host: process.env.SMTP_HOST || '',
    puerto: Number(process.env.SMTP_PORT || 465),
    usuario,
    clave,
    origen: 'servidor',
  };
}

/**
 * El servidor de salida de un buzón: el suyo (de la pantalla) si lo tiene,
 * si no el del `.env`. Sin `smtpUsuario`/`smtpClave` propios, usa los mismos
 * que la lectura del buzón (es la misma cuenta de correo).
 */
export function conexionSalida(buzon, callerProjectId = null) {
  // Candado por campus (paridad con CRM#1274, molinangel 28/12): un buzón de
  // un campus concreto no sirve para una llamada que no diga ese mismo campus.
  // Hoy nadie más llama a esto que «Probar envío» (que siempre pasa el campus
  // del propio buzón), pero deja la protección lista para cuando algo
  // automático —como «avisar al tutor»— busque un buzón y mande por él.
  if (buzon?.projectId != null
    && (callerProjectId == null || Number(buzon.projectId) !== Number(callerProjectId))) {
    return null;
  }
  if (buzon?.smtpHost) {
    return {
      host: buzon.smtpHost,
      puerto: Number(buzon.smtpPuerto) || 465,
      usuario: buzon.smtpUsuario || buzon.usuario,
      clave: buzon.smtpClave || buzon.clave,
      origen: 'pantalla',
    };
  }
  return conexionSalidaDelEnv();
}

export function haySalidaPropia(buzon, callerProjectId = null) {
  return Boolean(conexionSalida(buzon, callerProjectId));
}

function transporte(conexion) {
  return nodemailer.createTransport({
    host: conexion.host,
    port: Number(conexion.puerto) || 465,
    secure: Number(conexion.puerto) === 465,
    auth: { user: conexion.usuario, pass: conexion.clave },
    // Sin esto, un servidor que no contesta retiene el correo con los
    // tiempos de serie de nodemailer (minutos), no los 15-20s que ya usa
    // la lectura (molinangel, revisión de la copia/envío).
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
}

function comoAdjuntos(attachment) {
  if (!Array.isArray(attachment) || attachment.length === 0) return undefined;
  return attachment
    .filter((a) => a?.content)
    .map((a) => ({ filename: a.name, content: a.content, encoding: 'base64' }));
}

function comoDestinos(to) {
  if (Array.isArray(to)) {
    return to
      .map((d) => (d?.name ? `"${d.name}" <${d.email}>` : (d?.email || d)))
      .filter(Boolean)
      .join(', ');
  }
  return (to?.email || to || '');
}

/**
 * Manda un correo por el servidor de salida de ESTE buzón. Nunca lanza.
 *
 * Devuelve `{ sent: true, messageId, origen }` o
 * `{ sent: false, reason, details? }` — `reason` es `'SIN_SALIDA'` (el
 * buzón no tiene servidor de salida propio ni hay respaldo en el `.env`),
 * `'DESTINO_NO_PERMITIDO'` (SSRF) o `'SMTP_ERROR'`.
 */
export async function mandarPorBuzon(buzon, { to, subject, htmlContent, textContent, fromName, replyTo, attachment, projectId } = {}) {
  const conexion = conexionSalida(buzon, projectId);
  if (!conexion) return { sent: false, reason: 'SIN_SALIDA' };

  const destino = await destinoSeguro(conexion, { puertos: PUERTOS_SMTP, motivoPuerto: MOTIVO_PUERTO_SMTP });
  if (!destino.ok) return { sent: false, reason: 'DESTINO_NO_PERMITIDO', details: destino.motivo };

  const destinos = comoDestinos(to);
  const freno = dejaPasar(destinos);
  if (!freno.pasa) {
    logger.warn({ motivo: freno.motivo, bloqueados: freno.bloqueados }, 'Correo-salida: lo paró el freno de pruebas');
    return { sent: false, reason: 'FRENADO', details: porQueSeParo(freno.motivo, freno.bloqueados) };
  }

  try {
    const r = await transporte(conexion).sendMail({
      from: fromName ? { name: fromName, address: conexion.usuario } : conexion.usuario,
      to: destinos,
      subject,
      html: htmlContent,
      text: textContent || undefined,
      replyTo: typeof replyTo === 'string' ? replyTo : replyTo?.email,
      attachments: comoAdjuntos(attachment),
    });
    return { sent: true, messageId: r.messageId, origen: conexion.origen };
  } catch (err) {
    logger.error({ err: err.message, host: conexion.host, to: destinos, subject }, 'Correo-salida: no se pudo mandar');
    return { sent: false, reason: 'SMTP_ERROR', details: err.message };
  }
}

/**
 * «Probar envío» (CRM-ISEIE#1056): manda un correo de prueba A SÍ MISMO
 * (el propio `usuario` de la conexión de salida), con la lista blanca de
 * pruebas respetada igual que cualquier otro correo. Si el buzón guarda
 * copia en Enviados, también se prueba — pero su resultado no cuenta como
 * fallo de la prueba: es lo accesorio.
 *
 * Devuelve `{ ok: true, messageId, origen, copiaEnEnviados }` o
 * `{ ok: false, motivo }`.
 */
export async function probarEnvio(buzon, { copiaEnEnviados = false, projectId } = {}) {
  const conexion = conexionSalida(buzon, projectId);
  if (!conexion) return { ok: false, motivo: 'Este buzón no tiene servidor de salida configurado ni en la pantalla ni en el servidor.' };

  const destino = await destinoSeguro(conexion, { puertos: PUERTOS_SMTP, motivoPuerto: MOTIVO_PUERTO_SMTP });
  if (!destino.ok) return { ok: false, motivo: destino.motivo };

  const freno = dejaPasar(conexion.usuario);
  if (!freno.pasa) return { ok: false, motivo: porQueSeParo(freno.motivo, freno.bloqueados) };

  const asunto = 'Prueba de envío del CRM';
  const html = '<p>Esto es una prueba del servidor de salida configurado en Correos → Buzones. Si la recibes, el envío funciona.</p>';

  try {
    const r = await transporte(conexion).sendMail({
      from: conexion.usuario,
      to: conexion.usuario,
      subject: asunto,
      html,
    });

    let copiaOk = null;
    if (copiaEnEnviados) {
      copiaOk = await guardarEnEnviadosDelBuzon(buzon, {
        de: conexion.usuario,
        para: conexion.usuario,
        asunto,
        html,
        messageId: r.messageId,
      });
    }

    return { ok: true, messageId: r.messageId, origen: conexion.origen, copiaEnEnviados: copiaOk };
  } catch (err) {
    logger.warn({ err: err.message, host: conexion.host }, 'Correo-salida: la prueba de envío falló');
    return { ok: false, motivo: err.message };
  }
}