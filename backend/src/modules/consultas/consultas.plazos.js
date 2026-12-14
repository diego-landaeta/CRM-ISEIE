/*
  CONSULTAS DE ALUMNOS · FASE 4 (#190): recordatorios y avisos de fuera de plazo.

  Decisión 4 («¿qué pasa si el tutor no responde a tiempo?»): recordatorio al
  tutor y aviso a administración; la reasignación es manual, desde el panel
  (ya existe desde la #188).

    · CERCA DEL PLAZO: la consulta abierta lleva esperando las tres cuartas
      partes del plazo (cuando el semáforo pasa a ámbar). Al tutor, un correo
      y un aviso en la campana. Una vez por espera.
    · FUERA DE PLAZO: se pasó. A administración (los super admin y los admin
      de ese campus), un aviso en la campana. Una vez por espera. También las
      que no tienen tutor.

  #769 (Manuel, 13/11: «primero recordatorio al tutor; si sigue sin resolverse,
  aviso a administración», con 24-48 h): los dos escalones tienen su propio
  umbral en horas, CONSULTAS_RECORDATORIO_HORAS y CONSULTAS_AVISO_ADMIN_HORAS.
  Sin ponerlas, lo de siempre (3/4 del plazo y el plazo). El plazo del semáforo
  y de las métricas sigue siendo CONSULTAS_PLAZO_HORAS. Y el aviso a
  administración puede ir también por correo (CONSULTAS_AVISO_ADMIN_CORREO=1;
  apagado por defecto); cada persona lo apaga en «Mis preferencias».
    · CARGA DESACTUALIZADA (decisión 9): el tutor lleva más de una semana sin
      tocar «Mi carga de trabajo». Correo y campana, y no se repite hasta que
      pase otra semana.

  UN SOLO AVISO (#1254, consultas.avisosAgrupados.js): la campana lleva un «Tienes N consultas
  cerca del plazo» por tutora y campus, y un «Hay N consultas fuera de plazo» por campus para
  administración; se ponen al día con las que quedan y se retiran cuando no queda ninguna. El
  correo, igual: uno por tutora y campus (o por persona de administración), con la lista.

  Y se retiran solos (#1197, consultas.avisosDePlazo.js): al responder o cerrar la
  consulta, y en cada vuelta los que ya no aplican.

  «Una vez por espera»: si el alumno vuelve a escribir, la espera empieza de
  nuevo (`espera_desde`) y se vuelve a avisar.

  Los correos al tutor respetan el freno (noEscribirATutores(), Diego 15/09):
  con él puesto no sale ninguno (se apunta en el registro). La campana no es un
  correo: esa sí llega.
*/
import { createHash } from 'node:crypto';
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { sendEmail } from '../../shared/services/brevo.service.js';
import {
  correo, parrafo, boton, nota, enlace, esc,
} from '../../shared/services/email-plantilla.service.js';
import { noEscribirATutores } from '../../shared/config/frenoTutores.js';
import { notifyUsers } from '../notifications/notifications.service.js';
import { AVISO_CONSULTA_FUERA_DE_PLAZO } from './consultas.avisosCorreo.js';
import { plazoHorasDe } from './consultas.model.js';
import { ajusteDelCampus, hayEnPantalla } from '../../shared/config/moodleAjustesCampus.js';
import { DIAS_CARGA, retirarAvisosDeCarga, cargaAlDia } from './consultas.carga.js';
import { retirarAvisosQueSobran, retirarGruposVacios } from './consultas.avisosDePlazo.js';
import {
  ESPERA, horasTexto, pendientesDelTutor, pendientesDelCampus, sincronizarAviso, textoCerca, textoFuera,
} from './consultas.avisosAgrupados.js';

/** Qué parte del plazo tiene que pasar para recordárselo al tutor: la del ámbar del semáforo. */
export const PARTE_DEL_PLAZO = 0.75;

const horasDe = (valor) => {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Las claves de los ajustes de consultas que se ponen por campus en la pantalla (#840). */
const CLAVES_DE_PLAZO = ['CONSULTAS_PLAZO_HORAS', 'CONSULTAS_RECORDATORIO_HORAS', 'CONSULTAS_AVISO_ADMIN_HORAS', 'CONSULTAS_AVISO_ADMIN_CORREO'];

/**
 * El plazo, los dos umbrales (en horas desde que el alumno espera, #769) y el correo a
 * administración de ESE campus (CRM-ISEIE#840: Integraciones › Moodle › «Ajustes del
 * campus» → `.env` → lo de siempre). `projectId` null: los del servidor. El aviso a
 * administración nunca va antes que el recordatorio al tutor.
 */
export function ajustesDePlazo(projectId = null, env = process.env) {
  const plazo = plazoHorasDe(projectId, env);
  const recordatorio = horasDe(ajusteDelCampus('CONSULTAS_RECORDATORIO_HORAS', projectId, env)) ?? plazo * PARTE_DEL_PLAZO;
  const administracion = Math.max(horasDe(ajusteDelCampus('CONSULTAS_AVISO_ADMIN_HORAS', projectId, env)) ?? plazo, recordatorio);
  return { plazo, recordatorio, administracion, correo: correoAAdministracion(env, projectId) };
}

/**
 * Los dos umbrales. Funciones y no constantes para que las pruebas pasen su entorno.
 * `projectId`: los de ese campus (#840); sin él, los del servidor.
 */
export function umbralesDeAviso(env = process.env, projectId = null) {
  const { recordatorio, administracion } = ajustesDePlazo(projectId, env);
  return { recordatorio, administracion };
}

/**
 * ¿El aviso a administración sale también por correo? En ese campus, lo de la pantalla
 * (#840); si no, solo con CONSULTAS_AVISO_ADMIN_CORREO=1, como siempre.
 */
export const correoAAdministracion = (env = process.env, projectId = null) => ajusteDelCampus('CONSULTAS_AVISO_ADMIN_CORREO', projectId, env) === true;

/**
 * Las tandas de la vuelta: campus con los mismos ajustes de plazo. Sin ningún campus con
 * ajustes de consultas en la pantalla, una sola con los del servidor y `projectIds` tal
 * cual (lo de siempre, sin una consulta de más). Con alguno, se reparten los campus.
 */
async function tandasDePlazo(projectIds, env) {
  if (!hayEnPantalla(CLAVES_DE_PLAZO)) return [{ projectIds, ajustes: ajustesDePlazo(null, env) }];
  const ids = projectIds ?? (await query('SELECT id FROM projects ORDER BY id')).rows.map((r) => Number(r.id));
  const tandas = new Map();
  for (const id of ids) {
    const ajustes = ajustesDePlazo(id, env);
    const k = JSON.stringify(ajustes);
    if (!tandas.has(k)) tandas.set(k, { projectIds: [], ajustes });
    tandas.get(k).projectIds.push(id);
  }
  return [...tandas.values()];
}

const apuntarEvento = async (consultaId, tipo, detalle) => {
  await query('INSERT INTO consulta_eventos (consulta_id, tipo, user_id, detalle) VALUES ($1, $2, NULL, $3)',
    [consultaId, tipo, detalle]);
};

/** Una clave corta y estable para la idempotencia del correo de un grupo de consultas. */
const huella = (partes) => createHash('sha1').update(partes.join(',')).digest('hex').slice(0, 16);

/**
 * Las abiertas, con tutor, que ya pasaron el umbral del recordatorio (#1254). Todas, no solo
 * las nuevas: el aviso agrupado cuenta las que siguen pendientes. `nueva`: no se le ha
 * recordado en esta espera (esas son las que mueven el correo y las que lo vuelven a subir).
 */
async function cercaDelPlazo(ahora, projectIds, horas) {
  const { rows } = await query(
    `SELECT c.id, c.project_id, c.tutor_id, c.alumno_nombre, c.curso_nombre, ${ESPERA} AS espera,
            pr.nombre AS campus, pr.logo_url, pr.emoji, u.nombre AS tutor_nombre, u.email AS tutor_email,
            EXTRACT(EPOCH FROM ($1::timestamptz - ${ESPERA})) / 3600.0 AS horas,
            (c.recordatorio_plazo_at IS NULL OR c.recordatorio_plazo_at < ${ESPERA}) AS nueva
       FROM consultas c
       JOIN projects pr ON pr.id = c.project_id
       JOIN users u ON u.id = c.tutor_id
      WHERE c.estado = 'abierta' AND c.tutor_id IS NOT NULL
        AND ${ESPERA} <= $1::timestamptz - make_interval(secs => $2::float8 * 3600)
        AND ($3::int[] IS NULL OR c.project_id = ANY($3::int[]))
      ORDER BY ${ESPERA}, c.id`,
    [ahora, horas, projectIds]);
  return rows.map((r) => ({ ...r, id: Number(r.id), project_id: Number(r.project_id), tutor_id: Number(r.tutor_id), horas: Number(r.horas) }));
}

/** Lo mismo para administración (con tutor o sin él): `nueva` = no se ha avisado en esta espera. */
async function fueraDelPlazo(ahora, projectIds, horas) {
  const { rows } = await query(
    `SELECT c.id, c.project_id, c.tutor_id, c.alumno_nombre, c.curso_nombre, ${ESPERA} AS espera,
            pr.nombre AS campus, pr.logo_url, pr.emoji, u.nombre AS tutor_nombre,
            EXTRACT(EPOCH FROM ($1::timestamptz - ${ESPERA})) / 3600.0 AS horas,
            (c.aviso_fuera_plazo_at IS NULL OR c.aviso_fuera_plazo_at < ${ESPERA}) AS nueva
       FROM consultas c
       JOIN projects pr ON pr.id = c.project_id
       LEFT JOIN users u ON u.id = c.tutor_id
      WHERE c.estado = 'abierta'
        AND ${ESPERA} <= $1::timestamptz - make_interval(secs => $2::float8 * 3600)
        AND ($3::int[] IS NULL OR c.project_id = ANY($3::int[]))
      ORDER BY ${ESPERA}, c.id`,
    [ahora, horas, projectIds]);
  return rows.map((r) => ({ ...r, id: Number(r.id), project_id: Number(r.project_id), horas: Number(r.horas) }));
}

/** Administración de un campus: los super admin y los admin con ese campus. */
export async function administracionDelCampus(projectId) {
  const { rows } = await query(
    `SELECT u.id FROM users u WHERE u.active AND u.role = 'superadmin'
     UNION
     SELECT u.id FROM users u
       JOIN user_projects up ON up.user_id = u.id AND up.active AND up.project_id = $1
      WHERE u.active AND u.role = 'admin'`, [projectId]);
  return rows.map((r) => Number(r.id));
}

/** Las consultas de la vuelta, agrupadas: por tutor y campus (`cerca`) o por campus (`fuera`). */
function agrupar(filas, clave) {
  const grupos = new Map();
  for (const c of filas) {
    const k = clave(c);
    if (!grupos.has(k)) grupos.set(k, { ...c, consultas: [], nuevas: [] });
    const g = grupos.get(k);
    g.consultas.push(c);
    if (c.nueva) g.nuevas.push(c);
  }
  return [...grupos.values()];
}

const lineaDelCorreo = (c) => `<strong>${esc(c.alumno_nombre || 'Un alumno')}</strong>${c.curso_nombre ? ` (${esc(c.curso_nombre)})` : ''} · ${horasTexto(c.horas)}`;

/**
 * Un aviso y un correo por tutor y campus (#1254): la campana se pone al día con todas las
 * pendientes; el correo sale solo si hay alguna nueva (una vez por espera, como siempre) y
 * lista todas las pendientes.
 */
async function recordarAlTutor(g, enviar, ahora, plazo = plazoHorasDe(g.project_id)) {
  const n = g.consultas.length;
  await sincronizarAviso({
    type: 'consulta_cerca_del_plazo', projectId: g.project_id, tutorId: g.tutor_id, consultas: g.consultas,
    destinatarios: [g.tutor_id], texto: textoCerca(g.consultas, g.campus, plazo), hayNuevas: g.nuevas.length > 0, ahora,
  });
  let correoEnviado = false;
  if (noEscribirATutores()) {
    logger.info({ tutorId: g.tutor_id, consultas: n }, 'consultas: recordatorio de plazo sin enviar por correo (freno de correos a tutores)');
  } else if (g.tutor_email && g.nuevas.length) {
    const { htmlContent, textContent } = correo({
      proyecto: { nombre: g.campus, logo_url: g.logo_url, emoji: g.emoji },
      titulo: n === 1 ? 'Una consulta se acerca al plazo' : `${n} consultas se acercan al plazo`,
      saludo: g.tutor_nombre || null,
      resumen: n === 1 ? `${g.consultas[0].alumno_nombre || 'Un alumno'} lleva ${horasTexto(g.consultas[0].horas)} esperando respuesta` : `Tienes ${n} consultas esperando respuesta`,
      bloques: [
        parrafo(n === 1
          ? `${lineaDelCorreo(g.consultas[0])} esperando tu respuesta. El plazo es de ${plazo} h.`
          : `Tienes <strong>${n} consultas</strong> cerca del plazo de ${plazo} h:`),
        ...(n === 1 ? [] : [parrafo(g.consultas.map(lineaDelCorreo).join('<br>'))]),
        boton({ texto: n === 1 ? 'Responder en el CRM' : 'Ver mis consultas', url: enlace(n === 1 ? `consultas/${g.consultas[0].id}` : 'consultas') }),
        nota('Responde desde el CRM: así queda medido el tiempo de respuesta.'),
      ],
    });
    const r = await enviar({
      to: g.tutor_email, subject: `[${g.campus}] ${n === 1 ? 'Una consulta se acerca al plazo' : `${n} consultas se acercan al plazo`}`, htmlContent, textContent,
      tags: ['consultas', 'tutor', 'plazo'], projectId: g.project_id,
      clave: `consultas-plazo-${g.tutor_id}-${g.project_id}-${huella(g.nuevas.map((c) => `${c.id}:${new Date(c.espera).toISOString()}`))}`,
    }).catch((err) => ({ sent: false, error: err.message }));
    correoEnviado = Boolean(r?.sent);
  }
  for (const c of g.nuevas) {
    await query('UPDATE consultas SET recordatorio_plazo_at = NOW() WHERE id = $1', [c.id]);
    await apuntarEvento(c.id, 'recordatorio_plazo', { horas: Math.round(c.horas * 10) / 10, correo: correoEnviado, agrupado: n });
  }
}

/**
 * Correo a administración (#769), detrás de la campana y con la misma frase; desde la #1254,
 * uno por campus y persona con las consultas pendientes. Solo a quien está activo, tiene
 * correo y no lo ha apagado. Uno por conjunto de nuevas y persona (clave de idempotencia).
 * Un fallo de correo no rompe el aviso.
 */
async function correoFueraDePlazo(g, destinatarios, enviar, plazo = plazoHorasDe(g.project_id)) {
  const { rows } = await query(
    `SELECT u.id, u.nombre, u.email FROM users u
      WHERE u.id = ANY($1::int[]) AND u.active AND u.email IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM avisos_apagados a WHERE a.user_id = u.id AND a.aviso = $2)`,
    [destinatarios, AVISO_CONSULTA_FUERA_DE_PLAZO]);
  const n = g.consultas.length;
  const linea = (c) => `${lineaDelCorreo(c)} · ${c.tutor_nombre ? `Tutor: ${esc(c.tutor_nombre)}` : 'sin tutor asignado'}`;
  const asunto = n === 1 ? 'Consulta fuera de plazo' : `${n} consultas fuera de plazo`;
  const huellaNuevas = huella(g.nuevas.map((c) => `${c.id}:${new Date(c.espera).toISOString()}`));
  let enviados = 0;
  for (const p of rows) {
    const { htmlContent, textContent } = correo({
      proyecto: { nombre: g.campus, logo_url: g.logo_url, emoji: g.emoji },
      titulo: n === 1 ? 'Consulta fuera de plazo' : 'Consultas fuera de plazo',
      saludo: p.nombre || null,
      resumen: n === 1 ? `${g.consultas[0].alumno_nombre || 'Un alumno'} lleva ${horasTexto(g.consultas[0].horas)} sin respuesta` : `${n} consultas llevan más de ${plazo} h sin respuesta`,
      bloques: [
        parrafo(n === 1
          ? `${linea(g.consultas[0])}. Lleva sin respuesta.`
          : `<strong>${n} consultas</strong> llevan sin respuesta más del plazo de ${plazo} h:`),
        ...(n === 1 ? [] : [parrafo(g.consultas.map(linea).join('<br>'))]),
        boton({ texto: n === 1 ? 'Ver la consulta' : 'Ver las consultas', url: enlace(n === 1 ? `consultas/${g.consultas[0].id}` : 'consultas') }),
        nota('Desde la consulta puedes reasignarla a otro tutor. Puedes apagar estos correos en «Mis preferencias».'),
      ],
    });
    const r = await enviar({
      to: p.email, subject: `[${g.campus}] ${asunto}`, htmlContent, textContent,
      tags: ['consultas', 'administracion', 'plazo'], projectId: g.project_id,
      clave: `consultas-fuera-plazo-${g.project_id}-${huellaNuevas}-${p.id}`,
    }).catch((err) => ({ sent: false, error: err.message }));
    if (r?.sent) enviados += 1;
  }
  return enviados;
}

/** Un aviso por campus a administración (#1254), con todas las pendientes. */
async function avisarAAdministracion(g, enviar, env, ahora, ajustes = ajustesDePlazo(g.project_id, env)) {
  const destinatarios = await administracionDelCampus(g.project_id);
  // Sin nadie, nada: una lista vacía en la campana se entendería como «para todos».
  if (destinatarios.length) {
    await sincronizarAviso({
      type: 'consulta_fuera_de_plazo', projectId: g.project_id, consultas: g.consultas, destinatarios,
      texto: textoFuera(g.consultas, g.campus, ajustes.plazo), hayNuevas: g.nuevas.length > 0, ahora,
    });
  }
  let correos = 0;
  if (destinatarios.length && g.nuevas.length && ajustes.correo) {
    try { correos = await correoFueraDePlazo(g, destinatarios, enviar, ajustes.plazo); } catch (err) {
      logger.warn({ projectId: g.project_id, err: err.message }, 'consultas: el correo de fuera de plazo ha fallado');
    }
  }
  for (const c of g.nuevas) {
    await query('UPDATE consultas SET aviso_fuera_plazo_at = NOW() WHERE id = $1', [c.id]);
    await apuntarEvento(c.id, 'fuera_de_plazo', { horas: Math.round(c.horas * 10) / 10, avisados: destinatarios.length, correos, agrupado: g.consultas.length });
  }
}

/**
 * Pone al día un aviso agrupado que ya existe (lo llama el retirar-al-responder, #1254):
 * recalcula sus consultas desde la base y lo actualiza, o lo retira si no queda ninguna.
 * `motivo`: por qué se retira si queda vacío. Nunca falla.
 */
export async function ponerAlDiaElAviso(aviso, { ahora = new Date(), env = process.env, motivo = 'al_dia' } = {}) {
  try {
    const projectId = Number(aviso.metadata.project_id);
    // Los de ese campus (#840): su plazo y sus umbrales, si los tiene en la pantalla.
    const umbral = ajustesDePlazo(projectId, env);
    const { rows } = await query('SELECT nombre FROM projects WHERE id = $1', [projectId]);
    const campus = rows[0]?.nombre || '';
    if (aviso.type === 'consulta_cerca_del_plazo') {
      const tutorId = Number(aviso.metadata.tutor_id);
      const cs = await pendientesDelTutor(tutorId, projectId, ahora, umbral.recordatorio);
      await sincronizarAviso({
        type: aviso.type, projectId, tutorId, consultas: cs, destinatarios: [tutorId],
        texto: cs.length ? textoCerca(cs, campus, umbral.plazo) : null, ahora, motivoSiVacio: motivo,
      });
    } else {
      const cs = await pendientesDelCampus(projectId, ahora, umbral.administracion);
      await sincronizarAviso({
        type: aviso.type, projectId, consultas: cs, destinatarios: cs.length ? await administracionDelCampus(projectId) : [],
        texto: cs.length ? textoFuera(cs, campus, umbral.plazo) : null, ahora, motivoSiVacio: motivo,
      });
    }
  } catch (err) {
    logger.warn({ avisoId: aviso.id, err: err.message }, 'consultas: no se ha podido poner al día el aviso de plazo');
  }
}

/**
 * Una vuelta: recordatorios a los tutores y avisos a administración, uno por tutor y campus
 * y uno por campus (#1254). `projectIds`: solo esos campus (null = todos). `env`: de donde
 * salen los umbrales y el interruptor del correo. `recordatorios` y `fueraDePlazo` cuentan
 * consultas avisadas por primera vez en su espera.
 */
export async function revisarPlazos({
  ahora = new Date(), enviar = sendEmail, projectIds = null, env = process.env,
} = {}) {
  const r = { recordatorios: 0, fueraDePlazo: 0, errores: 0, retirados: 0 };
  // CRM-ISEIE#840: cada campus con su plazo. Los que comparten ajustes van en la misma tanda.
  for (const tanda of await tandasDePlazo(projectIds, env)) {
    const t = await revisarTanda({ ahora, enviar, projectIds: tanda.projectIds, env, umbral: tanda.ajustes });
    for (const k of Object.keys(r)) r[k] += t[k] || 0;
  }
  return r;
}

/** Una tanda de la vuelta: unos campus (null = todos) con los mismos ajustes de plazo. */
async function revisarTanda({
  ahora, enviar, projectIds, env, umbral,
}) {
  const r = { recordatorios: 0, fueraDePlazo: 0, errores: 0 };
  // Primero, lo que ya no pide nada (#1197): respondidas, cerradas, otra espera, reasignadas.
  r.retirados = await retirarAvisosQueSobran({ ahora, projectIds, umbral });
  const cerca = agrupar(await cercaDelPlazo(ahora, projectIds, umbral.recordatorio), (c) => `${c.tutor_id}:${c.project_id}`);
  for (const g of cerca) {
    try { await recordarAlTutor(g, enviar, ahora, umbral.plazo); r.recordatorios += g.nuevas.length; } catch (err) {
      r.errores += 1;
      logger.warn({ tutorId: g.tutor_id, projectId: g.project_id, err: err.message }, 'consultas: el recordatorio de plazo ha fallado');
    }
  }
  const fuera = agrupar(await fueraDelPlazo(ahora, projectIds, umbral.administracion), (c) => `${c.project_id}`);
  for (const g of fuera) {
    try { await avisarAAdministracion(g, enviar, env, ahora, umbral); r.fueraDePlazo += g.nuevas.length; } catch (err) {
      r.errores += 1;
      logger.warn({ projectId: g.project_id, err: err.message }, 'consultas: el aviso de fuera de plazo ha fallado');
    }
  }
  // Los grupos que se han quedado sin consultas, y los avisos de uno en uno de antes de la #1254.
  r.retirados += await retirarGruposVacios({
    ahora, projectIds,
    cerca: new Set(cerca.map((g) => `${g.tutor_id}:${g.project_id}`)),
    fuera: new Set(fuera.map((g) => `${g.project_id}`)),
  });
  return r;
}

/**
 * Tutores con la carga desactualizada (o sin indicar) a los que no se les ha
 * recordado en la última semana. Solo los que atienden algún campus.
 */
async function cargasPorRecordar(ahora, tutorIds) {
  const { rows } = await query(
    `SELECT DISTINCT u.id, u.nombre, u.email,
            (SELECT MAX(tc2.created_at) FROM tutor_carga tc2 WHERE tc2.tutor_id = u.id) AS ultima
       FROM users u
       JOIN tutor_campus tc ON tc.tutor_id = u.id AND tc.estado = 'activa'
       -- Solo campus que leen consultas: a quien no usa Consultas no se le pide la carga.
       JOIN project_integrations pi ON pi.project_id = tc.project_id AND pi.provider = 'moodle'
        AND pi.active AND COALESCE((pi.config_public->>'consultas')::boolean, false)
       LEFT JOIN tutor_carga_recordatorios r ON r.tutor_id = u.id
      WHERE u.active
        AND NOT EXISTS (SELECT 1 FROM tutor_carga c WHERE c.tutor_id = u.id
                          AND c.created_at > $1::timestamptz - make_interval(days => $2::int))
        AND (r.ultimo_at IS NULL OR r.ultimo_at <= $1::timestamptz - make_interval(days => $2::int))
        AND ($3::int[] IS NULL OR u.id = ANY($3::int[]))`,
    [ahora, DIAS_CARGA, tutorIds]);
  return rows;
}

/**
 * Con qué marca le escribe el CRM a un tutor fuera de una consulta concreta
 * (resumen semanal, carga): la del campus si atiende consultas en uno solo; si
 * son varios, la del CRM —o la del único campus, en un CRM de una sola marca
 * como ISEIE—. Es el criterio de «Tu semana» de las gestoras (`cabeceraPara`
 * en jobs/correosDelEquipo.js): con varios, poner uno sería decir que es de ese.
 *
 * QA de Diego, 22/10, punto 9: «todo correo con la plantilla y la marca del campus».
 * Devuelve `{ proyecto, projectId, campus }` para `correo()` y `sendEmail()`.
 */
export async function marcaDelTutor(tutorId) {
  let { rows } = await query(
    `SELECT DISTINCT p.id, p.nombre, p.slug, p.logo_url, p.emoji
       FROM tutor_campus tc
       JOIN projects p ON p.id = tc.project_id
       JOIN project_integrations pi ON pi.project_id = p.id AND pi.provider = 'moodle'
        AND pi.active AND COALESCE((pi.config_public->>'consultas')::boolean, false)
      WHERE tc.tutor_id = $1 AND tc.estado = 'activa'`, [tutorId]);
  if (rows.length !== 1) {
    ({ rows } = await query(
      `SELECT id, nombre, slug, logo_url, emoji FROM projects
        WHERE active AND NOT COALESCE(es_prueba, false)`));
    if (rows.length !== 1) return { proyecto: {}, projectId: null, campus: null };
  }
  const p = rows[0];
  return {
    proyecto: { nombre: p.nombre, slug: p.slug, logo_url: p.logo_url, emoji: p.emoji },
    projectId: Number(p.id),
    campus: p.nombre,
  };
}

/** `tutorIds`: solo esos tutores (null = todos). */
export async function recordarCargas({ ahora = new Date(), enviar = sendEmail, tutorIds = null } = {}) {
  const r = { recordatorios: 0, correos: 0, frenados: 0 };
  for (const t of await cargasPorRecordar(ahora, tutorIds)) {
    const texto = t.ultima
      ? `Hace más de ${DIAS_CARGA} días que no la actualizas.`
      : 'Aún no la has indicado.';
    // Justo antes de avisar, otra vez en la base: puede haberla guardado mientras tanto.
    if (await cargaAlDia(Number(t.id), ahora)) continue;
    const nuevo = await notifyUsers({
      targetUserIds: [Number(t.id)],
      type: 'carga_desactualizada',
      title: 'Actualiza tu carga de trabajo',
      message: `${texto} Cuenta en qué estás y elige el nivel.`,
      link_path: '/consultas/carga',
      metadata: { tutor_id: Number(t.id) },
    });
    // Primero el nuevo y luego retirar: si el nuevo no se crea, el anterior se queda.
    if (nuevo) {
      if (await cargaAlDia(Number(t.id), ahora)) {
        // La ha guardado mientras se creaba el aviso: sobran todos, también este.
        await retirarAvisosDeCarga(Number(t.id), 'actualizada', ahora);
        continue;
      }
      // El de la semana pasada, si no lo atendió, lo sustituye este: uno solo en la campana.
      await retirarAvisosDeCarga(Number(t.id), 'sustituido', ahora, { menos: Number(nuevo.id) });
    }
    if (noEscribirATutores()) {
      r.frenados += 1;
      logger.info({ tutorId: t.id }, 'consultas: recordatorio de carga sin enviar por correo (freno de correos a tutores)');
    } else if (t.email) {
      const marca = await marcaDelTutor(t.id);
      const { htmlContent, textContent } = correo({
        proyecto: marca.proyecto,
        titulo: 'Actualiza tu carga de trabajo',
        saludo: t.nombre || null,
        resumen: texto,
        bloques: [
          parrafo(`${texto} Administración la mira antes de asignarte más alumnos o campus.`),
          boton({ texto: 'Actualizar mi carga', url: enlace('consultas/carga') }),
        ],
      });
      const e = await enviar({
        to: t.email, subject: `[${marca.campus || 'CRM'}] Actualiza tu carga de trabajo`, htmlContent, textContent,
        tags: ['consultas', 'tutor', 'carga'], projectId: marca.projectId, clave: `consultas-carga-${t.id}-${ahora.toISOString().slice(0, 10)}`,
      }).catch((err) => ({ sent: false, error: err.message }));
      if (e?.sent) r.correos += 1;
    }
    await query(
      `INSERT INTO tutor_carga_recordatorios (tutor_id, ultimo_at) VALUES ($1, $2)
       ON CONFLICT (tutor_id) DO UPDATE SET ultimo_at = EXCLUDED.ultimo_at`, [t.id, ahora]);
    r.recordatorios += 1;
  }
  return r;
}
