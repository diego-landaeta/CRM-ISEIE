import crypto from 'node:crypto';
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { encrypt, decrypt } from '../../shared/utils/crypto.js';
import { AppError } from '../../shared/utils/AppError.js';
import { sendEmail } from '../../shared/services/brevo.service.js';
import { gestoresDelReparto } from '../leads/reparto.js';
import { createFromExternalWebhook } from '../leads/lead.service.js';
import { webhookLeadSchema } from '../leads/lead.validation.js';
import { comprobarDestino } from '../webhooks-salientes/webhooks-salientes.red.js';
import { paisDeEntrada } from '../leads/pais.js';
import * as model from './asignacion.model.js';
import { activasEntre, cuentasDe, elegir, porQue } from './asignacion.actividad.js';
import { CAMPOS_QUE_PONE_EL_CRM, motivoDelFallo, claveDeSede } from './asignacion.validation.js';

/*
  ASIGNACIÓN DE LEADS POR ACTIVIDAD (CRM#513; Carlos y Diego, 27/10/2026).

  Web (Brevo / SMTP) ─► Make · ENTRADA ─► POST /api/asignacion/entrada (con su clave)
     ├─ alguna gestora activa ─► el CRM CREA el lead con ella ─► ESCENARIO 2 (datos + gestora)
     └─ ninguna (o apagada)  ─► el CRM NO lo crea ─────────────► ESCENARIO 1 (el de siempre)
  Si el CRM no contesta, la entrada de Make lo manda al escenario 1 por su cuenta.

  DESTINOS POR PAÍS (migración 357; Diego, 30/11/2026). Si el prospecto entra con
  un país (#221: el subdominio de su `landing_url` y `projects.paises_por_subdominio`
  del campus) que tiene destino propio en la configuración, va a ESE destino en
  vez de al 1 o al 2, con el mismo cuerpo que el escenario 2 (formulario +
  gestora) y `pais_destino`. Así ie.iseie.com y fr.iseie.com siguen en el mismo
  campus y con las mismas gestoras, y cada país contesta en su idioma:
     ├─ alguna gestora activa ─► el CRM crea el lead con ella ──────────► DESTINO DEL PAÍS
     └─ ninguna (o apagada)  ─► el CRM lo crea con el turno de siempre ─► DESTINO DEL PAÍS
  El escenario del país nunca tiene que repartir: siempre le llega la gestora.
  Sin país, o con un país sin destino, todo igual que antes.

  · La respuesta sale enseguida (< 2 s); el envío al escenario va por detrás,
    con reintentos a 1, 5 y 15 minutos y la cola en la base.
  · Sin duplicados: una decisión por campus y uid; el lead lleva la clave
    `asignacion-<uid>` (`idempotency_key`), y el alta de leads devuelve el que
    ya existe si llega otra vez.
  · Dos formularios del mismo campus a la vez se deciden uno detrás de otro, para
    que el segundo ya cuente el lead que acaba de recibir la primera.
*/

export const MAX_INTENTOS = 4;
/** Por debajo de dos personas en el reparto no se elige por actividad. */
export const MINIMO_EN_EL_REPARTO = 2;
/** La gestora que lleva «Probar escenario 2». Inventada: no es nadie del equipo. */
export const GESTORA_DE_PRUEBA = Object.freeze({ id: 0, nombre: 'Gestora de prueba', email: 'gestora.prueba@ejemplo.com', whatsapp: '34600000001' });
export const ESPERAS_MS = [60_000, 5 * 60_000, 15 * 60_000];
const TIMEOUT_MS = parseInt(process.env.ASIGNACION_TIMEOUT_MS || '10000', 10);
const RESPUESTA_MAX = 1000;

export const huella = (clave) => crypto.createHash('sha256').update(String(clave)).digest('hex');
export const generarClave = () => `asig_${crypto.randomBytes(24).toString('base64url')}`;
const cola = (v) => String(v || '').slice(-8);

/** Un destino listo para guardar: cifrado, con su tipo y la cola para enseñar. */
export function cifrarDestino(n, { tipo, valor }) {
  const c = encrypt(String(valor).trim());
  return {
    [`destino${n}_tipo`]: tipo,
    [`destino${n}_cifrado`]: c.encrypted,
    [`destino${n}_iv`]: c.iv,
    [`destino${n}_tag`]: c.authTag,
    [`destino${n}_cola`]: cola(String(valor).trim()),
  };
}

function destinoDe(config, n) {
  return {
    tipo: config[`destino${n}_tipo`],
    valor: decrypt(config[`destino${n}_cifrado`], config[`destino${n}_iv`], config[`destino${n}_tag`]),
  };
}

/** El destino de un país listo para guardar: cifrado, con su tipo y la cola para enseñar. */
export function cifrarDestinoPais({ tipo, valor }) {
  const v = String(valor).trim();
  const c = encrypt(v);
  return { tipo, cifrado: c.encrypted, iv: c.iv, tag: c.authTag, cola: cola(v) };
}

const sinEtiquetas = (html) => String(html || '').replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, '\n').replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&');

/**
 * La sede del correo original del formulario: lo que sigue a la ÚLTIMA línea
 * «Enviado desde …» («ISEIE Irlanda»). Del texto y, si no, del html. null si no está.
 */
export function sedeDelCorreo(original) {
  for (const cuerpo of [original?.texto, sinEtiquetas(original?.html)]) {
    const lineas = [...String(cuerpo || '').matchAll(/enviado desde[ \t:]+([^\r\n]+)/gi)];
    const sede = lineas.at(-1)?.[1]?.replace(/[\s.·|]+$/, '').trim();
    if (sede) return sede;
  }
  return null;
}

/** El país de una sede según la tabla del campus (358); null si no está o no es válido. */
export function paisDeSede(sede, mapa) {
  if (!sede || !mapa || typeof mapa !== 'object') return null;
  const buscada = claveDeSede(sede);
  for (const [k, v] of Object.entries(mapa)) {
    const codigo = String(v || '').trim().toUpperCase();
    if (claveDeSede(k) === buscada && /^[A-Z]{2}$/.test(codigo)) return codigo;
  }
  return null;
}

/**
 * El país de entrada del formulario, o null. Primero la dirección de la web
 * (#221, el subdominio); si no da país, la sede del correo (358). Nunca falla:
 * sin país, todo como siempre. Devuelve { pais, fuente: 'web' | 'sede', sede? }.
 */
export async function paisDelFormulario(projectId, datos) {
  try {
    const url = datos?.landing_url || datos?.page_url;
    const deLaWeb = url ? await paisDeEntrada({ query }, projectId, String(url)) : null;
    if (deLaWeb) return { pais: deLaWeb, fuente: 'web' };
    const sede = sedeDelCorreo(datos?.original);
    const deLaSede = sede ? paisDeSede(sede, await model.paisesPorSede(projectId)) : null;
    return deLaSede ? { pais: deLaSede, fuente: 'sede', sede } : null;
  } catch (err) {
    logger.warn({ err: err.message, projectId }, 'asignación: no se pudo leer el país del formulario; va como siempre');
    return null;
  }
}

/* ─── Un campus a la vez ─── */

const colas = new Map();
function enFila(projectId, fn) {
  const antes = colas.get(projectId) || Promise.resolve();
  const ahora = antes.catch(() => {}).then(fn);
  colas.set(projectId, ahora.finally(() => { if (colas.get(projectId) === ahora) colas.delete(projectId); }));
  return ahora;
}

/** Los campos del lead, sin lo propio de la entrada ni lo que decide el CRM. */
function camposDelLead(datos) {
  const { uid: _uid, original: _o, project_id: _p, proyecto: _s, ...resto } = datos || {};
  for (const k of CAMPOS_QUE_PONE_EL_CRM) delete resto[k];
  return resto;
}

/**
 * EL CORAZÓN. Llega un formulario por la entrada: se decide a quién y a qué
 * escenario, se crea el lead si toca, y se pone en cola el envío.
 *
 * Devuelve lo que contesta la entrada a Make: { escenario, gestora?, lead_id?, decision_id }.
 */
export async function decidir(config, datos, opciones = {}) {
  const prueba = Boolean(opciones.prueba);
  // El campus: el de la configuración; si es de una empresa o de todas, el que diga el formulario.
  let campus;
  if (config.ambito === 'campus') {
    campus = await model.campus(config.project_id);
  } else {
    const pedido = datos.project_id || datos.proyecto;
    if (!pedido) throw new AppError('Falta el campus del formulario (project_id o proyecto)', 400, 'VALIDATION_ERROR');
    campus = await model.campus(pedido);
    if (campus && config.ambito === 'empresa' && Number(campus.sociedad_emisora_id) !== Number(config.issuer_id)) {
      throw new AppError('Ese campus no es de la empresa de esta entrada', 400, 'VALIDATION_ERROR');
    }
  }
  if (!campus) throw new AppError('Ese campus no existe o está inactivo', 400, 'VALIDATION_ERROR');

  const campos = camposDelLead(datos);
  const valido = webhookLeadSchema.safeParse(campos);
  if (!valido.success) throw new AppError(motivoDelFallo(valido.error.errors[0]), 400, 'VALIDATION_ERROR');

  return enFila(campus.id, async () => {
    // Si este formulario ya entró (Make reintenta), se contesta lo mismo.
    const ya = await model.decisionPorUid(campus.id, datos.uid);
    if (ya) return respuestaDe(ya, await model.personas([ya.responsable_id]));

    // El país de entrada y, si tiene destino propio en esta configuración, ese destino (357).
    const entrada = await paisDelFormulario(campus.id, datos);
    const pais = entrada?.pais || null;
    const delPais = pais ? await model.destinoPais(config.id, pais) : null;

    const candidatas = config.activo ? await gestoresDelReparto((sql, p) => query(sql, p), campus.id) : [];
    // Con una sola persona en el reparto no hay a quién elegir: va al escenario 1, el de siempre,
    // hasta que sean dos (Diego, 28/10: «para las empresas de 1 gestora eso no funciona hasta que sean dos»).
    const activas = candidatas.length >= MINIMO_EN_EL_REPARTO ? await activasEntre(candidatas.map((g) => g.id), config.ventana_min) : new Map();
    const cuentas = activas.size ? await cuentasDe([...activas.keys()], campus.id) : new Map();
    const { elegida, orden } = elegir(activas.keys(), cuentas);

    const motivo = {
      ventana_min: config.ventana_min,
      apagada: !config.activo,
      candidatas: candidatas.map((g) => ({ id: Number(g.id), nombre: g.nombre })),
      activas: orden.map((f) => ({ ...f, ...(activas.get(f.id) || {}) })),
      texto: !config.activo ? 'La asignación por actividad está apagada en este campus'
        : !candidatas.length ? 'Nadie recibe leads en este campus'
          : candidatas.length < MINIMO_EN_EL_REPARTO ? 'Solo una persona recibe leads en este campus: va al escenario de siempre'
          : !elegida ? `Ninguna gestora activa en los últimos ${config.ventana_min} min`
            : porQue(elegida, activas.get(elegida.id)),
    };
    if (entrada) motivo.pais_entrada = { pais, fuente: entrada.fuente, ...(entrada.sede ? { sede: entrada.sede } : {}) };
    if (delPais) {
      motivo.pais = pais;
      motivo.texto += elegida ? ` · Va al destino de ${pais}` : ` · Va al destino de ${pais} con la gestora del turno de siempre`;
    }

    if (!elegida && !delPais) {
      const dec = await model.crearDecision({
        destinoId: config.id, projectId: campus.id, uid: datos.uid, prueba, escenario: 1, motivo, datos, destinoTipo: config.destino1_tipo,
      });
      if (!dec) return respuestaDe(await model.decisionPorUid(campus.id, datos.uid), new Map());
      setImmediate(() => { procesarEnvio(dec.id).catch(() => {}); });
      return respuestaDe(dec, new Map());
    }

    // Con alguien activo, el CRM crea el lead con ella (el escenario 2 ya no lo crea).
    // Con destino del país y nadie activa, lo crea con el turno de siempre del campus:
    // el escenario del país no reparte, solo contesta en su idioma.
    const dec = await model.crearDecision({
      destinoId: config.id, projectId: campus.id, uid: datos.uid, prueba, escenario: 2,
      responsableId: elegida?.id ?? null, motivo, datos,
      destinoTipo: delPais ? delPais.tipo : config.destino2_tipo, paisDestino: delPais ? pais : null,
    });
    if (!dec) {
      const ya2 = await model.decisionPorUid(campus.id, datos.uid);
      return respuestaDe(ya2, await model.personas([ya2?.responsable_id]));
    }

    if (!prueba) {
      try {
        const r = await createFromExternalWebhook(campus.id, {
          ...valido.data, ...(elegida ? { responsable_id: elegida.id } : {}), idempotency_key: `asignacion-${datos.uid}`,
        });
        if (r?.lead_id) { await model.ponerLead(dec.id, r.lead_id); dec.lead_id = r.lead_id; }
        // El país que salió de la sede queda como país de entrada del prospecto
        // (#221: ficha, filtro e informes). El de la web ya lo pone el alta.
        if (r?.lead_id && entrada?.fuente === 'sede') await model.ponerPaisDelLead(r.lead_id, pais);
        // El mismo formulario ya había entrado por otro camino (ISECD: el formulario de la
        // web llega directo al CRM y además por Make) y el CRM lo ha juntado con el lead que
        // ya existía. Ese lead es de quien ya lo tiene: el escenario tiene que avisar a ELLA,
        // no a la que se eligió aquí. Si no, a una le llega por el bot y a otra en el CRM
        // (lead 4450, 04/11: Make avisó a Ana y el CRM se lo dio a Dayana).
        // Sin elegida (destino del país), la gestora es la que ha puesto el turno.
        const deVerdad = r?.responsable_id ? Number(r.responsable_id) : null;
        if (deVerdad && deVerdad !== Number(elegida?.id)) {
          await model.ponerResponsable(dec.id, deVerdad);
          dec.responsable_id = deVerdad;
          if (elegida) {
            logger.info({ decision: dec.id, lead: r.lead_id, elegida: elegida.id, responsable: deVerdad },
              'asignación: el lead ya existía; el escenario avisa a quien lo tiene');
          }
        }
      } catch (err) {
        logger.warn({ err: err.message, decision: dec.id }, 'asignación: no se pudo crear el lead; se queda la decisión y el envío');
      }
    }
    setImmediate(() => { procesarEnvio(dec.id).catch(() => {}); });
    return respuestaDe(dec, await model.personas([dec.responsable_id ?? elegida?.id]));
  });
}

function respuestaDe(dec, personas) {
  const g = dec?.responsable_id ? personas.get(Number(dec.responsable_id)) : null;
  return {
    decision_id: dec?.id ?? null,
    escenario: dec?.escenario ?? 1,
    pais_destino: dec?.pais_destino || null,
    gestora: g ? { id: Number(g.id), nombre: g.nombre, email: g.email, whatsapp: g.whatsapp || null } : null,
    lead_id: dec?.lead_id ?? null,
    motivo: dec?.motivo?.texto || null,
  };
}

/*
  FORMULARIOS QUE ENTRAN DIRECTOS AL CRM (Diego, 29/10: «arregla todo en producción»).
  ISECD, ISEF e ISSLOGG mandan su formulario al webhook de formularios del CRM, sin
  pasar por Make, y se repartían por el turno de siempre aunque hubiera alguien
  trabajando. Con la asignación encendida en el campus (y dos o más en el reparto),
  la misma regla: si alguien ha hecho algo en la ventana, el lead es para la que
  toca; si no, sigue el turno. Queda en el registro con su porqué, sin envío a Make
  (esos campus no tienen escenario: el CRM ya avisa a la gestora del lead nuevo).
*/

/** Antes de crear el lead: a quién le toca por actividad en ese campus, o null (sigue el turno). Nunca falla. */
export async function decidirFormulario(projectId) {
  try {
    const config = await model.paraCampus(projectId);
    if (!config?.activo) return null;
    const candidatas = await gestoresDelReparto((sql, p) => query(sql, p), projectId);
    if (candidatas.length < MINIMO_EN_EL_REPARTO) return null;
    const activas = await activasEntre(candidatas.map((g) => g.id), config.ventana_min);
    const cuentas = activas.size ? await cuentasDe([...activas.keys()], projectId) : new Map();
    const { elegida, orden } = elegir(activas.keys(), cuentas);
    return {
      config,
      elegida: elegida || null,
      motivo: {
        ventana_min: config.ventana_min,
        candidatas: candidatas.map((g) => ({ id: Number(g.id), nombre: g.nombre })),
        activas: orden.map((f) => ({ ...f, ...(activas.get(f.id) || {}) })),
        texto: elegida ? porQue(elegida, activas.get(elegida.id))
          : `Ninguna gestora activa en los últimos ${config.ventana_min} min: sigue el turno de siempre`,
      },
    };
  } catch (err) {
    logger.warn({ err: err.message, projectId }, 'asignación: no se pudo decidir el formulario; sigue el turno');
    return null;
  }
}

/** Después de crear el lead: lo apunta en el registro de la asignación (sin envío a Make). Nunca falla. */
export async function apuntarFormulario(decision, lead, datos = {}) {
  if (!decision || !lead?.id) return;
  try {
    await model.crearDecision({
      destinoId: decision.config.id,
      projectId: lead.project_id,
      uid: `formulario-${lead.id}`,
      escenario: decision.elegida ? 2 : 1,
      responsableId: lead.responsable_id || null,
      leadId: lead.id,
      motivo: decision.motivo,
      datos: { nombre: lead.nombre || datos.nombre || null, email: datos.email || null, origen: datos.origen || 'formulario' },
      destinoTipo: decision.elegida ? decision.config.destino2_tipo : decision.config.destino1_tipo,
      sinEnvio: 'Formulario directo al CRM: no pasa por Make',
    });
  } catch (err) {
    logger.warn({ err: err.message, leadId: lead.id }, 'asignación: no se pudo apuntar el formulario en el registro');
  }
}

/* ─── El envío al escenario ─── */

/** Lo que recibe el escenario: los mismos campos que llegaron, más la gestora (escenario 2). */
export function construirPayload(dec, campus, gestora) {
  const campos = camposDelLead(dec.datos);
  return {
    evento: 'lead.asignacion',
    escenario: dec.escenario,
    // Solo si va al destino de un país (357): su código ISO. Con otro nombre que
    // `pais` para no pisar el campo «país» que traen muchos formularios.
    ...(dec.pais_destino ? { pais_destino: dec.pais_destino } : {}),
    uid: dec.uid,
    prueba: Boolean(dec.prueba),
    campus: campus ? { id: Number(campus.id), nombre: campus.nombre, slug: campus.slug } : null,
    lead_id: dec.lead_id ?? null,
    gestora: gestora ? { id: Number(gestora.id), nombre: gestora.nombre, email: gestora.email, whatsapp: gestora.whatsapp || null } : null,
    // Planos, como los espera un escenario de Make.
    ...campos,
    // `responsable_whatsapp`: para la plantilla de WhatsApp que manda el escenario (Wasapi en Psiko).
    ...(gestora ? { responsable_id: Number(gestora.id), responsable_email: gestora.email, responsable_nombre: gestora.nombre, responsable_whatsapp: gestora.whatsapp || null } : {}),
    datos: campos,
    original: dec.datos?.original || null,
  };
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** El correo para un mailhook: el del formulario tal cual y, si hay gestora, arriba sus datos. */
export function construirCorreo(payload) {
  const o = payload.original || {};
  const campos = payload.datos || {};
  const filas = Object.entries(campos).filter(([, v]) => v !== '' && v != null && typeof v !== 'object');
  const tabla = `<table>${filas.map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td>${esc(v)}</td></tr>`).join('')}</table>`;
  const textoCampos = filas.map(([k, v]) => `${k}: ${v}`).join('\n');
  const g = payload.gestora;
  const cabeHtml = g
    ? `<p><b>GESTORA ASIGNADA:</b> ${esc(g.nombre)} · ${esc(g.email)} · id ${esc(g.id)}${payload.lead_id ? ` · lead ${esc(payload.lead_id)}` : ''}</p><hr>` : '';
  const cabeTexto = g ? `GESTORA ASIGNADA: ${g.nombre} · ${g.email} · id ${g.id}${payload.lead_id ? ` · lead ${payload.lead_id}` : ''}\n\n` : '';
  return {
    subject: o.asunto || `Nuevo formulario · ${payload.campus?.nombre || 'CRM'}`,
    htmlContent: `${cabeHtml}${o.html || tabla}`,
    textContent: `${cabeTexto}${o.texto || textoCampos}`,
  };
}

const reintentable = (status) => status >= 500 || status === 408 || status === 429;

/** Manda una decisión a su escenario. Nunca lanza. */
export async function procesarEnvio(decisionId) {
  let dec;
  try { dec = await model.reclamar(decisionId); } catch (err) {
    logger.warn({ err: err.message, decisionId }, 'asignación: no se pudo reclamar el envío');
    return null;
  }
  if (!dec) return null;

  const fallo = async ({ error, httpStatus = null, respuesta = null, permanente = false }) => {
    const quedan = !dec.prueba && !permanente && dec.intentos < MAX_INTENTOS;
    const espera = quedan ? ESPERAS_MS[Math.min(dec.intentos - 1, ESPERAS_MS.length - 1)] : null;
    logger.warn({ decisionId, escenario: dec.escenario, intento: dec.intentos, httpStatus, error, reintentoEnMs: espera }, 'asignación: envío fallido');
    try { return await model.marcarFallo(dec.id, { httpStatus, respuesta, error: String(error).slice(0, 500), reintentarEnMs: espera }); } catch { return null; }
  };

  try {
    const config = dec.destino_id ? await model.conDestinos(dec.destino_id) : null;
    if (!config) return fallo({ error: 'La configuración de la asignación ya no existe', permanente: true });
    let destino;
    if (dec.pais_destino) {
      // El del país se lee en cada intento: si lo cambian, el reintento ya va al nuevo.
      const dp = await model.destinoPais(config.id, dec.pais_destino);
      if (!dp) return fallo({ error: `Ya no hay destino para ${dec.pais_destino} en esta configuración: vuelve a ponerlo y pulsa «Reenviar»`, permanente: true });
      destino = { tipo: dp.tipo, valor: decrypt(dp.cifrado, dp.iv, dp.tag) };
    } else {
      destino = destinoDe(config, dec.escenario);
    }
    const etiqueta = dec.pais_destino ? `pais-${dec.pais_destino}` : `escenario-${dec.escenario}`;
    const campus = await model.campus(dec.project_id);
    // «Probar escenario 2» lleva una gestora de ejemplo: sin ella, quien monta el
    // escenario en Make no tiene `gestora` ni `responsable_*` para enlazarlos
    // (visto probando la pantalla el 28/10).
    const gestora = dec.responsable_id ? (await model.personas([dec.responsable_id])).get(Number(dec.responsable_id))
      : (dec.prueba && Number(dec.escenario) === 2 ? GESTORA_DE_PRUEBA : null);
    const payload = construirPayload(dec, campus, gestora);

    if (destino.tipo === 'mailhook') {
      const correo = construirCorreo(payload);
      const r = await sendEmail({
        to: [{ email: destino.valor }], ...correo, cuenta: 'crm',
        tags: ['asignacion-leads', etiqueta],
        clave: `asignacion-${dec.id}-${dec.intentos}`,
      });
      if (r?.sent || r?.reason === 'YA_ENVIADO') return model.marcarEnviado(dec.id, { respuesta: String(r.messageId || 'ya enviado').slice(0, RESPUESTA_MAX) });
      if (r?.reason === 'FRENO_DE_PRUEBAS') return fallo({ error: 'El freno de correos de este entorno de pruebas no deja salir el correo al mailhook', permanente: true });
      return fallo({ error: r?.reason || r?.error || 'Brevo no aceptó el correo' });
    }

    await comprobarDestino(destino.valor);
    const cuerpo = JSON.stringify({ ...payload, enviado_at: new Date().toISOString() });
    const res = await fetch(destino.valor, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'CRM-Asignacion-Leads/1.0',
        'X-CRM-Evento': 'lead.asignacion',
        'X-CRM-Escenario': String(dec.escenario),
        ...(dec.pais_destino ? { 'X-CRM-Pais': dec.pais_destino } : {}),
        'X-CRM-Decision': String(dec.id),
      },
      body: cuerpo,
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    let respuesta = null;
    try { respuesta = (await res.text()).slice(0, RESPUESTA_MAX) || null; } catch { /* sin cuerpo */ }
    if (res.status >= 200 && res.status < 300) return model.marcarEnviado(dec.id, { httpStatus: res.status, respuesta });
    return fallo({ httpStatus: res.status, respuesta, error: `El escenario contestó ${res.status}`, permanente: !reintentable(res.status) });
  } catch (err) {
    const tiempo = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return fallo({ error: tiempo ? `El escenario no contestó en ${Math.round(TIMEOUT_MS / 1000)} s` : (err?.message || String(err)), permanente: Boolean(err?.permanente) });
  }
}

/**
 * «Enviar prueba» a un escenario o al destino de un país: datos de ejemplo, sin
 * crear lead y sin reintentos. La del país va como la del escenario 2, con la
 * gestora de ejemplo.
 */
export async function enviarPrueba(config, escenario, pais = null) {
  const delPais = pais ? await model.destinoPais(config.id, pais) : null;
  if (pais && !delPais) throw new AppError(`Esta configuración no tiene destino para ${pais}`, 404, 'NOT_FOUND');
  const n = pais ? 2 : escenario;
  const campusId = config.project_id || (config.issuer_id ? (await model.campusDeLaEmpresa(config.issuer_id))[0] : null)
    || (await query('SELECT id FROM projects WHERE active ORDER BY id LIMIT 1')).rows[0]?.id;
  if (!campusId) throw new AppError('No hay ningún campus con el que probar', 400, 'VALIDATION_ERROR');
  const uid = `prueba-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const datos = {
    uid, nombre: '[PRUEBA] Formulario de prueba', email: 'prueba@ejemplo.com', telefono: '+34600000000',
    producto_interes: 'Curso de prueba', notas: 'Envío de prueba de la asignación de leads (no es un lead real)',
    ...(pais ? { landing_url: `https://${pais.toLowerCase()}.ejemplo.com/curso-de-prueba` } : {}),
  };
  const dec = await model.crearDecision({
    destinoId: config.id, projectId: campusId, uid, prueba: true, escenario: n,
    responsableId: null, motivo: { texto: pais ? `Prueba del destino de ${pais}` : `Prueba del escenario ${n}`, ...(pais ? { pais } : {}) },
    datos, destinoTipo: delPais ? delPais.tipo : config[`destino${n}_tipo`], paisDestino: pais || null,
  });
  const r = await procesarEnvio(dec.id);
  return r || (await model.decisionPorId(dec.id));
}

export async function reenviar(decisionId) {
  const dec = await model.prepararReenvio(decisionId);
  if (!dec) throw new AppError('Solo se puede reenviar un envío fallido', 409, 'NO_FALLIDO');
  return (await procesarEnvio(dec.id)) || model.decisionPorId(dec.id);
}

/** La vuelta de los reintentos (cada 2 minutos) y la purga de `actividad_crm`. */
export async function procesarPendientes({ limite = 20 } = {}) {
  const rescatados = await model.rescatarAtascados(MAX_INTENTOS);
  const ids = await model.pendientesQueTocan(limite);
  for (const id of ids) await procesarEnvio(id);
  return { intentados: ids.length, rescatados };
}
