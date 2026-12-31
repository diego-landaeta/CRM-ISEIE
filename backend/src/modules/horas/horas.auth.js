import { AppError } from '../../shared/utils/AppError.js';
import * as model from './horas.model.js';
import { huella, pareceClave, puedeFichar } from './horas.service.js';

/**
 * La puerta del contador de escritorio (#1329). Sin sesión del CRM: entra con la
 * clave de su equipo (`Authorization: Bearer hor_…`). En cada petición se mira
 * que la persona siga activa y con permiso, así quitarlo surte efecto ya.
 */
export async function conClaveDeHoras(req, _res, next) {
  try {
    const cabecera = String(req.headers.authorization || '');
    const clave = cabecera.startsWith('Bearer ') ? cabecera.slice(7).trim() : '';
    const equipo = pareceClave(clave) ? await model.equipoPorHuella(huella(clave)) : null;
    if (!equipo) return next(new AppError('Vuelve a entrar en la aplicación.', 401, 'CLAVE_NO_VALE'));
    if (!equipo.active) return next(new AppError('Tu usuario del CRM está desactivado.', 403, 'USUARIO_INACTIVO'));
    if (!(await puedeFichar(equipo.user_id))) {
      return next(new AppError('No tiene permiso para usar el contador de horas.', 403, 'SIN_PERMISO'));
    }
    req.horas = { userId: equipo.user_id, equipoId: equipo.equipo_id, nombre: equipo.nombre, role: equipo.role };
    next();
  } catch (err) {
    next(err);
  }
}
