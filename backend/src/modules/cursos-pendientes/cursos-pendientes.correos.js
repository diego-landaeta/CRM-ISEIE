import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { sendEmail } from '../../shared/services/brevo.service.js';
import { correo, parrafo, boton, nota, esc, enlace } from '../../shared/services/email-plantilla.service.js';
import { notifyUsers } from '../notifications/notifications.service.js';
import { noEscribirATutores } from '../../shared/config/frenoTutores.js';
import { ajusteDelCampus } from '../../shared/config/moodleAjustesCampus.js';

/**
 * Los correos de «Cursos pendientes» (#336): la tutora y el admin se enteran sin
 * tener que abrir el CRM. Salen DETRÁS de la notificación de campana, la misma
 * frase con el mismo enlace, para que las dos vías no se contradigan.
 *
 *   · Apagados por defecto (CURSOS_PENDIENTES_CORREOS_ACTIVOS=true los enciende),
 *     como los de tareas: con el interruptor apagado se arma el correo y se
 *     registra, pero no se llama a Brevo.
 *   · A tutores y tutores redactores, nada mientras siga el freno de los
 *     tutores (CORREOS_A_TUTORES sin poner): solo la campana (#770).
 *   · Cada persona los apaga con el aviso `cursos_pendientes` (avisos_apagados).
 *   · Cada correo lleva clave de idempotencia: un reintento o un reinicio no lo
 *     manda dos veces.
 *   · Un fallo de correo nunca rompe la notificación ni el aviso del job.
 */

export const AVISO_CURSOS_PENDIENTES = 'cursos_pendientes';

/**
 * ¿Salen también por correo? En ese campus, lo de Integraciones › Moodle › «Ajustes del
 * campus» (CRM-ISEIE#840); si no, CURSOS_PENDIENTES_CORREOS_ACTIVOS=true/1 del `.env`; si
 * tampoco, no (solo la campana). Sin campus, lo del servidor.
 */
export const correosActivos = (projectId = null, env = process.env) => ajusteDelCampus('CURSOS_PENDIENTES_CORREOS_ACTIVOS', projectId, env) === true;

/**
 * A quién le llega: activos, con correo y sin el aviso apagado. Y, mientras
 * siga puesto el freno de los tutores (noEscribirATutores(), desde el 15/09), a
 * nadie que sea tutor o tutor redactor, sea su rol principal o uno añadido
 * (#770). Les queda la campana; el correo, cuando se levante el freno.
 */
async function conCorreo(userIds) {
  if (!userIds?.length) return [];
  const { rows } = await query(
    `SELECT u.id, u.nombre, u.email
       FROM users u
      WHERE u.id = ANY($1::int[]) AND u.active AND u.email IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM avisos_apagados a WHERE a.user_id = u.id AND a.aviso = $2)
        AND NOT ($3::boolean AND (u.role::text IN ('tutor', 'tutor_redactor')
                                  OR COALESCE(u.roles_extra, '{}')::text[] && ARRAY['tutor', 'tutor_redactor']))`,
    [userIds, AVISO_CURSOS_PENDIENTES, noEscribirATutores()]
  );
  return rows;
}

/** El correo, armado. Separado del envío para poder probarlo sin Brevo. */
export function armarCorreo({ persona, titulo, mensaje, link_path, marca = null }) {
  const { htmlContent, textContent } = correo({
    proyecto: marca || {},
    titulo,
    saludo: persona.nombre,
    resumen: mensaje,
    bloques: [
      nota(`<strong>${esc(titulo)}</strong><br>${esc(mensaje)}`),
      link_path ? boton({ texto: 'Abrir Cursos pendientes', url: enlace(link_path) }) : null,
      parrafo('<span style="font-size:13px;color:#71717a">Puedes apagar estos avisos en «Mis preferencias».</span>'),
    ],
  });
  return { asunto: titulo, htmlContent, textContent };
}

/**
 * Notifica en la campana y, si toca, por correo. Mismo contrato que `notifyUsers`
 * más `clave` (prefijo de idempotencia del correo) y `project_id` (la marca).
 */
export async function notificar({ clave = null, project_id = null, ...notificacion }) {
  const fila = await notifyUsers(notificacion);
  try {
    const personas = await conCorreo(notificacion.targetUserIds);
    for (const persona of personas) {
      const c = armarCorreo({ persona, titulo: notificacion.title, mensaje: notificacion.message || '', link_path: notificacion.link_path });
      if (!correosActivos(project_id)) {
        logger.info({ to: persona.email, subject: c.asunto, clave }, 'Correo de cursos pendientes registrado sin enviar (CURSOS_PENDIENTES_CORREOS_ACTIVOS apagado)');
        continue;
      }
      await sendEmail({
        to: [{ email: persona.email, name: persona.nombre }],
        subject: c.asunto, htmlContent: c.htmlContent, textContent: c.textContent,
        tags: ['cursos-pendientes', notificacion.type],
        clave: clave ? `${clave}-${persona.id}` : null,
        projectId: project_id,
      });
    }
  } catch (err) {
    logger.warn({ err: err.message, type: notificacion.type }, 'Cursos pendientes: el correo falló (la notificación sí salió)');
  }
  return fila;
}
