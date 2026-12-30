import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../../shared/utils/AppError.js';
import { getUploadsDir } from '../../shared/services/localStorage.service.js';
import { tienePermiso } from '../../shared/middleware/permissions.js';
import { alcanceDeLider } from '../../shared/utils/roles.js';
import { apuntarConsentimiento } from '../whatsapp/chat.model.js';
import { instanciaDe } from '../whatsapp/evolution.client.js';
import { firmaDelInstalador, firmaDelInstaladorValida } from './instalador.firma.js';
import * as model from './whatsapp-app.model.js';
import * as servicio from './whatsapp-app.service.js';
import {
  adjuntoQuerySchema, entrarSchema, finEnvioSchema, generarClaveSchema, latidoSchema, loteSchema, sinArchivoSchema,
} from './whatsapp-app.validation.js';

/**
 * La app de escritorio de WhatsApp (CRM#1572).
 *
 * Dos clases de rutas:
 *   · las de la pantalla (con sesión): la clave de cada uno, su estado, el de
 *     su equipo y la descarga del instalador;
 *   · las de la app (con su clave, `conClaveDeApp`): quién soy, latido, lotes
 *     de mensajes y archivos.
 */

// La versión del aviso que acepta cada persona antes de generar su clave. Es
// el mismo registro que el de enlazar por el servidor (wa_consentimientos).
const VERSION_AVISO_APP = 101;

/** Dónde está el instalador. Se sube al servidor junto al CRM, no al repo. */
export const rutaDelInstalador = () =>
  process.env.WA_APP_INSTALADOR || path.join(getUploadsDir(), 'descargas', 'WhatsApp-CRM-Setup.exe');

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

// ── La pantalla ─────────────────────────────────────────────────────────────

export async function mia(req, res, next) {
  try {
    const estado = await model.estadoDe(req.user.userId);
    ok(res, { ...estado, hayInstalador: fs.existsSync(rutaDelInstalador()) });
  } catch (err) { next(err); }
}

export async function generarClave(req, res, next) {
  try {
    const cuerpo = generarClaveSchema.safeParse(req.body || {});
    if (!cuerpo.success) {
      throw new AppError('Hay que leer y aceptar el aviso antes de generar la clave', 400, 'FALTA_CONSENTIMIENTO');
    }
    const userId = req.user.userId;
    await apuntarConsentimiento({
      userId, aceptadoPor: userId, instancia: instanciaDe(userId), versionAviso: VERSION_AVISO_APP,
      ip: req.ip, navegador: req.get('user-agent'),
    });
    const c = await model.crearClave(userId, userId);
    ok(res, { clave: c.clave, prefijo: c.prefijo, creada: c.created_at }, 201);
  } catch (err) { next(err); }
}

export async function anularClave(req, res, next) {
  try {
    ok(res, { anulada: await model.revocarClave(req.user.userId) });
  } catch (err) { next(err); }
}

/** Cómo va la app de cada persona: quien lleva un equipo, el suyo; quien supervisa, todas. */
export async function equipo(req, res, next) {
  try {
    const lider = await alcanceDeLider(req.user);
    const todas = await tienePermiso(req, 'whatsapp.supervisar');
    const ids = todas && !lider ? null : (lider || [req.user.userId]);
    ok(res, await model.estados(ids));
  } catch (err) { next(err); }
}

/** La dirección firmada con la que el navegador baja el instalador por su cuenta. */
export async function enlaceDescarga(req, res, next) {
  try {
    const ruta = rutaDelInstalador();
    if (!fs.existsSync(ruta)) {
      throw new AppError('El instalador aún no está en el servidor. Avisa a soporte.', 404, 'SIN_INSTALADOR');
    }
    ok(res, { firma: firmaDelInstalador(), mb: Math.round(fs.statSync(ruta).size / 1e6) });
  } catch (err) { next(err); }
}

/** El instalador, con la firma de la dirección en vez de la sesión. */
export async function instalador(req, res, next) {
  if (!firmaDelInstaladorValida(req.query)) {
    return next(new AppError('El enlace ha caducado. Vuelve a pulsar «Descargar para Windows».', 403, 'ENLACE_CADUCADO'));
  }
  return descargar(req, res, next);
}

export async function descargar(req, res, next) {
  try {
    const ruta = rutaDelInstalador();
    if (!fs.existsSync(ruta)) {
      throw new AppError('El instalador aún no está en el servidor. Avisa a soporte.', 404, 'SIN_INSTALADOR');
    }
    res.download(ruta, 'WhatsApp-CRM-Setup.exe');
  } catch (err) { next(err); }
}

// ── La app ──────────────────────────────────────────────────────────────────

/** Entrar con el correo y la contraseña del CRM: devuelve la clave de esta app. */
export async function entrar(req, res, next) {
  try {
    const d = entrarSchema.safeParse(req.body || {});
    if (!d.success) throw new AppError(d.error.issues[0]?.message || 'Faltan datos', 400, 'VALIDATION_ERROR');
    ok(res, await servicio.entrar({ ...d.data, ip: req.ip }), 201);
  } catch (err) { next(err); }
}

/** Cerrar la sesión de la app. El WhatsApp sigue conectado en el servidor. */
export async function salir(req, res, next) {
  try {
    ok(res, { cerrada: await model.revocarClave(req.appWhatsapp.usuario.id) });
  } catch (err) { next(err); }
}

export function yo(req, res) {
  const u = req.appWhatsapp.usuario;
  ok(res, { id: u.id, nombre: u.nombre, instancia: instanciaDe(u.id), ahora: new Date().toISOString() });
}

export async function latido(req, res, next) {
  try {
    const d = latidoSchema.parse(req.body || {});
    await model.apuntarLatido(req.appWhatsapp.usuario.id, d);
    ok(res, { apuntado: true });
  } catch (err) { next(err); }
}

export async function lote(req, res, next) {
  try {
    const { mensajes } = loteSchema.parse(req.body || {});
    ok(res, await servicio.guardarLote(req.appWhatsapp.usuario, mensajes));
  } catch (err) { next(err); }
}

export async function adjunto(req, res, next) {
  try {
    const q = adjuntoQuerySchema.parse(req.query || {});
    const r = await servicio.guardarArchivo(req.appWhatsapp.usuario, {
      ...q, mime: req.get('content-type'), buffer: Buffer.isBuffer(req.body) ? req.body : null,
    });
    ok(res, r, r.yaEstaba ? 200 : 201);
  } catch (err) { next(err); }
}

export async function sinArchivo(req, res, next) {
  try {
    const d = sinArchivoSchema.parse(req.body || {});
    ok(res, await servicio.sinArchivo(req.appWhatsapp.usuario, d));
  } catch (err) { next(err); }
}

export async function finEnvio(req, res, next) {
  try {
    const d = finEnvioSchema.parse(req.body || {});
    await model.apuntarEnvio(req.appWhatsapp.usuario.id, d);
    ok(res, { apuntado: true });
  } catch (err) { next(err); }
}

// ── Conexión del WhatsApp de la gestora por QR, desde la app (Carlos 21/12) ──
export async function estadoWhatsapp(req, res, next) {
  try { ok(res, await servicio.estadoWhatsapp(req.appWhatsapp.usuario)); }
  catch (err) { next(err); }
}

export async function conectarWhatsapp(req, res, next) {
  try {
    const r = await servicio.conectarWhatsapp(req.appWhatsapp.usuario, {
      modo: req.body?.modo, acepto: req.body?.acepto === true,
      ip: req.ip, navegador: req.get('user-agent'),
    });
    ok(res, r);
  } catch (err) { next(err); }
}
