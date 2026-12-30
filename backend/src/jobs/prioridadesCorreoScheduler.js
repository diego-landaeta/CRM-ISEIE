/**
 * «Tus prioridades de hoy» por correo (Diego, 29/12/2026): cada día, antes de las
 * 8:00 de Venezuela, el orden que ha dejado Claude en la Cola del día.
 *
 * Lo manda el CRM, no Claude: su conexión sigue sin poder enviar nada.
 *
 *   · Gestoras, desde PRIORIDADES_HORA y en cuanto su orden está terminado.
 *   · Dirección, desde PRIORIDADES_DIRECCION_HORA: más tarde, para que quien
 *     lleva varias empresas las reciba juntas.
 *
 * TERMINADO: Claude guarda por tandas. Con algo guardado hace menos de
 * MARGEN_MIN se espera a la vuelta siguiente, para no mandar media lista.
 *
 * Sin orden de hoy no hay correo, y pasadas las 8:00 de Venezuela tampoco: un
 * «empieza por aquí» a media jornada ya no sirve. La clave lleva el día, así que
 * un reinicio no lo repite.
 */
import { logger } from '../shared/utils/logger.js';
import { query } from '../shared/config/db.js';
import { sendEmail } from '../shared/services/brevo.service.js';
import { vigilar, horaDe } from './latido.js';
import { correoPrioridadesGestora, correoPrioridadesDireccion } from './correosDelEquipo.js';

export const AVISO = 'prioridades_de_hoy';
export const MARGEN_MIN = 20;
const LIMITE_VENEZUELA = 8;
const TICK_MS = parseInt(process.env.PRIORIDADES_TICK_MS || String(10 * 60 * 1000), 10);
const AL_ARRANCAR_MS = parseInt(process.env.AVISOS_AL_ARRANCAR_MS || String(60 * 1000), 10);

const horaGestoras = () => horaDe('prioridades_correo', 'PRIORIDADES_HORA', 7);
const horaDireccion = () => horaDe('prioridades_correo', 'PRIORIDADES_DIRECCION_HORA', 11);

const horaEn = (zona, d) => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: zona }).format(d));
export const antesDeLasOchoDeVenezuela = (ahora) => horaEn('America/Caracas', ahora) < LIMITE_VENEZUELA;
const diaDeMadrid = (d) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });

/** Las gestoras con orden de hoy ya terminado. `user_id` es de quién es la lista. */
export async function gestorasListas(dia) {
  const { rows } = await query(
    `SELECT u.id, u.nombre, u.email, u.role
       FROM users u
       JOIN lead_prioridad_ia pi ON pi.user_id = u.id AND pi.fecha = $1::date
      WHERE u.active AND u.email IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM avisos_apagados a WHERE a.user_id = u.id AND a.aviso = $2)
      GROUP BY u.id
     HAVING max(pi.updated_at) < NOW() - make_interval(mins => $3)
      ORDER BY u.nombre`, [dia, AVISO, MARGEN_MIN]);
  return rows;
}

/** Dirección, solo si hoy hay algo y nadie lo está guardando todavía. */
export async function direccionLista(dia) {
  const { rows } = await query(
    `SELECT u.id, u.nombre, u.email, u.role
       FROM users u
      WHERE u.active AND u.email IS NOT NULL AND u.role IN ('admin', 'superadmin')
        AND NOT EXISTS (SELECT 1 FROM avisos_apagados a WHERE a.user_id = u.id AND a.aviso = $2)
        AND (SELECT max(updated_at) FROM lead_prioridad_ia WHERE fecha = $1::date) < NOW() - make_interval(mins => $3)
      ORDER BY u.nombre`, [dia, AVISO, MARGEN_MIN]);
  return rows;
}

// Ya resueltos hoy en este proceso: armar el correo cuesta varias consultas y no
// hay que repetirlas cada diez minutos. Tras un reinicio lo impide la clave.
const hechos = new Set();
export const _olvidar = () => hechos.clear();

async function mandar(gente, arma, dia, para) {
  let mandados = 0;
  for (const clave of hechos) if (!clave.endsWith(dia)) hechos.delete(clave);
  for (const persona of gente) {
    const clave = `${AVISO}-${para}-${persona.id}-${dia}`;
    if (hechos.has(clave)) continue;
    try {
      const correo = await arma(persona, dia);
      if (!correo) continue;
      const r = await sendEmail({
        to: persona.email, subject: correo.asunto, htmlContent: correo.html,
        tags: ['recordatorio', 'prioridades-de-hoy'],
        clave,
      });
      if (r?.sent) mandados += 1;
      if (r?.sent || r?.repetido) hechos.add(clave);
    } catch (err) {
      // Que falle el de una persona no puede dejar sin aviso a las demás.
      logger.error({ err: err.message, userId: persona.id }, 'Fallo mandando las prioridades de hoy');
    }
  }
  return mandados;
}

let corriendo = false;

export async function vuelta(ahora = new Date()) {
  if (corriendo || !antesDeLasOchoDeVenezuela(ahora)) return null;
  const hora = ahora.getHours();
  if (hora < horaGestoras()) return null;
  corriendo = true;
  try {
    const dia = diaDeMadrid(ahora);
    const gestoras = await mandar(await gestorasListas(dia), correoPrioridadesGestora, dia, 'gestora');
    const direccion = hora >= horaDireccion()
      ? await mandar(await direccionLista(dia), correoPrioridadesDireccion, dia, 'direccion') : 0;
    if (gestoras || direccion) logger.info({ gestoras, direccion, dia }, 'Prioridades de hoy');
    return { gestoras, direccion };
  } catch (err) {
    logger.error({ err: err.message }, 'Fallo en el correo de prioridades');
    return null;
  } finally {
    corriendo = false;
  }
}

export function startPrioridadesCorreoScheduler() {
  vigilar('prioridades_correo', 'Prioridades de hoy por correo', () => vuelta(), TICK_MS, {
    apagadaCon: 'PRIORIDADES_CORREO_DISABLED', cadaCon: 'PRIORIDADES_TICK_MS',
    horas: [
      { con: 'PRIORIDADES_HORA', defecto: 7, etiqueta: 'Desde qué hora, a las gestoras' },
      { con: 'PRIORIDADES_DIRECCION_HORA', defecto: 11, etiqueta: 'Desde qué hora, a dirección' },
    ],
    alArrancarMs: AL_ARRANCAR_MS,
  });
}
