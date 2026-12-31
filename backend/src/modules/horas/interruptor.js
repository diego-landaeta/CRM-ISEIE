import { conPantalla } from '../../shared/config/modulosPantalla.js';

/**
 * El interruptor del control de horas (#1329). APAGADO DE SERIE en todas partes:
 * hasta que alguien pone `HORAS_ACTIVO=1` (o lo enciende en la pantalla de
 * módulos), todas las rutas de /api/horas contestan 404.
 */
export function horasActivas(env = process.env) {
  return conPantalla('HORAS_ACTIVO', () => env.HORAS_ACTIVO === '1' || env.HORAS_ACTIVO === 'true');
}

/**
 * El borrado de capturas de meses pagados, con su propio interruptor y APAGADO DE
 * SERIE. Con el control de horas apagado, tampoco borra.
 */
export function borradoActivo(env = process.env) {
  return horasActivas(env)
    && conPantalla('HORAS_BORRADO_ACTIVO', () => env.HORAS_BORRADO_ACTIVO === '1' || env.HORAS_BORRADO_ACTIVO === 'true');
}
