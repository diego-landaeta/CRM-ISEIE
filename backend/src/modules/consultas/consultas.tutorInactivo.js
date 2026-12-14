/*
  AVISO DE TUTORES INACTIVOS (CRM-ISEIE#1019, gemela de CRM#1427; Diego, 07/12).

  «Aviso en la campana de quien supervisa tutores cuando un tutor activo lleva 7 días sin
  entrar en Moodle, o tiene consultas fuera de plazo. Un solo aviso por tutor y semana; se
  retira solo al entrar o al responder. Los días, ajustables desde la pantalla.»

  DE DÓNDE SALE. De lo que el CRM ya tiene, sin llamadas nuevas a Moodle:
    · SIN ENTRAR: `tutor_campus.ultimo_acceso_moodle`, que apunta la vuelta diaria de los
      alumnos de cada tutor (consultas.alumnos.js) con el `lastaccess` que Moodle ya da en
      esa vuelta. Solo se usa si se leyó hace poco (DIAS_DATO_VALIDO): si el campus lleva
      días sin contestar, el dato es viejo y avisar por él sería culpar al tutor. Si nunca
      ha entrado en ninguno de sus cursos (o no tiene), no se sabe: no se avisa.
    · FUERA DE PLAZO: sus consultas abiertas que pasan el umbral de administración, el
      mismo de «Consulta fuera de plazo» (`umbralesDeAviso`, consultas.plazos.js).
  Quien está «No disponible» en Consultas (vacaciones, baja) no cuenta.

  A QUIÉN. A quien tiene `consultas.aviso_inactivos` (de serie, los admin; el superadmin,
  siempre) y a quien supervisa tutores (`tutores.supervisar`), con su alcance: los campus
  donde pasa (superadmin y soporte, todos). Nunca al propio tutor. Quien tiene el panel
  de Consultas va a Consultas › Tutores; quien solo supervisa, a su ficha en Supervisión.
  Cada uno lo apaga en «Mis preferencias» (campana y correo), como los demás.

  CUÁNDO. En la vuelta de los plazos de las consultas (cada 15 min): es solo la base.
    · Un aviso por tutor como mucho cada `dias_entre_avisos` (7 de serie): se guarda cuándo
      en `tutor_avisos_inactividad`. Mientras tanto el aviso abierto se pone al día sin
      volver a sonar (cuántos días, cuántas consultas).
    · Se retira solo (`resolverAvisos`) en cuanto deja de estar inactivo: entra en Moodle
      (lo ve la vuelta diaria de alumnos) y no le quedan consultas fuera de plazo.
    · Apagado desde la pantalla: se retiran los abiertos y no sale ninguno.

  CORREO. Solo con «También por correo» encendido en la pantalla (apagado de serie), por
  Brevo con la plantilla de siempre y solo al crear el aviso. Respeta «Mis preferencias»
  y el freno de correos a tutores: un supervisor que es tutor no lo recibe mientras el
  freno esté puesto.

  Los ajustes viven en `tutores_avisos_ajustes` (migración 385). Sin ella, el aviso no
  hace nada y la pantalla lo dice.
*/
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { sendEmail } from '../../shared/services/brevo.service.js';
import {
  correo, parrafo, boton, nota, enlace, esc,
} from '../../shared/services/email-plantilla.service.js';
import { noEscribirATutores } from '../../shared/config/frenoTutores.js';
import { notifyUsers, resolverAvisos } from '../notifications/notifications.service.js';
import { explicarPermisos } from '../permissions/permissions.service.js';
import { umbralesDeAviso } from './consultas.plazos.js';
import { ESPERA } from './consultas.avisosAgrupados.js';

/** El aviso, en la campana y en «Mis preferencias» (avisos_apagados). */
export const AVISO_TUTOR_INACTIVO = 'tutor_inactivo';

/** Sin nada guardado en la pantalla. */
export const DE_SERIE = Object.freeze({ activo: true, dias_sin_entrar: 7, dias_entre_avisos: 7, correo: false });
/** Límites de los días (los mismos que el CHECK de la migración). */
export const DIAS_MIN = 1;
export const DIAS_MAX = 60;
/** Un último acceso leído hace más de esto no vale: el campus no contesta. */
export const DIAS_DATO_VALIDO = 3;

const DIA = 86_400_000;

// ─── La migración ─────────────────────────────────────────────────────────────

let hayMigracion = null;
/** Para las pruebas. */
export function _olvidar() { hayMigracion = null; }

/** ¿Está la 385? Sin ella no hay dónde leer el último acceso ni los ajustes. */
export async function migracionAplicada() {
  if (hayMigracion !== null) return hayMigracion;
  try {
    const { rows } = await query(
      `SELECT (SELECT COUNT(*) FROM information_schema.tables
                WHERE table_schema = 'public' AND table_name IN ('tutores_avisos_ajustes', 'tutor_avisos_inactividad'))::int AS tablas,
              (SELECT COUNT(*) FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'tutor_campus' AND column_name = 'ultimo_acceso_moodle')::int AS columna`);
    hayMigracion = rows[0].tablas === 2 && rows[0].columna === 1;
  } catch (err) {
    logger.warn({ err: err.message }, 'tutores inactivos: no se ha podido comprobar la migración 385');
    return false;
  }
  if (!hayMigracion) logger.warn('Falta la migración 385 (aviso de tutores inactivos): el aviso no sale');
  return hayMigracion;
}

// ─── Los ajustes de la pantalla ───────────────────────────────────────────────

/** Lo puesto en Consultas › Tutores, o lo de serie. */
export async function leerAjustes() {
  if (!(await migracionAplicada())) return { ...DE_SERIE, sinMigracion: true, cambiadoPor: null, cambiadoAt: null };
  const { rows } = await query(
    `SELECT a.activo, a.dias_sin_entrar, a.dias_entre_avisos, a.correo, a.updated_at, u.nombre AS cambiado_por
       FROM tutores_avisos_ajustes a LEFT JOIN users u ON u.id = a.updated_by WHERE a.id = 1`);
  const r = rows[0];
  if (!r) return { ...DE_SERIE, sinMigracion: false, cambiadoPor: null, cambiadoAt: null };
  return {
    activo: r.activo,
    dias_sin_entrar: Number(r.dias_sin_entrar),
    dias_entre_avisos: Number(r.dias_entre_avisos),
    correo: r.correo,
    sinMigracion: false,
    cambiadoPor: r.cambiado_por || null,
    cambiadoAt: r.updated_at,
  };
}

/** Guarda los ajustes (ya validados) y devuelve cómo quedan. */
export async function guardarAjustes({ activo, dias_sin_entrar, dias_entre_avisos, correo: conCorreo }, userId) {
  if (!(await migracionAplicada())) {
    const { AppError } = await import('../../shared/utils/AppError.js');
    throw new AppError('Falta aplicar la migración 385 en la base: el aviso aún no se puede ajustar.', 409, 'SIN_MIGRACION');
  }
  await query(
    `INSERT INTO tutores_avisos_ajustes (id, activo, dias_sin_entrar, dias_entre_avisos, correo, updated_by, updated_at)
     VALUES (1, $1, $2, $3, $4, $5, NOW())
     ON CONFLICT (id) DO UPDATE SET activo = $1, dias_sin_entrar = $2, dias_entre_avisos = $3, correo = $4,
                                    updated_by = $5, updated_at = NOW()`,
    [activo, dias_sin_entrar, dias_entre_avisos, conCorreo, userId || null]);
  return leerAjustes();
}

// ─── Quién está inactivo ──────────────────────────────────────────────────────

/**
 * Los tutores inactivos ahora: `Map(tutorId → { tutorId, nombre, sinEntrar[], fueraDePlazo[] })`.
 *   sinEntrar:    [{ projectId, campus, ultimoAcceso, dias }] — campus donde lleva los días sin entrar.
 *   fueraDePlazo: [{ projectId, campus, n, desde }] — consultas abiertas pasadas del umbral.
 * `projectIds`: solo esos campus (null = todos).
 */
export async function tutoresInactivos({ ahora = new Date(), ajustes = DE_SERIE, env = process.env, projectIds = null } = {}) {
  const horas = umbralesDeAviso(env).administracion;
  const [{ rows: sinEntrar }, { rows: fuera }] = await Promise.all([
    query(
      `SELECT tc.tutor_id, u.nombre, tc.project_id, p.nombre AS campus, tc.ultimo_acceso_moodle,
              FLOOR(EXTRACT(EPOCH FROM ($1::timestamptz - tc.ultimo_acceso_moodle)) / 86400)::int AS dias
         FROM tutor_campus tc
         JOIN users u ON u.id = tc.tutor_id AND u.active AND u.consultas_disponible IS NOT FALSE
         JOIN projects p ON p.id = tc.project_id AND p.active
        WHERE tc.estado = 'activa' AND tc.moodle_user_id IS NOT NULL
          AND tc.ultimo_acceso_moodle IS NOT NULL
          AND tc.ultimo_acceso_leido_at >= $1::timestamptz - make_interval(days => $3::int)
          AND tc.ultimo_acceso_moodle <= $1::timestamptz - make_interval(days => $2::int)
          AND ($4::int[] IS NULL OR tc.project_id = ANY($4::int[]))
        ORDER BY tc.tutor_id, tc.project_id`,
      [ahora, ajustes.dias_sin_entrar, DIAS_DATO_VALIDO, projectIds]),
    query(
      `SELECT c.tutor_id, u.nombre, c.project_id, p.nombre AS campus, COUNT(*)::int AS n, MIN(${ESPERA}) AS desde
         FROM consultas c
         JOIN users u ON u.id = c.tutor_id AND u.active AND u.consultas_disponible IS NOT FALSE
         JOIN projects p ON p.id = c.project_id
        WHERE c.estado = 'abierta' AND c.tutor_id IS NOT NULL
          AND ${ESPERA} <= $1::timestamptz - make_interval(secs => $2::float8 * 3600)
          AND ($3::int[] IS NULL OR c.project_id = ANY($3::int[]))
        GROUP BY c.tutor_id, u.nombre, c.project_id, p.nombre
        ORDER BY c.tutor_id, c.project_id`,
      [ahora, horas, projectIds]),
  ]);
  const out = new Map();
  const de = (r) => {
    const id = Number(r.tutor_id);
    if (!out.has(id)) out.set(id, { tutorId: id, nombre: r.nombre, sinEntrar: [], fueraDePlazo: [] });
    return out.get(id);
  };
  for (const r of sinEntrar) {
    de(r).sinEntrar.push({ projectId: Number(r.project_id), campus: r.campus, ultimoAcceso: r.ultimo_acceso_moodle, dias: Number(r.dias) });
  }
  for (const r of fuera) {
    de(r).fueraDePlazo.push({ projectId: Number(r.project_id), campus: r.campus, n: Number(r.n), desde: r.desde });
  }
  return out;
}

/** Los campus de un tutor inactivo donde pasa algo. */
export const campusDe = (t) => [...new Set([...t.sinEntrar, ...t.fueraDePlazo].map((x) => x.projectId))];

/**
 * Para las pantallas (Consultas › Tutores y Supervisión): a cada tutor, su última entrada a
 * Moodle en esos campus y cuántas consultas tiene fuera de plazo. Sin la migración, null y 0.
 */
export async function conActividad(tutores, projectIds = null, { ahora = new Date(), env = process.env } = {}) {
  if (!tutores.length) return tutores;
  const ids = tutores.map((t) => Number(t.id));
  const hay = await migracionAplicada();
  const horas = umbralesDeAviso(env).administracion;
  const [{ rows: accesos }, { rows: fuera }] = await Promise.all([
    hay
      ? query(
        `SELECT tc.tutor_id, MAX(tc.ultimo_acceso_moodle) AS ultimo
           FROM tutor_campus tc
          WHERE tc.tutor_id = ANY($1::int[]) AND tc.estado = 'activa'
            AND ($2::int[] IS NULL OR tc.project_id = ANY($2::int[]))
          GROUP BY tc.tutor_id`, [ids, projectIds])
      : { rows: [] },
    query(
      `SELECT c.tutor_id, COUNT(*)::int AS n FROM consultas c
        WHERE c.tutor_id = ANY($1::int[]) AND c.estado = 'abierta'
          AND ${ESPERA} <= $2::timestamptz - make_interval(secs => $3::float8 * 3600)
          AND ($4::int[] IS NULL OR c.project_id = ANY($4::int[]))
        GROUP BY c.tutor_id`, [ids, ahora, horas, projectIds]),
  ]);
  const ultimo = new Map(accesos.map((r) => [Number(r.tutor_id), r.ultimo]));
  const n = new Map(fuera.map((r) => [Number(r.tutor_id), Number(r.n)]));
  return tutores.map((t) => ({
    ...t,
    ultimo_acceso_moodle: ultimo.get(Number(t.id)) || null,
    consultas_fuera_de_plazo: n.get(Number(t.id)) || 0,
  }));
}

// ─── A quién ──────────────────────────────────────────────────────────────────

/** Panel de Consultas › Tutores, o la ficha del tutor en Supervisión para quien solo supervisa. */
export const ENLACE_PANEL = '/consultas/tutores';
export const enlaceSupervision = (tutorId) => `/mis-cursos/campus?vista=supervision&tutor=${tutorId}`;

/**
 * Quién recibe el aviso de ese tutor, agrupado por el enlace que le sirve:
 * `[{ link, ids: [] }]`. `permisos`: caché de la vuelta (userId → mapa).
 */
export async function destinatariosDe(tutorId, projectIds, permisos = new Map()) {
  const { rows } = await query(
    `SELECT u.id FROM users u
      WHERE u.active AND u.id <> $2
        AND (u.role IN ('superadmin', 'soporte')
             OR EXISTS (SELECT 1 FROM user_projects up
                         WHERE up.user_id = u.id AND up.active AND up.project_id = ANY($1::int[])))
      ORDER BY u.id`, [projectIds, tutorId]);
  const porEnlace = new Map();
  for (const { id } of rows) {
    const uid = Number(id);
    let mapa = permisos.get(uid);
    if (mapa === undefined) {
      try {
        mapa = (await explicarPermisos(uid))?.mapa || {};
      } catch (err) {
        logger.warn({ err: err.message, userId: uid }, 'tutores inactivos: no se pudieron leer los permisos de un destinatario');
        mapa = {};
      }
      permisos.set(uid, mapa);
    }
    const recibe = mapa['consultas.aviso_inactivos'] === true || mapa['tutores.supervisar'] === true;
    if (!recibe) continue;
    const link = mapa['consultas.view'] === true ? ENLACE_PANEL : enlaceSupervision(tutorId);
    if (!porEnlace.has(link)) porEnlace.set(link, []);
    porEnlace.get(link).push(uid);
  }
  return [...porEnlace.entries()].map(([link, ids]) => ({ link, ids }));
}

// ─── El texto ─────────────────────────────────────────────────────────────────

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const fechaCorta = (d) => new Intl.DateTimeFormat('es-ES', {
  day: 'numeric', month: 'short', timeZone: process.env.APP_TIMEZONE || 'Europe/Madrid',
}).format(new Date(d));

/** Lo que se guarda (y se compara para saber si el texto ha cambiado). */
export function motivosDe(t) {
  return {
    sin_entrar: t.sinEntrar.map((x) => ({ project_id: x.projectId, dias: x.dias })),
    fuera_de_plazo: t.fueraDePlazo.map((x) => ({ project_id: x.projectId, n: x.n })),
  };
}

/** `{ title, message }` del aviso de un tutor. */
export function textoDelAviso(t) {
  const dias = Math.max(0, ...t.sinEntrar.map((x) => x.dias));
  const n = t.fueraDePlazo.reduce((s, x) => s + x.n, 0);
  const partes = [
    t.sinEntrar.length ? `lleva ${plural(dias, 'día', 'días')} sin entrar en Moodle` : null,
    n ? `tiene ${plural(n, 'consulta fuera de plazo', 'consultas fuera de plazo')}` : null,
  ].filter(Boolean);
  const porCampus = new Map();
  const linea = (x) => {
    if (!porCampus.has(x.projectId)) porCampus.set(x.projectId, { campus: x.campus, cosas: [] });
    return porCampus.get(x.projectId).cosas;
  };
  for (const x of t.sinEntrar) linea(x).push(`sin entrar desde el ${fechaCorta(x.ultimoAcceso)}`);
  for (const x of t.fueraDePlazo) linea(x).push(`${plural(x.n, 'consulta fuera de plazo', 'consultas fuera de plazo')} (la más antigua, del ${fechaCorta(x.desde)})`);
  return {
    title: `${t.nombre || 'Un tutor'} ${partes.join(' y ')}`,
    message: [...porCampus.values()].map((c) => `${c.campus}: ${c.cosas.join(' · ')}`).join('. '),
  };
}

// ─── El estado guardado y la campana ──────────────────────────────────────────

/** Los avisos abiertos de tutores inactivos: `Map(tutorId → [ids])`. */
async function abiertosPorTutor() {
  const { rows } = await query(
    `SELECT id, (metadata->>'tutor_id')::int AS tutor_id FROM admin_notifications
      WHERE type = $1 AND NOT (metadata ? 'resuelta_at') ORDER BY id`, [AVISO_TUTOR_INACTIVO]);
  const out = new Map();
  for (const r of rows) {
    const t = Number(r.tutor_id);
    if (!out.has(t)) out.set(t, []);
    out.get(t).push(Number(r.id));
  }
  return out;
}

async function estadosDe(tutorIds) {
  if (!tutorIds.length) return new Map();
  const { rows } = await query(
    'SELECT tutor_id, avisado_at, motivos FROM tutor_avisos_inactividad WHERE tutor_id = ANY($1::int[])', [tutorIds]);
  return new Map(rows.map((r) => [Number(r.tutor_id), { avisadoAt: new Date(r.avisado_at), motivos: r.motivos || {} }]));
}

/**
 * Correo a quien lo recibe, tiene correo, no lo ha apagado y no le frena el freno de tutores.
 * `grupos`: los de `destinatariosDe` (`[{ link, ids }]`), para que el botón lleve a cada uno
 * a lo que puede ver (quien solo supervisa no ve el panel de Consultas: va a Supervisión).
 */
async function correosDelAviso(t, grupos, texto, { enviar, ahora }) {
  const ids = grupos.flatMap((g) => g.ids);
  const linkDe = new Map(grupos.flatMap((g) => g.ids.map((id) => [Number(id), g.link])));
  const { rows } = await query(
    `SELECT u.id, u.nombre, u.email,
            (u.role::text IN ('tutor', 'tutor_redactor')
              OR COALESCE(u.roles_extra, '{}')::text[] && ARRAY['tutor', 'tutor_redactor']) AS es_tutor
       FROM users u
      WHERE u.id = ANY($1::int[]) AND u.active AND u.email IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM avisos_apagados a WHERE a.user_id = u.id AND a.aviso = $2)`,
    [ids, AVISO_TUTOR_INACTIVO]);
  const freno = noEscribirATutores();
  let enviados = 0;
  for (const p of rows) {
    if (p.es_tutor && freno) {
      logger.info({ userId: p.id, tutorId: t.tutorId }, 'tutores inactivos: correo sin enviar (freno de correos a tutores)');
      continue;
    }
    const { htmlContent, textContent } = correo({
      proyecto: {},
      titulo: 'Un tutor necesita que lo mires',
      saludo: p.nombre || null,
      resumen: texto.title,
      bloques: [
        parrafo(`<strong>${esc(texto.title)}</strong>.`),
        parrafo(esc(texto.message)),
        boton({ texto: 'Ver los tutores en el CRM', url: enlace((linkDe.get(Number(p.id)) || ENLACE_PANEL).slice(1)) }),
        nota('Un aviso por tutor como mucho cada semana; se retira solo cuando vuelve a entrar en Moodle y responde. Puedes apagarlo en «Mis preferencias» («Tutor inactivo»).'),
      ],
    });
    const r = await enviar({
      to: p.email, subject: `Tutor inactivo: ${t.nombre || 'un tutor'}`, htmlContent, textContent,
      tags: ['tutores', 'administracion', 'tutor-inactivo'],
      clave: `tutor-inactivo-${t.tutorId}-${ahora.toISOString().slice(0, 10)}-${p.id}`,
    }).catch((err) => ({ sent: false, error: err.message }));
    if (r?.sent) enviados += 1;
  }
  return enviados;
}

/** Un aviso nuevo para ese tutor: uno por enlace (panel o Supervisión). Devuelve los ids creados. */
async function avisar(t, grupos, texto) {
  const ids = [];
  for (const g of grupos) {
    const n = await notifyUsers({
      targetUserIds: g.ids, type: AVISO_TUTOR_INACTIVO, title: texto.title, message: texto.message, link_path: g.link,
      metadata: { tutor_id: t.tutorId, project_ids: campusDe(t), motivos: motivosDe(t) },
    });
    if (n) ids.push(Number(n.id));
  }
  return ids;
}

/**
 * La vuelta: retira lo que ya no hace falta, pone al día lo abierto y avisa de quien lo
 * necesita (como mucho una vez cada `dias_entre_avisos` por tutor). Devuelve cifras.
 */
export async function revisarTutoresInactivos({ ahora = new Date(), enviar = sendEmail, env = process.env } = {}) {
  const r = { activo: true, inactivos: 0, avisados: 0, actualizados: 0, retirados: 0, correos: 0, errores: 0 };
  if (!(await migracionAplicada())) return { ...r, sinMigracion: true };
  const ajustes = await leerAjustes();
  r.activo = ajustes.activo;
  const inactivos = ajustes.activo ? await tutoresInactivos({ ahora, ajustes, env }) : new Map();
  r.inactivos = inactivos.size;
  const abiertos = await abiertosPorTutor();

  // 1. Quien ya no está inactivo (ha entrado, ha respondido) o el aviso se ha apagado.
  for (const [tutorId, ids] of abiertos) {
    if (inactivos.has(tutorId)) continue;
    r.retirados += await resolverAvisos(ids, ajustes.activo ? 'al_dia' : 'apagado', ahora);
  }

  // 2. Los inactivos: avisar o poner al día.
  const estados = await estadosDe([...inactivos.keys()]);
  const permisos = new Map();
  for (const t of inactivos.values()) {
    try {
      const suyos = abiertos.get(t.tutorId) || [];
      const estado = estados.get(t.tutorId);
      const motivos = motivosDe(t);
      const texto = textoDelAviso(t);
      const enLaVentana = estado && ahora.getTime() - estado.avisadoAt.getTime() < ajustes.dias_entre_avisos * DIA;
      if (enLaVentana) {
        // Ya se avisó hace poco: lo abierto se pone al día sin volver a sonar. Si se retiró
        // (entró o respondió) y vuelve a estar inactivo, espera a que pase la semana.
        if (suyos.length && JSON.stringify(motivos) !== JSON.stringify(estado.motivos)) {
          await query(
            `UPDATE admin_notifications SET title = $2, message = $3, metadata = metadata || $4::jsonb
              WHERE id = ANY($1::int[])`,
            [suyos, texto.title, texto.message, JSON.stringify({ project_ids: campusDe(t), motivos })]);
          await query('UPDATE tutor_avisos_inactividad SET motivos = $2 WHERE tutor_id = $1', [t.tutorId, JSON.stringify(motivos)]);
          r.actualizados += 1;
        }
        continue;
      }
      const grupos = await destinatariosDe(t.tutorId, campusDe(t), permisos);
      // Sin nadie, nada: una lista vacía en la campana se entendería como «para todos».
      if (!grupos.length) continue;
      const creados = await avisar(t, grupos, texto);
      if (!creados.length) continue;
      // El de la semana pasada, si sigue abierto, lo sustituye este: uno solo en la campana.
      if (suyos.length) r.retirados += await resolverAvisos(suyos, 'sustituido', ahora);
      let correos = 0;
      if (ajustes.correo) {
        try {
          correos = await correosDelAviso(t, grupos, texto, { enviar, ahora });
        } catch (err) {
          logger.warn({ tutorId: t.tutorId, err: err.message }, 'tutores inactivos: el correo ha fallado');
        }
      }
      await query(
        `INSERT INTO tutor_avisos_inactividad (tutor_id, avisado_at, motivos, notificaciones, correos)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (tutor_id) DO UPDATE SET avisado_at = $2, motivos = $3, notificaciones = $4, correos = $5`,
        [t.tutorId, ahora, JSON.stringify(motivos), creados, correos]);
      r.avisados += 1;
      r.correos += correos;
    } catch (err) {
      r.errores += 1;
      logger.warn({ tutorId: t.tutorId, err: err.message }, 'tutores inactivos: el aviso ha fallado');
    }
  }
  return r;
}

/** Para la pantalla: los ajustes y quién está inactivo ahora en esos campus. */
export async function estadoParaLaPantalla(projectIds = null, { ahora = new Date(), env = process.env } = {}) {
  const ajustes = await leerAjustes();
  if (ajustes.sinMigracion) return { ajustes, tutores: [] };
  const inactivos = await tutoresInactivos({ ahora, ajustes, env, projectIds });
  return {
    ajustes,
    tutores: [...inactivos.values()].map((t) => ({
      id: t.tutorId,
      nombre: t.nombre,
      dias_sin_entrar: t.sinEntrar.length ? Math.max(...t.sinEntrar.map((x) => x.dias)) : null,
      consultas_fuera_de_plazo: t.fueraDePlazo.reduce((s, x) => s + x.n, 0),
      campus: [...new Set([...t.sinEntrar, ...t.fueraDePlazo].map((x) => x.campus))],
    })),
  };
}
