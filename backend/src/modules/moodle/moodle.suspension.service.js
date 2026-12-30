import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { alumnoDelCampus, llamar, MoodleError } from '../../shared/services/moodle.client.js';
import { conexionDelCampus } from '../tutores/tutor.campus.js';
import { campusDelAlumno, olvidarAvances } from '../leads/avance-moodle.js';

/**
 * SUSPENDER A MANO a un alumno en Moodle, por algo que no es una cuota (eso es
 * `impagos`, que suspende y reactiva solo). Con el plugin `local_crm` 1.18.1.
 *
 * Suspende la cuenta entera de ESE campus. Nunca desmatricula ni borra: al reactivar,
 * sus cursos, notas y entregas están como estaban. Si la cuenta ya estaba suspendida,
 * no se la apropia. Y solo reactiva lo que suspendió desde aquí, si nadie le ha
 * cambiado el motivo en Moodle.
 */
const SUSPENDER = 'local_crm_suspender';
const MOTIVO = 'local_crm_motivo_suspension';

const cuenta = (conexion, moodleId) => alumnoDelCampus(conexion, { moodleId });
const pedirSuspender = async (conexion, userid) => llamar(conexion, SUSPENDER, { userid, suspender: 1, motivo: 'otro' });
const ponerMotivo = (conexion, userid, motivo) => llamar(conexion, MOTIVO, { userid, motivo });

function falloDeMoodle(err) {
  if (err instanceof MoodleError && ['SIN_FUNCION', 'PERMISO'].includes(err.codigo)) {
    return new AppError('El plugin de este campus aún no sabe suspender: hace falta la versión 1.18.1 de local_crm.', 409, 'PLUGIN_ANTIGUO');
  }
  if (err instanceof AppError) return err;
  return new AppError(`Moodle no ha podido hacerlo: ${err?.message || 'sin detalle'}`, 502, 'MOODLE');
}

export async function encendido(projectId) {
  const { rows } = await query('SELECT activo FROM moodle_suspension_ajustes WHERE project_id = $1', [projectId]);
  return rows[0]?.activo === true;
}

export async function ajustes(projectIds) {
  const { rows } = await query(
    `SELECT p.id AS project_id, p.nombre AS campus, COALESCE(a.activo, false) AS activo
       FROM projects p LEFT JOIN moodle_suspension_ajustes a ON a.project_id = p.id
      WHERE p.id = ANY($1::int[]) AND p.active
        AND EXISTS (SELECT 1 FROM project_integrations i WHERE i.project_id = p.id AND i.provider = 'moodle' AND i.active)
      ORDER BY p.nombre`, [projectIds]);
  return rows;
}

export async function guardarAjuste(projectId, activo, userId) {
  await query(
    `INSERT INTO moodle_suspension_ajustes (project_id, activo, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (project_id) DO UPDATE SET activo = EXCLUDED.activo, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [projectId, activo, userId]);
}

/** Por cada campus del alumno que deje `permitidos` (null = todos): si se puede y si está suspendido desde aquí. */
export async function delAlumno(lead, permitidos = null) {
  const campus = (await campusDelAlumno(lead)).filter((c) => !permitidos || permitidos.includes(c.id));
  const { rows } = await query(
    `SELECT s.project_id, s.motivo, s.suspendida_at, u.nombre AS por
       FROM moodle_suspensiones_manuales s LEFT JOIN users u ON u.id = s.suspendida_por
      WHERE s.lead_id = $1 AND s.estado = 'activa'`, [lead.id]);
  return Promise.all(campus.map(async (c) => {
    const s = rows.find((r) => Number(r.project_id) === c.id);
    return {
      projectId: c.id, campus: c.nombre, encendido: await encendido(c.id),
      suspension: s ? { motivo: s.motivo, desde: s.suspendida_at, por: s.por } : null,
    };
  }));
}

async function conexionDe(lead, projectId) {
  if (!(await campusDelAlumno(lead)).some((c) => c.id === projectId)) throw new AppError('El alumno no tiene ese campus', 404, 'NOT_FOUND');
  const conexion = await conexionDelCampus(projectId);
  if (!conexion || conexion.error) throw new AppError(conexion?.error || 'El campus no tiene Moodle conectado', 409, 'SIN_MOODLE');
  return conexion;
}

const cerrar = (id, estado, detalle, userId) => query(
  'UPDATE moodle_suspensiones_manuales SET estado = $2, detalle = $3, cerrada_por = $4, cerrada_at = NOW() WHERE id = $1',
  [id, estado, detalle ? detalle.slice(0, 300) : null, userId]);

export async function suspender({ lead, projectId, motivo, userId }) {
  if (!(await encendido(projectId))) throw new AppError('Suspender a mano está apagado en este campus.', 409, 'SUSPENSION_APAGADA');
  const correo = String(lead.email || '').trim();
  if (!correo) throw new AppError('El alumno no tiene correo: no se puede buscar en el campus.', 409, 'SIN_CORREO');
  const conexion = await conexionDe(lead, projectId);
  let u;
  try { u = await alumnoDelCampus(conexion, { correo }); } catch (err) { throw falloDeMoodle(err); }
  if (!u) throw new AppError('No hay ninguna cuenta en este campus con el correo del alumno.', 404, 'SIN_CUENTA');
  if (u.suspendido) throw new AppError('Su cuenta ya está suspendida en este campus. No se ha tocado.', 409, 'YA_SUSPENDIDA');

  // La línea va antes que Moodle: si algo se corta, consta quién lo pidió.
  let id;
  try {
    const { rows } = await query(
      `INSERT INTO moodle_suspensiones_manuales (project_id, lead_id, moodle_user_id, motivo, suspendida_por)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`, [projectId, lead.id, u.id, motivo, userId]);
    id = rows[0].id;
  } catch (err) {
    if (err.code !== '23505') throw err;
    throw new AppError('Ya consta como suspendido desde el CRM en este campus.', 409, 'YA_SUSPENDIDA');
  }

  let estado;
  try {
    estado = String((await pedirSuspender(conexion, u.id))?.estado || '');
  } catch (err) {
    // ¿Entró aunque no contestara? Se pregunta; si tampoco contesta, se queda abierta y dicho.
    let ahora = null;
    try { ahora = await cuenta(conexion, u.id); } catch { /* sin respuesta */ }
    if (!ahora) {
      await query('UPDATE moodle_suspensiones_manuales SET detalle = $2 WHERE id = $1', [id, 'Moodle no contestó: sin confirmar']);
      throw new AppError('Moodle no ha contestado: no se sabe si se ha suspendido. Míralo en el campus.', 502, 'SIN_CONFIRMAR');
    }
    if (!ahora.suspendido) {
      const fallo = falloDeMoodle(err);
      await cerrar(id, 'fallida', fallo.message, userId);
      throw fallo;
    }
    estado = 'suspendida';
  }
  if (estado !== 'suspendida') {
    const porque = { es_admin: 'Es una cuenta de administración del campus: no se suspende desde aquí.', ya_suspendida: 'Alguien la acaba de suspender en Moodle. No se ha tocado.', no_existe: 'La cuenta ya no existe en el campus.' }[estado]
      || 'Moodle no la ha suspendido.';
    await cerrar(id, 'fallida', porque, userId);
    throw new AppError(porque, 409, 'NO_SUSPENDIDA');
  }
  olvidarAvances();
  return { estado: 'suspendida' };
}

export async function reactivar({ lead, projectId, userId }) {
  const { rows: [s] } = await query(
    "SELECT id, moodle_user_id FROM moodle_suspensiones_manuales WHERE lead_id = $1 AND project_id = $2 AND estado = 'activa'", [lead.id, projectId]);
  if (!s) throw new AppError('No consta ninguna suspensión hecha desde aquí en este campus.', 404, 'NOT_FOUND');
  // Reactivar no mira el interruptor: apagarlo no puede dejar a nadie fuera del campus.
  const conexion = await conexionDe(lead, projectId);
  const u = Number(s.moodle_user_id);
  const dejar = async (detalle) => {
    await cerrar(s.id, 'a_mano', detalle, userId);
    olvidarAvances();
  };

  let estado; let motivoCambiado = false;
  try {
    const ahora = await cuenta(conexion, u);
    if (!ahora) { await dejar('La cuenta ya no existe'); throw new AppError('La cuenta ya no existe en el campus.', 409, 'SIN_CUENTA'); }
    if (!ahora.suspendido) { await dejar('Ya estaba reactivada en Moodle'); return { estado: 'ya_reactivada' }; }
    // Con la cuenta suspendida, pedir que se suspenda no cambia nada: contesta el motivo que tiene.
    const actual = await pedirSuspender(conexion, u);
    if (actual?.motivo !== 'otro') {
      await dejar('Le cambiaron el motivo en Moodle');
      throw new AppError('En Moodle le han cambiado el motivo de la suspensión (por ejemplo, a impago). No se ha tocado: reactívala allí si toca.', 409, 'MOTIVO_DISTINTO');
    }
    // El plugin solo reactiva las de motivo «Impago»: se le pone justo antes de reactivar.
    motivoCambiado = true;
    await ponerMotivo(conexion, u, 'impago');
    try {
      estado = String((await llamar(conexion, SUSPENDER, { userid: u, suspender: 0, motivo: '' }))?.estado || '');
    } catch (err) {
      const tras = await cuenta(conexion, u).catch(() => null);
      if (!tras || tras.suspendido) throw err;
      estado = 'reactivada';
    }
    if (!['reactivada', 'no_estaba_suspendida'].includes(estado)) throw new Error(`contestó «${estado || 'nada'}»`);
  } catch (err) {
    if (err instanceof AppError) throw err;
    // Que no se quede con «Impago» puesto: la vería mal el alumno y el proceso de impagos.
    if (motivoCambiado) await ponerMotivo(conexion, u, 'otro').catch((e) => logger.error({ err: e.message, suspension: s.id }, 'Suspensión manual: no se pudo devolver el motivo'));
    throw falloDeMoodle(err);
  }
  await cerrar(s.id, 'reactivada', null, userId);
  olvidarAvances();
  return { estado: 'reactivada' };
}
