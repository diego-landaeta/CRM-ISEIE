import { comoLista } from '../../shared/utils/ambito.js';
import { query, getClient } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { COBRADO_DE } from '../conversions/cobrado.js';

// ===== RULES =====

export async function listRules({ projectId, projectIds = null, userId, productId }) {
  const conds = ['cr.active = true'];
  const params = []; let idx = 1;
  const idsRegla = comoLista(projectId, projectIds);
  if (idsRegla) { conds.push(`cr.project_id = ANY($${idx++}::int[])`); params.push(idsRegla); }
  if (userId)    { conds.push(`cr.user_id = $${idx++}`);    params.push(userId); }
  if (productId) { conds.push(`cr.product_id = $${idx++}`); params.push(productId); }
  const { rows } = await query(
    `SELECT cr.*, u.nombre as user_nombre, u.email as user_email,
            p.nombre as product_nombre,
            pr.nombre as project_nombre
     FROM commission_rules cr
     JOIN users u ON u.id = cr.user_id
     -- LEFT: la regla sin producto vale para todas las ventas de la gestora; con
     -- un JOIN normal no casaba con ningún producto y no salía en el diálogo.
     LEFT JOIN products p ON p.id = cr.product_id
     JOIN projects pr ON pr.id = cr.project_id
     WHERE ${conds.join(' AND ')}
     ORDER BY pr.nombre, u.nombre, p.nombre NULLS FIRST`,
    params
  );
  return rows;
}

export async function createRule(data) {
  // ON CONFLICT por el unique index nuevo (project_id, user_id, COALESCE(product_id, 0))
  // Hacemos UPSERT manual porque indices funcionales no soportan ON CONFLICT directamente.
  const existing = await query(
    `SELECT id FROM commission_rules
     WHERE project_id = $1 AND user_id = $2 AND COALESCE(product_id, 0) = COALESCE($3::int, 0)`,
    [data.project_id, data.user_id, data.product_id || null]
  );
  if (existing.rows[0]) {
    const { rows } = await query(
      `UPDATE commission_rules
         SET pct = $1, base_calc = $2, condicion = $3, active = true, updated_at = NOW()
       WHERE id = $4 RETURNING *`,
      [data.pct, data.base_calc || 'cobrado', data.condicion ? JSON.stringify(data.condicion) : null, existing.rows[0].id]
    );
    return rows[0];
  }
  const { rows } = await query(
    `INSERT INTO commission_rules (project_id, user_id, product_id, pct, base_calc, condicion)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [data.project_id, data.user_id, data.product_id || null, data.pct, data.base_calc || 'cobrado',
     data.condicion ? JSON.stringify(data.condicion) : null]
  );
  return rows[0];
}

export async function updateRule(id, data) {
  const fields = []; const params = []; let idx = 1;
  if (data.pct !== undefined) { fields.push(`pct = $${idx++}`); params.push(data.pct); }
  if (data.base_calc !== undefined) { fields.push(`base_calc = $${idx++}`); params.push(data.base_calc); }
  if (data.condicion !== undefined) { fields.push(`condicion = $${idx++}`); params.push(data.condicion ? JSON.stringify(data.condicion) : null); }
  if (data.active !== undefined) { fields.push(`active = $${idx++}`); params.push(data.active); }
  if (!fields.length) return null;
  fields.push(`updated_at = NOW()`);
  params.push(id);
  const { rows } = await query(
    `UPDATE commission_rules SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
    params
  );
  return rows[0];
}

export async function deleteRule(id) {
  await query(`DELETE FROM commission_rules WHERE id = $1`, [id]);
}

export async function findRule({ userId, productId }) {
  const { rows } = await query(
    `SELECT * FROM commission_rules WHERE user_id = $1 AND product_id = $2 AND active = true LIMIT 1`,
    [userId, productId]
  );
  return rows[0] || null;
}

// ===== COMMISSIONS =====

export async function listCommissions({ userId, estado, from, to, projectId, projectIds = null }) {
  const conds = [];
  const params = []; let idx = 1;
  // Una persona o una lista (el equipo comercial de una líder, 09/11/2026).
  if (userId) { conds.push(`c.user_id = ANY($${idx++}::int[])`); params.push([].concat(userId).map(Number)); }
  if (estado) { conds.push(`c.estado = $${idx++}`); params.push(estado); }
  if (from)   { conds.push(`c.created_at >= $${idx++}`); params.push(from); }
  if (to)     { conds.push(`c.created_at <= $${idx++}`); params.push(to); }
  const idsAmbito = comoLista(projectId, projectIds);
  if (idsAmbito) {
    conds.push(`EXISTS (SELECT 1 FROM conversions cv WHERE cv.id = c.conversion_id AND cv.project_id = ANY($${idx++}::int[]))`);
    params.push(idsAmbito);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { rows } = await query(
    `SELECT c.*,
            u.nombre as user_nombre,
            p.nombre as product_nombre,
            l.nombre as lead_nombre,
            cv.fecha_conversion as fecha_compra,
            cv.producto_contratado,
            cv.importe_total as conv_total, cob.cobrado as conv_pagado,
            CASE
              WHEN cob.cobrado >= cv.importe_total THEN 'pagado'
              WHEN cob.cobrado > 0 THEN 'parcial'
              ELSE 'pendiente'
            END as estado_pago,
            pr.nombre as proyecto_nombre
     FROM commissions c
     JOIN users u ON u.id = c.user_id
     LEFT JOIN products p ON p.id = c.product_id
     JOIN conversions cv ON cv.id = c.conversion_id
     -- Lo cobrado de la venta es la suma de sus pagos (#692).
     CROSS JOIN LATERAL (SELECT ${COBRADO_DE('cv')} AS cobrado) cob
     LEFT JOIN leads l ON l.id = cv.lead_id
     LEFT JOIN projects pr ON pr.id = cv.project_id
     ${where}
     ORDER BY c.created_at DESC`,
    params
  );
  return rows;
}

// Evaluador simple de condicion JSONB: { field, op, value } o { op:AND/OR, rules:[...] }
function evalCondition(cond, ctx) {
  if (!cond) return true;
  if (cond.op === 'AND') return (cond.rules || []).every((r) => evalCondition(r, ctx));
  if (cond.op === 'OR') return (cond.rules || []).some((r) => evalCondition(r, ctx));
  const v = ctx[cond.field];
  if (v === undefined || v === null) return false;
  switch (cond.op) {
    case '>': return Number(v) > Number(cond.value);
    case '>=': return Number(v) >= Number(cond.value);
    case '<': return Number(v) < Number(cond.value);
    case '<=': return Number(v) <= Number(cond.value);
    case '=': case '==': return String(v) === String(cond.value);
    case '!=': return String(v) !== String(cond.value);
    case 'between': return Number(v) >= Number(cond.from) && Number(v) <= Number(cond.to);
    default: return true;
  }
}

export async function createCommissionForConversion(conversionId, { conservarPagada = false } = {}) {
  const c = await getClient();
  try {
    await c.query('BEGIN');
    // Conversion + responsable + project
    const { rows: cvRows } = await c.query(
      `SELECT cv.id, cv.lead_id, cv.project_id, cv.producto_contratado_id,
              -- La base «cobrado» sale de los pagos, no del campo guardado (#692).
              cv.importe_total, ${COBRADO_DE('cv')} AS importe_pagado, cv.fecha_conversion,
              l.responsable_id
       FROM conversions cv JOIN leads l ON l.id = cv.lead_id WHERE cv.id = $1`,
      [conversionId]
    );
    const cv = cvRows[0];
    if (!cv || !cv.responsable_id) {
      await c.query('COMMIT'); return null;
    }
    // Buscar regla: primero override por producto, luego generica del gestor
    const { rows: ruleRows } = await c.query(
      `SELECT id, pct, base_calc, condicion, product_id
       FROM commission_rules
       WHERE project_id = $1 AND user_id = $2 AND active = true
         AND (product_id = $3 OR product_id IS NULL)
       ORDER BY product_id NULLS LAST
       LIMIT 1`,
      [cv.project_id, cv.responsable_id, cv.producto_contratado_id || 0]
    );
    const rule = ruleRows[0];
    if (!rule) { await c.query('COMMIT'); return null; }

    // Evaluar condicion
    const ctx = {
      importe_total: Number(cv.importe_total),
      importe_pagado: Number(cv.importe_pagado || 0),
      producto_id: cv.producto_contratado_id,
      fecha: cv.fecha_conversion,
    };
    if (!evalCondition(rule.condicion, ctx)) {
      await c.query('COMMIT'); return null;
    }

    // Calcular base segun base_calc
    const base = rule.base_calc === 'vendido'
      ? Number(cv.importe_total)
      : Number(cv.importe_pagado || 0);
    // Cálculo de comisión: base * pct / 100. Cuantizamos al céntimo con
    // half-away-from-zero (el átomo de EUR/USD; numeric(12,2) en la columna).
    // No se redondea a euros ni a decenas — siempre 2 decimales.
    const importe = Number((base * Number(rule.pct) / 100).toFixed(2));

    const { rows } = await c.query(
      `INSERT INTO commissions (conversion_id, rule_id, user_id, product_id, importe_base, pct, importe_comision, base_calc)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (conversion_id) DO UPDATE
         SET importe_base = EXCLUDED.importe_base,
             importe_comision = EXCLUDED.importe_comision,
             pct = EXCLUDED.pct,
             base_calc = EXCLUDED.base_calc,
             rule_id = EXCLUDED.rule_id,
             updated_at = NOW()
       ${conservarPagada ? "WHERE commissions.estado <> 'pagado'" : ''}
       RETURNING *`,
      [conversionId, rule.id, cv.responsable_id, cv.producto_contratado_id || null, base, rule.pct, importe, rule.base_calc]
    );
    // Se la ha saltado por estar pagada: se devuelve tal cual está, con lo que
    // saldría ahora, para que quien apunta el cobro reciba el aviso.
    if (!rows[0] && conservarPagada) {
      const { rows: [pagada] } = await c.query(
        `SELECT id, conversion_id, user_id, estado, importe_comision::float8 AS importe_comision,
                fecha_pago::text AS fecha_pago
           FROM commissions WHERE conversion_id = $1 AND estado = 'pagado'`,
        [conversionId]);
      await c.query('COMMIT');
      return pagada ? { ...pagada, conservada: true, importe_recalculado: importe } : null;
    }
    await c.query('COMMIT');
    return rows[0];
  } catch (err) { await c.query('ROLLBACK'); throw err; }
  finally { c.release(); }
}

// `conservarPagada`: al apuntar o borrar un cobro (CRM#1230) la comision ya
// pagada no se toca; se deja como esta (devuelve `conservada: true` e
// `importe_recalculado`) y quien apunta o borra recibe el aviso.
export async function recalculateCommission(conversionId, { conservarPagada = false } = {}) {
  // Misma logica: actualiza importe_base/importe_comision basado en lo cobrado
  return createCommissionForConversion(conversionId, { conservarPagada });
}

export async function payCommission(id, fechaPago, notas) {
  const { rows } = await query(
    `UPDATE commissions
       SET estado = 'pagado',
           fecha_pago = COALESCE($1::date, CURRENT_DATE),
           notas = COALESCE($2, notas),
           updated_at = NOW()
     WHERE id = $3 AND estado = 'pendiente'
     RETURNING *`,
    [fechaPago || null, notas || null, id]
  );
  const commission = rows[0];
  if (!commission) return null;

  // Hook E↔B: al pagar comisión, generar Expense categoria=comision_gestor.
  // Idempotente: si ya existe expense para esta comisión (mismo source_payable_id),
  // no se duplica. Reusamos source_payable_id con offset negativo para distinguir
  // origen "commission" vs "payable" — NO ideal pero evita migration nueva.
  // Mejor: añadir source_commission_id en próxima migration. Por ahora, marcamos
  // el expense con concepto explícito + notas.
  try {
    const { rows: ctx } = await query(
      `SELECT cv.project_id, u.nombre AS gestor_nombre
       FROM commissions c
       JOIN conversions cv ON cv.id = c.conversion_id
       JOIN users u ON u.id = c.user_id
       WHERE c.id = $1`,
      [id]
    );
    if (ctx[0]) {
      // Verificar idempotencia manual: ya existe un expense con este concepto/categoria/notas?
      const concepto = `Comisión ${ctx[0].gestor_nombre} (id ${id})`;
      const { rows: existing } = await query(
        `SELECT id FROM expenses WHERE categoria = 'comision_gestor' AND concepto = $1 LIMIT 1`,
        [concepto]
      );
      if (!existing[0]) {
        await query(
          `INSERT INTO expenses (project_id, concepto, importe, fecha, categoria, notas)
           VALUES ($1, $2, $3, COALESCE($4::date, CURRENT_DATE), 'comision_gestor', $5)`,
          [
            ctx[0].project_id,
            concepto,
            Number(commission.importe_comision),
            fechaPago || null,
            `Generado automáticamente al pagar comisión #${id}`,
          ]
        );
        logger.info({ commissionId: id }, 'comisión pagada → expense generado');
      }
    }
  } catch (hookErr) {
    logger.warn({ err: hookErr.message, commissionId: id }, 'payCommission: no se pudo crear expense (no bloqueante)');
  }

  return commission;
}

export async function getStats({ userId, projectId, projectIds = null, from, to }) {
  const conds = [];
  const params = []; let idx = 1;
  if (userId)    { conds.push(`c.user_id = ANY($${idx++}::int[])`); params.push([].concat(userId).map(Number)); }
  const idsAmbito = comoLista(projectId, projectIds);
  if (idsAmbito) {
    conds.push(`EXISTS (SELECT 1 FROM conversions cv WHERE cv.id = c.conversion_id AND cv.project_id = ANY($${idx++}::int[]))`);
    params.push(idsAmbito);
  }
  if (from) { conds.push(`c.created_at >= $${idx++}`); params.push(from); }
  if (to)   { conds.push(`c.created_at <= $${idx++}`); params.push(to); }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { rows } = await query(
    `SELECT
       COALESCE(SUM(importe_comision), 0) as total,
       COALESCE(SUM(importe_comision) FILTER (WHERE estado = 'pagado'), 0) as pagado,
       COALESCE(SUM(importe_comision) FILTER (WHERE estado = 'pendiente'), 0) as pendiente,
       COUNT(*) as cantidad
     FROM commissions c ${where}`,
    params
  );
  return rows[0];
}
