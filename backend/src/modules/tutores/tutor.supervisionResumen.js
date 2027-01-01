/*
  RESUMEN SEMANAL AL SUPERVISOR DE TUTORES (CRM-ISEIE#877, gemela de CRM#1259).

  «El supervisor (`tutores.supervisar`) tiene que entrar a mirar uno por uno.» Los lunes
  por la mañana le llega un correo con lo atrasado de cada tutor de SUS campus:

    · consultas fuera de plazo: abiertas y pasadas del umbral de administración, el mismo
      de «Consulta fuera de plazo» (`umbralesDeAviso`, consultas.plazos.js);
    · entregas por corregir con más de N días: N es el de administración
      (ENTREGAS_AVISO_ADMIN_DIAS, 5 de serie). Se leen de los avisos abiertos de
      «Entregas sin corregir» de cada tutora (los que pone y retira la vuelta de las
      entregas, tutor.entregasSinCorregir.js): sin llamadas nuevas a Moodle. Si el plugin
      del CRM en Moodle no está encendido, esa vuelta no corre y el correo lo dice;
    · alumnos sin mensajes: la cifra del panel de Supervisión (`panelDeTutores`);
    · tareas vencidas: sus tareas de tutora abiertas con la fecha pasada (las mismas que
      enseña «Sus tareas» en Supervisión, con el mismo recorte por empresa).
  Y a cada tutor, el enlace a su ficha en Supervisión.

  SOLO LECTURA y con el MISMO ALCANCE que la pantalla: la lista sale de `lista()` de
  tutor.supervision.js con el usuario del supervisor, así que lo que no ve en Supervisión
  tampoco le llega por correo. Ni IBAN ni DNI ni el correo de los tutores: solo su nombre.

  A QUIÉN. A cada persona activa y con correo que tiene `tutores.supervisar` POR SU ROL
  (el fijo, uno de más, lo cambiado en Roles o su rol a medida) O POR EXCEPCIÓN, salvo
  quien lo haya apagado en «Mis preferencias» (aviso `resumen_supervision`, la casilla
  «No quiero el resumen»). Al superadmin el permiso le viene por serlo («todo, siempre»)
  y eso NO cuenta (revisión de la PR, 16/12): de serie no le llega; si lo quiere, se le
  pone la excepción en su ficha, como a cualquiera. Soporte, como el resto: el catálogo
  no se lo da a ningún rol. Nunca se habla de uno mismo. Si no hay nada atrasado, no se
  manda.

  FRENOS. El correo solo sale con el interruptor encendido: Configuración › Avisos del
  sistema («Resumen semanal de tutores (supervisión)») y, si la pantalla no dice nada,
  SUPERVISION_RESUMEN_CORREOS_ACTIVOS=true en el `.env` (supervisionResumen.interruptor.js).
  Apagado de serie: se arma y se anota en el registro, sin llamar a Brevo. Un supervisor
  que es tutor tampoco lo recibe mientras esté puesto el freno de correos a tutores. La
  clave del correo lleva el lunes: ni un reinicio ni dos vueltas lo repiten.

  La vista previa (GET /api/tutores/supervision/resumen-semanal) arma el mismo correo para
  quien mira, con sus datos de ahora, y dice si le saldría y por qué no.
*/
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { sendEmail } from '../../shared/services/brevo.service.js';
import {
  correo, parrafo, boton, nota, enlace, esc, seccion, T,
} from '../../shared/services/email-plantilla.service.js';
import { noEscribirATutores } from '../../shared/config/frenoTutores.js';
import { pluginMoodleActivo } from '../../shared/config/soloEnPruebas.js';
import { diaDeMadrid } from '../../shared/utils/diaDeMadrid.js';
import { explicarPermisos } from '../permissions/permissions.service.js';
import { POR_CLAVE } from '../permissions/catalogo.js';
import { umbralesDeAviso } from '../consultas/consultas.plazos.js';
import { ESPERA } from '../consultas/consultas.avisosAgrupados.js';
import { hayEnPantalla } from '../../shared/config/moodleAjustesCampus.js';
import { existeEquipos, existeTipos } from '../tasks/tasks.equipos.model.js';
import { diasAvisoAdmin } from './tutor.entregasAdministracion.js';
import { horaDe } from '../../jobs/latido.js';
import { correosActivos, CLAVE_CORREOS_RESUMEN } from './supervisionResumen.interruptor.js';
import {
  lista, campusQueMira, sqlTareaDeTutora, VIVA,
} from './tutor.supervision.js';

/** El permiso de la Supervisión de tutores: quien lo tiene recibe el resumen. */
const PERMISO = 'tutores.supervisar';

/** El aviso en «Mis preferencias» (avisos_apagados): apagarlo es «No quiero el resumen». */
export const AVISO_RESUMEN_SUPERVISION = 'resumen_supervision';

/** Tutores con algo atrasado que caben en un correo; el resto, «y N más». */
export const MAX_TUTORES = 40;

const DIA = 86_400_000;
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** La hora de los lunes (Madrid): la de la pantalla de tareas programadas, SUPERVISION_RESUMEN_HORA o las 8. */
export const horaDelResumen = (env = process.env) => horaDe('supervision_resumen', 'SUPERVISION_RESUMEN_HORA', 8, env);

/** El interruptor del correo: Avisos del sistema y, si no dice nada, el `.env`. Apagado de serie. */
export { correosActivos, CLAVE_CORREOS_RESUMEN };

/**
 * Si a esa persona le llega de serie, con lo que devuelve `explicarPermisos`: tiene
 * `tutores.supervisar` por su rol o por excepción. Al superadmin todo le viene por serlo
 * (permissions/resolver.js), así que a él solo le cuenta la excepción puesta en su ficha.
 */
export function loRecibeDeSerie(e) {
  if (e?.mapa?.[PERMISO] !== true) return false;
  // Le viene por ser superadmin, no por su rol ni por excepción: solo cuenta si además se la han puesto.
  if (e.origenes?.[PERMISO]?.tipo === 'superadmin') return e.excepciones?.[PERMISO] === true;
  return true;
}

/** La ficha del tutor en Supervisión (Mi campus › Supervisión de tutores). */
export const enlaceFicha = (tutorId) => `mis-cursos/campus?vista=supervision&tutor=${tutorId}`;

/** El `req` con el que se mira como el supervisor: el mismo alcance que su pantalla. */
const comoPersona = (p) => ({ user: { userId: Number(p.id), role: p.role } });

// ─── Lo atrasado de cada tutor ────────────────────────────────────────────────

/** Cuántas de esas consultas pasan el umbral de administración de SU campus (#840), por tutor. */
export function contarFueraDePlazo(filas, env = process.env) {
  const porTutor = new Map();
  for (const f of filas) {
    if (Number(f.horas) < umbralesDeAviso(env, Number(f.project_id)).administracion) continue;
    const id = Number(f.tutor_id);
    porTutor.set(id, (porTutor.get(id) || 0) + 1);
  }
  return porTutor;
}

/**
 * Las horas de «fuera de plazo» que se cuentan en el resumen: las de sus campus si coinciden;
 * null si son distintas (entonces se dice «el plazo de su campus»). `campus` null = todos.
 */
export function horasDelResumen(campus, env = process.env) {
  if (!hayEnPantalla(['CONSULTAS_PLAZO_HORAS', 'CONSULTAS_RECORDATORIO_HORAS', 'CONSULTAS_AVISO_ADMIN_HORAS'])) {
    return umbralesDeAviso(env).administracion;
  }
  const distintas = new Set((campus || []).map((id) => umbralesDeAviso(env, id).administracion));
  return distintas.size === 1 ? [...distintas][0] : null;
}

/** Consultas abiertas pasadas del umbral de administración de su campus, por tutor, en esos campus. */
async function fueraDePlazo(ids, campus, ahora, env) {
  const { rows } = await query(
    `SELECT c.tutor_id, c.project_id, EXTRACT(EPOCH FROM ($2::timestamptz - ${ESPERA})) / 3600.0 AS horas
       FROM consultas c
      WHERE c.estado = 'abierta' AND c.tutor_id = ANY($1::int[])
        AND ($3::int[] IS NULL OR c.project_id = ANY($3::int[]))`, [ids, ahora, campus]);
  return contarFueraDePlazo(rows, env);
}

/** De una clave de entrega (`campus-tarea-alumno-ms`), sus partes. */
function partesDe(clave) {
  const m = /^(\d+)-(\d+)-(\d+)-(\d+)$/.exec(String(clave));
  return m ? { projectId: Number(m[1]), entrega: `${m[1]}-${m[2]}-${m[3]}`, entregadaAt: Number(m[4]) } : null;
}

/**
 * Entregas por corregir de más de `dias`, por tutor, de los avisos abiertos de «Entregas sin
 * corregir» (la vuelta de las entregas los retira al corregirlas). Una entrega cuenta una vez
 * aunque salga en dos avisos; las ya corregidas desde el CRM (`metadata.corregidas`), no.
 */
async function entregasAtrasadas(ids, campus, ahora, dias) {
  const { rows } = await query(
    `SELECT (metadata->>'tutor_id')::int AS tutor_id, metadata
       FROM admin_notifications
      WHERE type = 'entregas_sin_corregir' AND NOT (metadata ? 'resuelta_at')
        AND (metadata->>'tutor_id')::int = ANY($1::int[])`, [ids]);
  const limite = ahora.getTime() - dias * DIA;
  const porTutor = new Map();
  for (const r of rows) {
    const id = Number(r.tutor_id);
    const m = r.metadata || {};
    const corregidas = new Set(Array.isArray(m.corregidas) ? m.corregidas.map(String) : []);
    if (!porTutor.has(id)) porTutor.set(id, new Set());
    for (const c of Array.isArray(m.claves) ? m.claves : []) {
      const e = partesDe(c);
      if (!e || corregidas.has(e.entrega) || e.entregadaAt > limite) continue;
      if (campus && !campus.includes(e.projectId)) continue;
      porTutor.get(id).add(e.entrega);
    }
  }
  return new Map([...porTutor].map(([id, s]) => [id, s.size]));
}

/** Tareas de tutora abiertas con la fecha pasada, con el recorte de «Sus tareas». */
async function tareasVencidas(ids, campus, ahora) {
  const equipos = await existeEquipos();
  const tipos = equipos && (await existeTipos());
  const { rows } = await query(
    `SELECT t.assigned_to AS tutor_id, COUNT(*)::int AS n
       FROM tasks t
      WHERE t.assigned_to = ANY($1::int[]) AND ${VIVA('t')} AND t.status <> 'hecha'
        AND t.due_date IS NOT NULL AND t.due_date < $3::timestamptz
        AND ${sqlTareaDeTutora('t', '$2', { equipos, tipos })}
      GROUP BY t.assigned_to`, [ids, campus, ahora]);
  return new Map(rows.map((r) => [Number(r.tutor_id), Number(r.n)]));
}

/**
 * Lo del resumen de una persona: los tutores de sus campus (los de su Supervisión) con lo
 * atrasado de cada uno. `persona`: `{ id, role }`.
 */
export async function resumenDe(persona, { ahora = new Date(), env = process.env } = {}) {
  const req = comoPersona(persona);
  const campus = await campusQueMira(req);
  const { tutores } = await lista(req);
  const ids = tutores.map((t) => t.id);
  const dias = diasAvisoAdmin(env);
  const conEntregas = pluginMoodleActivo();
  const [fuera, entregas, vencidas] = ids.length
    ? await Promise.all([
      fueraDePlazo(ids, campus, ahora, env),
      conEntregas ? entregasAtrasadas(ids, campus, ahora, dias) : new Map(),
      tareasVencidas(ids, campus, ahora),
    ])
    : [new Map(), new Map(), new Map()];
  const filas = tutores.map((t) => {
    const f = {
      id: t.id,
      nombre: t.nombre,
      campus: t.campus || [],
      disponible: t.disponible,
      consultasFueraDePlazo: fuera.get(t.id) || 0,
      entregasAtrasadas: entregas.get(t.id) || 0,
      alumnosSinMensajes: t.alumnos_sin_mensajes || 0,
      tareasVencidas: vencidas.get(t.id) || 0,
      enlace: enlace(enlaceFicha(t.id)),
    };
    f.total = f.consultasFueraDePlazo + f.entregasAtrasadas + f.alumnosSinMensajes + f.tareasVencidas;
    return f;
  });
  const conAtrasos = filas.filter((f) => f.total > 0)
    .sort((a, b) => b.total - a.total || String(a.nombre).localeCompare(String(b.nombre), 'es'));
  const sum = (k) => filas.reduce((s, f) => s + f[k], 0);
  return {
    campus,
    tutores: filas.length,
    conAtrasos,
    alDia: filas.filter((f) => f.total === 0).map((f) => f.nombre),
    totales: {
      consultasFueraDePlazo: sum('consultasFueraDePlazo'),
      entregasAtrasadas: sum('entregasAtrasadas'),
      alumnosSinMensajes: sum('alumnosSinMensajes'),
      tareasVencidas: sum('tareasVencidas'),
    },
    umbrales: { horasConsultas: horasDelResumen(campus, env), diasEntregas: dias, conEntregas },
  };
}

// ─── La marca y el correo ─────────────────────────────────────────────────────

/**
 * La marca de sus campus: la del primero activo (por id). Quien ve el CRM entero, la del
 * único campus si solo hay uno; si no, la del CRM. `{ proyecto, projectId, campus, nombres }`.
 */
export async function marcaDeSusCampus(campus) {
  const { rows } = await query(
    `SELECT id, nombre, slug, logo_url, emoji FROM projects
      WHERE active AND NOT COALESCE(es_prueba, false)
        AND ($1::int[] IS NULL OR id = ANY($1::int[]))
      ORDER BY id`, [campus]);
  const nombres = rows.map((r) => r.nombre);
  const p = campus === null ? (rows.length === 1 ? rows[0] : null) : rows[0];
  if (!p) return { proyecto: {}, projectId: null, campus: null, nombres };
  return {
    proyecto: { nombre: p.nombre, slug: p.slug, logo_url: p.logo_url, emoji: p.emoji },
    projectId: Number(p.id),
    campus: p.nombre,
    nombres,
  };
}

/** La línea de un tutor: solo lo que tiene atrasado. */
export function lineasDe(f, umbrales) {
  return [
    f.consultasFueraDePlazo ? plural(f.consultasFueraDePlazo, 'consulta fuera de plazo', 'consultas fuera de plazo') : null,
    f.entregasAtrasadas ? `${plural(f.entregasAtrasadas, 'entrega', 'entregas')} sin corregir hace más de ${plural(umbrales.diasEntregas, 'día', 'días')}` : null,
    f.alumnosSinMensajes ? plural(f.alumnosSinMensajes, 'alumno sin mensajes', 'alumnos sin mensajes') : null,
    f.tareasVencidas ? plural(f.tareasVencidas, 'tarea vencida', 'tareas vencidas') : null,
  ].filter(Boolean);
}

/** El correo entero: `{ asunto, htmlContent, textContent }`. `null` si no hay nada atrasado. */
export function cuerpoDelResumen({ persona, datos, marca }) {
  if (!datos.conAtrasos.length) return null;
  const { totales: t, umbrales } = datos;
  const resumen = [
    t.consultasFueraDePlazo ? plural(t.consultasFueraDePlazo, 'consulta fuera de plazo', 'consultas fuera de plazo') : null,
    t.entregasAtrasadas ? plural(t.entregasAtrasadas, 'entrega atrasada', 'entregas atrasadas') : null,
    t.alumnosSinMensajes ? plural(t.alumnosSinMensajes, 'alumno sin mensajes', 'alumnos sin mensajes') : null,
    t.tareasVencidas ? plural(t.tareasVencidas, 'tarea vencida', 'tareas vencidas') : null,
  ].filter(Boolean).join(' · ');
  const varios = marca.nombres.length > 1;
  const bloques = [
    parrafo(`Lo atrasado de los tutores de ${varios ? 'tus campus' : esc(marca.campus || 'tus campus')} al empezar la semana: `
      + `<strong>${plural(datos.conAtrasos.length, 'tutor', 'tutores')}</strong> de ${datos.tutores} con algo pendiente.`),
    varios && datos.campus !== null ? parrafo(`Campus: ${marca.nombres.map(esc).join(' · ')}.`) : '',
  ];
  for (const f of datos.conAtrasos.slice(0, MAX_TUTORES)) {
    bloques.push(seccion(f.nombre || 'Tutor'));
    bloques.push(parrafo(`${lineasDe(f, umbrales).map(esc).join('<br>')}`
      + `${varios && f.campus.length ? `<br><span style="color:#71717a">${esc(f.campus.join(' · '))}</span>` : ''}`
      + `<br><a class="enlace" href="${esc(f.enlace)}" style="color:${T.primario};text-decoration:none;font-weight:600">Ver su ficha en Supervisión</a>`));
  }
  if (datos.conAtrasos.length > MAX_TUTORES) {
    bloques.push(parrafo(`Y ${plural(datos.conAtrasos.length - MAX_TUTORES, 'tutor más', 'tutores más')} con algo pendiente: están todos en Supervisión.`));
  }
  if (datos.alDia.length) bloques.push(parrafo(`Al día: ${datos.alDia.map(esc).join(', ')}.`));
  bloques.push(boton({ texto: 'Abrir Supervisión de tutores', url: enlace('mis-cursos/campus?vista=supervision') }));
  bloques.push(nota(`Fuera de plazo: consultas abiertas ${umbrales.horasConsultas == null
    ? 'más allá del plazo de su campus' : `hace más de ${Math.round(umbrales.horasConsultas)} h`} sin respuesta. `
    + (umbrales.conEntregas
      ? `Entregas: las que llevan más de ${plural(umbrales.diasEntregas, 'día', 'días')} sin nota desde que se entregaron. `
      : 'Las entregas sin corregir aún no se leen de Moodle en este CRM: no salen aquí. ')
    + 'Es solo lectura: responder y corregir sigue siendo de cada tutor.'));
  const { htmlContent, textContent } = correo({
    proyecto: marca.proyecto,
    titulo: 'Tus tutores esta semana',
    saludo: persona.nombre || null,
    resumen,
    bloques,
    apagar: { texto: 'Recibes este resumen porque supervisas tutores.' },
  });
  return { asunto: `[${marca.campus || 'CRM'}] Resumen semanal de tutores: ${resumen}`, htmlContent, textContent };
}

// ─── Quién lo recibe y el envío ───────────────────────────────────────────────

const ES_TUTOR = `(u.role::text IN ('tutor', 'tutor_redactor')
  OR COALESCE(u.roles_extra, '{}')::text[] && ARRAY['tutor', 'tutor_redactor'])`;

/** Si la persona tiene el resumen apagado en «Mis preferencias». */
export async function loTieneApagado(userId) {
  const { rows } = await query('SELECT 1 FROM avisos_apagados WHERE user_id = $1 AND aviso = $2', [userId, AVISO_RESUMEN_SUPERVISION]);
  return rows.length > 0;
}

/**
 * Las personas activas, con correo y con `tutores.supervisar` que no lo han apagado.
 * `[{ id, nombre, email, role, es_tutor }]`.
 */
export async function destinatarios() {
  // Antes de preguntar a los permisos de cada uno (lo que manda), se descarta en la base a
  // quien no puede tenerlo por ningún lado: ni por su rol (el del catálogo, principal o de
  // más), ni por un rol a medida, ni por un ajuste de su rol, ni por excepción. Superadmin
  // y soporte no entran por serlo: solo por esas mismas vías (`loRecibeDeSerie`).
  const rolesDeSerie = POR_CLAVE[PERMISO]?.roles || [];
  const { rows } = await query(
    `SELECT u.id, u.nombre, u.email, u.role, ${ES_TUTOR} AS es_tutor
       FROM users u
      WHERE u.active AND NOT COALESCE(u.ya_no_trabaja_aqui, false)
        AND u.email IS NOT NULL AND u.email <> ''
        AND NOT EXISTS (SELECT 1 FROM avisos_apagados a WHERE a.user_id = u.id AND a.aviso = $1)
        AND (u.role::text = ANY($2::text[]) OR COALESCE(u.roles_extra, '{}')::text[] && $2::text[]
             OR u.custom_role_id IS NOT NULL
             OR EXISTS (SELECT 1 FROM user_permission_overrides o
                         WHERE o.user_id = u.id AND o.resource = 'tutores' AND o.action = 'supervisar' AND o.allowed)
             OR EXISTS (SELECT 1 FROM role_permission_overrides r
                         WHERE r.resource = 'tutores' AND r.action = 'supervisar' AND r.allowed
                           AND (r.role::text = u.role::text OR r.role::text = ANY(COALESCE(u.roles_extra, '{}')::text[]))))
      ORDER BY u.id`, [AVISO_RESUMEN_SUPERVISION, rolesDeSerie]);
  const out = [];
  for (const r of rows) {
    try {
      if (loRecibeDeSerie(await explicarPermisos(r.id))) out.push({ ...r, id: Number(r.id) });
    } catch (err) {
      logger.warn({ err: err.message, userId: r.id }, 'resumen de supervisión: no se pudieron leer los permisos de una persona');
    }
  }
  return out;
}

/** El lunes de esa fecha (Madrid), para la clave: un correo por persona y semana. */
export function lunesDe(ahora = new Date()) {
  const dia = new Date(`${diaDeMadrid(ahora)}T12:00:00Z`);
  const desde = (dia.getUTCDay() + 6) % 7;
  return new Date(dia.getTime() - desde * DIA).toISOString().slice(0, 10);
}

/**
 * Una vuelta: a cada supervisor, su resumen. `enviar` para probar. Devuelve cifras; nunca
 * lanza por una persona (se anota y sigue con la siguiente).
 */
export async function enviarResumenes({ ahora = new Date(), enviar = sendEmail, env = process.env } = {}) {
  const r = { personas: 0, mandados: 0, sinNada: 0, apagado: 0, frenados: 0, errores: 0 };
  const activos = correosActivos(env);
  const lunes = lunesDe(ahora);
  for (const p of await destinatarios()) {
    r.personas += 1;
    try {
      const datos = await resumenDe(p, { ahora, env });
      const marca = await marcaDeSusCampus(datos.campus);
      const c = cuerpoDelResumen({ persona: p, datos, marca });
      if (!c) { r.sinNada += 1; continue; }
      if (p.es_tutor && noEscribirATutores()) {
        r.frenados += 1;
        logger.info({ userId: p.id, tutores: datos.conAtrasos.length }, 'resumen de supervisión sin enviar (freno de correos a tutores)');
        continue;
      }
      if (!activos) {
        r.apagado += 1;
        logger.info({ userId: p.id, subject: c.asunto }, 'resumen de supervisión armado sin enviar (el interruptor del correo está apagado)');
        continue;
      }
      const e = await enviar({
        to: p.email, subject: c.asunto, htmlContent: c.htmlContent, textContent: c.textContent,
        tags: ['tutores', 'supervision', 'semanal'], projectId: marca.projectId,
        clave: `supervision-resumen-${p.id}-${lunes}`,
      }).catch((err) => ({ sent: false, error: err.message }));
      if (e?.sent) r.mandados += 1;
    } catch (err) {
      r.errores += 1;
      logger.warn({ userId: p.id, err: err.message }, 'resumen de supervisión: ha fallado para una persona');
    }
  }
  return r;
}

/**
 * La vista previa para quien mira: el correo que le llegaría con los datos de ahora y si
 * le saldría (y si no, por qué).
 */
export async function vistaPrevia(req, { ahora = new Date(), env = process.env } = {}) {
  const userId = Number(req.user.userId);
  const { rows } = await query(`SELECT u.id, u.nombre, u.email, u.role, ${ES_TUTOR} AS es_tutor FROM users u WHERE u.id = $1`, [userId]);
  const p = rows[0] ? { ...rows[0], id: Number(rows[0].id) } : { id: userId, role: req.user.role, nombre: null, es_tutor: false };
  const datos = await resumenDe(p, { ahora, env });
  const marca = await marcaDeSusCampus(datos.campus);
  const c = cuerpoDelResumen({ persona: p, datos, marca });
  const apagadoPorMi = await loTieneApagado(userId);
  const recibe = loRecibeDeSerie(await explicarPermisos(userId));
  const frenoTutores = Boolean(p.es_tutor) && noEscribirATutores();
  const activos = correosActivos(env);
  let motivo = null;
  if (!recibe) {
    motivo = 'Ves todos los campus por ser superadmin, pero el resumen solo llega a quien tiene «Supervisar tutores» '
      + 'por su rol o por excepción. Si lo quieres, que te pongan esa excepción en tu ficha.';
  } else if (apagadoPorMi) motivo = 'Lo tienes apagado en «Mis preferencias».';
  else if (!c) motivo = 'Esta semana no hay nada atrasado: no saldría.';
  else if (frenoTutores) motivo = 'Está puesto el freno de correos a tutores.';
  else if (!activos) motivo = 'El envío está apagado en este CRM: se enciende en Configuración › Avisos del sistema («Resumen semanal de tutores (supervisión)»).';
  return {
    asunto: c?.asunto || null,
    html: c?.htmlContent || null,
    tutores: datos.tutores,
    conAtrasos: datos.conAtrasos.map(({ enlace: _e, ...f }) => f),
    totales: datos.totales,
    umbrales: datos.umbrales,
    envio: { saldria: !motivo, motivo, recibe, apagadoPorMi, frenoTutores, correosActivos: activos, hora: horaDelResumen(env) },
  };
}
