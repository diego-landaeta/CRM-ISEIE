import { urlDeStripe } from '../../shared/config/stripeApi.js';

/*
  LAS LLAMADAS A STRIPE DE LOS LINKS DE PAGO (CRM#680, fase 2).

  Todo lo que escribe en Stripe desde el CRM pasa por aquí, con la clave de
  ESCRITURA del campus (`stripe_links`), nunca con la de lectura del sondeo.

  · Se crea primero un Price (con su producto en línea) y luego el Payment Link
    con ese Price. Se podría mandar el importe dentro del link (`price_data`),
    pero eso depende de la versión de la API de cada cuenta, y el CRM no fija
    versión: así funciona en todas.
  · Cada POST de creación lleva su `Idempotency-Key`: si la red se corta y se
    reintenta, Stripe devuelve lo mismo en vez de crear otro.
  · Los errores llevan el código HTTP y el mensaje de Stripe (sin la clave).
*/

/** `{a: {b: 1}, c: [x]}` → `a[b]=1&c[0]=x`, como lo quiere Stripe. */
export function aFormulario(obj, prefijo = '', partes = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const clave = prefijo ? `${prefijo}[${k}]` : k;
    if (Array.isArray(v)) {
      v.forEach((x, i) => {
        if (x !== null && typeof x === 'object') aFormulario(x, `${clave}[${i}]`, partes);
        else partes.push(`${encodeURIComponent(`${clave}[${i}]`)}=${encodeURIComponent(String(x))}`);
      });
    } else if (typeof v === 'object') {
      aFormulario(v, clave, partes);
    } else {
      partes.push(`${encodeURIComponent(clave)}=${encodeURIComponent(String(v))}`);
    }
  }
  return partes.join('&');
}

export class ErrorDeStripe extends Error {
  /**
   * `detalle`: lo que dice Stripe del error, sin la clave. Para un cobro
   * rechazado (402), `codigo` (`card_declined`, `authentication_required`…),
   * `motivo` (el `decline_code` del banco: `insufficient_funds`…) y el
   * PaymentIntent que quedó, si lo hay.
   */
  constructor(status, mensaje, detalle = {}) {
    super(mensaje);
    this.status = status;
    this.tipo = detalle.tipo || null;
    this.codigo = detalle.codigo || null;
    this.motivo = detalle.motivo || null;
    this.paymentIntentId = detalle.paymentIntentId || null;
  }
}

/*
  Tiempo límite, OPCIONAL y por llamada (`limiteMs`). Al borrar una venta,
  cancelar sus cuotas de Stripe va DENTRO de la transacción, con la venta, sus
  cobros, sus facturas y sus comisiones bloqueados: sin límite, un Stripe que no
  contesta los dejaba bloqueados sin fin. Pasado el tiempo, la llamada falla con
  `TimeoutError`. Solo lo usan `verCalendario` y `cancelarCalendario` desde
  el borrado de la venta (revisión de Diego, 01/12): el resto de llamadas (links,
  precios, cupones, webhooks) NO llevan límite, porque algunas no tienen clave de
  idempotencia y, si Stripe tarda y lo crea igual, el reintento lo duplicaría.
  `STRIPE_TIMEOUT_MS`, solo para las pruebas.
*/
export const limiteDelBorrado = () => Number(process.env.STRIPE_TIMEOUT_MS) || 10000;

/** ¿El error es que Stripe no ha contestado a tiempo? */
export const esTiempoAgotado = (err) => err?.name === 'TimeoutError' || err?.name === 'AbortError';

async function llamar(apiKey, metodo, ruta, { cuerpo = null, idempotencia = null, version = null, limiteMs = null } = {}) {
  const headers = { Authorization: `Bearer ${apiKey}` };
  // Solo donde la forma de la petición cambia entre versiones de la API (los
  // códigos promocionales, CRM#986). El resto, la versión de cada cuenta.
  if (version) headers['Stripe-Version'] = version;
  const opciones = { method: metodo, headers };
  if (limiteMs) opciones.signal = AbortSignal.timeout(limiteMs);
  if (cuerpo) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    opciones.body = aFormulario(cuerpo);
  }
  if (idempotencia) headers['Idempotency-Key'] = idempotencia;
  const r = await fetch(urlDeStripe(ruta), opciones);
  let datos = null;
  try { datos = await r.json(); } catch { datos = null; }
  if (!r.ok) {
    const e = datos?.error || {};
    const msg = e.message || `HTTP ${r.status}`;
    throw new ErrorDeStripe(r.status, `Stripe ${metodo} ${ruta.split('?')[0]}: ${msg}`, {
      tipo: e.type, codigo: e.code, motivo: e.decline_code,
      paymentIntentId: typeof e.payment_intent === 'string' ? e.payment_intent : e.payment_intent?.id,
    });
  }
  return datos;
}

/*
  Monedas sin decimales en Stripe: el importe va en unidades, no en céntimos.
  https://docs.stripe.com/currencies#zero-decimal
*/
const SIN_DECIMALES = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG',
  'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);

/** ¿La moneda va sin decimales en Stripe (CLP, JPY…)? (CRM#986) */
export function esSinDecimales(moneda) {
  return SIN_DECIMALES.has(String(moneda || '').toUpperCase());
}

/** 123.45 EUR → 12345; 1500 CLP → 1500. Redondeado, sin coma flotante colada. */
export function enUnidadesMinimas(importe, moneda) {
  const n = Number(importe);
  if (esSinDecimales(moneda)) return Math.round(n);
  return Math.round(n * 100);
}

/** Al revés (CRM#1019): 12345 EUR → 123.45; 1500 CLP → 1500. null si no es un número. */
export function desdeUnidadesMinimas(unidades, moneda) {
  if (typeof unidades !== 'number' || !Number.isFinite(unidades)) return null;
  if (SIN_DECIMALES.has(String(moneda || '').toUpperCase())) return unidades;
  return Math.round(unidades) / 100;
}

/** Lo contrario: 12345 EUR → 123.45; 1500 CLP → 1500. */
export function deUnidadesMinimas(unidades, moneda) {
  const n = Number(unidades) || 0;
  return esSinDecimales(moneda) ? n : n / 100;
}

export const MENSAJE_INACTIVO = 'Este link de pago ya no está disponible. Pide uno nuevo a la persona que te atiende.';

/** El Price del link: el importe que se cobra, una sola vez. */
export function crearPrecio(apiKey, { importe, moneda, nombre, metadata, idempotencia }) {
  return llamar(apiKey, 'POST', '/v1/prices', {
    idempotencia,
    cuerpo: {
      currency: String(moneda).toLowerCase(),
      unit_amount: enUnidadesMinimas(importe, moneda),
      product_data: { name: String(nombre).slice(0, 250), metadata },
      metadata,
    },
  });
}

/**
 * El Payment Link. Un solo pago (`completed_sessions.limit = 1`) y la marca del
 * CRM en el link y en el cargo, para atar el cobro sin depender del correo
 * (fase 3).
 */
/*
 * `pedirTelefono` (link sin prospecto, 20/11): Checkout pide también el teléfono.
 * Con el correo y el nombre, es lo que usa el CRM para encontrar o crear el
 * prospecto al pagarse.
 */
/*
 * `codigosPromo` (CRM-ISEIE#661): el alumno puede escribir en Checkout un código
 * promocional de la cuenta (`allow_promotion_codes`). Solo en pago único.
 */
export function crearLink(apiKey, { priceId, metadata, idempotencia, guardaTarjeta = null, pedirTelefono = false, codigosPromo = false }) {
  return llamar(apiKey, 'POST', '/v1/payment_links', {
    idempotencia,
    cuerpo: {
      line_items: [{ price: priceId, quantity: 1 }],
      metadata,
      payment_intent_data: {
        metadata,
        // Cobro automático de las cuotas (gemela de CRM 309): la tarjeta queda guardada
        // en un cliente de Stripe para cobrar solas las cuotas siguientes, sin el alumno
        // delante. Stripe pide el consentimiento: va en el texto del botón de pagar.
        ...(guardaTarjeta ? { setup_future_usage: 'off_session' } : {}),
      },
      ...(pedirTelefono ? { phone_number_collection: { enabled: true } } : {}),
      ...(guardaTarjeta ? {
        customer_creation: 'always',
        custom_text: { submit: { message: String(guardaTarjeta.consentimiento).slice(0, 1200) } },
      } : {}),
      ...(pedirTelefono ? { phone_number_collection: { enabled: true } } : {}),
      ...(codigosPromo ? { allow_promotion_codes: true } : {}),
      restrictions: { completed_sessions: { limit: 1 } },
      inactive_message: MENSAJE_INACTIVO,
    },
  });
}

/**
 * Las sesiones de Checkout de un link (CRM#984). Un Payment Link no avisa al
 * abrirse, pero cada visita del alumno crea una sesión: si hay alguna, lo abrió.
 * Solo lee (la clave de los links tiene Checkout Sessions de lectura).
 */
export function sesionesDelLink(apiKey, paymentLinkId, { limite = 10 } = {}) {
  return llamar(apiKey, 'GET',
    `/v1/checkout/sessions?payment_link=${encodeURIComponent(paymentLinkId)}&limit=${Number(limite) || 10}`);
}

// ─── Los links creados directamente en Stripe (CRM#1019): solo lectura ──────

/**
 * Los Payment Links de la cuenta, con sus líneas (lo que se cobra), de 100 en
 * 100 y hasta `maxPaginas`. Solo lee: el CRM no cambia un link que no creó.
 */
export async function listarLinks(apiKey, { maxPaginas = 5 } = {}) {
  const todos = [];
  let despues = null;
  for (let i = 0; i < maxPaginas; i += 1) {
    const pagina = await llamar(apiKey, 'GET',
      `/v1/payment_links?limit=100&expand[]=data.line_items${despues ? `&starting_after=${encodeURIComponent(despues)}` : ''}`);
    const datos = Array.isArray(pagina?.data) ? pagina.data : [];
    todos.push(...datos);
    if (!pagina?.has_more || !datos.length) break;
    despues = datos[datos.length - 1].id;
  }
  return todos;
}

/** Un Payment Link con sus líneas. */
export function verLink(apiKey, paymentLinkId) {
  return llamar(apiKey, 'GET', `/v1/payment_links/${encodeURIComponent(paymentLinkId)}?expand[]=line_items`);
}

/**
 * Las sesiones de Checkout completadas desde `desde` (segundos), de toda la
 * cuenta: con ellas se recogen los cobros de un link de Stripe cuyo aviso no
 * llegó. Una página de 100: la vuelta siguiente coge las que falten.
 */
export function sesionesCompletadas(apiKey, { desde }) {
  return llamar(apiKey, 'GET',
    `/v1/checkout/sessions?status=complete&limit=100&created[gte]=${Math.floor(Number(desde) || 0)}`);
}

// ─── Códigos promocionales de campaña (CRM#986) ─────────────────────────────

/*
  Un código de campaña son dos objetos de Stripe: el CUPÓN (cuánto descuenta, una
  vez, hasta la fecha límite) y el CÓDIGO PROMOCIONAL (lo que escribe el alumno,
  con la misma fecha límite y, si se quiere, un máximo de usos).

  La forma de crear el código cambió en la versión 2025-09-30 de la API
  (`promotion[coupon]` en vez de `coupon`). El CRM no fija versión y cada cuenta
  tiene la suya, así que ESTA llamada va con una versión fija en la que `coupon`
  vale: funciona igual en todas las cuentas.
*/
export const VERSION_CODIGOS = '2024-06-20';

export function crearCupon(apiKey, { tipo, valor, moneda, nombre, hasta, metadata, idempotencia }) {
  return llamar(apiKey, 'POST', '/v1/coupons', {
    idempotencia,
    cuerpo: {
      ...(tipo === 'pct'
        ? { percent_off: Number(valor) }
        : { amount_off: enUnidadesMinimas(valor, moneda), currency: String(moneda).toLowerCase() }),
      duration: 'once',
      name: String(nombre).slice(0, 40),
      redeem_by: hasta,
      metadata,
    },
  });
}

export function crearCodigoPromocional(apiKey, { cuponId, codigo, hasta, maxUsos, metadata, idempotencia }) {
  return llamar(apiKey, 'POST', '/v1/promotion_codes', {
    idempotencia,
    version: VERSION_CODIGOS,
    cuerpo: {
      coupon: cuponId,
      code: codigo,
      expires_at: hasta,
      ...(maxUsos ? { max_redemptions: Number(maxUsos) } : {}),
      metadata,
    },
  });
}

/** Apagar un código: ya no se puede usar en ningún link. Un código de Stripe no se borra. */
export function desactivarCodigoPromocional(apiKey, promotionCodeId) {
  return llamar(apiKey, 'POST', `/v1/promotion_codes/${encodeURIComponent(promotionCodeId)}`, {
    cuerpo: { active: false },
  });
}

/** Un cupón que se creó pero cuyo código no: se borra para no dejarlo suelto. */
export function borrarCupon(apiKey, couponId) {
  return llamar(apiKey, 'DELETE', `/v1/coupons/${encodeURIComponent(couponId)}`);
}

/**
 * La sesión de Checkout de un pago (por su PaymentIntent), con el código
 * promocional que usó el alumno. Solo lectura (Checkout Sessions, que la clave de
 * los links ya tiene).
 */
export function sesionDelPago(apiKey, paymentIntentId) {
  return llamar(apiKey, 'GET',
    `/v1/checkout/sessions?payment_intent=${encodeURIComponent(paymentIntentId)}&limit=1&expand[]=data.discounts.promotion_code`);
}

// ─── El link que se usó para la inicial (CRM#1107): solo lectura ────────────

/** Una sesión de Checkout por su id (cs_…). */
export function verSesion(apiKey, sessionId) {
  return llamar(apiKey, 'GET', `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`);
}

/** Las sesiones pagadas de un Payment Link, de la más nueva a la más vieja (como mucho 100). */
export function sesionesPagadasDelLink(apiKey, paymentLinkId) {
  return llamar(apiKey, 'GET',
    `/v1/checkout/sessions?payment_link=${encodeURIComponent(paymentLinkId)}&status=complete&limit=100`);
}

/** Los cargos de un PaymentIntent, con lo liquidado en euros (como los trae el sondeo). */
export function cargosDelPago(apiKey, paymentIntentId) {
  return llamar(apiKey, 'GET',
    `/v1/charges?payment_intent=${encodeURIComponent(paymentIntentId)}&expand[]=data.balance_transaction`);
}

/** Un cargo por su id (ch_… o py_…), con lo liquidado en euros. */
export function verCargo(apiKey, chargeId) {
  return llamar(apiKey, 'GET', `/v1/charges/${encodeURIComponent(chargeId)}?expand[]=balance_transaction`);
}

/** Desactivar un link (caducado o anulado). Un link de Stripe no se borra. */
export function desactivarLink(apiKey, paymentLinkId) {
  return llamar(apiKey, 'POST', `/v1/payment_links/${encodeURIComponent(paymentLinkId)}`, {
    cuerpo: { active: false },
  });
}

// ─── El cobro automático de las cuotas (309): lo cobra Stripe ───────────────

/**
 * ¿La clave puede programar los cobros? Lee (no cambia nada) un Subscription
 * Schedule y una factura: si le faltan esos permisos, Stripe contesta 403 y el
 * cobro automático no se activa. Escribir no se puede comprobar sin escribir: si
 * tiene lectura y no escritura, lo dirá la primera vez que programe.
 */
export async function comprobarPermisosDeCobro(apiKey) {
  await llamar(apiKey, 'GET', '/v1/subscription_schedules?limit=1');
  await llamar(apiKey, 'GET', '/v1/invoices?limit=1');
}

/**
 * El precio de UNA cuota: recurrente cada `dias` días, que es lo que dura su fase.
 * Así, dentro de su fase Stripe cobra una sola vez (al empezar). Lleva la marca de
 * la cuota: es lo que ata la factura a su cuota cuando se cobra.
 */
export function crearPrecioDeCuota(apiKey, { importe, moneda, nombre, dias, metadata, idempotencia }) {
  return llamar(apiKey, 'POST', '/v1/prices', {
    idempotencia,
    cuerpo: {
      currency: String(moneda).toLowerCase(),
      unit_amount: enUnidadesMinimas(importe, moneda),
      recurring: { interval: 'day', interval_count: dias },
      product_data: { name: String(nombre).slice(0, 250), metadata },
      metadata,
    },
  });
}

/**
 * Las fases para Stripe: una por cuota, de su fecha a la de la siguiente, con su
 * precio y su marca. La primera factura de cada fase sale al empezar
 * (`billing_cycle_anchor: phase_start`) y nunca se prorratea.
 *
 * `start_date` de la primera fase solo va al CAMBIAR un calendario. Al crearlo,
 * Stripe lo quiere arriba (`start_date` del calendario) y rechaza
 * `phases[0][start_date]` con «Received unknown parameter» (pasaba en el 360
 * desde el 28/11: el calendario no llegaba a crearse).
 */
export function fasesParaStripe(fases, { conInicio = true } = {}) {
  return fases.map((f, i) => ({
    items: [{ price: f.priceId, quantity: 1 }],
    ...(conInicio && i === 0 && f.inicio ? { start_date: f.inicio } : {}),
    end_date: f.fin,
    billing_cycle_anchor: 'phase_start',
    proration_behavior: 'none',
    metadata: f.metadata,
  }));
}

/** Crear el calendario de cobros: empieza en la fecha de la primera cuota y se cancela al acabar. */
export function crearCalendario(apiKey, { customerId, paymentMethodId, fases, metadata, idempotencia }) {
  return llamar(apiKey, 'POST', '/v1/subscription_schedules', {
    idempotencia,
    cuerpo: {
      customer: customerId,
      start_date: fases[0].inicio,
      end_behavior: 'cancel',
      default_settings: {
        default_payment_method: paymentMethodId,
        collection_method: 'charge_automatically',
      },
      metadata,
      phases: fasesParaStripe(fases, { conInicio: false }),
    },
  });
}

export function verCalendario(apiKey, id, { limiteMs = null } = {}) {
  return llamar(apiKey, 'GET', `/v1/subscription_schedules/${encodeURIComponent(id)}`, { limiteMs });
}

/** Cambiar las fases (Stripe sustituye la lista entera: la fase en curso va la primera, tal cual). */
export function cambiarCalendario(apiKey, id, { fases, paymentMethodId }) {
  return llamar(apiKey, 'POST', `/v1/subscription_schedules/${encodeURIComponent(id)}`, {
    cuerpo: {
      end_behavior: 'cancel',
      proration_behavior: 'none',
      ...(paymentMethodId ? { default_settings: { default_payment_method: paymentMethodId } } : {}),
      phases: fasesParaStripe(fases),
    },
  });
}

/** Cancelar el calendario: no se cobra ninguna cuota más. */
export function cancelarCalendario(apiKey, id, { limiteMs = null } = {}) {
  return llamar(apiKey, 'POST', `/v1/subscription_schedules/${encodeURIComponent(id)}/cancel`, {
    limiteMs,
    cuerpo: { invoice_now: false, prorate: false },
  });
}

/**
 * Tras un cobro fallido, Stripe NO reintenta por su cuenta (`auto_advance` a
 * false): sus reintentos son de la cuenta entera y pueden ser varios. El único
 * reintento lo pide el CRM a los días que diga el campus.
 */
export function pararReintentosDeStripe(apiKey, invoiceId) {
  return llamar(apiKey, 'POST', `/v1/invoices/${encodeURIComponent(invoiceId)}`, { cuerpo: { auto_advance: false } });
}

/** El reintento: cobrar otra vez esa factura con la tarjeta guardada. Una vez (misma clave). */
export function reintentarFactura(apiKey, invoiceId, { idempotencia }) {
  return llamar(apiKey, 'POST', `/v1/invoices/${encodeURIComponent(invoiceId)}/pay`, { idempotencia, cuerpo: { off_session: true } });
}

/** Una factura ya pagada por otro lado (el link de la cuota) no se cobra: se anula. */
export function anularFactura(apiKey, invoiceId) {
  return llamar(apiKey, 'POST', `/v1/invoices/${encodeURIComponent(invoiceId)}/void`, { cuerpo: {} });
}

export function verFactura(apiKey, invoiceId) {
  return llamar(apiKey, 'GET', `/v1/invoices/${encodeURIComponent(invoiceId)}`);
}

// ─── El webhook de la cuenta ────────────────────────────────────────────────

export function verWebhook(apiKey, endpointId) {
  return llamar(apiKey, 'GET', `/v1/webhook_endpoints/${encodeURIComponent(endpointId)}`);
}

/**
 * Cambia los eventos o lo activa/desactiva. Stripe sustituye la lista de
 * eventos entera: quien llama manda la lista completa, no solo lo nuevo.
 */
export function actualizarWebhook(apiKey, endpointId, { eventos, desactivado }) {
  const cuerpo = {};
  if (eventos) cuerpo.enabled_events = eventos;
  if (desactivado !== undefined) cuerpo.disabled = desactivado;
  return llamar(apiKey, 'POST', `/v1/webhook_endpoints/${encodeURIComponent(endpointId)}`, { cuerpo });
}
