import { vigilar } from './latido.js';
import { borrarPagadas } from '../modules/horas/horas.borrado.js';
import { borradoActivo } from '../modules/horas/interruptor.js';

const TICK_MS = 24 * 60 * 60 * 1000;

/** Una vez al día, las capturas de los meses pagados (#1329). Apagado de serie: HORAS_BORRADO_ACTIVO. */
export function startHorasBorradoScheduler() {
  vigilar('horas_borrado', 'Control de horas: borrar capturas de meses pagados', () => borrarPagadas(), TICK_MS,
    { alArrancarMs: 10 * 60 * 1000, modulo: { clave: 'HORAS_BORRADO_ACTIVO', encendido: () => borradoActivo() } });
}
