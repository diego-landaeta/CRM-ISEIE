import { existsSync, readFileSync } from 'node:fs';
import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';
import { query } from '../../shared/config/db.js';
import { sendEmail } from '../../shared/services/brevo.service.js';
import { notifyUsers } from '../notifications/notifications.service.js';
import { desdeElCampo, paraElCampo } from '../../shared/utils/horaMadrid.js';
import { CRM, VERSIONES, ACTUAL, versionDe } from './versiones.js';
import { pdfDeVersion, fechaLarga } from './novedades.pdf.js';
import { versionPara, rolesDePara, claveDeRoles, nombrePara } from './novedades.para.js';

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

/** ¿Trae algo para quien tiene estos roles? */
const traeAlgo = (v) => v.grupos.length > 0 || v.arreglos.length > 0;

/**
 * Las versiones tal como las ve quien pregunta: solo lo de sus roles, como en el
 * correo y el PDF (Diego, 23/12/2026). Las que no traen nada suyo no salen.
 */
export function listar(roles = null) {
  const versiones = VERSIONES.map((v) => versionPara(v, roles)).filter(traeAlgo);
  return { crm: CRM, actual: versiones[0]?.version ?? ACTUAL.version, versiones: versiones.length ? versiones : [versionPara(ACTUAL, roles)] };
}

/**
 * La presentación de una versión grande, ya maquetada (`pdf/<versión>-<perfil>.pdf`),
 * si la hay para estos roles; si no, null y el PDF se hace con la lista de novedades.
 */
export function presentacion(version, roles) {
  const tiene = (...r) => roles.some((x) => r.includes(x));
  const perfil = !roles ? 'todo'
    : tiene('admin') ? 'admin'
      : tiene('gestor', 'lider_equipo') ? 'gestor'
        : tiene('tutor_redactor') ? 'tutor_redactor' : null;
  if (!perfil || !/^\d+\.\d+\.\d+$/.test(version)) return null;
  const fichero = new URL(`./pdf/${version}-${perfil}.pdf`, import.meta.url);
  return existsSync(fichero) ? readFileSync(fichero) : null;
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
    buffer: presentacion(v.version, v.para) || await pdfDeVersion(v, { crm: CRM, baseUrl: base() }),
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
  const asunto = `Novedades de ${CRM.nombre}: versión ${v.version}${v.lema ? `, ${v.lema}` : ''}`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#1d2530">
  <div style="max-width:600px;margin:0 auto;padding:28px 16px">
    <div style="background:${CRM.color};border-radius:10px 10px 0 0;padding:22px 26px;color:#ffffff">
      <div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;opacity:.85">${escapar(CRM.nombre)}</div>
      <div style="font-size:26px;font-weight:bold;margin-top:4px">${v.lema ? `Versión ${escapar(v.version)}, ${escapar(v.lema)}` : `Novedades · versión ${escapar(v.version)}`}</div>
      <div style="font-size:13px;margin-top:4px;opacity:.9">${escapar(fechaLarga(v.fecha))}</div>
    </div>
    <div style="background:#ffffff;border-radius:0 0 10px 10px;padding:24px 26px 28px">
      <p style="font-size:15px;margin:0 0 12px">${primer ? `Hola, ${escapar(primer)}:` : 'Hola:'}</p>
      <p style="font-size:15px;line-height:1.55;margin:0 0 6px">${escapar(v.intro)}</p>
      <p style="font-size:14px;margin:0 0 4px;color:#5b6572">${total} ${total === 1 ? 'novedad' : 'novedades'}${v.arreglos.length ? ` y ${v.arreglos.length} arreglos` : ''}. Estas son las principales:</p>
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
    message: `${total} ${total === 1 ? 'novedad' : 'novedades'}${v.arreglos.length ? ` y ${v.arreglos.length} arreglos` : ''}. Pulsa para leerlas.`,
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

/** Administradores y gestoras (y los tutores redactores, si la versión trae algo para ellos) o todo el equipo. */
const GESTION = ['superadmin', 'admin', 'gestor', 'lider_equipo'];
const leToca = (p, aQuien, v) => {
  if (aQuien !== 'gestion') return true;
  const roles = rolesDeFila(p);
  return roles.some((r) => GESTION.includes(r))
    || (roles.includes('tutor_redactor') && versionPara(v, ['tutor_redactor']).grupos.length > 0);
};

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
export async function enviar(version, { alcance, userId = null, correo = null, para = null, aQuien = 'equipo' }) {
  const v = versionDe(version);
  if (!v) throw new AppError('Esa versión no existe', 404, 'NOT_FOUND');
  const adjuntoPara = adjuntos(version);

  if (alcance === 'prueba') {
    const { rows: [yo] } = await query('SELECT id, nombre, email, role::text AS role, roles_extra::text[] AS roles_extra FROM users WHERE id = $1', [userId]);
    const destino = String(correo || yo?.email || '').trim();
    if (!destino) throw new AppError('Falta un correo al que mandarlo', 400, 'VALIDATION_ERROR');
    const roles = para ? rolesDePara(para) : rolesDeFila(yo);
    if (yo) await notifyUsers({ ...aviso(versionPara(v, roles)), targetUserIds: [yo.id], triggered_by_user_id: yo.id });
    // Sin clave de idempotencia: una prueba se puede repetir las veces que haga falta.
    const r = await mandarCorreo(v, { nombre: yo?.nombre, email: destino, roles }, await adjuntoPara(roles), null);
    await registrar({ version: v.version, alcance, userId, personas: 1, correos: r?.sent ? 1 : 0 });
    return {
      alcance, a: destino, para: nombrePara(roles) || 'versión completa',
      correo: r?.sent ? 'enviado' : (r?.reason || 'no salió'), detalle: r?.detalle || null,
    };
  }

  if (alcance !== 'equipo') throw new AppError('Alcance no válido', 400, 'VALIDATION_ERROR');
  const { rows: todos } = await query(
    `SELECT id, nombre, email, role::text AS role, roles_extra::text[] AS roles_extra FROM users
      WHERE active AND email IS NOT NULL AND email <> '' AND role <> 'tutor'
      ORDER BY id`);
  // A quien no le toca nada de esta versión no se le escribe: sería un correo vacío.
  const equipo = todos.filter((p) => leToca(p, aQuien, v) && traeAlgo(versionPara(v, rolesDeFila(p))));
  // Primero se reserva la fila: si dos arranques llegan a la vez, el índice
  // único deja pasar a uno y el otro recibe el error (y no manda nada).
  let fila;
  try {
    fila = await registrar({ version: v.version, alcance, userId, personas: equipo.length, correos: 0 });
  } catch (err) {
    if (err.code === '23505') throw new AppError(`La versión ${v.version} ya se mandó al equipo`, 409, 'YA_ENVIADA');
    throw err;
  }
  // Mandada ya: la que estuviera puesta para más tarde sobra.
  await query('DELETE FROM novedades_programadas WHERE version = $1 AND enviado_at IS NULL', [v.version]);
  // La campana, también con lo de cada rol: un aviso por combinación de roles.
  const porRoles = new Map();
  for (const p of equipo) {
    const k = claveDeRoles(rolesDeFila(p));
    porRoles.set(k, [...(porRoles.get(k) || []), p]);
  }
  for (const personas of porRoles.values()) {
    await notifyUsers({ ...aviso(versionPara(v, rolesDeFila(personas[0]))), targetUserIds: personas.map((p) => p.id), triggered_by_user_id: userId });
  }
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

/** A quién le llegaría: los mismos que en `enviar`. */
export async function destinatarios(version, aQuien) {
  const v = versionDe(version);
  if (!v) throw new AppError('Esa versión no existe', 404, 'NOT_FOUND');
  const { rows } = await query(
    `SELECT id, nombre, role::text AS role, roles_extra::text[] AS roles_extra FROM users
      WHERE active AND email IS NOT NULL AND email <> '' AND role <> 'tutor'
      ORDER BY nombre`);
  return rows.filter((p) => leToca(p, aQuien, v) && traeAlgo(versionPara(v, rolesDeFila(p)))).map(({ id, nombre }) => ({ id, nombre }));
}

/** La nota programada de una versión, o null. */
export async function programada(version) {
  const { rows: [p] } = await query(
    `SELECT p.version, p.enviar_at, p.a_quien, p.enviado_at, p.error, u.nombre AS programado_por
       FROM novedades_programadas p LEFT JOIN users u ON u.id = p.programado_por WHERE p.version = $1`, [version]);
  return p ? { ...p, campo: paraElCampo(p.enviar_at) } : null;
}

/** Deja la nota para una hora de Madrid, o la quita (`cuando` null). La manda `novedadesScheduler`. */
export async function programar(version, { cuando, aQuien = 'gestion', userId = null }, ahora = new Date()) {
  const v = versionDe(version);
  if (!v) throw new AppError('Esa versión no existe', 404, 'NOT_FOUND');
  if (cuando === null) {
    await query('DELETE FROM novedades_programadas WHERE version = $1 AND enviado_at IS NULL', [v.version]);
    return null;
  }
  const fecha = desdeElCampo(cuando);
  if (!fecha) throw new AppError('Fecha u hora inválida', 400, 'VALIDATION_ERROR');
  if (fecha <= ahora) throw new AppError('Esa hora ya ha pasado', 400, 'VALIDATION_ERROR');
  const { rows: ya } = await query("SELECT 1 FROM novedades_envios WHERE version = $1 AND alcance = 'equipo'", [v.version]);
  if (ya.length) throw new AppError(`La versión ${v.version} ya se mandó al equipo`, 409, 'YA_ENVIADA');
  await query(
    `INSERT INTO novedades_programadas (version, enviar_at, a_quien, programado_por) VALUES ($1, $2, $3, $4)
     ON CONFLICT (version) DO UPDATE SET enviar_at = $2, a_quien = $3, programado_por = $4, enviado_at = NULL, error = NULL`,
    [v.version, fecha, aQuien, userId]);
  return programada(v.version);
}

/**
 * La vuelta de la tarea: manda las que ya tocan. Se marcan ANTES de mandar, así
 * dos arranques a la vez no cogen la misma. Si falla, queda el motivo en la pantalla.
 */
export async function mandarLasProgramadas() {
  const { rows } = await query(
    `UPDATE novedades_programadas SET enviado_at = NOW(), error = NULL
      WHERE enviado_at IS NULL AND enviar_at <= NOW() RETURNING version, a_quien, programado_por`);
  let mandadas = 0;
  for (const p of rows) {
    try {
      await enviar(p.version, { alcance: 'equipo', aQuien: p.a_quien, userId: p.programado_por });
      mandadas += 1;
    } catch (err) {
      logger.error({ err: err.message, version: p.version }, 'Novedades: no se pudo mandar la nota programada');
      await query('UPDATE novedades_programadas SET error = $2 WHERE version = $1', [p.version, String(err.message).slice(0, 500)]);
    }
  }
  return { mandadas };
}
