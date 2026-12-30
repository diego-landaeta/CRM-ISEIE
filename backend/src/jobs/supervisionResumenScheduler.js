import { enviarResumenes, horaDelResumen } from '../modules/tutores/tutor.supervisionResumen.js';
import { enMadrid } from './consultasResumenScheduler.js';
import { vigilar } from './latido.js';

/**
 * El resumen semanal al supervisor de tutores (CRM-ISEIE#877, gemela de CRM#1259): los lunes por la mañana, lo
 * atrasado de cada tutor de sus campus (tutores/tutor.supervisionResumen.js).
 *
 * Una vez por lunes, desde su hora de Madrid. La clave de cada correo lleva el lunes, así
 * que ni un reinicio el mismo día lo repite. El correo solo sale con su interruptor
 * encendido (Módulos y tareas programadas; el .env, SUPERVISION_RESUMEN_CORREOS_ACTIVOS,
 * de serie); la tarea se apaga con
 * SUPERVISION_RESUMEN_DISABLED=1 o desde la pantalla de tareas programadas.
 */

const TICK_MS = parseInt(process.env.SUPERVISION_RESUMEN_TICK_MS || String(30 * 60 * 1000), 10);

let hecho = null;

async function vuelta(hoy = new Date()) {
  const { diaSemana, hora, dia } = enMadrid(hoy);
  if (diaSemana !== 1 || hora < horaDelResumen() || hecho === dia) return null;
  hecho = dia;
  // Si la vuelta entera falla (la base caída), se reintenta en la siguiente: la clave del
  // lunes evita repetir a quien ya le llegó.
  try {
    return await enviarResumenes({ ahora: hoy });
  } catch (err) {
    hecho = null;
    throw err;
  }
}

export function startSupervisionResumenScheduler() {
  vigilar('supervision_resumen', 'Resumen semanal de tutores al supervisor', () => vuelta(), TICK_MS, {
    apagadaCon: 'SUPERVISION_RESUMEN_DISABLED', cadaCon: 'SUPERVISION_RESUMEN_TICK_MS', alArrancarMs: 2 * 60 * 1000,
    horas: [{ con: 'SUPERVISION_RESUMEN_HORA', defecto: 8, etiqueta: 'Hora del resumen (los lunes)' }],
  });
}

export const _internos = { vuelta, olvidar: () => { hecho = null; } };
