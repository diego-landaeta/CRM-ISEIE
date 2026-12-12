import { query } from '../../shared/config/db.js';
import { COBRADO_DE } from './cobrado.js';

/**
 * Ventas con cobrado_de_mas > 0 para revisar (CRM#1433 / CRM-ISEIE#1024).
 * `campus`: null = todos; si no, la lista de campus. `personas`: null = sin
 * recortar; si no, solo ventas de esas personas (responsable o vendedora).
 */
export async function cobradasDeMas({ campus = null, personas = null } = {}) {
  const { rows } = await query(
    `SELECT c.id, pr.nombre AS campus, c.lead_id, l.nombre AS alumno, l.email,
            c.fecha_conversion::text AS fecha,
            c.importe_total::float8 AS total,
            ${COBRADO_DE('c')}::float8 AS cobrado,
            GREATEST(${COBRADO_DE('c')} - c.importe_total, 0)::float8 AS cobrado_de_mas,
            COALESCE(c.vendedora_id, l.responsable_id) AS gestora_id, u.nombre AS gestora,
            l.responsable_id, c.vendedora_id
       FROM conversions c
       JOIN leads l ON l.id = c.lead_id
       JOIN projects pr ON pr.id = c.project_id
       LEFT JOIN users u ON u.id = COALESCE(c.vendedora_id, l.responsable_id)
      WHERE ($1::int[] IS NULL OR c.project_id = ANY($1::int[]))
        AND ${COBRADO_DE('c')} > c.importe_total + 0.005
      ORDER BY cobrado_de_mas DESC, c.fecha_conversion DESC`,
    [campus]
  );
  const dePersonas = personas ? new Set(personas.map(Number)) : null;
  return rows
    .map((v) => ({
      id: v.id, campus: v.campus, lead_id: v.lead_id, alumno: v.alumno, email: v.email,
      fecha: v.fecha, total: Number(v.total), cobrado: Number(v.cobrado),
      cobrado_de_mas: Number(v.cobrado_de_mas),
      gestora_id: v.gestora_id, gestora: v.gestora,
      _personas: [v.responsable_id, v.vendedora_id].filter((x) => x != null).map(Number),
    }))
    .filter((v) => !dePersonas || v._personas.some((p) => dePersonas.has(p)))
    .map(({ _personas, ...v }) => v);
}