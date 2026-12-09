import { llamar, alumnoDelCampus, cursosDe, MoodleError } from '../../shared/services/moodle.client.js';
import { conexionDelCampus } from '../tutores/tutor.campus.js';

/*
  IMPAGO (CRM-ISEIE#1028, gemela de CRM#1439): lo que se le pide al Moodle del campus.

  Suspender y reactivar van por `local_crm_suspender` del plugin (Campus-Moodle,
  1.18.1): suspende la cuenta entera (Moodle cierra sus sesiones) y pone el motivo
  «Impago», con el que el alumno ve al entrar el aviso de pagos (1.18.0). Al
  reactivar, el plugin solo reactiva si el motivo sigue siendo «Impago»: si una
  persona lo cambió, contesta `motivo_distinto` y no toca nada.

  Nunca desmatricula ni borra.
*/

export const FUNCION = 'local_crm_suspender';

export { conexionDelCampus };

/** La cuenta del alumno en el campus ({ id, suspendido }) o null. */
export async function cuentaDelAlumno(conexion, { moodleId, correo }) {
  return alumnoDelCampus(conexion, { moodleId, correo });
}

/** Cuántos cursos tiene (para decir en el aviso que se queda sin todos). null si no se sabe. */
export async function cuantosCursos(conexion, moodleUserId) {
  try {
    return (await cursosDe(conexion, moodleUserId)).length;
  } catch {
    return null;
  }
}

/** El texto del fallo para una persona: el plugin sin la versión que suspende, sobre todo. */
export function textoDelFallo(err) {
  if (err instanceof MoodleError && (err.codigo === 'SIN_FUNCION' || err.codigo === 'PERMISO')) {
    return 'El plugin del campus aún no sabe suspender (hace falta la versión 1.18.1 de local_crm): no se ha suspendido';
  }
  return `No se pudo suspender en Moodle: ${err?.message || 'error sin detalle'}`;
}

/** Suspende (true) o reactiva (false). Devuelve el `estado` que contesta el plugin. */
export async function suspender(conexion, moodleUserId, si) {
  const r = await llamar(conexion, FUNCION, { userid: Number(moodleUserId), suspender: si ? 1 : 0, motivo: si ? 'impago' : '' });
  return String(r?.estado || '');
}
