import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';
import {
  ROLES_DE_TUTORA_SIEMPRE, ROLES_QUE_NO_PUEDEN_SER_TUTORA, limpiarRolesDeTutora, rolesDeTutoraDelCampus, rolesDeTutoraDelServidor,
} from '../../shared/services/moodle.client.js';
import * as model from './integrations.model.js';

/**
 * Integraciones › Moodle: qué roles del curso cuentan como tutora en ESTE campus
 * (CRM#1393 / CRM-ISEIE#1001).
 *
 * «Profesor» (`editingteacher`) y «Profesor sin permiso de edición» (`teacher`) cuentan
 * siempre. Aquí se AÑADEN otros (en ISEIE, «Gestor»): se guardan en `config_public.roles_tutora`
 * de la integración, sin migración, y mandan sobre `MOODLE_ROLES_TUTORA` del `.env`, que se
 * queda como valor de serie. «Volver al valor de serie» borra lo guardado.
 *
 * Un rol añadido se trata como hasta ahora (`esRolExtraDeTutora`): es del equipo, nunca
 * alumno, y no ve todos los grupos. Cada cambio queda en el Registro. No se llama al Moodle.
 */

/** Los nombres de los roles de serie de Moodle, como salen en su pantalla en español. */
export const NOMBRES_DE_ROL = {
  editingteacher: 'Profesor',
  teacher: 'Profesor sin permiso de edición',
  manager: 'Gestor',
  coursecreator: 'Creador de cursos',
  // El que crea el plugin local_crm (CRM-ISEIE#962): cuenta de serie para redactar, no como tutora.
  tutorredactor: 'Tutor redactor',
};

/** Los que se proponen para añadir: los del equipo de serie que no cuentan ya. */
const PROPUESTOS = ['manager', 'coursecreator'];

const conNombre = (rol) => ({ rol, nombre: NOMBRES_DE_ROL[rol] || null });

/** Lo que enseña la tarjeta: lo que cuenta hoy, de dónde sale y lo que se puede marcar. */
export function estadoDeLosRoles(configPublic, env = process.env) {
  const efectivos = rolesDeTutoraDelCampus(configPublic, env);
  const servidor = rolesDeTutoraDelServidor(env);
  const guardados = Array.isArray(configPublic?.roles_tutora) ? limpiarRolesDeTutora(configPublic.roles_tutora) : null;
  // Los de serie y, detrás, los que ya están en uso aquí o en el `.env` (un rol propio del campus).
  const disponibles = [...PROPUESTOS];
  for (const r of [...efectivos.roles, ...servidor, ...(guardados || [])]) if (!disponibles.includes(r)) disponibles.push(r);
  return {
    siempre: ROLES_DE_TUTORA_SIEMPRE.map(conNombre),
    anadidos: efectivos.roles,
    origen: efectivos.origen,
    servidor,
    guardados,
    disponibles: disponibles.map(conNombre),
  };
}

async function filaDelCampus(pid) {
  const fila = await model.get(pid, 'moodle');
  if (!fila) throw new AppError('Este campus no tiene su Moodle conectado.', 409, 'SIN_MOODLE');
  return fila;
}

// GET /api/integrations/moodle/roles-tutora?projectId=
export async function ver(req, res, next) {
  try {
    const fila = await filaDelCampus(req.projectId);
    res.json({ success: true, data: estadoDeLosRoles(fila.config_public || {}) });
  } catch (err) { next(err); }
}

const ROL = z.string().trim().regex(/^[A-Za-z0-9_-]{1,100}$/, 'Un rol es su nombre corto de Moodle: letras, cifras, «_» o «-».');
const guardarSchema = z.object({
  projectId: z.coerce.number().int().positive(),
  // null = volver al valor de serie (el `.env` del servidor, o ninguno).
  roles: z.array(ROL).max(20).nullable(),
}).strict();

/** Anota el cambio en el Registro (`user_activity_log`). Nunca rompe el guardado. */
async function anotarCambio(req, details) {
  try {
    await query(
      `INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user?.userId || null, 'integracion.moodle.roles_tutora', JSON.stringify(details),
        req.ip || req.headers['x-forwarded-for'] || null]
    );
  } catch (err) {
    logger.error({ err: err.message }, 'Integraciones Moodle: no se pudo anotar el cambio de roles de tutora');
  }
}

// PUT /api/integrations/moodle/roles-tutora  { projectId, roles: ['manager'] | null }
export async function guardar(req, res, next) {
  try {
    const d = guardarSchema.safeParse(req.body || {});
    if (!d.success) {
      throw new AppError(d.error.issues[0]?.message || 'Los roles no son válidos', 400, 'VALIDATION_ERROR');
    }
    const prohibido = (d.data.roles || []).find((r) => ROLES_QUE_NO_PUEDEN_SER_TUTORA.includes(r));
    if (prohibido) {
      throw new AppError(`«${prohibido}» no puede contar como tutora: con él, cada alumno o visitante del curso lo sería.`, 400, 'VALIDATION_ERROR');
    }
    const pid = req.projectId;
    const fila = await filaDelCampus(pid);
    const antes = rolesDeTutoraDelCampus(fila.config_public || {});
    if (d.data.roles === null) {
      await model.quitarDeConfigPublica({ projectId: pid, provider: 'moodle', claves: ['roles_tutora'] });
    } else {
      await model.fundirConfigPublica({ projectId: pid, provider: 'moodle', campos: { roles_tutora: limpiarRolesDeTutora(d.data.roles) } });
    }
    const config = (await model.get(pid, 'moodle'))?.config_public || {};
    const despues = rolesDeTutoraDelCampus(config);
    await anotarCambio(req, { servicio: 'moodle', project_id: pid, antes, despues });
    res.json({ success: true, data: estadoDeLosRoles(config) });
  } catch (err) { next(err); }
}
