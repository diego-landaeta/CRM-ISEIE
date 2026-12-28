import { logger } from '../shared/utils/logger.js';
import { query } from '../shared/config/db.js';
import { notifyUsers } from '../modules/notifications/notifications.service.js';
import { usaWhatsapp } from '../modules/whatsapp/roles.js';
import * as seguimiento from '../modules/whatsapp/seguimiento.model.js';
import { enMadrid } from './consultasResumenScheduler.js';
import { vigilar, horaDe } from './latido.js';

/**
 * El seguimiento de WhatsApp de cada mañana (CRM-ISEIE#1186, gemela de CRM#1572).
 *
 * A la hora fijada (de serie, las 7 de Madrid), para cada persona que usa el
 * WhatsApp del CRM y ha tenido chats con prospectos esta semana:
 *   1. deja escrito qué seguimientos de ayer se hicieron (`hecho_at`) y borra las
 *      fotos de más de 90 días;
 *   2. hace la foto de hoy (seguimiento.model.js · fotoDelDia), una sola vez;
 *   3. si hay algo que contestar o a quien volver a escribir, un aviso en la
 *      campana con el recuento y el enlace a la Cola del día. Sin correo.
 *
 * Si el servidor se reinicia a media mañana, la vuelta siguiente no repite nada:
 * la foto del día ya está y el aviso solo sale con la foto recién hecha.
 *
 * Se apaga con WHATSAPP_SEGUIMIENTO_DISABLED=1 o desde la pantalla de tareas; la
 * hora, con WHATSAPP_SEGUIMIENTO_HORA o desde la misma pantalla.
 */

const horaDelSeguimiento = () => horaDe('whatsapp_seguimiento', 'WHATSAPP_SEGUIMIENTO_HORA', 7);
const TICK_MS = parseInt(process.env.WHATSAPP_SEGUIMIENTO_TICK_MS || String(15 * 60 * 1000), 10);

/** La vuelta de un día: fotos y avisos de todos. Devuelve el recuento para el registro. */
export async function seguimientoDelDia(ahora = new Date()) {
  const cerrado = await seguimiento.cerrarDias({ ahora });
  const ids = await seguimiento.personasConChats({ ahora });
  if (!ids.length) return { personas: 0, avisadas: 0, ...cerrado };

  const { rows: personas } = await query(
    'SELECT id, role, active FROM users WHERE id = ANY($1::int[]) AND active', [ids]);
  let avisadas = 0;
  let fotos = 0;
  for (const u of personas) {
    try {
      if (!(await usaWhatsapp(u))) continue;
      const foto = await seguimiento.fotoDelDia(u.id, { ahora });
      if (!foto.creada) continue;
      fotos += 1;
      const { resumen } = await seguimiento.lista(u.id, foto.fecha);
      const total = resumen.contestar + resumen.volver_a_escribir;
      if (!total) continue;
      const partes = [];
      if (resumen.contestar) partes.push(`${resumen.contestar} ${resumen.contestar === 1 ? 'espera' : 'esperan'} tu respuesta`);
      if (resumen.volver_a_escribir) partes.push(`a ${resumen.volver_a_escribir} toca volver a escribir`);
      await notifyUsers({
        targetUserIds: [u.id],
        type: 'whatsapp_seguimiento',
        title: `Tienes ${total} ${total === 1 ? 'seguimiento' : 'seguimientos'} de WhatsApp para hoy`,
        message: `${partes.join(' y ')}. Están en la Cola del día, por orden.`,
        link_path: '/leads/cola?seguimiento=1',
        metadata: { fecha: foto.fecha, ...resumen },
      });
      avisadas += 1;
    } catch (err) {
      // Una persona que falla no para a las demás.
      logger.warn({ err: err.message, userId: u.id }, 'whatsapp: seguimiento del día de una persona falló');
    }
  }
  return { personas: personas.length, fotos, avisadas, ...cerrado };
}

let hecho = null;

async function vuelta() {
  const ahora = new Date();
  const { hora, dia } = enMadrid(ahora);
  if (hora < horaDelSeguimiento() || hecho === dia) return null;
  hecho = dia;
  const r = await seguimientoDelDia(ahora);
  logger.info(r, 'whatsapp: seguimiento del día');
  return r;
}

export function startWhatsappSeguimientoScheduler() {
  vigilar('whatsapp_seguimiento', 'WhatsApp: seguimiento del día de cada comercial', vuelta, TICK_MS, {
    apagadaCon: 'WHATSAPP_SEGUIMIENTO_DISABLED',
    cadaCon: 'WHATSAPP_SEGUIMIENTO_TICK_MS',
    horas: [{ con: 'WHATSAPP_SEGUIMIENTO_HORA', defecto: 7, etiqueta: 'Hora de la lista de seguimiento' }],
  });
}
