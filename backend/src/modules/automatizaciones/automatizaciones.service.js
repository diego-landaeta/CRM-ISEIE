import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';
import { sendEmail } from '../../shared/services/brevo.service.js';
import { renderTemplate, comoHtml } from '../email-templates/email-templates.service.js';
import { tieneHueco as llevaLinkDePago } from '../links-pago/links-pago.secuencia.js';
import { notifyUsers } from '../notifications/notifications.service.js';
import * as model from './automatizaciones.model.js';
import { elegirRegla, porQueNoEncaja, huecosVacios } from './automatizaciones.reglas.js';

/*
  AUTOMATIZACIONES PROPIAS (CRM#1714): lo que hoy hace Make, dentro del CRM.

  La primera: «cuando entra un prospecto por un formulario, contéstale con esta
  plantilla». La llaman los caminos de alta automática (Make, el webhook del
  campus, los formularios y el webhook con token), justo donde avisan a la
  gestora. Un prospecto creado a mano no dispara nada.

  Tres modos por regla: apagada (así nace), ensayo (apunta lo que haría, no envía:
  sirve para comparar con Make en paralelo) y encendida.

  PARA QUE NO SALGAN DOS RESPUESTAS:
   · al encender hay que confirmar que Make ya no contesta en ese campus;
   · no se enciende si una secuencia de correo ya contesta al momento;
   · actúa una sola regla por prospecto, y una vez (único en la base);
   · la misma persona por la misma formación, una vez cada 24 h;
   · el correo lleva clave: un reintento de algo que ya salió no sale otra vez.
*/

export const ESPERAS_MS = [60_000, 5 * 60_000, 15 * 60_000];
export const MAX_INTENTOS = ESPERAS_MS.length + 1;
export const CUANTOS_SE_SIMULAN = 20;
// El alta termina de completar la ficha (país de la sede, origen) justo después
// de crearla: se espera un poco para que las condiciones lo vean.
const ESPERA_ALTA_MS = parseInt(process.env.AUTOMATIZACIONES_ESPERA_MS || '3000', 10);

/** El correo que saldría, con los huecos que quedarían en blanco. */
export function montarCorreo(plantilla, p) {
  const contexto = {
    lead: { nombre: p.nombre || '', email: p.email || '', telefono: p.telefono || '', producto: p.producto || '' },
    project: { nombre: p.campus || '' },
    user: { nombre: p.gestora || '' },
  };
  return {
    // El asunto no es HTML: escaparlo estropea los nombres con & o '.
    asunto: renderTemplate(plantilla.subject, contexto, { escapar: false }).replace(/[\r\n]+/g, ' '),
    html: comoHtml(renderTemplate(plantilla.body_html, contexto)),
    vacios: huecosVacios(`${plantilla.subject} ${plantilla.body_html}`, contexto),
  };
}

/* ─── Cuando entra un prospecto ─── */

/** Lo que llaman las altas. No espera ni lanza: el formulario se contesta en menos de 500 ms. */
export function alEntrarProspecto(leadId) {
  if (!leadId) return;
  setTimeout(() => {
    ejecutarReglas(leadId).catch((err) => logger.warn({ err: err.message, leadId }, 'Automatizaciones: no se pudieron mirar las reglas'));
  }, ESPERA_ALTA_MS).unref?.();
}

export async function ejecutarReglas(leadId) {
  const p = await model.prospecto(leadId);
  if (!p || p.deleted_at) return [];
  const reglas = await model.activas(p.project_id);
  const hechas = [];
  // Las de ensayo compiten entre ellas, aparte: probar una nueva no quita la encendida.
  for (const modo of ['ensayo', 'encendida']) {
    const regla = elegirRegla(reglas.filter((r) => r.modo === modo), p);
    if (!regla) continue;
    const ensayo = modo === 'ensayo';
    const base = { regla, p, ensayo };
    if (!p.email) {
      hechas.push(await model.apuntar({ ...base, estado: 'omitido', motivo: 'El prospecto no dejó correo' }));
      continue;
    }
    if (ensayo) {
      const plantilla = await model.plantilla(regla.template_id, p.project_id);
      const correo = plantilla ? montarCorreo(plantilla, p) : null;
      hechas.push(await model.apuntar({
        ...base, estado: correo ? 'ensayo' : 'omitido', asunto: correo?.asunto,
        motivo: !correo ? 'La plantilla ya no existe o está inactiva' : textoDeHuecos(correo.vacios),
      }));
      continue;
    }
    const fila = await model.apuntar({ ...base, estado: 'pendiente' });
    hechas.push(fila?.estado === 'pendiente' ? (await enviar(fila.id)) || fila : fila);
  }
  return hechas.filter(Boolean);
}

const textoDeHuecos = (vacios) => (vacios.length ? `Saldría en blanco: ${vacios.join(', ')}` : null);

/* ─── El envío ─── */

/** Manda una ejecución pendiente. Nunca lanza. */
export async function enviar(id) {
  let e = null;
  try {
    e = await model.reclamar(id);
    if (!e) return null;
    const regla = await model.porId(e.automatizacion_id, e.project_id);
    if (regla?.modo !== 'encendida') return await model.cerrar(id, 'omitido', { motivo: 'La regla se apagó antes de enviarlo' });
    const p = await model.prospecto(e.lead_id);
    if (!p || p.deleted_at || !p.email) return await model.cerrar(id, 'omitido', { motivo: 'El prospecto ya no está o no tiene correo' });
    const plantilla = await model.plantilla(regla.template_id, e.project_id);
    if (!plantilla) return await fallo(e, regla, 'La plantilla ya no existe o está inactiva', { definitivo: true });
    if (llevaLinkDePago(`${plantilla.subject} ${plantilla.body_html}`)) {
      return await fallo(e, regla, 'La plantilla lleva el link de pago, que aquí no se pone', { definitivo: true });
    }
    const correo = montarCorreo(plantilla, p);
    const r = await sendEmail({
      to: p.email, subject: correo.asunto, htmlContent: correo.html, projectId: e.project_id,
      tags: ['automatizacion', `automatizacion-${regla.id}`], clave: `automatizacion-${e.id}`,
    });
    if (r?.sent || r?.reason === 'YA_ENVIADO') return await model.cerrar(id, 'enviado', { asunto: correo.asunto, motivo: textoDeHuecos(correo.vacios) });
    if (r?.reason === 'FRENO_DE_PRUEBAS') {
      return await fallo(e, regla, 'El freno de correos de este entorno no lo deja salir', { definitivo: true, asunto: correo.asunto });
    }
    // Un 4xx (correo mal escrito, sin clave) no se arregla repitiendo; 408 y 429, sí.
    const definitivo = r?.reason === 'NO_API_KEY' || /^HTTP_4(?!08|29)/.test(r?.reason || '');
    return await fallo(e, regla, `El correo no salió (${r?.reason || 'sin respuesta'})`, { definitivo, asunto: correo.asunto });
  } catch (err) {
    logger.error({ err: err.message, ejecucionId: id }, 'Automatizaciones: el envío falló');
    if (!e) return null;
    return fallo(e, null, err.message).catch(() => null);
  }
}

async function fallo(e, regla, motivo, { definitivo = false, asunto = null } = {}) {
  if (!definitivo && e.intentos < MAX_INTENTOS) {
    return model.cerrar(e.id, 'pendiente', { motivo, asunto, reintentarEnMs: ESPERAS_MS[e.intentos - 1] });
  }
  const fila = await model.cerrar(e.id, 'fallido', { motivo, asunto });
  const aQuien = regla?.encendida_por || regla?.creado_por;
  if (aQuien) {
    notifyUsers({
      targetUserIds: [aQuien], type: 'automatizacion_fallida',
      title: 'Una respuesta automática no ha salido',
      message: `${regla.nombre}: ${motivo}`, link_path: '/secuencias-email',
      metadata: { automatizacion_id: regla.id, ejecucion_id: e.id, project_id: e.project_id },
    }).catch(() => {});
  }
  return fila;
}

/** La vuelta de los reintentos. */
export async function procesarPendientes() {
  const ids = await model.pendientes();
  for (const id of ids) await enviar(id);
  return { intentados: ids.length };
}

/* ─── La pantalla ─── */

async function exigirPlantilla(id, projectId) {
  const plantilla = await model.plantilla(id, projectId);
  if (!plantilla) throw new AppError('Esa plantilla no es de este campus o está inactiva', 400, 'PLANTILLA_NO_VALE');
  if (llevaLinkDePago(`${plantilla.subject} ${plantilla.body_html}`)) {
    throw new AppError('Esa plantilla lleva el link de pago: para la primera respuesta elige otra', 400, 'PLANTILLA_CON_LINK');
  }
  return plantilla;
}

async function exigirRegla(id, projectId) {
  const regla = await model.porId(id, projectId);
  if (!regla) throw new AppError('Esa regla no existe en este campus', 404, 'NOT_FOUND');
  return regla;
}

export async function crear(projectId, datos, userId) {
  await exigirPlantilla(datos.template_id, projectId);
  return model.crear(projectId, datos, userId);
}

export async function cambiar(id, projectId, { make_apagado, ...datos }, userId) {
  const regla = await exigirRegla(id, projectId);
  const modo = datos.modo || regla.modo;
  if (datos.template_id || (datos.modo && modo !== 'apagada')) await exigirPlantilla(datos.template_id || regla.template_id, projectId);
  if (modo === 'encendida' && regla.modo !== 'encendida') {
    if (make_apagado !== true) {
      throw new AppError('Antes de encenderla, confirma que Make ya no contesta en este campus: si no, el alumno recibe dos respuestas', 409, 'CONFIRMAR_MAKE');
    }
    const secuencias = await model.secuenciasAlMomento(projectId);
    if (secuencias.length) {
      throw new AppError(`La secuencia «${secuencias[0]}» ya contesta al momento en este campus: páusala antes`, 409, 'YA_CONTESTA_UNA_SECUENCIA');
    }
  }
  return model.cambiar(id, projectId, datos, userId);
}

export async function borrar(id, projectId) {
  const regla = await exigirRegla(id, projectId);
  if (regla.modo === 'encendida') throw new AppError('Apágala antes de borrarla', 409, 'ENCENDIDA');
  await model.borrar(id, projectId);
}

/** La prueba en seco: qué haría con los últimos prospectos. Ni envía ni apunta nada. */
export async function simular(id, projectId) {
  const regla = await exigirRegla(id, projectId);
  const plantilla = await model.plantilla(regla.template_id, projectId);
  const prospectos = await model.ultimosProspectos(projectId, CUANTOS_SE_SIMULAN);
  let ejemplo = null;
  const filas = prospectos.map((p) => {
    const no = porQueNoEncaja(regla.condiciones, p) || (!p.email ? 'El prospecto no dejó correo' : null)
      || (!plantilla ? 'La plantilla ya no existe o está inactiva' : null);
    const correo = no ? null : montarCorreo(plantilla, p);
    if (correo && !ejemplo) ejemplo = { lead_id: p.id, asunto: correo.asunto, html: correo.html };
    return {
      lead_id: p.id, prospecto: p.nombre, created_at: p.created_at, contestaria: !no,
      motivo: no || textoDeHuecos(correo.vacios), asunto: correo?.asunto || null,
    };
  });
  return { filas, ejemplo };
}

export async function reintentar(ejecucionId, projectId) {
  const id = await model.volverALaCola(ejecucionId, projectId);
  if (!id) throw new AppError('Solo se puede reintentar un envío fallido', 409, 'NO_FALLIDO');
  return enviar(id);
}

export const { listar, opciones, ejecuciones } = model;
