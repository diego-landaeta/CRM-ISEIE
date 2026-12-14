import { AppError } from '../utils/AppError.js';

/**
 * Las rutas de un módulo que se enciende y se apaga (CRM#1276, segunda parte).
 *
 * Antes, un módulo apagado no se montaba al arrancar: para encenderlo había
 * que cambiar el `.env` y reiniciar. Ahora se monta siempre y esto mira el
 * interruptor en CADA petición: apagado, 404 como si no existiera (igual que
 * antes), y en cuanto se enciende en Configuración › Módulos y tareas
 * programadas, contesta, sin reiniciar.
 *
 * @param {() => boolean} encendido  p. ej. `tareasActivas` o `monitaskActivo`
 * @param {{ siFalla?: boolean }} [opciones]  qué suponer si el interruptor
 *   falla: encendido de serie (no esconder nada por un error), APAGADO en lo
 *   que mueve dinero (CRM#1299, revisión de Diego; `siFallaDe` en soloEnPruebas.js).
 */
export function soloConModulo(encendido, { siFalla = true } = {}) {
  return function comprobarModulo(_req, _res, next) {
    let si = siFalla;
    try { si = !!encendido(); } catch { si = siFalla; }
    if (!si) return next(new AppError('No encontrado', 404, 'NOT_FOUND'));
    return next();
  };
}
