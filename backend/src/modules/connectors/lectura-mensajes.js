/**
 * Conexión → Lectura de mensajes con IA: el Claude que cada mañana lee los chats de WhatsApp
 * de UNA empresa y deja los pendientes en la Cola del día (Diego, 23/12/2026).
 *
 * Aquí solo se cuenta cómo va cada empresa. La conexión es un conector «Servidor
 * MCP» con «Para quién» = esa empresa, y el candado está en mcp.seguimiento.js.
 */
import { query } from '../../shared/config/db.js';
import { proyectosDeLaPersona } from '../mcp/mcp.model.js';
import { puedeEvaluarIA } from '../mcp/mcp.seguimiento.js';
import { SALE_HOY } from '../whatsapp/seguimiento.calculo.js';
import { diaDeMadrid } from '../whatsapp/seguimiento.model.js';

/** Las empresas de esta persona, con su conexión y lo que hizo Claude hoy. */
export async function estado(user, { fecha = diaDeMadrid() } = {}) {
  const empresas = new Map();
  for (const p of await proyectosDeLaPersona(user)) {
    if (p.sociedad_id == null) continue;
    const id = Number(p.sociedad_id);
    if (!empresas.has(id)) empresas.set(id, { id, nombre: p.sociedad_nombre, campus: [], campusIds: [] });
    empresas.get(id).campus.push(p.nombre);
    empresas.get(id).campusIds.push(Number(p.id));
  }
  const puede_evaluar = await puedeEvaluarIA(user.id);
  const lista = [];
  for (const { campusIds, ...e } of empresas.values()) {
    const { rows: [c] } = await query(
      `SELECT c.id, c.label,
              EXISTS (SELECT 1 FROM mcp_tokens t WHERE t.connector_id = c.id AND t.user_id = $2
                        AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at > NOW())) AS con_url,
              EXISTS (SELECT 1 FROM mcp_conexiones x JOIN mcp_tokens t ON t.id = x.token_id
                       WHERE t.connector_id = c.id AND t.user_id = $2 AND t.revoked_at IS NULL AND x.estado = 'autorizada') AS autorizada
         FROM project_connectors c
        WHERE c.type = 'mcp' AND c.alcance = 'empresa' AND c.issuer_id = $1 AND c.active
          AND (c.created_by = $2 OR EXISTS (SELECT 1 FROM mcp_tokens t WHERE t.connector_id = c.id AND t.user_id = $2 AND t.revoked_at IS NULL))
        ORDER BY con_url DESC, c.id DESC LIMIT 1`, [e.id, user.id]);
    const { rows: [n] } = await query(
      `SELECT COUNT(*) FILTER (WHERE fecha = $2 AND que_toca = ANY($3::text[]))::int AS chats,
              COUNT(*) FILTER (WHERE fecha = $2 AND que_toca = ANY($3::text[]) AND ia_evaluado_at IS NOT NULL)::int AS evaluados,
              MAX(ia_evaluado_at) AS ultima
         FROM wa_seguimiento WHERE project_id = ANY($1::int[])`, [campusIds, fecha, SALE_HOY]);
    lista.push({ ...e, conector: c || null, hoy: { chats: n.chats, evaluados: n.evaluados }, ultima: n.ultima });
  }
  return { fecha, puede_evaluar, empresas: lista };
}
