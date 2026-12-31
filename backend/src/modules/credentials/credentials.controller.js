import * as model from './credentials.model.js';
import { upsertCredentialSchema, listCredentialsSchema } from './credentials.validation.js';
import { AppError } from '../../shared/utils/AppError.js';
import { query } from '../../shared/config/db.js';
import { decrypt } from '../../shared/utils/crypto.js';
import { refreshGoogleAdsAccessToken } from '../../shared/services/googleAds.service.js';
import { veTodoElCrm, campusDeLaPersona } from '../../shared/utils/ambito.js';
import { claveDeIA, ORIGENES, DONDE_SE_CONFIGURA, probarClaveDeIA } from './clave-ia.js';
import { probarCredencial as probarCredencialGA4 } from '../google-analytics/google-analytics.client.js';
import { probarCredencial as probarCredencialGSC } from '../search-console/search-console.client.js';
import { anotar, ACCIONES, historial } from './credentials.registro.js';

// CRM-ISEIE#894 (como en CRM): el refresh token de Google Ads no se revela
// nunca, ni a soporte. Hay que reconectar desde su pantalla si hace falta.
const NO_SE_REVELAN = new Set(['google_ads']);

/**
 * Lo que ve de las claves quien no ve todo el CRM (CRM#632 / ISEIE#359).
 *
 * El admin recibía 403 en Informes al preguntar si la clave de Claude está
 * puesta. Diego, 03/11: «el admin debe ver todo de todo», cada uno con los datos
 * de sus campus. Superadmin y soporte, todo. El admin, las de SUS campus y que
 * existen las generales (la de Claude), sin los últimos caracteres de esas, que
 * no son suyas. Guardar, probar y borrar siguen siendo de soporte.
 *
 * `generales: false` (Diego, revisión del 16/12, como en CRM): para el Registro,
 * donde una general de un campus no es asunto del admin de otro.
 */
async function recortar(req, filas, { generales = true } = {}) {
  if (veTodoElCrm(req.user)) return filas;
  const mios = await campusDeLaPersona(req.user?.userId);
  return filas
    .filter((c) => (c.project_id == null ? generales : mios.includes(Number(c.project_id))))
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

export async function list(req, res, next) {
  try {
    const parsed = listCredentialsSchema.safeParse(req.query);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const creds = await recortar(req, await model.list(parsed.data));
    res.json({ success: true, data: creds });
  } catch (err) { next(err); }
}

// CRM-ISEIE#894: los huecos entre producción y pruebas, recortados igual que
// la lista (el admin, solo los de sus campus).
export async function paridad(req, res, next) {
  try {
    const huecos = await recortar(req, await model.paridad());
    res.json({ success: true, data: huecos });
  } catch (err) { next(err); }
}

// CRM-ISEIE#894: quién ha tocado qué credencial, para la pantalla de Registro.
// Diego, revisión del 16/12: igual que `list`, recortado por campus — un admin
// de un campus no tiene por qué ver quién tocó la clave de otro.
// molinangel, revisión del 30/12: el recorte ahora entra en la propia consulta
// de `historial`, antes del LIMIT (ver credentials.registro.js) — ya no se
// post-filtra aquí, porque eso podía dejar el registro vacío sin estarlo.
export async function registro(req, res, next) {
  try {
    const { servicio, userId, limite } = req.query;
    const soloProyectos = veTodoElCrm(req.user) ? null : await campusDeLaPersona(req.user?.userId);
    const filas = await historial({
      servicio: servicio || null,
      userId: userId ? Number(userId) : null,
      limite: limite ? Number(limite) : undefined,
      soloProyectos,
    });
    res.json({ success: true, data: filas });
  } catch (err) { next(err); }
}
export async function upsert(req, res, next) {
  try {
    const parsed = upsertCredentialSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    // Diego, revisión del 16/12: quién lo guardó, para la columna «Quién y
    // cuándo» de Claves y variables (como en CRM).
    const { creado, ...cred } = await model.upsert({ ...parsed.data, updatedBy: req.user?.userId });
    await anotar(req, creado ? ACCIONES.CREAR : ACCIONES.CAMBIAR, {
      servicio: cred.service, projectId: cred.project_id, entorno: cred.entorno, id: cred.id,
    });
    res.status(201).json({ success: true, data: cred });
  } catch (err) { next(err); }
}

export async function remove(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const borrada = await model.remove(id);
    if (borrada) {
      await anotar(req, ACCIONES.BORRAR, {
        servicio: borrada.service, projectId: borrada.project_id, entorno: borrada.entorno, id: borrada.id,
      });
    }
    res.json({ success: true, data: { message: 'Credencial eliminada' } });
  } catch (err) { next(err); }
}

// CRM-ISEIE#894 (como en CRM): revelar el valor entero es de
// `credentials.revelar` (soporte), y queda anotado ANTES de contestar — para
// que un fallo después de leer la clave no deje un acceso sin rastro.
export async function revelar(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID invalido', 400, 'INVALID_ID');
    // Diego, revisión del 16/12: `model.revelar` ya existía y no se usaba — el
    // controller descifraba por su cuenta, con su propia consulta. Dos sitios
    // que descifran son dos sitios que revisar.
    const cred = await model.revelar(id);
    if (!cred) throw new AppError('Credencial no encontrada', 404, 'NOT_FOUND');
    if (NO_SE_REVELAN.has(cred.service)) {
      throw new AppError('Esta credencial nunca se revela: hay que reconectarla desde su pantalla.', 403, 'NO_SE_REVELA');
    }
    await anotar(req, ACCIONES.VER, {
      servicio: cred.service, projectId: cred.project_id, entorno: cred.entorno, id: cred.id,
    });
    res.json({ success: true, data: cred });
  } catch (err) { next(err); }
}

export async function test(req, res, next) {
  const id = parseInt(req.params.id);
  try {
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');

    // Carga la fila completa para conocer el `service`. Necesario para decidir
    // si hacemos validacion real (google_ads) o stub.
    const { rows } = await query(
      `SELECT ac.service, ac.project_id, ac.entorno, ac.encrypted_value, ac.iv, ac.auth_tag, p.gsc_property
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
        await anotar(req, ACCIONES.PROBAR, { servicio: row.service, projectId: row.project_id, entorno: row.entorno, id });
        return res.json({ success: true, data: { result: 'failed', message: `Decrypt fallo: ${err.message}` } });
      }
      const result = await refreshGoogleAdsAccessToken({
        clientId: process.env.GOOGLE_OAUTH_CLIENT_ID,
        clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
        refreshToken,
      });
      const stored = result.ok ? 'ok' : 'expired';
      await model.recordTestResult(id, stored);
      await anotar(req, ACCIONES.PROBAR, { servicio: row.service, projectId: row.project_id, entorno: row.entorno, id });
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
        await anotar(req, ACCIONES.PROBAR, { servicio: row.service, projectId: row.project_id, entorno: row.entorno, id });
        return res.json({ success: true, data: { result: 'failed', message: `Decrypt fallo: ${err.message}` } });
      }
      const r = await probarClaveDeIA(clave);
      await model.recordTestResult(id, r.result);
      await anotar(req, ACCIONES.PROBAR, { servicio: row.service, projectId: row.project_id, entorno: row.entorno, id });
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
        await anotar(req, ACCIONES.PROBAR, { servicio: row.service, projectId: row.project_id, entorno: row.entorno, id });
        return res.json({ success: true, data: { result: 'failed', message: `Decrypt fallo: ${err.message}` } });
      }
      const r = row.service === 'gsc'
        ? await probarCredencialGSC(valor, row.gsc_property)
        : await probarCredencialGA4(valor);
      await model.recordTestResult(id, r.result);
      await anotar(req, ACCIONES.PROBAR, { servicio: row.service, projectId: row.project_id, entorno: row.entorno, id });
      return res.json({ success: true, data: r });
    }

    // Resto de servicios: stub (no prueba la clave contra su servicio).
    await model.recordTestResult(id, 'ok');
    await anotar(req, ACCIONES.PROBAR, { servicio: row.service, projectId: row.project_id, entorno: row.entorno, id });
    res.json({ success: true, data: { result: 'ok', message: 'Credencial decrypted correctamente. Test real disponible solo para google_ads (F2-014).' } });
  } catch (err) {
    if (err.message?.includes('ENCRYPTION_KEY')) throw err;
    try { await model.recordTestResult(id, 'failed'); } catch {}
    next(err);
  }
}

