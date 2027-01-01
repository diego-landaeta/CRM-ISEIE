import { query, getClient } from '../../shared/config/db.js';
import { comoLista } from '../../shared/utils/ambito.js';
import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';

// ====== plans ======
/*
  UN CAMPUS O UNA EMPRESA ENTERA.

  Lo que se MIRA acepta varios proyectos; lo que se CREA o se CIERRA sigue
  siendo de uno, porque una nomina pertenece a un proyecto concreto.
*/
export async function listPlans({ projectId = null, projectIds = null } = {}) {
  const ids = comoLista(projectId, projectIds);
  const { rows } = await query(
    `SELECT pp.*, u.nombre as user_nombre, u.email as user_email, u.role,
            pr.nombre AS proyecto_nombre
       FROM payroll_plans pp
       JOIN users u ON u.id = pp.user_id
       LEFT JOIN projects pr ON pr.id = pp.project_id
      WHERE ${ids ? 'pp.project_id = ANY($1::int[])' : 'true'}
      ORDER BY u.nombre`, ids ? [ids] : []);
  return rows;
}
export async function getPlan(projectId, userId) {
  const { rows } = await query(`SELECT * FROM payroll_plans WHERE project_id = $1 AND user_id = $2`, [projectId, userId]);
  return rows[0] || null;
}
export async function upsertPlan(data) {
  const { rows } = await query(
    `INSERT INTO payroll_plans (project_id, user_id, modo_fijo, modo_horas, modo_comisiones, active, notas)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (project_id, user_id) DO UPDATE
       SET modo_fijo = EXCLUDED.modo_fijo, modo_horas = EXCLUDED.modo_horas,
           modo_comisiones = EXCLUDED.modo_comisiones, active = EXCLUDED.active,
           notas = EXCLUDED.notas, updated_at = NOW()
     RETURNING *`,
    [data.project_id, data.user_id, data.modo_fijo ?? null, data.modo_horas ?? null,
     !!data.modo_comisiones, data.active !== false, data.notas || null]
  );
  return rows[0];
}
export async function deletePlan(id) { await query(`DELETE FROM payroll_plans WHERE id = $1`, [id]); }

// ====== work hours ======
export async function listHours({ projectId, projectIds = null, userId, from, to }) {
  const ids = comoLista(projectId, projectIds);
  const c = []; const p = []; let i = 1;
  if (ids) { c.push(`wh.project_id = ANY($${i++}::int[])`); p.push(ids); }
  if (userId) { c.push(`wh.user_id = $${i++}`); p.push(userId); }
  if (from) { c.push(`wh.fecha >= $${i++}`); p.push(from); }
  if (to) { c.push(`wh.fecha <= $${i++}`); p.push(to); }
  const { rows } = await query(
    `SELECT wh.*, u.nombre as user_nombre, pr.nombre AS proyecto_nombre
       FROM work_hours wh
       LEFT JOIN users u ON u.id = wh.user_id
       LEFT JOIN projects pr ON pr.id = wh.project_id
      WHERE ${c.length ? c.join(' AND ') : 'true'}
      ORDER BY wh.fecha DESC`, p);
  return rows;
}
export async function createHours(data) {
  const { rows } = await query(
    `INSERT INTO work_hours (project_id, user_id, fecha, horas, notas, created_by)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [data.project_id, data.user_id, data.fecha, data.horas, data.notas || null, data.created_by || null]);
  return rows[0];
}
export async function deleteHours(id) { await query(`DELETE FROM work_hours WHERE id = $1`, [id]); }

// ====== periods ======
export async function listPeriods({ projectId, projectIds = null, userId, year, month }) {
  const ids = comoLista(projectId, projectIds);
  const c = []; const p = []; let i = 1;
  if (ids) { c.push(`pp.project_id = ANY($${i++}::int[])`); p.push(ids); }
  if (userId) { c.push(`pp.user_id = $${i++}`); p.push(userId); }
  if (year) { c.push(`pp.periodo_year = $${i++}`); p.push(year); }
  if (month) { c.push(`pp.periodo_month = $${i++}`); p.push(month); }
  const { rows } = await query(
    `SELECT pp.*, u.nombre as user_nombre, u.email as user_email,
            pr.nombre AS proyecto_nombre
       FROM payroll_periods pp
       JOIN users u ON u.id = pp.user_id
       LEFT JOIN projects pr ON pr.id = pp.project_id
      WHERE ${c.length ? c.join(' AND ') : 'true'}
      ORDER BY pp.periodo_year DESC, pp.periodo_month DESC, u.nombre`, p);
  return rows;
}
export async function getPeriod(id) {
  const { rows } = await query(
    `SELECT pp.*, u.nombre as user_nombre, u.email as user_email
       FROM payroll_periods pp JOIN users u ON u.id = pp.user_id WHERE pp.id = $1`, [id]);
  if (!rows[0]) return null;
  const { rows: adj } = await query(`SELECT pa.*, u.nombre as created_by_nombre FROM payroll_adjustments pa LEFT JOIN users u ON u.id = pa.created_by WHERE pa.period_id = $1 ORDER BY pa.created_at`, [id]);
  return { ...rows[0], adjustments: adj };
}

/**
 * El primer y el último día de un mes, «AAAA-MM-DD», sin pasar por la hora del
 * servidor: con `toISOString()` sobre una fecha local, en España el mes iba del
 * último día del anterior al penúltimo del suyo (#1288).
 */
export function diasDelMes(year, month) {
  const mes = `${year}-${String(month).padStart(2, '0')}`;
  const ultimo = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { desde: `${mes}-01`, hasta: `${mes}-${ultimo}` };
}

/**
 * El total, sumando cada parte ya a céntimos, como se guarda y como se ve: sin
 * esto, 100 + 3,01 salía 103,02 (#1288).
 */
const sumaDePartes = (...partes) => partes.map((p) => `${p}::numeric(12,2)`).join(' + ');

// Calcula y crea/actualiza un periodo (idempotente). Solo si esta abierto.
export async function generatePeriod({ projectId, userId, year, month, calledBy }) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    // Con el plan bloqueado, dos a la vez van de una en una: la segunda recalcula
    // el periodo de la primera en vez de chocar al crearlo (#1288).
    const planRes = await client.query(`SELECT * FROM payroll_plans WHERE project_id = $1 AND user_id = $2 AND active = true FOR UPDATE`, [projectId, userId]);
    const plan = planRes.rows[0];
    if (!plan) {
      await client.query('ROLLBACK');
      return null;
    }
    const { desde, hasta } = diasDelMes(year, month);

    let horasTotal = 0;
    if (plan.modo_horas != null) {
      const hRes = await client.query(`SELECT COALESCE(SUM(horas),0) as h FROM work_hours WHERE project_id = $1 AND user_id = $2 AND fecha BETWEEN $3 AND $4`, [projectId, userId, desde, hasta]);
      horasTotal = Number(hRes.rows[0].h);
    }
    let montoComisiones = 0;
    if (plan.modo_comisiones) {
      const cRes = await client.query(
        `SELECT COALESCE(SUM(c.importe_comision),0) as t
           FROM commissions c JOIN conversions cv ON cv.id = c.conversion_id
          WHERE cv.project_id = $1 AND c.user_id = $2
            AND cv.fecha_conversion BETWEEN $3 AND $4`,
        [projectId, userId, desde, hasta]
      );
      montoComisiones = Number(cRes.rows[0].t);
    }
    const fijo = Number(plan.modo_fijo || 0);
    const precioHora = Number(plan.modo_horas || 0);
    const montoHoras = horasTotal * precioHora;

    // Bloqueado también: si alguien lo está cerrando, no se recalcula por encima.
    const existing = await client.query(`SELECT id, estado FROM payroll_periods WHERE project_id = $1 AND user_id = $2 AND periodo_year = $3 AND periodo_month = $4 FOR UPDATE`, [projectId, userId, year, month]);
    if (existing.rows[0] && existing.rows[0].estado !== 'abierto') {
      await client.query('ROLLBACK');
      // Previsto: la pantalla lo cuenta aparte, no como un fallo del sistema (#1288).
      throw new AppError('Periodo ya cerrado', 409, 'PERIODO_CERRADO');
    }
    let ajustes = 0;
    if (existing.rows[0]) {
      const aRes = await client.query(`SELECT COALESCE(SUM(importe),0) as t FROM payroll_adjustments WHERE period_id = $1`, [existing.rows[0].id]);
      ajustes = Number(aRes.rows[0].t);
    }
    const detalle = { plan, horasTotal, precioHora, fijo, montoHoras, montoComisiones, ajustes, calculatedAt: new Date().toISOString() };

    let row;
    if (existing.rows[0]) {
      const r = await client.query(
        `UPDATE payroll_periods SET fijo=$1, horas_total=$2, precio_hora=$3, monto_horas=$4, monto_comisiones=$5, ajustes=$6, total=${sumaDePartes('$1', '$4', '$5', '$6')}, detalle=$7, updated_at=NOW()
          WHERE id = $8 RETURNING *`,
        [fijo, horasTotal, precioHora || null, montoHoras, montoComisiones, ajustes, JSON.stringify(detalle), existing.rows[0].id]);
      row = r.rows[0];
    } else {
      const r = await client.query(
        `INSERT INTO payroll_periods (project_id, user_id, periodo_year, periodo_month, fijo, horas_total, precio_hora, monto_horas, monto_comisiones, ajustes, total, detalle)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,${sumaDePartes('$5', '$8', '$9', '$10')},$11) RETURNING *`,
        [projectId, userId, year, month, fijo, horasTotal, precioHora || null, montoHoras, montoComisiones, 0, JSON.stringify(detalle)]);
      row = r.rows[0];
    }
    await client.query('COMMIT');
    return row;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch {}
    throw err;
  } finally { client.release(); }
}

export async function closePeriod(id, userId) {
  const { rows } = await query(`UPDATE payroll_periods SET estado = 'cerrado', cerrado_por = $2, cerrado_at = NOW(), updated_at = NOW() WHERE id = $1 AND estado = 'abierto' RETURNING *`, [id, userId]);
  return rows[0] || null;
}
// La nota del egreso automático lleva el número de la nómina: es lo único que en
// `expenses` dice de cuál es.
const NOTA_EGRESO = 'Generado automáticamente al pagar período de nómina #';

/** Solo se paga lo cerrado: el importe de un periodo abierto aún puede cambiar (#1288). */
export async function payPeriod(id, fechaPago) {
  const { rows } = await query(`UPDATE payroll_periods SET estado = 'pagado', fecha_pago = $2, updated_at = NOW() WHERE id = $1 AND estado = 'cerrado' RETURNING *`, [id, fechaPago]);
  const period = rows[0] || null;
  if (!period) {
    const { rows: actual } = await query(`SELECT estado FROM payroll_periods WHERE id = $1`, [id]);
    if (!actual[0]) return null;
    if (actual[0].estado === 'pagado') throw new AppError('Esta nómina ya está pagada', 409, 'PERIODO_YA_PAGADO');
    throw new AppError('Cierra el periodo antes de pagarlo: su importe aún puede cambiar', 409, 'PERIODO_ABIERTO');
  }

  // Hook F↔B: al marcar nómina como pagada, generar Expense categoria='nomina'.
  try {
    const { rows: ctx } = await query(`SELECT u.nombre AS user_nombre FROM users u WHERE u.id = $1`, [period.user_id]);
    if (ctx[0]) {
      const concepto = `Nómina ${ctx[0].user_nombre} ${period.periodo_year}-${String(period.periodo_month).padStart(2, '0')}`;
      const nota = `${NOTA_EGRESO}${id}`;
      // Con el campus: quien cobra en dos tiene un egreso en cada uno. Y el que
      // salió de otra nómina no cuenta: es de alguien que se llama igual. Uno
      // apuntado a mano sí, para no repetirlo (#1288).
      const { rows: existing } = await query(
        `SELECT id FROM expenses
          WHERE categoria = 'nomina' AND concepto = $1 AND project_id = $2
            AND (notas IS NULL OR notas = $3 OR NOT starts_with(notas, $4))
          LIMIT 1`,
        [concepto, period.project_id, nota, NOTA_EGRESO]
      );
      if (!existing[0]) {
        await query(
          `INSERT INTO expenses (project_id, concepto, importe, fecha, categoria, notas)
           VALUES ($1, $2, $3, COALESCE($4::date, CURRENT_DATE), 'nomina', $5)`,
          [
            period.project_id,
            concepto,
            Number(period.total),
            fechaPago || null,
            nota,
          ]
        );
        logger.info({ payrollPeriodId: id }, 'nómina pagada → expense generado');
      }
    }
  } catch (hookErr) {
    logger.warn({ err: hookErr.message, payrollPeriodId: id }, 'payPeriod: no se pudo crear expense (no bloqueante)');
  }

  return period;
}

// ====== adjustments ======
export async function addAdjustment(data) {
  const { rows } = await query(
    `INSERT INTO payroll_adjustments (period_id, tipo, importe, concepto, doc_url, doc_key, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [data.period_id, data.tipo, data.importe, data.concepto, data.doc_url || null, data.doc_key || null, data.created_by || null]);
  return rows[0];
}
export async function deleteAdjustment(id) { await query(`DELETE FROM payroll_adjustments WHERE id = $1`, [id]); }
