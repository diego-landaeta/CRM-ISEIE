import { avisoActivo } from '../avisos-sistema/avisos.config.js';

/**
 * El interruptor del correo del resumen de los lunes al supervisor de tutores (CRM-ISEIE#877, gemela de CRM#1259).
 *
 * Migrado a Avisos del sistema (CRM#1576): se enciende y se apaga en
 * Configuración › Avisos del sistema › Tareas programadas, «Resumen semanal de
 * tutores (supervisión)» (avisos-sistema/avisos.ajustes.js). Lo de la pantalla
 * manda y vale en la siguiente vuelta, sin reiniciar. Sin nada en la
 * pantalla, el `.env` (`SUPERVISION_RESUMEN_CORREOS_ACTIVOS=true`); sin nada
 * en el `.env`, APAGADO.
 *
 * Va aparte de tutor.supervisionResumen.js para no mezclar el interruptor con
 * todo el resumen (como monitask/interruptor.js).
 */
export const CLAVE_CORREOS_RESUMEN = 'SUPERVISION_RESUMEN_CORREOS_ACTIVOS';

/** Si el correo sale: la pantalla y, si no dice nada, el `.env` (admite "1", como antes de migrar). */
export function correosActivos(env = process.env) {
  const normalizado = env[CLAVE_CORREOS_RESUMEN] === '1' ? { ...env, [CLAVE_CORREOS_RESUMEN]: 'true' } : env;
  return avisoActivo(CLAVE_CORREOS_RESUMEN, false, { env: normalizado });
}