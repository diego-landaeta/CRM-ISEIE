import { z } from 'zod';
import * as model from './integrations.model.js';
import { encrypt, decrypt, maskSecret } from '../../shared/utils/crypto.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { infoDelCampus, urlDelCampus, faltasDeFunciones, textoDeFaltas, MoodleError } from '../../shared/services/moodle.client.js';
import { categoriasGuardadas } from '../products/formacion.moodle.js';
import { levantarRechazo, registrarRechazo } from '../moodle/moodle.tokenRechazado.js';
import { urlDeStripe } from '../../shared/config/stripeApi.js';
import { saldo as saldoDeZadarma } from '../zadarma/zadarma.client.js';
import { paypalActivo } from '../cobros-externos/interruptores.js';
import { probarCredenciales as probarPaypal } from '../cobros-externos/paypal.service.js';
import { linksPagoActivos, zadarmaActiva } from '../../shared/config/soloEnPruebas.js';
import { prestadoDe } from '../stripe-payments/stripe-prestado.js';

/*
  SUPABASE, EL TERCERO (#44).

  Los proyectos IA guardan sus propios datos en Supabase --usuarios,
  suscripciones, consumo-- y de ahi se puede leer lo que la app sabe de cada
  cliente, que es mas de lo que dice Stripe.

  Se conecta con un ACCESS TOKEN de la Management API. Lo que NO sirve es
  sacar de ahi las claves de otros servicios: los secrets de un proyecto
  vuelven como SHA-256 de 64 caracteres, no como su valor. Comprobado contra
  Tarot IA: los 19, incluido `SUPABASE_URL`, que es publica. Queda escrito para
  que nadie lo intente otra vez.

  La referencia del proyecto (`project_ref`) va en `config_public`: no es
  secreta --sale en la URL de la propia app-- y hace falta en cada llamada.
*/


// moodle: el campus del proyecto, para las consultas de alumnos (#187). La
// dirección va en config_public.url y el token, cifrado, como api_key.
// zadarma: la centralita (gemela de CRM#137). La CLAVE va como api_key (columnas
// de la fila) y el SECRETO, cifrado aparte dentro de config_public, como el whsec_
// de Stripe.
//
// paypal: la aplicación REST de la cuenta Business del campus (#766). El secreto,
// cifrado como api_key; el client id, el modo (live/sandbox) y el id del webhook
// van en config_public: no son secretos y hacen falta en cada llamada. Solo con
// PAYPAL_COBROS_ACTIVO=1 (apagado en todas partes); si no, como si no existiera.
//
// stripe_links: la clave de ESCRITURA de Stripe para crear links de pago (#407,
// gemela de CRM#680). Va aparte de `stripe`, que es la de solo lectura del sondeo
// y no se toca: si esta se filtra o se borra, los cobros siguen entrando. Se cifra igual.
const SUPPORTED = ['stripe', 'brevo', 'supabase', 'moodle', 'paypal', 'stripe_links', 'zadarma'];

// Una clave secreta (`sk_`) o restringida (`rk_`) de Stripe, de test o de live.
// La publicable (`pk_`) no sirve para nada en el servidor y se rechaza al guardar.
const CLAVE_DE_STRIPE = /^(sk|rk)_(test|live)_[A-Za-z0-9]{8,}$/;

// Lo cifrado no sale nunca hacia el navegador, ni siquiera cifrado: ni el valor,
// ni su iv, ni su etiqueta. El secreto del webhook de Stripe vive dentro de
// `config_public` (`webhook_secret_encrypted`, `_iv`, `_auth_tag`) y salía tal
// cual en la respuesta. Se queda en la base; la pantalla tiene su `_preview`.
const CIFRADO = /(_encrypted|_iv|_auth_tag)$/;
function sinCifrado(config) {
  return Object.fromEntries(Object.entries(config || {}).filter(([k]) => !CIFRADO.test(k)));
}

/**
 * ¿Se acepta este proveedor? UNA sola puerta para lo que aún no está aprobado: sin
 * su interruptor se contesta como a un proveedor desconocido (400 BAD_PROVIDER),
 * igual que antes de que existiera. Se mira en cada petición.
 *
 *   paypal        los cobros de PayPal (#766)                  PAYPAL_COBROS_ACTIVO=1
 *   stripe_links  la clave de escritura de los links (#407)    LINKS_PAGO_EN_PRODUCCION=1
 *   zadarma       la centralita (gemela de CRM#137)            ZADARMA_EN_PRODUCCION=1
 */
export function proveedorSoportado(provider, env = process.env) {
  if (!SUPPORTED.includes(provider)) return false;
  if (provider === 'paypal') return paypalActivo(env);
  if (provider === 'stripe_links') return linksPagoActivos(env);
  if (provider === 'zadarma') return zadarmaActiva(env);
  return true;
}

// Sólo aceptamos los providers conocidos. Cada provider tiene su shape de
// config_public propia, pero validamos lo mínimo aquí (el detalle de cada
// campo lo enseñamos al usuario en la UI).
const upsertSchema = z.object({
  projectId: z.coerce.number().int().positive(),
  provider: z.enum(SUPPORTED),
  active: z.boolean().optional(),
  api_key: z.string().min(8).max(500).optional().nullable(),  // si null/undefined, no se cambia
  // Secreto de firma del webhook (el whsec_... que da Stripe). Igual que la
  // api_key: si no viene, no se toca el que hubiera.
  webhook_secret: z.string().min(8).max(500).optional().nullable(),
  // El secreto de la API de Zadarma (gemela de CRM#137). Mismo trato: si no viene, no se toca.
  api_secret: z.string().min(8).max(500).optional().nullable(),
  config_public: z.record(z.string(), z.any()).optional(),
});

// El campus que ya comprobó `projectAccess` en las rutas, no el de la URL: si
// se leyera otra vez de la petición, un projectId propio en el cuerpo y uno
// ajeno en la URL pasarían la comprobación con el propio y tocarían el ajeno.
function projectId(req) {
  const p = Number(req.projectId);
  if (!Number.isInteger(p) || p <= 0) throw new AppError('projectId requerido', 400, 'PROJECT_REQUIRED');
  return p;
}

// Toma la fila del DB y la prepara para serializar al frontend SIN exponer
// el secreto en claro. Devolvemos un secret_preview enmascarado para que el
// admin vea con qué key está configurado sin poder copiarla.
function sanitize(row) {
  if (!row) return null;
  let preview = null;
  if (row.encrypted_value && row.iv && row.auth_tag) {
    try {
      const plain = decrypt(row.encrypted_value, row.iv, row.auth_tag);
      preview = maskSecret(plain);
    } catch (err) {
      preview = '(no descifrable)';
      logger.warn({ provider: row.provider, project_id: row.project_id, err: err.message }, 'integrations: decrypt falló');
    }
  }
  return {
    id: row.id,
    project_id: row.project_id,
    provider: row.provider,
    active: row.active,
    has_secret: !!row.encrypted_value,
    secret_preview: preview,
    config_public: sinCifrado(row.config_public),
    last_test_status: row.last_test_status,
    last_test_message: row.last_test_message,
    last_test_at: row.last_test_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// GET /api/integrations?projectId=N
export async function list(req, res, next) {
  try {
    const rows = await model.listByProject(projectId(req));
    // listByProject NO trae los campos crypto, así que no hay que descifrar
    res.json({ success: true, data: rows.map((r) => ({
      ...r,
      config_public: sinCifrado(r.config_public),
      secret_preview: null,  // sólo el GET de detalle por provider devuelve preview
    })) });
  } catch (err) { next(err); }
}

/** Los proveedores de la cuenta de Stripe: los que un campus puede usar prestados (332). */
const DE_LA_CUENTA_DE_STRIPE = ['stripe', 'stripe_links'];

// GET /api/integrations/:provider?projectId=N
//
// STRIPE PRESTADO (332): en «stripe» y «stripe_links», `stripe_prestado_de`
// ({ id, nombre } del campus cuya cuenta usa este, o null). Un campus que la
// toma prestada no tiene fila propia: sale una sin clave, con ese campo, para
// que la tarjeta diga «Usa el Stripe de …» y no «falta conectar». Las claves
// del dueño no salen nunca aquí. (ISEIE tiene un solo campus: hoy siempre null.)
export async function getOne(req, res, next) {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!proveedorSoportado(provider)) throw new AppError('Provider no soportado', 400, 'BAD_PROVIDER');
    const pid = projectId(req);
    const row = await model.get(pid, provider);
    let data = sanitize(row);
    if (DE_LA_CUENTA_DE_STRIPE.includes(provider)) {
      const prestado = await prestadoDe(pid);
      if (data) data = { ...data, stripe_prestado_de: prestado };
      else if (prestado) {
        data = {
          id: null, project_id: pid, provider, active: false, has_secret: false, secret_preview: null,
          config_public: {}, last_test_status: null, last_test_message: null, last_test_at: null,
          created_at: null, updated_at: null, stripe_prestado_de: prestado,
        };
      }
    }
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// PUT /api/integrations
export async function upsert(req, res, next) {
  try {
    const parsed = upsertSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const { provider, active, api_key, webhook_secret, api_secret, config_public } = parsed.data;
    if (!proveedorSoportado(provider)) throw new AppError('Provider no soportado', 400, 'BAD_PROVIDER');
    const pid = projectId(req);
    // Un campus que usa la cuenta de otro (Stripe prestado, 332) no guarda claves
    // de Stripe propias: se usarían las del dueño igual y la suya quedaría muerta.
    if (DE_LA_CUENTA_DE_STRIPE.includes(provider) && (api_key || webhook_secret)) {
      const prestado = await prestadoDe(pid);
      if (prestado) {
        throw new AppError(`Este campus usa el Stripe de ${prestado.nombre}. Para ponerle una cuenta propia, antes hay que quitarle el préstamo.`,
          409, 'STRIPE_PRESTADO');
      }
    }
    if (provider === 'stripe_links') {
      // Solo la clave. El webhook es uno por cuenta y va en la tarjeta de Stripe.
      if (webhook_secret) {
        throw new AppError('El secreto del webhook va en la tarjeta «Stripe», no en la de links de pago.', 400, 'VALIDATION_ERROR');
      }
      if (api_key && !CLAVE_DE_STRIPE.test(api_key.trim())) {
        throw new AppError('Eso no es una clave secreta (sk_…) ni restringida (rk_…) de Stripe. La publicable (pk_…) no sirve.', 400, 'VALIDATION_ERROR');
      }
    }
    let encryptedFields = {};
    if (api_key && api_key.trim()) {
      const enc = encrypt(api_key.trim());
      encryptedFields = { encrypted_value: enc.encrypted, iv: enc.iv, auth_tag: enc.authTag };
    }

    // El secreto del webhook va cifrado DENTRO de config_public, con su propio
    // iv y su etiqueta: las columnas iv/auth_tag de la fila son de la api_key y
    // reutilizarlas romperia una de las dos.
    //
    // Y se parte de la config guardada, no de la que manda el navegador: si no,
    // guardar cualquier otra cosa borraria el secreto sin que nadie se entere.
    const anterior = await model.get(pid, provider);
    let config = { ...(anterior?.config_public || {}), ...(config_public || {}) };
    if (provider === 'paypal') {
      // Solo lo que se sabe que es de PayPal (#766): el client id, el modo y el id
      // del webhook. Lo demás que mande el navegador no se guarda.
      if (webhook_secret) {
        throw new AppError('PayPal no usa secreto de webhook: se comprueba con el id del webhook.', 400, 'VALIDATION_ERROR');
      }
      const clientId = String(config.client_id || '').trim();
      if (!/^[A-Za-z0-9_-]{10,128}$/.test(clientId)) {
        throw new AppError('Falta el client id de la aplicación REST de PayPal (o no tiene buena forma).', 400, 'VALIDATION_ERROR');
      }
      const webhookId = String(config.webhook_id || '').trim();
      if (webhookId && !/^[A-Za-z0-9-]{5,64}$/.test(webhookId)) {
        throw new AppError('El id del webhook de PayPal no tiene buena forma.', 400, 'VALIDATION_ERROR');
      }
      config = {
        client_id: clientId,
        modo: config.modo === 'sandbox' ? 'sandbox' : 'live',
        ...(webhookId ? { webhook_id: webhookId } : {}),
      };
    } else if (provider === 'stripe_links') {
      // Aquí no se guarda nada que mande el navegador: solo lo que se sabe de la
      // clave por su forma (test o live, restringida o secreta), para la tarjeta.
      config = { ...(anterior?.config_public || {}) };
      if (api_key && api_key.trim()) {
        const [, tipo, modo] = api_key.trim().match(CLAVE_DE_STRIPE);
        // Clave nueva: lo que se probó con la anterior ya no vale.
        config = { ...config, modo, restringida: tipo === 'rk', permisos: null };
        delete config.permisos_probados_el;
      }
    }
    if (provider === 'moodle') {
      // Sin la dirección del campus el token no sirve de nada: se pide aquí y
      // no al probar, para que no se guarde algo que nunca va a funcionar.
      const url = urlDelCampus(config.url);
      // Un dominio (iseih.com/campus) o localhost, para el Moodle de pruebas.
      if (!url || !/^https?:\/\/(?:localhost(?::\d+)?|[^/\s]+\.[^/\s]+)(?:\/|$)/i.test(url)) {
        throw new AppError('Falta la dirección del campus: escríbela en «Dirección del campus» (por ejemplo, https://iseih.com/campus).', 400, 'VALIDATION_ERROR');
      }
      config = { ...config, url };
      // «Leer las consultas de este campus» (#188). Al marcarla se apunta desde
      // cuándo: se lee lo escrito a partir de ahí, no el historial entero.
      config.consultas = config.consultas === true || config.consultas === 'true';
      if (config.consultas && !anterior?.config_public?.consultas) config.consultas_desde = new Date().toISOString();
      if (!config.consultas) delete config.consultas_desde;
      // La categoría de cada tipo de formación (CRM#1113): se edita en su propio
      // apartado; aquí solo se deja pasar limpia (los tres tipos, ids enteros).
      if (config.categorias_formacion !== undefined) config.categorias_formacion = categoriasGuardadas(config);
      // Desde cuándo el campus rechaza el token (CRM#1253) lo escribe el servidor, no el navegador:
      // guardar la tarjeta no puede borrarlo ni inventarlo. Con un token nuevo se borra aquí abajo.
      if (anterior?.config_public?.token_rechazado) config.token_rechazado = anterior.config_public.token_rechazado;
      else delete config.token_rechazado;
      // Los roles que cuentan como tutora (CRM-ISEIE#1001) se cambian en su apartado, que lo anota en el
      // Registro: guardar la tarjeta los deja como estaban, mande lo que mande el navegador.
      if (Array.isArray(anterior?.config_public?.roles_tutora)) config.roles_tutora = anterior.config_public.roles_tutora;
      else delete config.roles_tutora;
    }
    if (provider === 'zadarma') {
      // Clave y secreto van juntos: con uno solo, ni se llama ni se comprueba un aviso.
      const tendraClave = Boolean(api_key?.trim()) || Boolean(anterior?.encrypted_value);
      const tendraSecreto = Boolean(api_secret?.trim()) || Boolean(anterior?.config_public?.zadarma_secret_encrypted);
      if (!tendraClave || !tendraSecreto) {
        throw new AppError('Zadarma necesita la clave (Key) y el secreto (Secret) de la API.', 400, 'VALIDATION_ERROR');
      }
      // La zona horaria de la cuenta: Zadarma manda la hora de cada llamada sin
      // zona, en la que tenga puesta la cuenta. Por defecto, Madrid.
      // Que EXISTA, no solo que tenga forma: «Europe/Madird» pasaba la
      // expresión y luego Postgres fallaba en cada aviso de ese campus (500 y
      // llamadas perdidas). La base de datos de zonas de Node (ICU) es la IANA,
      // la misma que usa Postgres.
      const zona = String(config.zona_horaria || 'Europe/Madrid').trim();
      if (!zonaHorariaValida(zona)) {
        throw new AppError(`Zona horaria no válida: «${zona.slice(0, 60)}» (por ejemplo, Europe/Madrid).`, 400, 'VALIDATION_ERROR');
      }
      config = { ...config, zona_horaria: zona };
      if (api_secret && api_secret.trim()) {
        const s = encrypt(api_secret.trim());
        config = {
          ...config,
          zadarma_secret_encrypted: s.encrypted,
          zadarma_secret_iv: s.iv,
          zadarma_secret_auth_tag: s.authTag,
          zadarma_secret_preview: maskSecret(api_secret.trim()),
        };
      }
      delete config.api_secret;  // nunca en claro
    }
    if (webhook_secret && webhook_secret.trim()) {
      const w = encrypt(webhook_secret.trim());
      config = {
        ...config,
        webhook_secret_encrypted: w.encrypted,
        webhook_secret_iv: w.iv,
        webhook_secret_auth_tag: w.authTag,
        webhook_secret_preview: maskSecret(webhook_secret.trim()),
      };
      delete config.webhook_secret;  // nunca dejarlo en claro
    }

    let row = await model.upsert({ projectId: pid, provider, active, config_public: config, ...encryptedFields });
    // Un token nuevo: lo que dijo el campus del anterior ya no cuenta. Se borra el estado (los reintentos
    // vuelven a su ritmo) y el aviso de la campana se retira; si el nuevo tampoco vale, se vuelve a apuntar.
    if (provider === 'moodle' && encryptedFields.encrypted_value && config.token_rechazado) {
      await levantarRechazo(pid, 'token_nuevo');
      row = await model.get(pid, provider);
    }
    res.json({ success: true, data: sanitize(row) });
  } catch (err) { next(err); }
}

// POST /api/integrations/:provider/test?projectId=N
// Prueba la conexión con el provider haciendo una llamada autenticada read-only.
// Stripe: GET /v1/balance — devuelve 401 si la key es mala, 200 si es buena.
// Brevo:  GET /v3/account — igual lógica.
export async function test(req, res, next) {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!proveedorSoportado(provider)) throw new AppError('Provider no soportado', 400, 'BAD_PROVIDER');
    const pid = projectId(req);
    const row = await model.get(pid, provider);
    if (!row || !row.encrypted_value) {
      const msg = 'No hay credencial guardada para este provider';
      await model.recordTestResult({ projectId: pid, provider, status: 'error', message: msg });
      return res.status(400).json({ success: false, error: msg, code: 'NO_CREDENTIAL' });
    }
    let apiKey;
    try {
      apiKey = decrypt(row.encrypted_value, row.iv, row.auth_tag);
    } catch (e) {
      await model.recordTestResult({ projectId: pid, provider, status: 'error', message: 'Credencial no descifrable' });
      throw new AppError('Credencial no descifrable (posible cambio de ENCRYPTION_KEY)', 500, 'DECRYPT_FAILED');
    }

    let testResult;
    try {
      if (provider === 'stripe') testResult = await testStripe(apiKey);
      else if (provider === 'stripe_links') testResult = await testStripeLinks(apiKey);
      else if (provider === 'brevo') testResult = await testBrevo(apiKey);
      else if (provider === 'paypal') testResult = await probarPaypal({
        clientId: row.config_public?.client_id, secret: apiKey, modo: row.config_public?.modo,
      });
      else if (provider === 'supabase') testResult = await testSupabase(apiKey, row.config_public?.project_ref);
      else if (provider === 'zadarma') testResult = await testZadarma(apiKey, row.config_public);
      else if (provider === 'moodle') testResult = await testMoodle(apiKey, row.config_public?.url, undefined, { consultas: row.config_public?.consultas === true });
    } catch (e) {
      testResult = { ok: false, message: e.message };
    }
    // No llegó al campus: se contesta, pero no se guarda un fallo que no ha pasado.
    if (testResult.sinDato) {
      res.json({ success: false, data: testResult });
      return;
    }
    await model.recordTestResult({
      projectId: pid, provider,
      status: testResult.ok ? 'success' : 'error',
      message: testResult.message,
    });
    // Lo que contestó cada permiso, para que la tarjeta lo enseñe al volver a
    // entrar y no solo justo después de probar. Sin la clave, claro.
    // Moodle (CRM#925): qué funciones tiene el servicio, por grupo, para que la
    // tarjeta y la salud de las conexiones digan cuáles faltan.
    if (provider === 'moodle') {
      await model.fundirConfigPublica({
        projectId: pid, provider,
        campos: { funciones: testResult.funciones || null, funciones_probadas_el: new Date().toISOString() },
      });
      // CRM#1253: la prueba habla con el campus sin pasar por la espera. Si vale, el aviso se retira;
      // si el campus sigue sin aceptar el token, cuenta como un fallo más.
      // (Con funciones que faltan la prueba falla, pero el campus ha aceptado el token.)
      if (testResult.ok || testResult.funciones) await levantarRechazo(pid, 'token_ok');
      else if (testResult.tokenRechazado) await registrarRechazo(pid, { errorcode: testResult.errorcode });
    }
    if (provider === 'stripe_links') {
      await model.fundirConfigPublica({
        projectId: pid, provider,
        campos: { permisos: testResult.permisos || null, permisos_probados_el: new Date().toISOString() },
      });
    }
    res.json({ success: testResult.ok, data: testResult });
  } catch (err) { next(err); }
}

// DELETE /api/integrations/:provider?projectId=N
export async function remove(req, res, next) {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!proveedorSoportado(provider)) throw new AppError('Provider no soportado', 400, 'BAD_PROVIDER');
    await model.remove(projectId(req), provider);
    res.json({ success: true });
  } catch (err) { next(err); }
}

// ─── Test helpers ────────────────────────────────────────────────────────

/**
 * Probar una clave de Stripe.
 *
 * Se prueba con `/v1/balance`, que es de solo lectura y no cuesta nada. Pero
 * una CLAVE RESTRINGIDA —las `rk_`, las que hay que crear cuando no se tiene
 * la secreta original— puede no llevar permiso de balance y responder 403
 * aunque sirva perfectamente para leer cobros.
 *
 * Con el 403 como error, la pantalla decía «Stripe HTTP 403» y la clave
 * parecía inválida: cerraba justo el camino recomendado, que es dar al CRM una
 * clave de solo lectura en vez de la secreta de la cuenta.
 *
 * Así que ante un 403 se vuelve a preguntar por lo que el CRM de verdad
 * necesita —los cobros— y, si eso responde, la clave vale. Se dice que es
 * limitada, porque importa saberlo: con ella no se puede leer el saldo.
 */
async function testStripe(apiKey) {
  const r = await fetch(urlDeStripe('/v1/balance'), {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (r.ok) {
    const data = await r.json().catch(() => null);
    const livemode = data?.livemode === true;
    return {
      ok: true,
      message: `Conexión OK. Modo: ${livemode ? 'LIVE (producción)' : 'TEST (sandbox)'}.`,
      livemode,
    };
  }
  if (r.status === 401) return { ok: false, message: 'API key inválida (401 Unauthorized)' };

  if (r.status === 403) {
    // Lo que el CRM lee de verdad. `limit=1` para no traerse nada.
    const c = await fetch(urlDeStripe('/v1/charges?limit=1'), {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (c.ok) {
      const data = await c.json().catch(() => null);
      const livemode = data?.data?.[0]?.livemode === true;
      return {
        ok: true,
        limitada: true,
        livemode,
        message: 'Conexión OK con una clave restringida: lee los cobros, pero no el saldo. '
               + 'Es suficiente para el CRM.',
      };
    }
    return {
      ok: false,
      message: 'La clave no tiene permiso ni para el saldo ni para los cobros. '
             + 'Si es restringida, dale lectura de «Charges».',
    };
  }
  return { ok: false, message: `Stripe HTTP ${r.status}` };
}

/**
 * Probar la clave de ESCRITURA para los links de pago (CRM#680).
 *
 * Solo con GET y `limit=1`: probar no crea nada en Stripe, ni un producto ni un
 * precio ni un link. La prueba de verdad es `GET /v1/payment_links`, que pide
 * leer Payment Links.
 *
 * Stripe no tiene una llamada que diga qué permisos lleva una clave
 * restringida, así que se pregunta por cada recurso que hará falta (Payment
 * Links, Products, Prices y Checkout Sessions) y se dice cuál contesta 403. La
 * ESCRITURA no se puede comprobar sin escribir: se dice, en vez de dar por
 * hecho que la tiene. El primer link de prueba (fase 2) lo confirmará.
 */
const RECURSOS_DE_LOS_LINKS = [
  { clave: 'payment_links', nombre: 'Payment Links', ruta: '/v1/payment_links?limit=1' },
  { clave: 'products', nombre: 'Products', ruta: '/v1/products?limit=1' },
  { clave: 'prices', nombre: 'Prices', ruta: '/v1/prices?limit=1' },
  { clave: 'checkout_sessions', nombre: 'Checkout Sessions', ruta: '/v1/checkout/sessions?limit=1' },
];
// Webhook Endpoints (fase 2): para ver y cambiar el webhook de la cuenta desde la
// tarjeta. No se prueba aquí: si falta, lo dice la propia sección del webhook.
const QUE_DARLE = 'En Stripe, la clave restringida necesita Payment Links, Products y Prices con escritura, '
  + 'Checkout Sessions con lectura y, para el webhook, Webhook Endpoints con escritura.';

async function testStripeLinks(apiKey) {
  const forma = String(apiKey || '').match(CLAVE_DE_STRIPE);
  if (!forma) {
    return { ok: false, message: 'La clave guardada no es una clave secreta (sk_…) ni restringida (rk_…) de Stripe.' };
  }
  const [, tipo, modo] = forma;
  const restringida = tipo === 'rk';
  const enModo = modo === 'live' ? 'LIVE (producción)' : 'TEST (sandbox)';
  const pedir = (ruta) => fetch(urlDeStripe(ruta), { headers: { Authorization: `Bearer ${apiKey}` } });

  const r = await pedir(RECURSOS_DE_LOS_LINKS[0].ruta);
  if (r.status === 401) return { ok: false, modo, restringida, message: 'Stripe no reconoce la clave (401): revisa que esté bien copiada y no se haya revocado.' };
  if (!r.ok && r.status !== 403) return { ok: false, modo, restringida, message: `Stripe HTTP ${r.status}` };

  if (!restringida) {
    // La secreta de la cuenta lo puede todo, también cobrar y devolver.
    return {
      ok: true, modo, restringida,
      permisos: Object.fromEntries(RECURSOS_DE_LOS_LINKS.map((x) => [x.clave, true])),
      message: `Conexión OK. Modo: ${enModo}. Es la clave secreta de la cuenta, con todos los permisos: `
        + `mejor una restringida solo para los links. ${QUE_DARLE}`,
    };
  }

  const resto = await Promise.all(RECURSOS_DE_LOS_LINKS.slice(1).map((x) => pedir(x.ruta)));
  const permisos = {};
  [r, ...resto].forEach((resp, i) => {
    const { clave } = RECURSOS_DE_LOS_LINKS[i];
    // 200: la lee. 403: no tiene ni lectura. Otra cosa: no se sabe.
    permisos[clave] = resp.ok ? true : resp.status === 403 ? false : null;
  });
  const faltan = RECURSOS_DE_LOS_LINKS.filter((x) => permisos[x.clave] === false).map((x) => x.nombre);
  const dudas = RECURSOS_DE_LOS_LINKS.filter((x) => permisos[x.clave] === null).map((x) => x.nombre);
  if (faltan.length) {
    return {
      ok: false, modo, restringida, permisos,
      message: `La clave restringida no puede ni leer: ${faltan.join(', ')}. ${QUE_DARLE}`,
    };
  }
  if (dudas.length) {
    return {
      ok: false, modo, restringida, permisos,
      message: `Stripe no ha contestado bien al preguntar por: ${dudas.join(', ')}. Vuelve a probar en un rato.`,
    };
  }
  return {
    ok: true, modo, restringida, permisos,
    message: `Conexión OK con una clave restringida. Modo: ${enModo}. Lee Payment Links, Products, Prices y `
      + 'Checkout Sessions. Si además puede escribir en los tres primeros no se sabe sin crear nada: '
      + 'lo dirá el primer link de prueba.',
  };
}

/**
 * Probar el access token de Supabase.
 *
 * Se pide la lista de proyectos, que es la llamada mas inocua que hay, y se
 * comprueba ademas que el `project_ref` guardado esta entre los que el token
 * alcanza. Un token valido de OTRA cuenta daria 200 y no serviria de nada: sin
 * esa segunda comprobacion la pantalla diria «conectado» y no traeria un dato.
 */
async function testSupabase(accessToken, projectRef) {
  const r = await fetch('https://api.supabase.com/v1/projects', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (r.status === 401) return { ok: false, message: 'Access token no válido (401 Unauthorized)' };
  if (!r.ok) return { ok: false, message: `Supabase HTTP ${r.status}` };
  const proyectos = await r.json().catch(() => []);
  if (!projectRef) {
    return { ok: false, message: `Token válido (${proyectos.length} proyectos), pero falta la referencia del proyecto.` };
  }
  const suyo = proyectos.find((x) => x.id === projectRef);
  if (!suyo) {
    return {
      ok: false,
      message: `El token no alcanza el proyecto ${projectRef}. Alcanza: ${proyectos.map((x) => x.name).join(', ') || 'ninguno'}.`,
    };
  }
  return { ok: true, message: `Conexión OK con «${suyo.name}» (${suyo.region}).`, projectRef };
}

/** ¿Es una zona horaria IANA que existe? (`Europe/Madrid` sí; `Europe/Madird`, no). */
export function zonaHorariaValida(zona) {
  if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(zona)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zona });
    return true;
  } catch {
    return false;
  }
}

/**
 * Probar la clave y el secreto de Zadarma (gemela de CRM#137) con el saldo, que es
 * de solo lectura (/v1/info/balance/). Con un 401 la firma no casa: la clave o el
 * secreto están mal (o cambiados entre sí).
 */
async function testZadarma(clave, config) {
  const c = config || {};
  if (!c.zadarma_secret_encrypted) return { ok: false, message: 'Falta el secreto (Secret) de la API.' };
  let secreto;
  try {
    secreto = decrypt(c.zadarma_secret_encrypted, c.zadarma_secret_iv, c.zadarma_secret_auth_tag);
  } catch {
    return { ok: false, message: 'El secreto guardado no se puede descifrar (¿cambió ENCRYPTION_KEY?).' };
  }
  try {
    const r = await saldoDeZadarma({ clave, secreto });
    return { ok: true, message: `Conexión OK. Saldo: ${r.balance}${r.currency ? ` ${r.currency}` : ''}.` };
  } catch (err) {
    return { ok: false, message: err.status === 401 ? 'Clave o secreto no válidos (401).' : err.message };
  }
}
export { testZadarma as testZadarmaParaPruebas, testZadarma as probarZadarma };

async function testBrevo(apiKey) {
  // /v3/account es read-only. Devuelve 401 si la key es mala.
  const r = await fetch('https://api.brevo.com/v3/account', {
    headers: { 'api-key': apiKey, Accept: 'application/json' },
  });
  if (r.ok) {
    const data = await r.json().catch(() => null);
    const email = data?.email || '?';
    return { ok: true, message: `Conexión OK con cuenta ${email}.`, email };
  }
  if (r.status === 401) return { ok: false, message: 'API key inválida (401 Unauthorized)' };
  return { ok: false, message: `Brevo HTTP ${r.status}` };
}

// Para las pruebas. `testStripe` es interna —no es un endpoint— y lo que hay
// que fijar es su comportamiento ante el 403 de una clave restringida, que es
// justo lo que impedia conectar los proyectos de IA.
export { testStripe as testStripeParaPruebas, testStripeLinks as testStripeLinksParaPruebas };
// Moodle: core_webservice_get_site_info es de solo lectura y es la que valida
// el token. Además dice qué funciones tiene el servicio (CRM#925: las 12 del
// CRM, por grupo). Sin las de base (o sin las de «Consultas» con «Leer las
// consultas» encendido) no sirve: falla. Sin las de «Mi campus» o las de notas y
// avisos conecta, pero esas pantallas salen vacías: `aviso`, y se dice cuáles.
export async function testMoodle(token, url, opciones, { consultas = false } = {}) {
  try {
    const info = await infoDelCampus({ url, token }, opciones);
    const quien = [info.sitio, info.version && `Moodle ${info.version}`].filter(Boolean).join(' · ');
    const funciones = { grupos: info.grupos, descargas: info.descargas };
    // Las imprescindibles: sin ellas, la conexión no sirve.
    const faltan = [...info.faltan, ...(consultas ? info.faltanConsultas : [])];
    const faltas = faltasDeFunciones(funciones, { consultas });
    if (faltan.length) {
      return { ok: false, message: `Conecta con ${quien || 'el campus'}, pero al servicio del token le falta: ${faltan.join(', ')}.`, funciones };
    }
    if (faltas.length) {
      return {
        ok: true, aviso: true, funciones, sitio: info.sitio, version: info.version,
        message: `Conecta con ${quien || 'el campus'}, pero lo que use estas funciones saldrá vacío. ${textoDeFaltas(faltas, { tope: Infinity })}`,
      };
    }
    return { ok: true, message: `Conexión OK con ${quien || 'el campus'}.`, sitio: info.sitio, version: info.version, funciones };
  } catch (err) {
    // La llamada no llegó al campus: el freno común estaba lleno (OCUPADO) o la persona cerró
    // la página (CANCELADA). No dice nada de la conexión, y quien llama no debe guardarlo.
    if (err?.codigo === 'OCUPADO' || err?.codigo === 'CANCELADA') return { ok: false, sinDato: true, message: err.message };
    // El campus no acepta el token (CRM#1253): quien llama lo apunta, para el aviso y los reintentos.
    if (err instanceof MoodleError && err.codigo === 'TOKEN') {
      return { ok: false, message: err.message, tokenRechazado: true, errorcode: err.errorcode };
    }
    return { ok: false, message: err.message };
  }
}

/**
 * Las mismas pruebas de «Probar conexión», para «Comprobar ahora» de la salud de
 * las conexiones (CRM#533, `salud.service.js`). Una sola forma de probar cada
 * proveedor: si cambia aquí, cambia en los dos sitios.
 */
export const PROBAR = {
  stripe: (clave) => testStripe(clave),
  brevo: (clave) => testBrevo(clave),
  moodle: (clave, config = {}) => testMoodle(clave, config.url, undefined, { consultas: config.consultas === true }),
};
