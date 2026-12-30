import { logger } from '../shared/utils/logger.js';
import { vigilar } from './latido.js';
import { prepararYMandar, recordar } from '../modules/facturas-colaborador/facturas.service.js';
import { programadas, PRIMER_DIA, ULTIMO_DIA } from '../modules/facturas-colaborador/envio-mes.js';
import { deModulo } from '../shared/config/soloEnPruebas.js';

/**
 * Facturas de colaboradores (#202): el correo del mes y el recordatorio.
 *
 *   - El último día del mes, a las 10:00 de Madrid: se prepara el mes y a cada
 *     colaborador activo le sale un enlace por empresa.
 *   - El día 5, a la misma hora: recordatorio a quien no ha subido la del mes
 *     anterior.
 *
 * Desde la pantalla («Envío del mes») cada empresa puede poner otra fecha y hora,
 * o dejar a alguien fuera ese mes.
 *
 * Como los demás avisos: se mira la hora en cada vuelta en vez de programar una
 * hora exacta. Repetir una vuelta no duplica nada: preparar el mes no crea filas
 * que ya existen, y el recordatorio no se repite a quien ya lo tiene.
 *
 * Los correos salen solo con FACTURAS_COLABORADOR_CORREOS_ACTIVOS encendido;
 * apagado, el mes se prepara igual y administración lo ve «sin enviar».
 */

const HORA = 10;
const TICK_MS = 10 * 60 * 1000;

/** Año, mes, día y hora en Madrid (el servidor está en UTC). */
export function enMadrid(ahora = new Date()) {
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(ahora).map((p) => [p.type, p.value]));
  return { anio: Number(partes.year), mes: Number(partes.month), dia: Number(partes.day), hora: Number(partes.hour) };
}

const primerDia = (anio, mes) => `${anio}-${String(mes).padStart(2, '0')}-01`;
const diasDelMes = (anio, mes) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();

export async function runFacturasColaborador({ ahora = new Date() } = {}) {
  const { anio, mes, dia, hora } = enMadrid(ahora);
  // Desde las 10:00 y no solo en la vuelta de las 10: si el proceso se reinicia
  // a las 10:30, la siguiente vuelta lo hace igual. Repetirlo no duplica nada.
  const enPlazo = dia >= PRIMER_DIA || dia <= ULTIMO_DIA;
  const anterior = mes === 1 ? primerDia(anio - 1, 12) : primerDia(anio, mes - 1);
  const periodo = dia <= ULTIMO_DIA ? anterior : primerDia(anio, mes);
  // Las empresas con su propia fecha (pantalla «Envío del mes»): las que ya tocan
  // salen aunque no sea el último día ni las 10:00; las que no, esperan.
  const puestas = enPlazo ? await programadas(periodo) : [];
  const yaTocan = puestas.filter((p) => p.enviar_at <= ahora).map((p) => p.issuer_id);
  const esperan = puestas.filter((p) => p.enviar_at > ahora).map((p) => p.issuer_id);
  const deSiempre = hora >= HORA && (dia === diasDelMes(anio, mes) || dia <= ULTIMO_DIA);

  if (!deSiempre && yaTocan.length) {
    const r = await prepararYMandar(periodo, { solo: yaTocan });
    if (r.preparados || r.mandados) logger.info({ ...r, empresas: yaTocan }, 'Facturas de colaboradores: enviado en la fecha puesta');
    return { tarea: 'programado', ...r };
  }
  if (hora < HORA) return { omitido: 'fuera de hora' };

  if (deSiempre) {
    const r = await prepararYMandar(periodo, esperan.length ? { menos: esperan } : {});
    const tarea = dia <= ULTIMO_DIA ? 'recuperar' : 'mes';
    if (tarea === 'mes' || r.preparados || r.mandados) {
      logger.info(r, tarea === 'mes' ? 'Facturas de colaboradores: mes preparado' : 'Facturas de colaboradores: mes anterior recuperado');
    }
    return { tarea, ...r };
  }
  if (dia === 5) {
    const r = await recordar(anterior);
    logger.info(r, 'Facturas de colaboradores: recordatorio');
    return { tarea: 'recordatorio', ...r };
  }
  return { omitido: 'no toca hoy' };
}

export function startFacturasColaboradorScheduler() {
  vigilar('facturas_colaborador', 'Facturas de colaboradores: correo del mes y recordatorio',
    () => runFacturasColaborador(), TICK_MS, { modulo: deModulo('FACTURAS_COLABORADOR_EN_PRODUCCION') });
}
