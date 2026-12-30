import { conPantalla } from '../../shared/config/modulosPantalla.js';

/**
 * El interruptor del control de horas (#1329). APAGADO DE SERIE en todas partes:
 * hasta que alguien pone `HORAS_ACTIVO=1` (o lo enciende en la pantalla de
 * módulos), todas las rutas de /api/horas contestan 404.
 */
export function horasActivas(env = process.env) {
  return conPantalla('HORAS_ACTIVO', () => env.HORAS_ACTIVO === '1' || env.HORAS_ACTIVO === 'true');
}
