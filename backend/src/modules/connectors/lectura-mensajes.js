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
import { AppError } from '../../shared/utils/AppError.js';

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

const LECTURAS = ['seguimiento_por_evaluar', 'guardar_evaluacion_seguimiento'];

/**
 * Quién lo ha pedido (Diego, 23/12/2026: «llevar un control de quién ha pedido eso»):
 * quién creó cada URL, quién autorizó a Claude y con la cuenta de quién se leyó cada
 * día. Sale de lo que el MCP ya guarda; aquí no se escribe nada.
 *
 * Una conexión de todo el sistema o una URL personal no dicen de qué empresa son: sus
 * lecturas salen en las empresas de esa persona, para que ninguna quede sin ver.
 */
export async function control(user, empresaId, { limite = 100 } = {}) {
  const campusIds = (await proyectosDeLaPersona(user)).filter((p) => Number(p.sociedad_id) === Number(empresaId)).map((p) => Number(p.id));
  if (!campusIds.length) throw new AppError('Esa empresa no es de las tuyas.', 403, 'EMPRESA_AJENA');
  const { rows } = await query(
    `WITH urls AS (
       SELECT t.id, t.user_id, t.created_at, t.revoked_at, t.revocado_motivo,
              (c.id IS NOT NULL AND c.alcance <> 'sistema') AS de_la_empresa
         FROM mcp_tokens t
         LEFT JOIN project_connectors c ON c.id = t.connector_id
        WHERE (c.alcance = 'empresa' AND c.issuer_id = $1)
           OR (c.alcance = 'campus' AND c.project_id = ANY($2::int[]))
           OR ((c.id IS NULL OR c.alcance = 'sistema') AND EXISTS (
                SELECT 1 FROM user_projects up WHERE up.user_id = t.user_id AND up.active AND up.project_id = ANY($2::int[])))
     ), pasos AS (
       SELECT created_at AS cuando, user_id, 'url' AS que, 1 AS veces, 0 AS fallos, NULL::text AS detalle FROM urls WHERE de_la_empresa
       UNION ALL
       SELECT revoked_at, user_id, 'anulada', 1, 0, revocado_motivo FROM urls WHERE de_la_empresa AND revoked_at IS NOT NULL
       UNION ALL
       SELECT x.decidida_at, COALESCE(x.decidida_por, x.user_id), x.estado, 1, 0, NULL
         FROM mcp_conexiones x JOIN urls u ON u.id = x.token_id
        WHERE u.de_la_empresa AND x.decidida_at IS NOT NULL AND x.estado <> 'pendiente'
       UNION ALL
       SELECT MAX(a.created_at), a.user_id, CASE a.herramienta WHEN $4 THEN 'lectura' ELSE 'guardado' END,
              COUNT(*)::int, (COUNT(*) FILTER (WHERE NOT a.ok))::int,
              (ARRAY_AGG(a.error ORDER BY a.created_at DESC) FILTER (WHERE NOT a.ok))[1]
         FROM mcp_auditoria a JOIN urls u ON u.id = a.token_id
        WHERE a.herramienta = ANY($3::text[])
        GROUP BY a.user_id, a.herramienta, (a.created_at AT TIME ZONE 'Europe/Madrid')::date
     )
     SELECT p.*, us.nombre AS persona FROM pasos p LEFT JOIN users us ON us.id = p.user_id
      ORDER BY p.cuando DESC LIMIT $5`, [Number(empresaId), campusIds, LECTURAS, LECTURAS[0], limite]);
  return rows;
}
