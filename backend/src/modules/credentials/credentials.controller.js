import * as model from './credentials.model.js';
import { upsertCredentialSchema, listCredentialsSchema, ajustarIaSchema } from './credentials.validation.js';
import { AppError } from '../../shared/utils/AppError.js';
import { query } from '../../shared/config/db.js';
import { decrypt } from '../../shared/utils/crypto.js';
import { refreshGoogleAdsAccessToken } from '../../shared/services/googleAds.service.js';
import { veTodoElCrm, campusDeLaPersona } from '../../shared/utils/ambito.js';
import { claveDeIA, ORIGENES, DONDE_SE_CONFIGURA, probarClaveDeIA, ajustesDeIAConDb, SERVICIO_IA } from './clave-ia.js';
import { probarCredencial as probarCredencialGA4 } from '../google-analytics/google-analytics.client.js';
import { probarCredencial as probarCredencialGSC } from '../search-console/search-console.client.js';
import { anotar, ACCIONES } from './credentials.registro.js';
import * as gastoIA from '../../shared/services/gastoIA.service.js';

/**
 * Lo que ve de las claves quien no ve todo el CRM (CRM#632 / ISEIE#359).
 *
 * El admin recibía 403 en Informes al preguntar si la clave de Claude está
 * puesta. Diego, 03/11: «el admin debe ver todo de todo», cada uno con los datos
 * de sus campus. Superadmin y soporte, todo. El admin, las de SUS campus y que
 * existen las generales (la de Claude), sin los últimos caracteres de esas, que
 * no son suyas. Guardar, probar y borrar siguen siendo de soporte.
 */
async function recortar(req, filas) {
  if (veTodoElCrm(req.user)) return filas;
  const mios = await campusDeLaPersona(req.user?.userId);
  return filas
    .filter((c) => c.project_id == null || mios.includes(Number(c.project_id)))
    .map((c) => (c.project_id == null ? { ...c, masked_value: '••••••••' } : c));
}

/**
 * GET /api/credentials/ia[?projectId=N] — qué clave de IA se usa DE VERDAD
 * (CRM#893): la del campus, la global de la web o la del servidor. Nunca la
 * clave: solo de dónde sale. Con un campus que no es suyo, la global.
 */
export async function iaEnUso(req, res, next) {
  try {
    let projectId = req.query.projectId ? Number(req.query.projectId) : null;
    if (!Number.isInteger(projectId) || projectId <= 0) projectId = null;
    if (projectId && !veTodoElCrm(req.user)) {
      const mios = await campusDeLaPersona(req.user?.userId);
      if (!mios.includes(projectId)) projectId = null;
    }
    const { origen } = await claveDeIA(projectId, { soloMirar: true });
    res.json({
      success: true,
      data: {
        origen,
        texto: origen ? `La IA usa ${ORIGENES[origen]}.` : `No hay ninguna clave de Claude: la IA no funciona. Se pone en ${DONDE_SE_CONFIGURA}.`,
      },
    });
  } catch (err) { next(err); }
}

/**
 * GET /api/credentials/ia/ajustes — los ajustes efectivos de la IA (gemela
 * de CRM#1211 / #843): tope, preguntas por minuto, análisis semanal, modelo
 * y tope del chat (con precedencia DB→.env), más cuánto se lleva gastado
 * este mes.
 */
export async function ajustesIA(req, res, next) {
  try {
    const [ajustes, gasto, filas] = await Promise.all([
      ajustesDeIAConDb(), gastoIA.estado(), model.list({ projectId: null, service: SERVICIO_IA }),
    ]);
    const fila = filas[0] || null;
    const guardado = fila?.metadata?.ajustes || {};
    const desdePantalla = Object.fromEntries(Object.keys(ajustes).map((k) => [k, guardado[k] !== undefined]));

    // Quién lo cambió y cuándo: la fila guarda `metadata.updated_by`/
    // `updated_at` para TODOS los campos a la vez (no hay seguimiento por
    // campo; basta para «cambiado aquí por X el Y»).
    let cambiadoPor = null;
    const idDeQuienCambio = fila?.metadata?.updated_by;
    if (idDeQuienCambio) {
      const { rows } = await query('SELECT nombre FROM users WHERE id = $1', [idDeQuienCambio]);
      if (rows[0]) cambiadoPor = { nombre: rows[0].nombre, fecha: fila.updated_at };
    }

    res.json({ success: true, data: { ajustes, gasto, desdePantalla, cambiadoPor, modelos: gastoIA.MODELOS_CONOCIDOS } });
  } catch (err) { next(err); }
}

/**
 * PATCH /api/credentials/ia/ajustes — los guarda en `metadata.ajustes` de la
 * fila global de Claude. Si todavía no hay clave guardada, no hay fila donde
 * guardarlos: se avisa en vez de inventar una.
 */
export async function ajustarIA(req, res, next) {
  try {
    const parsed = ajustarIaSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const fila = await model.ajustarMetadata({ service: SERVICIO_IA, ajustes: parsed.data, userId: req.user.userId });
    if (!fila) throw new AppError('Guarda primero la clave de Claude: los ajustes se guardan junto a ella.', 409, 'SIN_CREDENCIAL');
    await anotar(req, ACCIONES.AJUSTAR_IA, { servicio: SERVICIO_IA, projectId: null, id: fila.id });
    res.json({ success: true, data: await ajustesDeIAConDb() });
  } catch (err) { next(err); }
}

export async function list(req, res, next) {
  try {
    const parsed = listCredentialsSchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const creds = await recortar(req, await model.list(parsed.data));
    res.json({ success: true, data: creds });
  } catch (err) { next(err); }
}

export async function upsert(req, res, next) {
  try {
    const parsed = upsertCredentialSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const cred = await model.upsert(parsed.data);
    res.status(201).json({ success: true, data: cred });
  } catch (err) { next(err); }
}

export async function remove(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID invalido', 400, 'INVALID_ID');
    await model.remove(id);
    res.json({ success: true, data: { message: 'Credencial eliminada' } });
  } catch (err) { next(err); }
}

export async function test(req, res, next) {
  const id = parseInt(req.params.id);
  try {
    if (isNaN(id)) throw new AppError('ID invalido', 400, 'INVALID_ID');

    // Carga la fila completa para conocer el `service`. Necesario para decidir
    // si hacemos validacion real (google_ads) o stub.
    const { rows } = await query(
      `SELECT ac.service, ac.encrypted_value, ac.iv, ac.auth_tag, p.gsc_property
         FROM api_credentials ac LEFT JOIN projects p ON p.id = ac.project_id
        WHERE ac.id = $1`,
      [id]
    );
    const row = rows[0];
    if (!row) throw new AppError('Credencial no encontrada', 404, 'NOT_FOUND');

    if (row.service === 'google_ads') {
      // F2-014: validacion real contra el endpoint OAuth2 de Google.
      let refreshToken;
      try {
        refreshToken = decrypt(row.encrypted_value, row.iv, row.auth_tag);
      } catch (err) {
        await model.recordTestResult(id, 'failed');
        return res.json({ success: true, data: { result: 'failed', message: `Decrypt fallo: ${err.message}` } });
      }
      const result = await refreshGoogleAdsAccessToken({
        clientId: process.env.GOOGLE_OAUTH_CLIENT_ID,
        clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
        refreshToken,
      });
      const stored = result.ok ? 'ok' : 'expired';
      await model.recordTestResult(id, stored);
      return res.json({
        success: true,
        data: result.ok
          ? { result: 'ok', message: `Token refrescado, expira en ${result.expiresIn}s.` }
          : { result: stored, code: result.code, message: result.message },
      });
    }

    if (row.service === 'claude') {
      // CRM#893: la clave de IA se prueba contra Anthropic, sin gastar tokens.
      let clave;
      try {
        clave = decrypt(row.encrypted_value, row.iv, row.auth_tag);
      } catch (err) {
        await model.recordTestResult(id, 'failed');
        return res.json({ success: true, data: { result: 'failed', message: `Decrypt fallo: ${err.message}` } });
      }
      const r = await probarClaveDeIA(clave);
      await model.recordTestResult(id, r.result);
      return res.json({ success: true, data: r });
    }

    if (row.service === 'google_analytics' || row.service === 'gsc') {
      // CRM-ISEIE#899 (gemela de CRM#55 y CRM#36): la cuenta de servicio contra la propiedad
      // de GA4 (un informe de ayer) o la de Search Console (los clics de una semana).
      let valor;
      try {
        valor = decrypt(row.encrypted_value, row.iv, row.auth_tag);
      } catch (err) {
        await model.recordTestResult(id, 'failed');
        return res.json({ success: true, data: { result: 'failed', message: `Decrypt fallo: ${err.message}` } });
      }
      const r = row.service === 'gsc'
        ? await probarCredencialGSC(valor, row.gsc_property)
        : await probarCredencialGA4(valor);
      await model.recordTestResult(id, r.result);
      return res.json({ success: true, data: r });
    }

    // Resto de servicios: stub (no prueba la clave contra su servicio).
    await model.recordTestResult(id, 'ok');
    res.json({ success: true, data: { result: 'ok', message: 'Credencial decrypted correctamente. Test real disponible solo para google_ads (F2-014).' } });
  } catch (err) {
    if (err.message?.includes('ENCRYPTION_KEY')) throw err;
    try { await model.recordTestResult(id, 'failed'); } catch {}
    next(err);
  }
}
