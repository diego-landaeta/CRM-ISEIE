/**
 * El freno de mano de los correos a tutores.
 *
 * Diego, 15/09/2026: «quita esa opcion, que nadie reciba nada aun. NO SE
 * PUEDEN ENVIAR LOS CORREOS A TUTORES NI NADA DE ESO».
 *
 * Vivia como constante dentro de users/user.service.js. Se saca aqui, como en
 * MultiCRM, porque desde el 01/10 tambien lo lee el alta de tutores: con el
 * freno puesto no se deja dar de alta a un tutor sin contraseña, porque no le
 * llega ningun correo para ponerla (Diego: «esa opción para tutores no debe de
 * mandarse ni hacerse»).
 *
 * Para levantarlo (#870, gemela de CRM#1252; norma del 27/11: todo ajuste desde
 * la pantalla): Configuración › Módulos y tareas programadas › «Correos a los
 * tutores», con el permiso `correos_tutores.edit` (de serie, solo el super
 * admin). Queda en el Registro quién y cuándo, y vale en el siguiente envío,
 * sin reiniciar.
 *
 * El orden, como los demás módulos (`modulosPantalla.js`):
 *   1. lo puesto en la pantalla (tabla `modulos_ajustes`, clave CORREOS_A_TUTORES);
 *   2. si la pantalla no dice nada, `CORREOS_A_TUTORES=1` en el `.env` (lo de
 *      antes, Diego 06/11 en CRM#688; sigue valiendo, así no cambia nada en
 *      ningún servidor que ya lo tenga);
 *   3. si tampoco, el freno SIGUE PUESTO: olvidarlo nunca suelta correos.
 *
 * Se pregunta en cada envío (`noEscribirATutores()`), nunca al cargar el
 * fichero: una constante leída al arrancar no se enteraría del cambio.
 */
//
// El código para cambiar el propio correo (#197, gemela de CRM#211) TAMBIÉN
// pasa por el freno (Diego, 06/11): mientras siga puesto, a un tutor no se le
// manda; su correo lo cambia el superadmin. Ver `pedirCodigo`
// (users/cambio-de-correo.js).
import { conPantalla } from './modulosPantalla.js';

/** La clave del módulo en la pantalla y la variable del `.env`: la misma. */
export const CLAVE_CORREOS_A_TUTORES = 'CORREOS_A_TUTORES';

/** Lo que dice el servidor: levantado SOLO con `CORREOS_A_TUTORES=1`. */
export function correosATutoresEnElServidor(env = process.env) {
  return env[CLAVE_CORREOS_A_TUTORES] === '1';
}

/** true = el freno está puesto: a un tutor no le sale ningún correo. */
export function noEscribirATutores() {
  return !conPantalla(CLAVE_CORREOS_A_TUTORES, () => correosATutoresEnElServidor());
}
