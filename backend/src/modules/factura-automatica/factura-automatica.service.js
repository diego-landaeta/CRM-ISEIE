import crypto from 'node:crypto';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import * as model from './factura-automatica.model.js';
import * as cfg from './factura-automatica.config.js';
import { problemas, normalizar, deLaFicha, conRespaldo } from './datos-fiscales.js';
import { exigirNifEscrito } from '../../shared/utils/nifCliente.js';
import { armarPeticion, armarFactura } from './factura-automatica.emails.js';
import { correoDeEnvio, enviaElCrm, NOTA_POR_ENVIAR, anotarEnLaFactura } from './factura-automatica.envio.js';

/*
  FACTURA AUTOMÁTICA CON FORMULARIO DE DATOS FISCALES (#452, gemela de CRM#764).

  EN ISEIE no se paró: al apuntar un cobro a mano, `autoInvoice` emite con lo
  que haya en la ficha (los de Stripe van a la cola). Encendido esto, en los
  campus de la lista deja de hacerlo y pasa a pedir los datos al alumno.

  POR QUÉ SE PARÓ EN EL 360 (14/09, commit «nada sale solo»).
  `autoInvoice` emitía en el acto con lo que hubiera en la ficha: el nombre de
  relleno con el que se crea un prospecto desde WhatsApp, sin NIF ni dirección.
  Y la factura quedaba a nombre de quien registró el cobro, así que nadie veía
  que había salido sola: la 2026/0101 salió sola y 33 s después la gestora
  emitió la 0102 a mano para el mismo cobro.

  CÓMO NO VUELVE A PASAR.
    1. Los datos no salen de la ficha sin más: los da el alumno en un
       formulario. A los 7 días sin respuesta se usa la ficha SOLO si pasa la
       misma validación (NIF de verdad, dirección, nombre que no sea de
       relleno). Si no, el cobro se queda en la cola y se avisa a su gestora.
    2. Se emite por el mismo camino que «Generar factura» en la cola
       (`emitirFacturaDePago`), con su orden por fecha, su comprobación de
       huérfanas y el índice único de una factura por cobro.
    3. La factura lleva `datos_fiscales_id` y `created_by` vacío: en pantalla se
       sabe que salió sola, y la cola dice «esperando datos del alumno».
    4. Todo detrás de FACTURA_AUTOMATICA_ACTIVA (apagado de serie), por campus.

  EL ENLACE. Aleatorio (24 bytes) y firmado con la clave del servidor; en la
  base solo su sha256. Vale una vez (se quema al guardar), caduca a los 7 días y
  admite 5 envíos con errores. No enseña datos de nadie: solo el nombre del
  campus, el programa y el nombre de pila de quien lo recibe.
*/

// ── El enlace ────────────────────────────────────────────────────────────────

export const huella = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

function firma(azar) {
  const clave = process.env.JWT_SECRET;
  if (!clave) throw new Error('Falta JWT_SECRET: no se pueden firmar los enlaces de datos fiscales');
  return crypto.createHmac('sha256', clave).update(`datos-fiscales:${azar}`).digest('base64url').slice(0, 22);
}

export function nuevoToken() {
  const azar = crypto.randomBytes(24).toString('base64url');
  const token = `${azar}.${firma(azar)}`;
  return { token, hash: huella(token) };
}

/** Forma y firma, antes de ir a la base: un enlace inventado ni la toca. */
export function tokenBienFirmado(token) {
  const m = /^([A-Za-z0-9_-]{32})\.([A-Za-z0-9_-]{22})$/.exec(String(token || ''));
  if (!m) return false;
  const esperada = Buffer.from(firma(m[1]));
  const llega = Buffer.from(m[2]);
  return esperada.length === llega.length && crypto.timingSafeEqual(esperada, llega);
}

const caducidad = async (desde = new Date()) => new Date(desde.getTime() + (await cfg.diasDePlazoConDb()) * 24 * 3600 * 1000);

// ── Una venta cada vez ───────────────────────────────────────────────────────
// El formulario, el vigilante y una cuota pueden querer facturar la misma venta
// a la vez. La base ya impide dos facturas por cobro; esto evita además que dos
// vueltas se pisen en el mismo proceso.
const enCurso = new Map();
function deUnoEnUno(conversionId, fn) {
  const antes = enCurso.get(conversionId) || Promise.resolve();
  const ahora = antes.catch(() => {}).then(fn);
  enCurso.set(conversionId, ahora);
  return ahora.finally(() => { if (enCurso.get(conversionId) === ahora) enCurso.delete(conversionId); });
}

// ── Al cobrar ────────────────────────────────────────────────────────────────

/**
 * Entra un cobro en una venta. Devuelve `true` si la factura automática se
 * hace cargo (y entonces el camino de siempre no hace nada) o `false` si no
 * aplica: interruptor apagado, campus fuera, venta que ya se facturaba a mano
 * o con una proforma esperando.
 *
 *   · Sin petición todavía → se crea y se le manda el formulario al alumno. El
 *     cobro espera en la cola hasta que conteste (o hasta el día 7).
 *   · Pendiente → espera con los demás; al contestar salen todas.
 *   · Con datos (formulario o ficha) → la factura de este cobro sale ya.
 *   · En revisión → en la cola, para una persona.
 */
export async function alCobrar({ conversionId, paymentId }) {
  if (!conversionId) return false;
  try {
    const campus = await model.campusDeLaVenta(conversionId);
    if (!campus || !(await cfg.activaEnConDb(campus))) return false;

    const fila = await model.deLaVenta(conversionId);
    if (!fila) {
      if (await model.tieneProforma(conversionId)) return false;
      // Una venta que ya se facturaba antes (a mano o antes de la factura
      // automática): su cobro nuevo se quedaba en la cola y alguien le ponía el
      // número a mano, de ahí el desfase con el Excel (CRM#1451). Ahora sale
      // solo, con los datos que ya tiene, sin escribir al alumno.
      if (await model.yaTieneFacturas(conversionId)) return deUnaVentaYaFacturada(conversionId, paymentId);
      await pedirDatos(conversionId, paymentId);
      return true;
    }
    if (fila.estado === 'respondido' || fila.estado === 'ficha') {
      await emitirPendientes(fila.id);
    }
    return true;
  } catch (err) {
    // No se cae el cobro por esto: si algo falla, el cobro está apuntado y
    // sigue en la cola, que es lo de siempre.
    logger.warn({ err: err.message, conversionId, paymentId }, 'factura automática: no se pudo tratar el cobro');
    return true;
  }
}

/** Crea la petición y manda el correo. Sin correo en la ficha, espera al día 7. */
export async function pedirDatos(conversionId, paymentId) {
  const v = await model.venta(conversionId);
  if (!v) return null;
  const { token, hash } = nuevoToken();
  const caducaAt = await caducidad();
  const fila = await model.crear({
    conversionId, projectId: v.project_id, leadId: v.lead_id, paymentId, tokenHash: hash, caducaAt,
  });
  if (!fila) return model.deLaVenta(conversionId); // otra llamada se adelantó
  // «Por enviar» (FACTURA_ENVIO_REVISION_ADMIN, ISEIE 25/11): al alumno no se le
  // escribe. Con la ficha completa (la cargó la gestora o vino de la admisión),
  // la factura sale ya y queda para administración; si no, a revisión y aviso a
  // la gestora para que complete los datos en la venta.
  // Desde el 01/12 lo decide la venta, no un ajuste general (Diego): con «No» no se le
  // escribe al alumno y la factura sale con la ficha.
  if (!enviaElCrm(v)) return conLosDatosDeLaFicha(fila, v);
  await mandarPeticion(fila, v, token);
  return fila;
}

/**
 * El cobro de una venta que ya tenía facturas (CRM#1451). Sin formulario: a esa
 * persona ya se le factura. Los datos, los de la ficha; lo que le falte, de la
 * última factura de la venta. Si aun así faltan, a revisión y aviso a la gestora,
 * como cualquier otra. Una venta marcada «no requiere factura» no se toca.
 */
async function deUnaVentaYaFacturada(conversionId, paymentId) {
  const v = await model.venta(conversionId);
  if (!v || v.factura_no_requerida) return false;
  const { hash } = nuevoToken();
  const fila = await model.crear({
    conversionId, projectId: v.project_id, leadId: v.lead_id, paymentId, tokenHash: hash, caducaAt: await caducidad(),
  });
  if (!fila) return true; // otra llamada se adelantó
  await conLosDatosDeLaFicha(fila, v, await model.datosDeLaUltimaFactura(conversionId));
  return true;
}

/**
 * Sin formulario: la factura con los datos de la ficha, o a revisión si faltan.
 * `respaldo`: datos de la última factura de la venta, para lo que falte en la ficha.
 */
async function conLosDatosDeLaFicha(fila, v, respaldo = null) {
  const d = conRespaldo(deLaFicha(v || {}), respaldo);
  const fuera = problemas(d);
  if (fuera.length) {
    const motivo = `Faltan datos fiscales en la ficha: ${fuera.join(', ')}. Complétalos en la venta.`;
    await model.aRevision(fila.id, motivo);
    await nota(fila.lead_id ?? v.lead_id, `🧾 ${motivo}`);
    await avisarGestora(fila.conversion_id ?? v.id, motivo);
    return model.porId(fila.id);
  }
  const lista = await model.guardarDatos(fila.id, d, { origen: 'ficha', estado: 'ficha' });
  if (lista) await emitirPendientes(lista.id);
  return model.porId(fila.id);
}

/**
 * Los datos fiscales que carga la gestora en la venta (25/11). Van a la ficha
 * del alumno (de ahí los leen la factura y la factura automática). Si la venta
 * tenía la factura esperando datos (pendiente o en revisión) y ahora están
 * completos, sale ya; en «Por enviar», queda para administración.
 */
export async function datosDeLaGestora(conversionId, datos) {
  const v = await model.venta(conversionId);
  if (!v || !v.lead_id) return { guardado: false };
  const d = normalizar({ ...deLaFicha(v), ...Object.fromEntries(Object.entries(datos || {}).filter(([, x]) => x != null && String(x).trim() !== '')) });
  // Un NIF de relleno o con la letra mal no se guarda (CRM#1396, punto 2).
  exigirNifEscrito(datos?.nif, undefined, d.pais);
  await model.guardarFichaFiscal(v.lead_id, d);
  const fuera = problemas(d);
  const fila = await model.deLaVenta(conversionId);
  if (!fuera.length && fila && ['pendiente', 'revision'].includes(fila.estado) && (await cfg.activaEnConDb(await model.campusDeLaVenta(conversionId)))) {
    const lista = await model.guardarDatos(fila.id, d, { origen: 'ficha', estado: 'ficha', desde: ['pendiente', 'revision'] });
    if (lista) await emitirPendientes(lista.id);
    await nota(v.lead_id, '🧾 La gestora completó los datos fiscales en la venta.');
  }
  return { guardado: true, faltan: fuera };
}

async function mandarPeticion(fila, v, token, { reenvio = false } = {}) {
  // El correo que confirmó la gestora («Enviar a este correo»); sin él, el de la ficha.
  const email = correoDeEnvio(v) || '';
  if (!email) {
    await model.marcarEnvio(fila.id, { error: 'La ficha no tiene correo' });
    return { sent: false };
  }
  try {
    const c = armarPeticion({ v, token, caducaAt: fila.caduca_at, reenvio });
    const { sendEmail } = await import('../../shared/services/brevo.service.js');
    const r = await sendEmail({
      to: [{ email, name: v.nombre || undefined }],
      subject: c.asunto,
      htmlContent: c.htmlContent,
      textContent: c.textContent,
      tags: ['factura-automatica', 'datos-fiscales'],
      projectId: v.project_id,
      clave: `datos-fiscales-${fila.id}-${reenvio ? Date.now() : 'primero'}`,
      // El enlace es la llave del formulario: lo que se guarde del correo va
      // SIN él (paridad con MultiCRM, CRM#764 24/11). El registro de ISEIE
      // aún no guarda el cuerpo; cuando lo haga, ya no se colará.
      cuerpoGuardado: c.htmlGuardado,
    });
    if (r?.sent || r?.reason === 'YA_ENVIADO') await model.marcarEnvio(fila.id, { para: email });
    else await model.marcarEnvio(fila.id, { para: email, error: r?.reason || r?.error || 'no enviado' });
    await nota(v.lead_id, `🧾 Pedidos los datos fiscales para la factura (formulario enviado a ${email}).`);
    return r;
  } catch (err) {
    await model.marcarEnvio(fila.id, { error: err.message });
    logger.warn({ err: err.message, filaId: fila.id }, 'factura automática: no salió el correo del formulario');
    return { sent: false };
  }
}

// ── El formulario público ────────────────────────────────────────────────────

const ENLACE_NO_VALE = () => new AppError(
  'Este enlace ya no es válido: o ya se usó, o ha caducado. Si necesitas cambiar tus datos, escribe a tu asesor.',
  404, 'ENLACE_NO_VALE');

async function filaDelEnlace(token) {
  if (!tokenBienFirmado(token)) throw ENLACE_NO_VALE();
  const fila = await model.porTokenHash(huella(token));
  if (!fila) throw ENLACE_NO_VALE();
  // El interruptor manda también aquí: apagado, los enlaces que ya salieron no hacen nada.
  if (!(await cfg.activaEnConDb({ id: fila.project_id, slug: fila.slug }))) throw ENLACE_NO_VALE();
  return fila;
}

/** Lo que enseña la página: la marca y el nombre de pila. Nada más. */
export async function verFormulario(token) {
  const f = await filaDelEnlace(token);
  return {
    marca: f.campus,
    logo_url: f.logo_url,
    color: f.theme_color,
    fondo: f.color_cabecera,
    nombre: String(f.lead_nombre || '').trim().split(/\s+/)[0] || null,
    caduca_at: f.caduca_at,
    intentos_restantes: Math.max(0, cfg.intentosMaximos() - f.intentos),
  };
}

/**
 * Lo que manda el alumno. Si algo no vale se le dice qué, y cuenta como
 * intento. Si vale, se guarda, se quema el enlace, se copia a su ficha y
 * salen las facturas de los cobros que esperaban.
 */
export async function responder(token, datos, ip = null) {
  const f = await filaDelEnlace(token);
  const d = normalizar(datos);
  const fuera = problemas(d);
  if (fuera.length) {
    const queda = await model.sumarIntento(f.id, cfg.intentosMaximos());
    if (queda?.estado === 'revision') {
      await avisarGestora(f.conversion_id, 'El alumno no pudo completar sus datos fiscales: revisa su factura en la cola.');
      throw new AppError('Has agotado los intentos. Tu asesor revisará tus datos y te hará la factura.', 429, 'SIN_INTENTOS');
    }
    throw new AppError(`Revisa tus datos: ${fuera.join(', ')}.`, 400, 'DATOS_NO_VALIDOS');
  }
  const fila = await model.guardarDatos(f.id, d, { origen: 'formulario', estado: 'respondido', ip });
  if (!fila) throw ENLACE_NO_VALE(); // otro envío se adelantó
  try { await model.copiarAFicha(fila.lead_id, d); } catch (err) {
    logger.warn({ err: err.message, filaId: fila.id }, 'factura automática: no se copiaron los datos a la ficha');
  }
  await nota(fila.lead_id, `🧾 El alumno completó sus datos fiscales (${d.nombre} · ${d.nif}). La factura sale con ellos.`);
  const r = await emitirPendientes(fila.id);
  return { guardado: true, facturas: r.emitidas.length };
}

// ── El plazo ─────────────────────────────────────────────────────────────────

/**
 * Día 7 sin respuesta. Con la ficha completa y válida, se factura con ella; si
 * no, a revisión: el cobro se queda en la cola y su gestora recibe un aviso.
 */
export async function cerrarPlazo(filaId) {
  const f = await model.porId(filaId);
  if (!f || f.estado !== 'pendiente') return { estado: f?.estado || null };
  const v = await model.venta(f.conversion_id);
  const d = deLaFicha(v || {});
  const fuera = v ? problemas(d) : ['la venta ya no existe'];
  if (fuera.length) {
    const motivo = `Sin respuesta del alumno y la ficha no vale para facturar: ${fuera.join(', ')}.`;
    await model.aRevision(f.id, motivo);
    await nota(f.lead_id, `🧾 ${motivo} El cobro queda en la cola de facturación.`);
    await avisarGestora(f.conversion_id, motivo);
    return { estado: 'revision', motivo };
  }
  const fila = await model.guardarDatos(f.id, d, { origen: 'ficha', estado: 'ficha' });
  if (!fila) return { estado: null };
  await nota(f.lead_id, '🧾 Sin respuesta del alumno en el plazo: la factura sale con los datos de su ficha, que están completos.');
  const r = await emitirPendientes(fila.id);
  return { estado: 'ficha', emitidas: r.emitidas.length };
}

/** La vuelta del vigilante: plazos cumplidos y cobros que quedaron esperando. */
export async function vuelta({ limite = 50 } = {}) {
  let vencidas = 0;
  let reintentos = 0;
  for (const f of await model.vencidas(limite)) {
    try { await cerrarPlazo(f.id); vencidas += 1; } catch (err) {
      logger.warn({ err: err.message, filaId: f.id }, 'factura automática: no se pudo cerrar el plazo');
    }
  }
  for (const f of await model.conCobrosSinFactura(limite)) {
    try { await emitirPendientes(f.id); reintentos += 1; } catch (err) {
      logger.warn({ err: err.message, filaId: f.id }, 'factura automática: reintento fallido');
    }
  }
  return { vencidas, reintentos };
}

// ── La emisión ───────────────────────────────────────────────────────────────

/**
 * Emite, por orden de fecha, las facturas de los cobros de la venta que aún no
 * tienen. Para en el primero que no pueda salir (hay cobros anteriores de otro
 * alumno en la cola, el total de la venta no cuadra, el emisor no tiene CIF…):
 * ese y los siguientes se quedan en la cola, y se anota por qué.
 */
export function emitirPendientes(filaId) {
  return model.porId(filaId).then((f) => {
    if (!f) return { emitidas: [] };
    return deUnoEnUno(f.conversion_id, () => emitirDeLaFila(f.id));
  });
}

async function emitirDeLaFila(filaId) {
  const f = await model.porId(filaId);
  const emitidas = [];
  if (!f || !['respondido', 'ficha'].includes(f.estado)) return { emitidas };
  if (!(await cfg.activaEnConDb(await model.campusDeLaVenta(f.conversion_id)))) return { emitidas };

  const v = await model.venta(f.conversion_id);
  if (!v) return { emitidas };
  // «No requiere factura» en la venta: nada sale solo (CRM#1451).
  if (v.factura_no_requerida) return { emitidas };
  if (!String(v.emisor_nif || '').trim() || /^PENDIENTE-CIF-/i.test(String(v.emisor_nif))) {
    await model.anotarError(f.id, 'La sociedad emisora del campus no tiene el CIF puesto', 'EMISOR_SIN_CIF');
    return { emitidas };
  }

  const invModel = await import('../invoices/invoices.model.js');
  const invService = await import('../invoices/invoices.service.js');
  let error = null;
  // El código del motivo va con el texto: la cola lo usa para decir por qué no
  // salió sola (posible duplicada, pausa de la auditoría, su turno…).
  let codigo = null;
  for (const cp of await model.cobrosSinFactura(f.conversion_id)) {
    // El orden de la cola: si hay cobros anteriores sin facturar, este espera.
    // Salvo los que esperan los datos de SU alumno o a una persona: esos no
    // paran a los demás (CRM#764 / ISEIE#452, 24/11; ver `hayPendientesAnteriores`).
    if (!(await invService.puedeFacturarAhora(v.project_id, cp.fecha, cp.id, { saltarEsperandoDatos: true }))) {
      error = 'Espera su turno en la cola: hay cobros anteriores sin facturar';
      codigo = 'HAY_ANTERIORES';
      break;
    }
    try {
      const inv = await invModel.emitirFacturaDePago(
        f.conversion_id, { paymentId: cp.id, importe: Number(cp.importe), datosFiscales: f, fechaDelCobro: true }, null);
      if (!inv?.id) {
        error = 'El cobro es anterior a la primera factura de la sociedad';
        codigo = 'ANTES_DEL_ARRANQUE';
        break;
      }
      // Una anulada nunca se manda al alumno (CRM#1230): si por lo que sea
      // vuelve una, el cobro se queda en la cola para que lo mire una persona.
      if (inv.anulada_at) {
        error = `La factura ${inv.codigo || ''} que cubría este cobro está anulada: revísalo a mano`;
        codigo = 'FACTURA_ANULADA';
        break;
      }
      if (Number(inv.datos_fiscales_id) === Number(f.id)) {
        emitidas.push(inv);
        logger.info({ conversionId: f.conversion_id, paymentId: cp.id, codigo: inv.codigo },
          'factura automática emitida');
        await mandarFactura(inv, v, f);
      }
    } catch (err) {
      error = err.message;
      codigo = err.code || null;
      logger.warn({ err: err.message, conversionId: f.conversion_id, paymentId: cp.id },
        'factura automática: el cobro se queda en la cola');
      break;
    }
  }
  await model.anotarError(f.id, error, codigo);
  if (emitidas.length) {
    await nota(f.lead_id, `🧾 Factura${emitidas.length > 1 ? 's' : ''} emitida${emitidas.length > 1 ? 's' : ''} sola${emitidas.length > 1 ? 's' : ''}: ${emitidas.map((i) => i.codigo).join(', ')}.`
      + (enviaElCrm(v) ? '' : ` ${NOTA_POR_ENVIAR}.`));
  }
  return { emitidas, error };
}

/**
 * La factura en PDF. Al correo que confirmó la gestora; sin él, al que dio el
 * alumno en el formulario y, si no, al de su ficha. Con «Enviar factura
 * automáticamente: No» no sale: la factura lleva la coletilla y la manda ella.
 */
async function mandarFactura(inv, v, f) {
  // Lo decide la venta (Diego, 01/12/2026), no el ajuste general FACTURA_ENVIO_REVISION_ADMIN:
  // con «No» no sale al alumno y queda «Por enviar», con su botón «Enviar factura».
  if (!enviaElCrm(v)) {
    try { await anotarEnLaFactura(inv.id, NOTA_POR_ENVIAR); } catch (err) {
      logger.warn({ err: err.message, invoiceId: inv.id }, 'factura automática: no se pudo anotar que la envía la gestora');
    }
    return;
  }
  if (!(await cfg.enviarPdfConDb())) return;
  // Una factura nueva con un NIF de relleno o sin un dato no sale al alumno
  // (CRM#1396, Diego 08/12): queda «Por enviar» y pide «Completar datos».
  {
    const invModel = await import('../invoices/invoices.model.js');
    const { faltaNifCliente } = await import('../invoices/nif-para-salir.js');
    const faltan = invModel.invoiceFaltantes(inv);
    // Sin DNI/NIF no sale nunca, tampoco sola (Diego, 09/12/2026): queda emitida,
    // «Por enviar» y con «Completar datos», como las demás.
    if (faltan.length > 0 || faltaNifCliente(inv)) {
      logger.info({ invoiceId: inv.id, faltan }, 'factura automática: no se envía hasta completar los datos');
      try { await anotarEnLaFactura(inv.id, NOTA_POR_ENVIAR); } catch (err) {
        logger.warn({ err: err.message, invoiceId: inv.id }, 'factura automática: no se pudo dejar «Por enviar»');
      }
      return;
    }
  }
  const email = String(v.factura_envio_email || '').trim() || f.email || v.email;
  if (!email) return;
  try {
    const invService = await import('../invoices/invoices.service.js');
    const invModel = await import('../invoices/invoices.model.js');
    const { bytes } = await invService.generatePDF(inv.id);
    const c = armarFactura({ v, inv });
    const c2Adjunto = [{ name: `${String(inv.codigo).replace('/', '-')}.pdf`, content: Buffer.from(bytes).toString('base64') }];
    const { sendEmail } = await import('../../shared/services/brevo.service.js');
    const r = await sendEmail({
      to: [{ email, name: inv.cliente_nombre || undefined }],
      subject: c.asunto,
      htmlContent: c.htmlContent,
      textContent: c.textContent,
      attachment: c2Adjunto,
      tags: ['factura-automatica', 'factura'],
      projectId: v.project_id,
      clave: `factura-automatica-${inv.id}`,
    });
    if (r?.sent) {
      await invModel.markSent(inv.id, email);
      // Copia con el mismo PDF al correo de facturación de la empresa (Diego, 03/12/2026).
      const { copiaALaEmpresa } = await import('../invoices/invoices.copia-empresa.js');
      await copiaALaEmpresa({ inv, para: email, attachment: c2Adjunto, projectId: v.project_id });
    }
  } catch (err) {
    logger.warn({ err: err.message, invoiceId: inv.id }, 'factura automática: emitida pero no se pudo mandar el PDF');
  }
}

// ── Desde el CRM ─────────────────────────────────────────────────────────────

/** Estado de la petición de una venta (para la ficha o la cola). */
export async function estadoDeLaVenta(conversionId) {
  const f = await model.deLaVenta(conversionId);
  if (!f) return null;
  const { token_hash: _t, respondido_ip: _ip, ...resto } = f;
  return resto;
}

/** Un enlace nuevo: el anterior deja de valer y el plazo vuelve a empezar. */
export async function reenviar(conversionId) {
  const campus = await model.campusDeLaVenta(conversionId);
  if (!campus || !(await cfg.activaEnConDb(campus))) {
    throw new AppError('La factura automática no está encendida en este campus.', 409, 'APAGADA');
  }
  const f = await model.deLaVenta(conversionId);
  if (!f) throw new AppError('A esta venta no se le han pedido datos fiscales.', 404, 'NOT_FOUND');
  if (!['pendiente', 'revision'].includes(f.estado)) {
    throw new AppError('Esta venta ya tiene sus datos fiscales.', 409, 'YA_RESPONDIDO');
  }
  const { token, hash } = nuevoToken();
  const fila = await model.renovarEnlace(f.id, { tokenHash: hash, caducaAt: await caducidad() });
  if (!fila) throw new AppError('No se pudo renovar el enlace.', 409, 'NO_RENOVADO');
  const v = await model.venta(conversionId);
  const r = await mandarPeticion(fila, v, token, { reenvio: true });
  return { enviado: !!r?.sent, caduca_at: fila.caduca_at };
}

/**
 * «Quitar la pausa» (CRM#1301). Una factura devuelta a la cola deja la
 * automática de su venta en «revisión»: no la vuelve a emitir con los datos que
 * estaban mal. Corregir los datos en la venta (`datosDeLaGestora`) ya la saca
 * sola; esto es para cuando ya están bien (se corrigieron en la ficha, o el
 * error era otro): con los datos de la ficha, si valen, la venta vuelve a
 * «ficha» y sale su factura. Si no valen, 409 diciendo qué falta.
 */
export async function quitarPausa(conversionId) {
  const f = await model.deLaVenta(conversionId);
  if (!f || f.estado !== 'revision') {
    throw new AppError('La factura automática de esta venta no está en pausa.', 409, 'NO_EN_PAUSA');
  }
  const campus = await model.campusDeLaVenta(conversionId);
  if (!campus || !cfg.activaEn(campus)) {
    throw new AppError('La factura automática no está encendida en este campus: emítela desde la cola.', 409, 'APAGADA');
  }
  const v = await model.venta(conversionId);
  const d = deLaFicha(v || {});
  const fuera = problemas(d);
  if (fuera.length) {
    throw new AppError(`Antes de quitar la pausa, corrige los datos fiscales en la venta: ${fuera.join(', ')}.`, 409, 'FALTAN_DATOS');
  }
  const lista = await model.guardarDatos(f.id, d, { origen: 'ficha', estado: 'ficha', desde: ['revision'] });
  if (!lista) throw new AppError('La pausa ya se había quitado.', 409, 'NO_EN_PAUSA');
  await model.anotarError(lista.id, null);
  const r = await emitirPendientes(lista.id);
  await nota(v?.lead_id, '🧾 Quitada la pausa de la factura automática: sale con los datos fiscales de la ficha.');
  return { emitidas: (r.emitidas || []).map((i) => ({ id: i.id, codigo: i.codigo })), error: r.error || null };
}

/*
  LA ETIQUETA DE LA COLA (CRM#764, 18/11).

  La cola decía «Datos del alumno: sale sola» con mirar solo el estado de los
  datos. Pero con los datos buenos la emisión automática también se para —una
  posible duplicada (#819), la pausa de la auditoría (#765), el CIF del emisor
  —, y quien miraba la fila no sabía por qué ese cobro seguía ahí. Ahora la
  etiqueta dice si sale sola o no y, si no, el motivo de verdad.
*/
export const MOTIVOS_CORTOS = {
  POSIBLE_DUPLICADA: 'posible duplicada: confírmala al generarla',
  FACTURACION_PAUSADA: 'facturación pausada por la auditoría',
  HAY_ANTERIORES: 'espera su turno: hay cobros anteriores',
  EMISOR_SIN_CIF: 'la sociedad emisora no tiene el CIF puesto',
  ANTES_DEL_ARRANQUE: 'el cobro es anterior a la primera factura de la sociedad',
  TOTAL_CORTO: 'lo facturado no cuadra con lo cobrado',
  TIENE_PROFORMA: 'la venta tiene una proforma',
  FACTURA_ANULADA: 'la factura que cubría el cobro está anulada',
  // CRM#1301: devuelta a la cola por mal emitida; la automática no la saca hasta que se corrija.
  DEVUELTA_A_COLA: 'En pausa: corrige los datos y emítela',
};

/**
 * «[CODIGO] texto» → { codigo, texto }. Los anotados antes de llevar código
 * (hasta el 18/11) se reconocen por su texto, que sale de este mismo código.
 */
export function motivoDelError(ultimoError) {
  const t = String(ultimoError || '').trim();
  if (!t) return { codigo: null, texto: null };
  const m = /^\[([A-Z_]+)\]\s*/.exec(t);
  if (m) return { codigo: m[1], texto: t.slice(m[0].length) };
  const porTexto = [
    [/^Ya existe la factura .*confírmalo/s, 'POSIBLE_DUPLICADA'],
    [/^Posible duplicada de la factura /, 'POSIBLE_DUPLICADA'],
    [/facturación está pausada/i, 'FACTURACION_PAUSADA'],
    [/^Espera su turno/, 'HAY_ANTERIORES'],
    [/no tiene el CIF/, 'EMISOR_SIN_CIF'],
    [/anterior a la primera factura/, 'ANTES_DEL_ARRANQUE'],
  ].find(([re]) => re.test(t));
  return { codigo: porTexto ? porTexto[1] : null, texto: t };
}

/**
 * Lo que la cola enseña de los datos fiscales de una venta. `d`: la fila de
 * `estadosDe`. `posibleDuplicada` y `pausada` se miran en vivo al pintar la
 * cola: un cobro que todavía no se ha intentado también se pararía por ellas.
 *
 * Devuelve { estado, caduca_at, sale_sola, motivo_codigo, motivo, detalle }.
 * `sale_sola`: true si la emisión automática lo va a sacar sin que nadie haga
 * nada (ahora o cuando le toque), false si necesita a una persona.
 */
export function comoVaEnLaCola(d, { posibleDuplicada = false, pausada = false } = {}) {
  if (!d) return null;
  const base = { estado: d.estado, caduca_at: d.caduca_at, motivo_codigo: null, motivo: null, detalle: null };
  if (d.estado === 'pendiente') return { ...base, sale_sola: true };
  if (d.estado === 'revision') {
    // Devuelta a la cola por mal emitida (CRM#1301): en pausa, no «faltan datos».
    if (motivoDelError(d.ultimo_error).codigo === 'DEVUELTA_A_COLA') {
      return { ...base, sale_sola: false, motivo_codigo: 'DEVUELTA_A_COLA', motivo: MOTIVOS_CORTOS.DEVUELTA_A_COLA, detalle: d.motivo_revision || null };
    }
    return { ...base, sale_sola: false, motivo_codigo: 'REVISION', motivo: 'faltan datos válidos', detalle: d.motivo_revision || null };
  }
  const { codigo, texto } = motivoDelError(d.ultimo_error);
  // Lo de ahora manda sobre lo anotado: la duplicada y la pausa, en vivo.
  const ahora = posibleDuplicada ? 'POSIBLE_DUPLICADA' : (pausada ? 'FACTURACION_PAUSADA' : null);
  const cod = ahora || codigo || (texto ? 'OTRO' : null);
  if (!cod) return { ...base, sale_sola: true };
  return {
    ...base,
    // Esperar su turno no necesita a nadie: sale sola cuando salgan las anteriores.
    sale_sola: cod === 'HAY_ANTERIORES',
    motivo_codigo: cod,
    motivo: MOTIVOS_CORTOS[cod] || 'no se pudo emitir',
    detalle: (ahora && ahora !== codigo) ? null : texto,
  };
}

/** Para la cola: qué pasa con los datos fiscales de cada venta. */
export async function estadosParaCola(conversionIds) {
  try { return await model.estadosDe(conversionIds); } catch { return new Map(); }
}

// ── Avisos ───────────────────────────────────────────────────────────────────

async function nota(leadId, texto) {
  if (!leadId) return;
  try {
    const leadModel = await import('../leads/lead.model.js');
    await leadModel.createInteraction(leadId, 'nota', texto, null, null);
  } catch (err) {
    logger.warn({ err: err.message, leadId }, 'factura automática: no se pudo anotar en la ficha');
  }
}

async function avisarGestora(conversionId, mensaje) {
  try {
    const v = await model.venta(conversionId);
    if (!v?.responsable_id) return;
    const { notifyUsers } = await import('../notifications/notifications.service.js');
    await notifyUsers({
      targetUserIds: [v.responsable_id],
      type: 'factura_automatica',
      title: 'Una factura espera revisión en la cola',
      message: mensaje,
      link_path: v.lead_id ? `/clients/${v.lead_id}` : null,
      metadata: { conversion_id: conversionId },
    });
  } catch (err) {
    logger.warn({ err: err.message, conversionId }, 'factura automática: no se pudo avisar a la gestora');
  }
}
