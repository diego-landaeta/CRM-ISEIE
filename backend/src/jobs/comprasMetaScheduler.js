import { logger } from '../shared/utils/logger.js';
import { vigilar } from './latido.js';
import { vuelta } from '../modules/compras-meta/compras-meta.service.js';

/**
 * Las compras cobradas, a Meta: cada hora. Cada campus se enciende desde Meta Ads ›
 * Configuración (apagado de serie); con todos apagados, la vuelta no hace nada.
 * COMPRAS_META_DISABLED=1 la para entera; cada cuánto: COMPRAS_META_TICK_MS.
 */
const TICK_MS = parseInt(process.env.COMPRAS_META_TICK_MS || String(60 * 60 * 1000), 10);

export function startComprasMetaScheduler() {
  vigilar('compras_meta', 'Meta: enviar las compras cobradas', () => vuelta(), TICK_MS,
    { apagadaCon: 'COMPRAS_META_DISABLED', cadaCon: 'COMPRAS_META_TICK_MS' });
  logger.info({ tickMs: TICK_MS }, 'Compras a Meta: vuelta programada');
}
