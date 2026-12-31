import { logger } from '../shared/utils/logger.js';
import { procesarPendientes } from '../modules/automatizaciones/automatizaciones.service.js';
import { vigilar } from './latido.js';

/**
 * Automatizaciones propias (CRM#1714): los reintentos de las respuestas que no
 * salieron (1, 5 y 15 minutos; la cola vive en la base). Se apaga con
 * AUTOMATIZACIONES_DISABLED=1: el primer envío sigue saliendo.
 */
const TICK_MS = parseInt(process.env.AUTOMATIZACIONES_TICK_MS || String(60 * 1000), 10);

async function vuelta() {
  try {
    const r = await procesarPendientes();
    if (r.intentados) logger.info(r, 'Automatizaciones: reintentos');
    return r;
  } catch (err) {
    // Sin la migración las tablas no existen: se avisa y se espera a la próxima.
    logger.warn({ err: err.message }, 'Automatizaciones: no se pudieron revisar los reintentos');
    return null;
  }
}

export function startAutomatizacionesScheduler() {
  vigilar('automatizaciones', 'Automatizaciones: reintentos', vuelta, TICK_MS, { apagadaCon: 'AUTOMATIZACIONES_DISABLED', cadaCon: 'AUTOMATIZACIONES_TICK_MS' });
  logger.info({ tickMs: TICK_MS }, 'Reintentos de las automatizaciones iniciados');
}
