/**
 * Ayudas comunes de lo que Claude puede CAMBIAR desde el MCP: leer el permiso en
 * cada petición, comprobar el alcance del prospecto y dejar la nota en la ficha.
 */
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { acotarProyectos } from './mcp.acceso.js';

/**
 * De quién puede tocar prospectos: null = de todo su campus; una lista = solo
 * de esas personas (ella, o ella y su equipo). La misma regla que `personaDentro`.
 */
const alcanceDelAmbito = (ambito) => (Array.isArray(ambito?.alcance)
  ? ambito.alcance.map(Number)
  : (ambito?.soloLoSuyo ? [Number(ambito.userId)] : null));

/** Los permisos de esta persona, leídos de la base en esta petición. */
async function mapaDe(userId) {
  const { explicarPermisos } = await import('../permissions/permissions.service.js');
  return (await explicarPermisos(userId))?.mapa || {};
}

/** Un permiso del MCP, leído de la base en esta petición. */
export async function tienePermisoMcp(userId, clave) {
  return (await mapaDe(userId))[clave] === true;
}

/** Además del permiso del MCP, el de la pantalla que hace lo mismo. */
export async function exigirPermiso(ambito, clave, nombre) {
  if ((await mapaDe(ambito.userId))[clave] !== true) {
    throw new AppError(`Para esto hace falta el permiso «${nombre}» (${clave}) también en el CRM, y no lo tienes.`, 403, 'MCP_SIN_PERMISO');
  }
}

/**
 * El prospecto, si es de sus campus y de su alcance. Si no, un «no» claro: no
 * se dice si existe (un número de otro campus no tiene por qué saberse).
 */
export async function prospectoDeSuAlcance(ambito, id) {
  const { rows } = await query(
    `SELECT id, project_id, responsable_id, nombre, producto_interes_id
       FROM leads WHERE id = $1 AND deleted_at IS NULL`, [id]);
  const lead = rows[0];
  const campus = acotarProyectos(ambito, {});
  const alcance = alcanceDelAmbito(ambito);
  if (!lead || !campus.includes(Number(lead.project_id))
      || (alcance && !alcance.includes(Number(lead.responsable_id)))) {
    throw new AppError(`El prospecto ${id} no existe o no es de tus campus ni de tu alcance.`, 404, 'MCP_PROSPECTO_FUERA');
  }
  return lead;
}

/** Una nota en la ficha: qué se cambió, desde Claude y a petición de quién. */
export async function anotar(leadId, userId, texto) {
  await query(
    `INSERT INTO lead_interactions (lead_id, tipo, nota, created_by, fecha) VALUES ($1, 'nota', $2, $3, NOW())`,
    [leadId, `🤖 Desde Claude (MCP): ${texto}`, userId]);
}
