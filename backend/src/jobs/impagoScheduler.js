import { logger } from '../shared/utils/logger.js';
import { vigilar } from './latido.js';
import { vuelta } from '../modules/impagos/impagos.service.js';

/**
 * Impago (CRM-ISEIE#1028, gemela de CRM#1439): cada hora, el aviso del día que vence una cuota, la suspensión
 * en Moodle a los días de margen y la reactivación al pagar.
 *
 * No hay interruptor en el .env: cada campus se enciende desde Finanzas › Impagos y
 * suspensiones («apagado» de serie). Con todos apagados, la vuelta no hace nada.
 * IMPAGO_DISABLED=1 la para entera; cada cuánto: IMPAGO_TICK_MS.
 */
const TICK_MS = parseInt(process.env.IMPAGO_TICK_MS || String(60 * 60 * 1000), 10);

export function startImpagoScheduler() {
  vigilar('impago', 'Impago: aviso del vencimiento, suspensión y reactivación', () => vuelta(), TICK_MS,
    { apagadaCon: 'IMPAGO_DISABLED', cadaCon: 'IMPAGO_TICK_MS', alArrancarMs: 5 * 60 * 1000 });
  logger.info({ tickMs: TICK_MS }, 'Impago: vuelta programada');
}
