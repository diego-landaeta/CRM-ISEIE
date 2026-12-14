import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';
import { query } from '../../shared/config/db.js';
import { sendEmail } from '../../shared/services/brevo.service.js';
import { notifyUsers } from '../notifications/notifications.service.js';
import { CRM, VERSIONES, ACTUAL, versionDe } from './versiones.js';
import { pdfDeVersion, fechaLarga } from './novedades.pdf.js';
import { versionPara, rolesDePara, claveDeRoles, nombrePara } from './novedades.para.js';
import * as P from '../../shared/services/email-plantilla.service.js';
import { marcaDeLaPersona, remitenteDe } from '../../shared/services/marca.service.js';

/**
 * Las novedades de cada versión (Diego, 28/09): «esta es la versión 2.0.0; en
 * notificaciones a todos por la app y por correo del equipo debe llegar todo lo
 * nuevo… primero me lo mandas a mí y luego al subirlo se mandará, manda un pdf
 * con todo lo que se hizo».
 *
 * Dos envíos:
 *   · «prueba»: a quien lo pide (y al correo que diga), las veces que quiera.
 *   · «equipo»: aviso en la campana y correo con el PDF a todo el equipo. UNA
 *     vez por versión: lo garantiza el índice único de `novedades_envios`, no
 *     la memoria de nadie. En producción sale solo al arrancar la versión
 *     nueva (`novedadesScheduler`); en pruebas, a mano, y el freno de correos
 *     solo deja pasar la lista blanca.
 *
 * El equipo es quien trabaja en el CRM: activos, con correo, y sin los tutores,
 * que entran a ver sus cursos y no usan nada de esto.
 */

function base() {
  return (process.env.FEEDBACK_BASE_URL || process.env.CRM_BASE_URL || 'http://localhost:5173/crm').replace(/\/+$/, '');
}

const escapar = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function listar() {
  return { crm: CRM, actual: ACTUAL.version, versiones: VERSIONES };
}

/**
 * El PDF de una versión para quien tiene estos `roles` (solo lo suyo y con las
 * capturas); `roles` null = la versión entera.
 */
export async function pdf(version, roles = null) {
  const completa = versionDe(version);
  if (!completa) throw new AppError('Esa versión no existe', 404, 'NOT_FOUND');
  const v = versionPara(completa, roles);
  const sufijo = v.para ? `-${claveDeRoles(v.para).replace(/\+/g, '-').replace(/_/g, '-')}` : '';
  return {
    nombre: `novedades-${CRM.nombre.toLowerCase().replace(/\s+/g, '-')}-${v.version}${sufijo}.pdf`,
    buffer: await pdfDeVersion(v, { crm: CRM, baseUrl: base() }),
  };
}

/** El correo: saludo, lo más importante de cada grupo, el botón y el PDF adjunto. */
export function correoDe(v, nombre) {
  const primer = String(nombre || '').trim().split(/\s+/)[0];
  const total = v.grupos.reduce((s, g) => s + g.items.length, 0);
  const grupos = v.grupos.map((g) => `
      <p style="margin:18px 0 6px;font-size:14px;font-weight:bold;color:${CRM.color}">${escapar(g.titulo)}</p>
      <ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.55;color:#1d2530">
        ${g.items.map((i) => `<li>${escapar(i.titulo)}</li>`).join('')}
      </ul>`).join('');
  const enlace = `${base()}/novedades`;
  const asunto = `Novedades de ${CRM.nombre}: versión ${v.version}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#1d2530">
  <div style="max-width:600px;margin:0 auto;padding:28px 16px">
    <div style="background:${CRM.color};border-radius:10px 10px 0 0;padding:22px 26px;color:#ffffff">
      <div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;opacity:.85">${escapar(CRM.nombre)}</div>
      <div style="font-size:26px;font-weight:bold;margin-top:4px">Novedades · versión ${escapar(v.version)}</div>
      <div style="font-size:13px;margin-top:4px;opacity:.9">${escapar(fechaLarga(v.fecha))}</div>
    </div>
    <div style="background:#ffffff;border-radius:0 0 10px 10px;padding:24px 26px 28px">
      <p style="font-size:15px;margin:0 0 12px">${primer ? `Hola, ${escapar(primer)}:` : 'Hola:'}</p>
      <p style="font-size:15px;line-height:1.55;margin:0 0 6px">${escapar(v.intro)}</p>
      <p style="font-size:14px;margin:0 0 4px;color:#5b6572">${total} novedades y ${v.arreglos.length} arreglos. Estas son las principales:</p>
      ${grupos}
      <p style="margin:26px 0 8px">
        <a href="${escapar(enlace)}" style="background:${CRM.color};color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:bold;display:inline-block">Leer todas las novedades</a></p>
      <p style="font-size:13px;color:#5b6572;margin:10px 0 0">Te adjuntamos el PDF con todo el detalle y dónde está cada cosa.</p>
      <p style="font-size:12px;line-height:1.5;color:#8a939e;margin:22px 0 0;border-top:1px solid #e6e9ee;padding-top:14px">
        Correo automático del CRM: no lo contestes. Si el botón no funciona, copia este enlace:<br>
        <a href="${escapar(enlace)}" style="color:#5b6572;word-break:break-all">${escapar(enlace)}</a></p>
    </div>
  </div></body></html>`;
  return { asunto, html };
}

/**
 * El correo a una gestora o lider, con la plantilla comun del CRM y la marca
 * de SU empresa (CRM-ISEIE#1007 / CRM#1400): a diferencia del correo al
 * equipo (arriba), que es uno solo con la marca del CRM, este lo ve cada
 * gestora con el logo de su campus (o el de su empresa, si tiene varios).
 */
export function correoGestoraDe(v, nombre, marca) {
  const total = v.grupos.reduce((s, g) => s + g.items.length, 0);
  const grupoHtml = (g) => `
    <p style="font-family:${P.T.fuente};font-size:14px;font-weight:700;color:${P.T.texto};margin:18px 0 6px">${P.esc(g.titulo)}</p>
    <ul style="margin:0 0 4px;padding-left:18px;font-family:${P.T.fuente};font-size:14px;line-height:1.55;color:${P.T.texto}">
      ${g.items.map((i) => `<li>${P.esc(i.titulo)}</li>`).join('')}
    </ul>`;
  const { htmlContent, textContent } = P.correo({
    proyecto: marca || { nombre: CRM.nombre },
    titulo: `Novedades · versión ${v.version}`,
    saludo: nombre,
    resumen: `${total} novedades y ${v.arreglos.length} arreglos`,
    bloques: [
      P.parrafo(v.intro),
      P.parrafo(`${total} novedades y ${v.arreglos.length} arreglos. Estas son las principales:`),
      ...v.grupos.map(grupoHtml),
      P.boton({ texto: 'Leer todas las novedades', url: P.enlace('novedades') }),
    ],
  });
  return { asunto: `Novedades de ${CRM.nombre}: versión ${v.version}`, htmlContent, textContent };
}

async function registrar({ version, alcance, userId, personas, correos }) {
  const { rows: [r] } = await query(
    `INSERT INTO novedades_envios (version, alcance, enviado_por, personas, correos)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [version, alcance, userId || null, personas, correos]);
  return r;
}

export async function envios(version) {
  const { rows } = await query(
    `SELECT e.*, u.nombre AS enviado_por_nombre FROM novedades_envios e
       LEFT JOIN users u ON u.id = e.enviado_por
      WHERE e.version = $1 ORDER BY e.created_at DESC`, [version]);
  return rows;
}

function aviso(v) {
  const total = v.grupos.reduce((s, g) => s + g.items.length, 0);
  return {
    type: 'novedades',
    title: `Novedades: versión ${v.version}`,
    message: `${total} novedades y ${v.arreglos.length} arreglos. Pulsa para leerlas.`,
    link_path: '/novedades',
    metadata: { version: v.version },
  };
}

async function mandarCorreo(v, persona, adjunto, clave) {
  // Solo las novedades que le tocan (el PDF adjunto es el de sus roles).
  const { asunto, html } = correoDe(versionPara(v, persona.roles || null), persona.nombre);
  const r = await sendEmail({
    to: { email: persona.email, name: persona.nombre || undefined },
    subject: asunto,
    htmlContent: html,
    tags: ['novedades', v.version],
    attachment: [adjunto],
    clave,
  }).catch((err) => ({ sent: false, reason: err.message }));
  return r;
}

/**
 * Manda las novedades.
 *   alcance 'prueba': a `userId` (campana) y al correo `correo` (o el suyo).
 *   alcance 'equipo': a todo el equipo, una sola vez por versión.
 */
/** Los roles de una persona (el principal y los añadidos). */
const rolesDeFila = (u) => [...new Set([u?.role, ...(Array.isArray(u?.roles_extra) ? u.roles_extra : [])].filter(Boolean))];

/** El adjunto del PDF para unos roles, hecho una sola vez por combinación. */
function adjuntos(version) {
  const hechos = new Map();
  return async (roles) => {
    const k = claveDeRoles(roles);
    if (!hechos.has(k)) {
      const { buffer, nombre } = await pdf(version, k === 'todo' ? null : roles);
      hechos.set(k, { name: nombre, content: buffer.toString('base64') });
    }
    return hechos.get(k);
  };
}

/**
 * `para` (solo en la prueba): cómo la recibiría alguien con ese rol (`gestor`,
 * `admin`…) o `todo`; sin él, con los roles de quien la pide.
 */
export async function enviar(version, { alcance, userId = null, correo = null, para = null }) {
  const v = versionDe(version);
  if (!v) throw new AppError('Esa versión no existe', 404, 'NOT_FOUND');
  const adjuntoPara = adjuntos(version);

  if (alcance === 'prueba') {
    const { rows: [yo] } = await query('SELECT id, nombre, email, role::text AS role, roles_extra::text[] AS roles_extra FROM users WHERE id = $1', [userId]);
    const destino = String(correo || yo?.email || '').trim();
    if (!destino) throw new AppError('Falta un correo al que mandarlo', 400, 'VALIDATION_ERROR');
    const roles = para ? rolesDePara(para) : rolesDeFila(yo);
    if (yo) await notifyUsers({ ...aviso(v), targetUserIds: [yo.id], triggered_by_user_id: yo.id });
    // Sin clave de idempotencia: una prueba se puede repetir las veces que haga falta.
    const r = await mandarCorreo(v, { nombre: yo?.nombre, email: destino, roles }, await adjuntoPara(roles), null);
    await registrar({ version: v.version, alcance, userId, personas: 1, correos: r?.sent ? 1 : 0 });
    return {
      alcance, a: destino, para: nombrePara(roles) || 'versión completa',
      correo: r?.sent ? 'enviado' : (r?.reason || 'no salió'), detalle: r?.detalle || null,
    };
  }

  if (alcance !== 'equipo') throw new AppError('Alcance no válido', 400, 'VALIDATION_ERROR');
  const { rows: equipo } = await query(
    `SELECT id, nombre, email, role::text AS role, roles_extra::text[] AS roles_extra FROM users
      WHERE active AND email IS NOT NULL AND email <> '' AND role <> 'tutor'
      ORDER BY id`);
  // Primero se reserva la fila: si dos arranques llegan a la vez, el índice
  // único deja pasar a uno y el otro recibe el error (y no manda nada).
  let fila;
  try {
    fila = await registrar({ version: v.version, alcance, userId, personas: equipo.length, correos: 0 });
  } catch (err) {
    if (err.code === '23505') throw new AppError(`La versión ${v.version} ya se mandó al equipo`, 409, 'YA_ENVIADA');
    throw err;
  }
  await notifyUsers({ ...aviso(v), targetUserIds: equipo.map((p) => p.id), triggered_by_user_id: userId });
  let enviados = 0;
  const fallos = [];
  for (const fila of equipo) {
    // Cada uno, con lo suyo: su correo y su PDF son los de sus roles.
    const persona = { ...fila, roles: rolesDeFila(fila) };
    // Con clave: si algo se corta a medias y se relanza, nadie lo recibe dos veces.
    const r = await mandarCorreo(v, persona, await adjuntoPara(persona.roles), `novedades:${v.version}:${persona.id}`);
    if (r?.sent || r?.reason === 'YA_ENVIADO') enviados += 1;
    else fallos.push({ id: persona.id, motivo: r?.reason || '¿?' });
  }
  await query('UPDATE novedades_envios SET correos = $2 WHERE id = $1', [fila.id, enviados]);
  logger.info({ version: v.version, personas: equipo.length, enviados, fallos: fallos.length }, 'Novedades mandadas al equipo');
  return { alcance, personas: equipo.length, correos: enviados, fallos };
}


/** La clave de idempotencia de un envío a gestoras: no se repite a nadie aunque se vuelva a mandar. */
const claveGestora = (version, personaId) => `novedades:gestoras:${version}:${personaId}`;

/**
 * Las gestoras y líderes de equipo activas, con si ya recibieron esta
 * versión (para que la pantalla las desmarque solas: no hace falta acordarse
 * de a quién ya se le mandó).
 */
export async function candidatasGestoras(version) {
  const v = versionDe(version);
  if (!v) throw new AppError('Esa versión no existe', 404, 'NOT_FOUND');
  const { rows } = await query(
    `SELECT id, nombre, email, role::text AS role FROM users
      WHERE active AND email IS NOT NULL AND email <> '' AND role IN ('gestor', 'lider_equipo')
      ORDER BY nombre`);
  if (!rows.length) return [];
  const claves = rows.map((p) => claveGestora(v.version, p.id));
  const { rows: enviados } = await query(
    `SELECT clave FROM email_envios WHERE clave = ANY($1::text[]) AND estado = 'enviado'`, [claves]);
  const yaEnviado = new Set(enviados.map((e) => e.clave));
  return rows.map((p) => ({ ...p, yaEnviado: yaEnviado.has(claveGestora(v.version, p.id)) }));
}

/** La vista previa: una por cada marca distinta entre las elegidas (CRM-ISEIE#1007). */
export async function previsualizarGestoras(version, ids) {
  const v = versionDe(version);
  if (!v) throw new AppError('Esa versión no existe', 404, 'NOT_FOUND');
  const candidatas = await candidatasGestoras(version);
  const elegidas = candidatas.filter((p) => ids.includes(p.id));
  if (!elegidas.length) throw new AppError('No hay nadie elegido', 400, 'VALIDATION_ERROR');
  const vistas = new Map();
  for (const p of elegidas) {
    const marca = await marcaDeLaPersona({ userId: p.id });
    const clave = marca?.id ? `c${marca.id}` : (marca?.empresa_id ? `e${marca.empresa_id}` : 'crm');
    if (!vistas.has(clave)) {
      const { htmlContent } = correoGestoraDe(v, p.nombre, marca);
      vistas.set(clave, { nombre: marca?.nombre || CRM.nombre, personas: 0, html: htmlContent });
    }
    vistas.get(clave).personas += 1;
  }
  return [...vistas.values()];
}

/**
 * Manda la versión a las gestoras/líderes elegidas que todavía no la tengan.
 * A quien ya se la mandaron (de esta tanda o de una anterior) se la salta sin
 * avisar de error: es justo lo que evita que se repita.
 */
export async function enviarGestoras(version, { userId, ids }) {
  const v = versionDe(version);
  if (!v) throw new AppError('Esa versión no existe', 404, 'NOT_FOUND');
  const candidatas = await candidatasGestoras(version);
  const destino = candidatas.filter((p) => ids.includes(p.id) && !p.yaEnviado);
  if (!destino.length) throw new AppError('No hay a quién mandárselo: ya lo tienen todas, o no se eligió a nadie', 400, 'VALIDATION_ERROR');

  let enviados = 0;
  const fallos = [];
  for (const p of destino) {
    const marca = await marcaDeLaPersona({ userId: p.id });
    const { asunto, htmlContent, textContent } = correoGestoraDe(v, p.nombre, marca);
    const r = await sendEmail({
      to: { email: p.email, name: p.nombre },
      subject: asunto,
      htmlContent,
      textContent,
      tags: ['novedades-gestoras', v.version],
      clave: claveGestora(v.version, p.id),
      ...remitenteDe(marca),
    }).catch((err) => ({ sent: false, reason: err.message }));
    if (r?.sent || r?.reason === 'YA_ENVIADO') enviados += 1;
    else fallos.push({ id: p.id, motivo: r?.reason || '¿?' });
  }
  await registrar({ version: v.version, alcance: 'gestoras', userId, personas: destino.length, correos: enviados });
  logger.info({ version: v.version, personas: destino.length, enviados, fallos: fallos.length }, 'Novedades mandadas a gestoras');
  return { alcance: 'gestoras', personas: destino.length, correos: enviados, fallos };
}


/**
 * Al arrancar en PRODUCCIÓN: si la versión actual no se ha mandado todavía al
 * equipo, se manda. Es lo que hace que «al subirlo se mande» sin que nadie se
 * acuerde.
 *
 * Hay que ENCENDERLO: NOVEDADES_AUTO=1 en el .env de producción, el día de la
 * subida. Encendido por defecto, cualquier despliegue suelto de este código
 * —un arreglo copiado a mano, o ISEIE, que saca producción y pruebas de la
 * misma rama— mandaría la versión al equipo antes de tiempo.
 */
export async function autoEnvio() {
  if (process.env.NODE_ENV !== 'production' || process.env.NOVEDADES_AUTO !== '1') return null;
  const { rows } = await query(
    "SELECT 1 FROM novedades_envios WHERE version = $1 AND alcance = 'equipo' LIMIT 1", [ACTUAL.version]);
  if (rows.length) return null;
  return enviar(ACTUAL.version, { alcance: 'equipo' });
}
