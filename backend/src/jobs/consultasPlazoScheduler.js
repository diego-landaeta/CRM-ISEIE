import { revisarPlazos } from '../modules/consultas/consultas.plazos.js';
import { revisarTutoresInactivos } from '../modules/consultas/consultas.tutorInactivo.js';
import { logger } from '../shared/utils/logger.js';
import { vigilar } from './latido.js';

/**
 * Los plazos de las consultas (#190, decisión 4): recordatorio al tutor cuando
 * una consulta se acerca al plazo y aviso a administración cuando se pasa.
 * Cada 15 minutos. Se apaga con CONSULTAS_PLAZO_DISABLED=1.
 *
 * Detrás, el aviso de tutores inactivos (#1019): solo lee la base (la última
 * entrada a Moodle la apunta la vuelta diaria de alumnos), así que se retira
 * en cuanto el tutor responde. Un fallo suyo no tumba los plazos.
 */

const CADA_MS = parseInt(process.env.CONSULTAS_PLAZO_TICK_MS || String(15 * 60 * 1000), 10);

export async function vueltaDePlazos() {
  const plazos = await revisarPlazos();
  // Solo cifras, en plano: el latido las enseña tal cual.
  let t;
  try {
    t = await revisarTutoresInactivos();
  } catch (err) {
    logger.warn({ err: err.message }, 'Consultas: el aviso de tutores inactivos ha fallado');
    t = { errores: 1 };
  }
  return {
    ...plazos,
    tutoresInactivosAvisados: t.avisados || 0,
    tutoresInactivosRetirados: t.retirados || 0,
    tutoresInactivosErrores: t.errores || 0,
  };
}

export function startConsultasPlazoScheduler() {
  vigilar('consultas_plazo', 'Recordatorios y avisos de plazo de las consultas', vueltaDePlazos, CADA_MS, { apagadaCon: 'CONSULTAS_PLAZO_DISABLED', cadaCon: 'CONSULTAS_PLAZO_TICK_MS', alArrancarMs: 2 * 60 * 1000 });
}
