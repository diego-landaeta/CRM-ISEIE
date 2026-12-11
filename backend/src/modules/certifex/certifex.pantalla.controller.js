import { z } from 'zod';
import { AppError } from '../../shared/utils/AppError.js';
import { veTodoElCrm } from '../../shared/utils/ambito.js';
import { anotar, ACCIONES } from '../credentials/credentials.registro.js';
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import * as pantalla from './certifex.pantalla.js';
import { SERVICIO_CERTIFEX } from './certifex.conexion.js';

/**
 * Integraciones › Certifex (CRM#1206). Lo pide `integrations.certifex` (ver
 * integrations.routes.js). Ninguna respuesta lleva la clave ni el secreto
 * guardados; el único momento en que sale el secreto es la respuesta de
 * «Generar», para pegarlo en Certifex. El registro (`user_activity_log`) anota
 * QUÉ se tocó y quién, nunca el valor.
 *
 * Certifex es de todo el CRM: la conexión vale para todos los campus. Por eso,
 * además del permiso, solo entra quien ve el CRM entero (`veTodoElCrm`), como
 * la app de Meta: un admin recortado a sus campus no la toca aunque tenga la
 * clave por excepción.
 */
function soloTodoElCrm(req) {
  if (!veTodoElCrm(req.user)) {
    throw new AppError('La conexión con Certifex es de todo el CRM: solo la configura quien ve todos los campus.', 403, 'FORBIDDEN');
  }
}

// Lo mismo que comprueba la pantalla antes de enviar.
const URL_CERTIFEX = z.string().trim().max(300, 'La dirección es demasiado larga.')
  .regex(/^https?:\/\/[^\s/?#]+(:\d+)?\/?$/i, 'Pon solo la dirección principal de Certifex, con https:// delante y sin nada detrás (por ejemplo, https://certifex.tech).');
const CLAVE = z.string().trim()
  .regex(/^cfx_crm_[A-Za-z0-9_-]{32,}$/, 'La clave del CRM empieza por «cfx_crm_» y tiene más de 40 caracteres: cópiala entera.');
const SECRETO = z.string().trim()
  .regex(/^[A-Za-z0-9_-]{32,200}$/, 'El secreto de los avisos tiene al menos 32 letras o números, sin espacios.');

export const guardarSchema = z.object({
  url: URL_CERTIFEX,
  publico_url: z.union([URL_CERTIFEX, z.literal('')]).optional().nullable(),
  // Sin clave se queda la guardada (para cambiar solo la dirección).
  clave: CLAVE.optional().nullable(),
  // El que ya tiene Certifex, si se quiere usar ese en vez de generar uno.
  webhook_secreto: SECRETO.optional().nullable(),
}).strict();

export const probarSchema = z.object({
  url: URL_CERTIFEX.optional(),
  clave: CLAVE.optional(),
}).strict();

const leer = (schema, datos) => {
  const r = schema.safeParse(datos);
  if (!r.success) throw new AppError(r.error.issues[0]?.message || 'Datos no válidos', 400, 'VALIDATION_ERROR');
  return r.data;
};

/** Un suceso de la tarjeta que no es una credencial (el secreto), para el Registro. */
async function anotarSuceso(req, accion, details) {
  try {
    await query(
      'INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user?.userId || null, accion, JSON.stringify(details), req.ip || req.headers['x-forwarded-for'] || null]
    );
  } catch (err) {
    logger.error({ err: err.message, accion }, 'Certifex: no se pudo anotar en el registro');
  }
}

/** GET /integrations/certifex */
export async function ver(req, res, next) {
  try { soloTodoElCrm(req); res.json({ success: true, data: await pantalla.estado() }); } catch (err) { next(err); }
}

/** PUT /integrations/certifex — guarda la conexión y la prueba. */
export async function guardar(req, res, next) {
  try {
    soloTodoElCrm(req);
    const datos = leer(guardarSchema, req.body || {});
    const { nueva, cambios } = await pantalla.guardar(datos, req.user.userId);
    await anotar(req, nueva ? ACCIONES.CREAR : ACCIONES.CAMBIAR, { servicio: SERVICIO_CERTIFEX, entorno: 'produccion' });
    if (cambios.includes('secreto')) await anotarSuceso(req, 'certifex.secreto', { servicio: SERVICIO_CERTIFEX, pegado: true });
    const prueba = await pantalla.probar();
    await anotar(req, ACCIONES.PROBAR, { servicio: SERVICIO_CERTIFEX, entorno: 'produccion' });
    res.json({ success: true, data: { prueba, estado: await pantalla.estado() } });
  } catch (err) { next(err); }
}

/** POST /integrations/certifex/probar — la guardada, o la del formulario sin guardarla. */
export async function probar(req, res, next) {
  try {
    soloTodoElCrm(req);
    const datos = leer(probarSchema, req.body || {});
    const prueba = await pantalla.probar(datos);
    await anotar(req, ACCIONES.PROBAR, { servicio: SERVICIO_CERTIFEX, entorno: 'produccion' });
    res.json({ success: true, data: { ...prueba, estado: await pantalla.estado() } });
  } catch (err) { next(err); }
}

/** POST /integrations/certifex/secreto — «Generar» o «Rotar». Lo único que devuelve un secreto, y una vez. */
export async function generarSecreto(req, res, next) {
  try {
    soloTodoElCrm(req);
    const { secreto, rotado } = await pantalla.generarSecreto(req.user.userId);
    await anotarSuceso(req, 'certifex.secreto', { servicio: SERVICIO_CERTIFEX, rotado });
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data: { secreto, rotado, estado: await pantalla.estado() } });
  } catch (err) { next(err); }
}

/** DELETE /integrations/certifex — «Quitar». */
export async function quitar(req, res, next) {
  try {
    soloTodoElCrm(req);
    const { habia } = await pantalla.quitar();
    if (habia) await anotar(req, ACCIONES.BORRAR, { servicio: SERVICIO_CERTIFEX, entorno: 'produccion' });
    res.json({ success: true, data: await pantalla.estado() });
  } catch (err) { next(err); }
}
