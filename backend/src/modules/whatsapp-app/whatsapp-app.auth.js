import { AppError } from '../../shared/utils/AppError.js';
import { porQueNoUsa } from '../whatsapp/roles.js';
import * as model from './whatsapp-app.model.js';

/**
 * La puerta de la app de escritorio (CRM#1572). No hay sesión del CRM: entra con
 * la clave de la persona (`Authorization: Bearer wap_…`), que se genera en
 * WhatsApp › App de escritorio.
 *
 * Y en CADA petición, como la sesión (auth.js): que la persona siga activa y
 * siga teniendo «Usar su WhatsApp». Quitárselo surte efecto ya, sin esperar a
 * que nadie revoque la clave.
 */
export async function conClaveDeApp(req, _res, next) {
  try {
    const cabecera = String(req.headers.authorization || '');
    const clave = cabecera.startsWith('Bearer ') ? cabecera.slice(7).trim() : '';
    if (!model.pareceClave(clave)) {
      return next(new AppError('Falta la clave de la app. Genérala en el CRM: WhatsApp › App de escritorio.', 401, 'SIN_CLAVE'));
    }
    const dueno = await model.duenoDeLaClave(clave);
    if (!dueno) {
      return next(new AppError('Esta clave ya no vale: se generó otra o se anuló. Pon la nueva en la app.', 401, 'CLAVE_NO_VALE'));
    }
    if (!dueno.active) {
      return next(new AppError('Tu usuario del CRM está desactivado.', 403, 'USUARIO_INACTIVO'));
    }
    const noPuede = await porQueNoUsa(dueno);
    if (noPuede) return next(new AppError(noPuede, 403, 'SIN_WHATSAPP'));
    req.appWhatsapp = { usuario: { id: dueno.id, nombre: dueno.nombre, role: dueno.role }, claveId: dueno.clave_id };
    model.marcarUso(dueno.clave_id).catch(() => {});
    next();
  } catch (err) {
    next(err);
  }
}
