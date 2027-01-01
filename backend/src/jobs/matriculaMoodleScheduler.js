import { logger } from '../shared/utils/logger.js';
import { vuelta } from '../modules/matricula-moodle/matricula-moodle.service.js';
import { activa } from '../modules/matricula-moodle/matricula-moodle.config.js';
import { vigilar } from './latido.js';

/**
 * Matrícula automática en Moodle (#767) · el trabajo de cada hora.
 *
 * Coge las matrículas cuyo momento ya llegó (el día anterior al inicio, o al
 * pagar si no hay fecha) y, desde la fase 2 (#455), las hace en Moodle con el
 * plugin del campus. Sin el plugin conectado, las deja «listas» avisando a
 * administración, como en la fase 1; si falta algo, las reintenta.
 *
 * No arranca si MATRICULA_MOODLE_ACTIVA está apagado.
 */
const TICK_MS = parseInt(process.env.MATRICULA_MOODLE_TICK_MS || String(60 * 60 * 1000), 10);

async function tick() {
  try {
    const r = await vuelta();
    if (r.revisadas) logger.info(r, 'Matrícula Moodle: una vuelta');
    return r;
  } catch (err) {
    logger.error({ err: err.message }, 'Matrícula Moodle: fallo en la vuelta');
    return null;
  }
}

export function startMatriculaMoodleScheduler() {
  // CRM-ISEIE#840: se enciende campus a campus desde la pantalla, sin reiniciar. Por eso
  // la tarea arranca siempre y es cada vuelta (`vuelta()`) la que no hace nada, ni una
  // consulta, si no va en ningún campus.
  if (!activa()) logger.info('Matrícula automática en Moodle: apagada por ahora en todos los campus (se enciende en Integraciones › Moodle)');
  vigilar('matricula_moodle', 'Matrícula automática en Moodle (cada hora)', tick, TICK_MS, { cadaCon: 'MATRICULA_MOODLE_TICK_MS' });
  logger.info({ tickMs: TICK_MS }, 'Matrícula automática en Moodle iniciada');
}
