import { conPantalla } from '../../shared/config/modulosPantalla.js';

/**
 * El interruptor del correo del resumen de los lunes al supervisor de tutores (CRM-ISEIE#877, gemela de CRM#1259).
 *
 * Norma del 27/11 (todo ajuste con su pantalla): se enciende y se apaga en
 * Configuración › Módulos y tareas programadas › Correos, «Resumen semanal de tutores
 * (supervisión)» (tareas-programadas/modulos.catalogo.js). Lo de la pantalla manda y
 * vale en la siguiente vuelta, sin reiniciar. Sin nada en la pantalla, el `.env`
 * (`SUPERVISION_RESUMEN_CORREOS_ACTIVOS=true` o `1`); sin nada en el `.env`, APAGADO.
 *
 * Va aparte de tutor.supervisionResumen.js para que el catálogo de módulos no cargue
 * todo el resumen solo para saber si está encendido (como monitask/interruptor.js).
 */
export const CLAVE_CORREOS_RESUMEN = 'SUPERVISION_RESUMEN_CORREOS_ACTIVOS';

/** Lo que dice el servidor (`.env`): el valor de serie. */
export function correosActivosEnElServidor(env = process.env) {
  const v = String(env[CLAVE_CORREOS_RESUMEN] || '').toLowerCase();
  return v === 'true' || v === '1';
}

/** Si el correo sale: la pantalla y, si no dice nada, el `.env`. */
export function correosActivos(env = process.env) {
  return conPantalla(CLAVE_CORREOS_RESUMEN, () => correosActivosEnElServidor(env));
}
