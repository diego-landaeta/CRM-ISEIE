import { asignarPorElApunte } from '../modules/zadarma/zadarma.model.js';
import { vigilar } from './latido.js';

/**
 * Las llamadas hechas fuera del botón del CRM, con su gestora (tarea 183): cada diez
 * minutos se mira quién apuntó la llamada en la ficha y se le asigna.
 */
const TICK_MS = 10 * 60 * 1000;

export function startZadarmaAsignarScheduler() {
  vigilar('zadarma_asignar', 'Zadarma: de quién es cada llamada', async () => ({ asignadas: await asignarPorElApunte() }), TICK_MS, {
    frase: 'Asigna las llamadas sin gestora a quien las apuntó en la ficha del prospecto.',
    alArrancarMs: 4 * 60 * 1000,
  });
}
