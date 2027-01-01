import { completarReversiones } from '../modules/certifex/certifex.revertir.js';
import { config } from '../modules/certifex/certifex.cliente.js';
import { vigilar } from './latido.js';

/**
 * Diplomas revertidos (#351): lo que Certifex revirtió y el CRM no llegó a apuntar (se cortó la
 * respuesta, o la base del CRM falló justo después) se apunta aquí, con lo que dice Certifex.
 * Antes lo hacía la carga de «Diplomas»; un GET no escribe, así que va en su tarea. Cada 10
 * minutos. Se apaga con CERTIFEX_REVERSIONES_DISABLED=1 (o desde Módulos y tareas programadas).
 *
 * Sin Certifex conectado la vuelta no hace nada. Se programa siempre (CRM#1206): la conexión
 * se pone desde Integraciones › Certifex, y en cuanto se guarda la tarea empieza sola, sin
 * reiniciar el servidor.
 */

const CADA_MS = parseInt(process.env.CERTIFEX_REVERSIONES_TICK_MS || String(10 * 60 * 1000), 10);

export function startCertifexReversionesScheduler() {
  vigilar('certifex_reversiones', 'Diplomas revertidos: apuntar en el CRM lo que falte',
    async () => (config() ? completarReversiones() : { sinCertifex: true }), CADA_MS,
    { apagadaCon: 'CERTIFEX_REVERSIONES_DISABLED', cadaCon: 'CERTIFEX_REVERSIONES_TICK_MS', alArrancarMs: 2 * 60 * 1000 });
}
