import { vigilar, horaDe } from './latido.js';
import { INTERRUPTOR, revisionActiva } from '../modules/revision-formularios/revision-formularios.config.js';
import { pasadaDelDia } from '../modules/revision-formularios/revision-formularios.service.js';

/**
 * La revisión diaria de los formularios de las webs, a partir de las 7:00 de Madrid.
 * Da la vuelta cada 15 minutos, pero solo hay una pasada por día (en la base): un
 * reinicio no la repite y, si a su hora estaba parado, se hace al volver.
 */
const TICK_MS = 15 * 60 * 1000;
const horaDeMadrid = (d) => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Madrid' }).format(d));

export async function vuelta(ahora = new Date()) {
  if (horaDeMadrid(ahora) < horaDe('revision_formularios', 'REVISION_FORMULARIOS_HORA', 7)) return null;
  return pasadaDelDia(ahora);
}

export function startRevisionFormulariosJob() {
  vigilar('revision_formularios', 'Revisión diaria de los formularios de las webs', () => vuelta(), TICK_MS, {
    frase: 'Una vez al día mira si algún envío de las webs se ha quedado sin entrar y avisa por correo solo si hay algo nuevo.',
    horas: [{ con: 'REVISION_FORMULARIOS_HORA', defecto: 7, etiqueta: 'Desde qué hora' }],
    modulo: { clave: INTERRUPTOR, encendido: () => revisionActiva() },
    alArrancarMs: 5 * 60 * 1000,
  });
}
