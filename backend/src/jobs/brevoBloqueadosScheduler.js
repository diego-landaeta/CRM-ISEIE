import { logger } from '../shared/utils/logger.js';
import { bloqueadosActivo } from '../shared/services/brevo-bloqueados.service.js';
import { revisar } from '../modules/users/brevo-bloqueos.js';
import { vigilar } from './latido.js';

/**
 * Cada 6 horas: ¿Brevo tiene bloqueado el correo de alguien del equipo?
 *
 * Caso real (ISEIE, 17/11/2026): una gestora pasó tres semanas sin recibir
 * ningún aviso del CRM porque Brevo bloqueó su dirección tras un rebote duro, y
 * nadie se enteró. La lógica está en `modules/users/brevo-bloqueos.js`.
 *
 * Interruptor: `BREVO_BLOQUEADOS_ACTIVO=true`. Apagada de serie: entonces la
 * tarea ni arranca y nada pregunta a Brevo.
 */

const TICK_MS = parseInt(process.env.BREVO_BLOQUEADOS_TICK_MS || String(6 * 60 * 60 * 1000), 10);

export function startBrevoBloqueadosScheduler() {
  // Siempre programada; con BREVO_BLOQUEADOS_ACTIVO apagado no da la vuelta ni
  // pregunta a Brevo, y al encenderlo en la pantalla vuelve sola (CRM#1276).
  // La primera vuelta a los 10 minutos del arranque, no a las 6 horas: tras un
  // despliegue se quiere saber pronto. Los avisos no se repiten (van por bloqueo).
  vigilar('brevo_bloqueados', 'Correos del equipo bloqueados en Brevo', revisar, TICK_MS, {
    cadaCon: 'BREVO_BLOQUEADOS_TICK_MS', alArrancarMs: 10 * 60 * 1000,
    modulo: { clave: 'BREVO_BLOQUEADOS_ACTIVO', encendido: () => bloqueadosActivo() },
  });
  logger.info({ tickMs: TICK_MS, encendida: bloqueadosActivo() }, 'Vigilancia de correos bloqueados en Brevo programada');
  return bloqueadosActivo();
}
