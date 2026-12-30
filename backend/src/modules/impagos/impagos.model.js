import { query } from '../../shared/config/db.js';
import { DIAS_AVISO_ATRAS, DIAS_COBRO_SIN_ASOCIAR } from './impagos.reglas.js';

/*
  IMPAGO (CRM-ISEIE#1028, gemela de CRM#1439): las consultas. Una cuota «cuenta» si está sin cobrar, la
  venta no está de baja, la ficha existe y la cuota tiene importe. El día que
  cuenta es la fecha acordada si la hay; si no, la del vencimiento.
*/

const EFECTIVO = 'COALESCE(ci.acuerdo_fecha, ci.fecha_vencimiento)';
const CUENTA = `ci.fecha_cobro IS NULL AND c.baja_fecha IS NULL AND l.deleted_at IS NULL
                AND COALESCE(ci.importe_previsto, 0) > 0`;

/** Lo que hace falta de cada cuota para avisar o suspender. */
const COLUMNAS = `
  ci.id, ci.numero, ci.importe_previsto::float8 AS importe, ci.fecha_vencimiento::text AS fecha_vencimiento,
  ci.acuerdo_fecha::text AS acuerdo_fecha, ci.conversion_id, c.project_id, c.lead_id,
  c.fecha_conversion::date::text AS fecha_venta, c.producto_contratado AS programa,
  l.nombre AS alumno, l.email AS alumno_email,
  COALESCE(c.vendedora_id, l.responsable_id) AS comercial_id,
  u.email AS comercial_email, u.nombre AS comercial_nombre,
  p.nombre AS campus,
  (SELECT COUNT(*)::int FROM conversion_installments t WHERE t.conversion_id = ci.conversion_id) AS total_cuotas,
  (SELECT COALESCE(SUM(a.importe_previsto), 0)::float8 FROM conversion_installments a
    WHERE a.conversion_id = ci.conversion_id AND a.fecha_cobro IS NULL AND a.numero < ci.numero
      AND COALESCE(a.acuerdo_fecha, a.fecha_vencimiento) < COALESCE(ci.acuerdo_fecha, ci.fecha_vencimiento)) AS debia_antes`;
const DESDE = `
  FROM conversion_installments ci
  JOIN conversions c ON c.id = ci.conversion_id
  JOIN leads l ON l.id = c.lead_id
  JOIN projects p ON p.id = c.project_id
  LEFT JOIN users u ON u.id = COALESCE(c.vendedora_id, l.responsable_id)`;

/** Los campus encendidos, con su correo de facturación (el propio o el de la sociedad). */
export async function campusEncendidos() {
  try {
    const { rows } = await query(
      `SELECT p.id AS project_id, COALESCE(a.modo, 'apagado') AS modo, COALESCE(a.dias_gracia, 2)::int AS dias_gracia,
              a.desde::text AS desde, COALESCE(a.tope_diario, 20)::int AS tope_diario,
              COALESCE(NULLIF(btrim(a.correo_facturacion), ''), ii.email) AS correo_facturacion,
              p.nombre, p.slug, p.logo_url, p.emoji, COALESCE(ii.alias, ii.razon_social) AS empresa
         FROM projects p
         LEFT JOIN impago_ajustes a ON a.project_id = p.id
         LEFT JOIN invoice_issuers ii ON ii.id = p.sociedad_emisora_id
        WHERE p.active AND (a.modo <> 'apagado'
           -- Apagado o sin ajustes, pero con alumnos suspendidos por el CRM (también con
           -- «Suspender ahora»): se siguen reactivando al pagar.
           OR EXISTS (SELECT 1 FROM impago_suspensiones s WHERE s.project_id = p.id AND s.estado = 'activa'))
        ORDER BY p.id`);
    return rows;
  } catch (err) {
    if (err?.code === '42P01') return [];
    throw err;
  }
}

/** Las cuotas que vencen hoy (o ayer, si la vuelta no se dio) sin pagar y sin aviso. */
export async function cuotasQueVencen(projectId, hoy) {
  const { rows } = await query(
    `SELECT ${COLUMNAS} ${DESDE}
      WHERE c.project_id = $1 AND ${CUENTA} AND ci.aviso_vence_at IS NULL
        AND ${EFECTIVO} BETWEEN ($2::date - $3::int) AND $2::date
      ORDER BY ci.id`,
    [projectId, hoy, DIAS_AVISO_ATRAS]);
  return rows;
}

/** Marca el aviso del vencimiento: devuelve true si lo ha marcado esta vuelta (y no otra). */
export async function reservarAvisoVence(id) {
  const { rowCount } = await query(
    'UPDATE conversion_installments SET aviso_vence_at = NOW() WHERE id = $1 AND aviso_vence_at IS NULL', [id]);
  return rowCount === 1;
}

/**
 * Las cuotas por las que toca suspender hoy: vencidas hace `dias` días o más (o su
 * fecha acordada), que vencen desde que se encendió, sin revisar ya y de alumnos sin
 * una suspensión activa del CRM en ese campus. La más antigua de cada alumno primero.
 */
export async function cuotasParaSuspender(projectId, hoy, dias, desde) {
  const { rows } = await query(
    `SELECT DISTINCT ON (c.lead_id) ${COLUMNAS} ${DESDE}
      WHERE c.project_id = $1 AND ${CUENTA}
        AND (ci.impago_omitida_at IS NULL
             OR (ci.impago_omitida_reintentar AND (ci.impago_omitida_at AT TIME ZONE 'Europe/Madrid')::date < $2::date))
        AND ${EFECTIVO} + $3::int <= $2::date
        AND ($4::date IS NULL OR ${EFECTIVO} >= $4::date)
        AND NOT EXISTS (SELECT 1 FROM impago_suspensiones s
                         WHERE s.lead_id = c.lead_id AND s.project_id = c.project_id AND s.estado = 'activa')
      ORDER BY c.lead_id, ${EFECTIVO}, ci.numero`,
    [projectId, hoy, dias, desde]);
  return rows;
}

/**
 * Apunta por qué no se suspendió por esta cuota. Con `reintentar`, se vuelve a mirar
 * al día siguiente. Devuelve true si es nuevo (primera vez o motivo distinto): solo
 * entonces se avisa a la comercial y se apunta en el historial.
 */
export async function omitir(id, motivo, { reintentar = false } = {}) {
  const texto = String(motivo).slice(0, 300);
  const { rows: [r] } = await query(
    `WITH antes AS (
       SELECT impago_omitida_motivo AS motivo FROM conversion_installments WHERE id = $1 FOR UPDATE)
     UPDATE conversion_installments
        SET impago_omitida_at = NOW(), impago_omitida_motivo = $2, impago_omitida_reintentar = $3
      WHERE id = $1 AND (impago_omitida_at IS NULL OR impago_omitida_reintentar)
     RETURNING (SELECT motivo FROM antes) AS motivo_antes`, [id, texto, !!reintentar]);
  return !!r && r.motivo_antes !== texto;
}

/** Cobros de Stripe sin asociar del alumno o de un «otro pagador» suyo (CRM#1438). */
export async function cobrosSinAsociar(projectId, leadId) {
  const { rows: [r] } = await query(
    `SELECT COUNT(*)::int AS n
       FROM stripe_payments sp
      WHERE sp.project_id = $1 AND sp.conversion_payment_id IS NULL
        AND sp.status = 'succeeded' AND NOT COALESCE(sp.refunded, false)
        AND sp.stripe_created_at > NOW() - ($3::int * INTERVAL '1 day')
        AND LOWER(btrim(sp.customer_email)) IN (
              SELECT LOWER(btrim(l.email)) FROM leads l WHERE l.id = $2 AND l.email IS NOT NULL
              UNION SELECT LOWER(lp.email) FROM lead_pagadores lp WHERE lp.lead_id = $2)`,
    [projectId, leadId, DIAS_COBRO_SIN_ASOCIAR]).catch((err) => {
    // Sin la 361 (otros pagadores), solo el correo de la ficha.
    if (err?.code === '42P01') {
      return query(
        `SELECT COUNT(*)::int AS n FROM stripe_payments sp JOIN leads l ON l.id = $2
          WHERE sp.project_id = $1 AND sp.conversion_payment_id IS NULL AND sp.status = 'succeeded'
            AND NOT COALESCE(sp.refunded, false) AND sp.stripe_created_at > NOW() - ($3::int * INTERVAL '1 day')
            AND LOWER(btrim(sp.customer_email)) = LOWER(btrim(l.email))`,
        [projectId, leadId, DIAS_COBRO_SIN_ASOCIAR]);
    }
    throw err;
  });
  return r?.n || 0;
}

/** El id de Moodle que ya se conoce del alumno en ese campus (de su matrícula), o null. */
export async function moodleIdConocido(projectId, leadId) {
  const { rows: [r] } = await query(
    `SELECT moodle_user_id FROM matriculas_moodle
      WHERE project_id = $1 AND lead_id = $2 AND moodle_user_id IS NOT NULL
      ORDER BY updated_at DESC LIMIT 1`, [projectId, leadId]).catch(() => ({ rows: [] }));
  return r?.moodle_user_id ? Number(r.moodle_user_id) : null;
}

/** Una cuota sin pagar que ya pasó los días de margen, con lo que hace falta para suspender; o null. */
export async function cuotaVencida(id, hoy, dias) {
  const { rows: [r] } = await query(
    `SELECT ${COLUMNAS} ${DESDE} WHERE ci.id = $1 AND ${CUENTA} AND ${EFECTIVO} + $3::int <= $2::date`, [id, hoy, dias]);
  return r || null;
}

export async function suspensionActiva(projectId, leadId) {
  const { rows } = await query(
    "SELECT 1 FROM impago_suspensiones WHERE project_id = $1 AND lead_id = $2 AND estado = 'activa'", [projectId, leadId]);
  return rows.length > 0;
}

/** Borra el «no se ha suspendido por…» de una cuota para que se vuelva a mirar. */
export async function volverARevisar(id) {
  await query(
    `UPDATE conversion_installments SET impago_omitida_at = NULL, impago_omitida_motivo = NULL, impago_omitida_reintentar = false WHERE id = $1`, [id]);
}

/** Cuántas suspendió hoy el CRM en el campus (para el tope diario). */
export async function suspendidasHoy(projectId, hoy) {
  const { rows: [r] } = await query(
    `SELECT COUNT(*)::int AS n FROM impago_suspensiones
      WHERE project_id = $1 AND nota IS NULL AND (suspendida_at AT TIME ZONE 'Europe/Madrid')::date = $2::date`, [projectId, hoy]);
  return r?.n || 0;
}

export async function guardarSuspension({ projectId, leadId, conversionId, installmentId, moodleUserId, cursos, desde = null, nota = null }) {
  const { rows: [r] } = await query(
    `INSERT INTO impago_suspensiones (project_id, lead_id, conversion_id, installment_id, moodle_user_id, cursos, desde, nota)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (lead_id, project_id) WHERE estado = 'activa' DO NOTHING
     RETURNING id`,
    [projectId, leadId, conversionId, installmentId, moodleUserId, cursos, desde, nota]);
  return r?.id || null;
}

/** Las suspensiones activas del CRM en el campus. */
export async function suspensionesActivas(projectId) {
  const { rows } = await query(
    `SELECT s.id, s.lead_id, s.moodle_user_id, s.conversion_id, s.installment_id, s.suspendida_at, s.desde::text AS desde,
            l.nombre AS alumno, l.email AS alumno_email, p.nombre AS campus,
            COALESCE(c.vendedora_id, l.responsable_id) AS comercial_id, u.email AS comercial_email, u.nombre AS comercial_nombre
       FROM impago_suspensiones s
       JOIN leads l ON l.id = s.lead_id
       JOIN projects p ON p.id = s.project_id
       LEFT JOIN conversions c ON c.id = s.conversion_id
       LEFT JOIN users u ON u.id = COALESCE(c.vendedora_id, l.responsable_id)
      WHERE s.project_id = $1 AND s.estado = 'activa'
      ORDER BY s.id`, [projectId]);
  return rows;
}

/**
 * Cuántas cuotas del alumno en el campus siguen siendo motivo de suspensión hoy
 * (las mismas reglas que al suspender, sin mirar si se revisaron).
 */
export async function cuotasVencidasDelAlumno(projectId, leadId, hoy, dias, desde) {
  const { rows: [r] } = await query(
    `SELECT COUNT(*)::int AS n
       FROM conversion_installments ci
       JOIN conversions c ON c.id = ci.conversion_id
       JOIN leads l ON l.id = c.lead_id
      WHERE c.project_id = $1 AND c.lead_id = $2 AND ${CUENTA}
        AND ${EFECTIVO} + $4::int <= $3::date
        AND ($5::date IS NULL OR ${EFECTIVO} >= $5::date)`,
    [projectId, leadId, hoy, dias, desde]);
  return r?.n || 0;
}

export async function cerrarSuspension(id, estado, nota = null) {
  await query(
    `UPDATE impago_suspensiones SET estado = $2, reactivada_at = NOW(), nota = COALESCE($3, nota)
      WHERE id = $1 AND estado = 'activa'`, [id, estado, nota]);
}

export async function evento({ projectId, leadId = null, conversionId = null, installmentId = null, tipo, detalle = null, userId = null }) {
  await query(
    `INSERT INTO impago_eventos (project_id, lead_id, conversion_id, installment_id, tipo, detalle, user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [projectId, leadId, conversionId, installmentId, tipo, detalle ? String(detalle).slice(0, 2000) : null, userId]);
}

/* ─── Ajustes ─────────────────────────────────────────────────────────────── */

/** El campus tal como lo ve el correo al alumno (marca y correo de facturación), para la vista previa. */
export async function campusParaCorreo(projectId) {
  const { rows } = await query(
    `SELECT p.id AS project_id, p.nombre, p.slug, p.logo_url, p.emoji,
            COALESCE(NULLIF(btrim(a.correo_facturacion), ''), ii.email) AS correo_facturacion,
            COALESCE(a.dias_gracia, 2)::int AS dias_gracia, COALESCE(a.modo, 'apagado') AS modo
       FROM projects p
       LEFT JOIN impago_ajustes a ON a.project_id = p.id
       LEFT JOIN invoice_issuers ii ON ii.id = p.sociedad_emisora_id
      WHERE p.id = $1 AND p.active`, [projectId]);
  return rows[0] || null;
}

export async function ajustes(projectIds) {
  const { rows } = await query(
    `SELECT p.id AS project_id, p.nombre AS campus,
            COALESCE(a.modo, 'apagado') AS modo, COALESCE(a.dias_gracia, 2)::int AS dias_gracia,
            a.desde::text AS desde, COALESCE(a.tope_diario, 20)::int AS tope_diario,
            a.correo_facturacion, ii.email AS correo_sociedad,
            (SELECT COUNT(*)::int FROM project_integrations pi
              WHERE pi.project_id = p.id AND pi.provider = 'moodle' AND pi.active) > 0 AS con_moodle,
            a.updated_at, uu.nombre AS cambiado_por
       FROM projects p
       LEFT JOIN impago_ajustes a ON a.project_id = p.id
       LEFT JOIN invoice_issuers ii ON ii.id = p.sociedad_emisora_id
       LEFT JOIN users uu ON uu.id = a.updated_by
      WHERE p.id = ANY($1::int[]) AND p.active
      ORDER BY p.nombre`, [projectIds]);
  return rows;
}

export async function guardarAjustes(projectId, { modo, diasGracia, correoFacturacion, topeDiario }, userId, hoy) {
  // `desde` = el día que se pasó a «suspender»; se mantiene mientras siga así.
  const { rows: [r] } = await query(
    `INSERT INTO impago_ajustes (project_id, modo, dias_gracia, correo_facturacion, tope_diario, desde, updated_by, updated_at)
     VALUES ($1, $2::varchar, $3, $4, $5, CASE WHEN $2::varchar = 'suspender' THEN $7::date END, $6, NOW())
     ON CONFLICT (project_id) DO UPDATE
       SET modo = EXCLUDED.modo, dias_gracia = EXCLUDED.dias_gracia,
           correo_facturacion = EXCLUDED.correo_facturacion, tope_diario = EXCLUDED.tope_diario,
           desde = CASE WHEN EXCLUDED.modo <> 'suspender' THEN NULL
                        WHEN impago_ajustes.modo = 'suspender' THEN impago_ajustes.desde
                        ELSE $7::date END,
           updated_by = EXCLUDED.updated_by, updated_at = NOW()
     RETURNING project_id`,
    [projectId, modo, diasGracia, correoFacturacion || null, topeDiario, userId, hoy]);
  return r;
}

/* ─── Pantallas ───────────────────────────────────────────────────────────── */

/**
 * La vista de Finanzas: vencen hoy, se suspenden mañana, suspendidos por impago y
 * reactivados (últimos 30 días), y lo que se avisó en lugar de suspender.
 * `alcance` (ids de comerciales) recorta a lo suyo; null = todo el campus.
 */
export async function resumen(projectIds, hoy, alcance = null) {
  const params = [projectIds, hoy, alcance];
  const suyo = '($3::int[] IS NULL OR COALESCE(c.vendedora_id, l.responsable_id) = ANY($3::int[]))';
  const base = `
    SELECT ci.id AS cuota_id, ci.numero, ci.importe_previsto::float8 AS importe,
           ci.fecha_vencimiento::text AS fecha_vencimiento, ci.acuerdo_fecha::text AS acuerdo_fecha,
           ci.acuerdo_nota, ${EFECTIVO}::text AS efectivo,
           (${EFECTIVO} + COALESCE(a.dias_gracia, 2))::text AS se_suspende,
           ci.impago_omitida_motivo, c.id AS conversion_id, c.producto_contratado AS programa,
           l.id AS lead_id, l.nombre AS alumno, p.id AS project_id, p.nombre AS campus,
           COALESCE(a.modo, 'apagado') AS modo, uc.nombre AS comercial
      FROM conversion_installments ci
      JOIN conversions c ON c.id = ci.conversion_id
      JOIN leads l ON l.id = c.lead_id
      JOIN projects p ON p.id = c.project_id
      LEFT JOIN impago_ajustes a ON a.project_id = c.project_id
      LEFT JOIN users uc ON uc.id = COALESCE(c.vendedora_id, l.responsable_id)
     WHERE c.project_id = ANY($1::int[]) AND ${CUENTA} AND ${suyo}`;
  const [vencenHoy, mananaSuspende, suspendidos, reactivados, sinSuspender] = await Promise.all([
    query(`${base} AND ${EFECTIVO} = $2::date ORDER BY l.nombre`, params),
    query(`${base} AND ${EFECTIVO} + COALESCE(a.dias_gracia, 2) = $2::date + 1
             AND NOT EXISTS (SELECT 1 FROM impago_suspensiones s WHERE s.lead_id = l.id AND s.project_id = c.project_id AND s.estado = 'activa')
           ORDER BY l.nombre`, params),
    query(`SELECT s.id, s.lead_id, l.nombre AS alumno, p.nombre AS campus, s.suspendida_at, s.cursos,
                  ci.numero, ci.importe_previsto::float8 AS importe, c.producto_contratado AS programa, uc.nombre AS comercial
             FROM impago_suspensiones s
             JOIN leads l ON l.id = s.lead_id
             JOIN projects p ON p.id = s.project_id
             LEFT JOIN conversions c ON c.id = s.conversion_id
             LEFT JOIN conversion_installments ci ON ci.id = s.installment_id
             LEFT JOIN users uc ON uc.id = COALESCE(c.vendedora_id, l.responsable_id)
            WHERE s.project_id = ANY($1::int[]) AND s.estado = 'activa'
              AND ($2::int[] IS NULL OR COALESCE(c.vendedora_id, l.responsable_id) = ANY($2::int[]))
            ORDER BY s.suspendida_at DESC`, [projectIds, alcance]),
    query(`SELECT s.id, s.lead_id, l.nombre AS alumno, p.nombre AS campus, s.suspendida_at, s.reactivada_at, s.estado, s.nota
             FROM impago_suspensiones s
             JOIN leads l ON l.id = s.lead_id
             JOIN projects p ON p.id = s.project_id
             LEFT JOIN conversions c ON c.id = s.conversion_id
            WHERE s.project_id = ANY($1::int[]) AND s.estado <> 'activa' AND s.reactivada_at > NOW() - INTERVAL '30 days'
              AND ($2::int[] IS NULL OR COALESCE(c.vendedora_id, l.responsable_id) = ANY($2::int[]))
            ORDER BY s.reactivada_at DESC`, [projectIds, alcance]),
    query(`${base} AND ci.impago_omitida_at IS NOT NULL AND $2::date IS NOT NULL ORDER BY ci.impago_omitida_at DESC LIMIT 200`, params),
  ]);
  return {
    vencenHoy: vencenHoy.rows, mananaSuspende: mananaSuspende.rows,
    suspendidos: suspendidos.rows, reactivados: reactivados.rows, sinSuspender: sinSuspender.rows,
  };
}

/** La ficha: si está suspendido, las cuotas vencidas o por vencer, y el historial. */
export async function ficha(leadId) {
  const [susp, cuotas, eventos] = await Promise.all([
    query(`SELECT s.id, s.estado, s.suspendida_at, s.reactivada_at, s.cursos, s.nota, p.nombre AS campus,
                  ci.numero, ci.importe_previsto::float8 AS importe
             FROM impago_suspensiones s
             JOIN projects p ON p.id = s.project_id
             LEFT JOIN conversion_installments ci ON ci.id = s.installment_id
            WHERE s.lead_id = $1 ORDER BY s.suspendida_at DESC LIMIT 10`, [leadId]),
    query(`SELECT ci.id, ci.numero, ci.importe_previsto::float8 AS importe, ci.fecha_vencimiento::text AS fecha_vencimiento,
                  ci.acuerdo_fecha::text AS acuerdo_fecha, ci.acuerdo_nota, ua.nombre AS acuerdo_por, ci.acuerdo_at,
                  ci.impago_omitida_motivo, c.id AS conversion_id, c.producto_contratado AS programa,
                  COALESCE(a.modo, 'apagado') AS modo, COALESCE(a.dias_gracia, 2)::int AS dias_gracia
             FROM conversion_installments ci
             JOIN conversions c ON c.id = ci.conversion_id
             LEFT JOIN impago_ajustes a ON a.project_id = c.project_id
             LEFT JOIN users ua ON ua.id = ci.acuerdo_por
            WHERE c.lead_id = $1 AND ci.fecha_cobro IS NULL AND c.baja_fecha IS NULL
              AND COALESCE(ci.importe_previsto, 0) > 0
              AND ${EFECTIVO} <= (NOW() AT TIME ZONE 'Europe/Madrid')::date + 7
            ORDER BY ${EFECTIVO}, ci.numero LIMIT 20`, [leadId]),
    query(`SELECT e.id, e.tipo, e.detalle, e.created_at, ci.numero, u.nombre AS por
             FROM impago_eventos e
             LEFT JOIN conversion_installments ci ON ci.id = e.installment_id
             LEFT JOIN users u ON u.id = e.user_id
            WHERE e.lead_id = $1 ORDER BY e.created_at DESC, e.id DESC LIMIT 30`, [leadId]),
  ]);
  return { suspensiones: susp.rows, cuotas: cuotas.rows, eventos: eventos.rows };
}

/** La cuota, con su ficha, para el acuerdo. */
export async function cuotaConFicha(id) {
  const { rows: [r] } = await query(
    `SELECT ci.id, ci.numero, ci.fecha_cobro, ci.conversion_id, ci.acuerdo_fecha::text AS acuerdo_fecha,
            c.project_id, c.lead_id, c.baja_fecha, l.responsable_id, c.vendedora_id
       FROM conversion_installments ci
       JOIN conversions c ON c.id = ci.conversion_id
       JOIN leads l ON l.id = c.lead_id AND l.deleted_at IS NULL
      WHERE ci.id = $1`, [id]);
  return r || null;
}

export async function guardarAcuerdo(id, { fecha, nota }, userId) {
  await query(
    `UPDATE conversion_installments
        SET acuerdo_fecha = $2, acuerdo_nota = $3, acuerdo_por = $4, acuerdo_at = NOW(),
            aviso_vence_at = NULL, impago_omitida_at = NULL, impago_omitida_motivo = NULL, impago_omitida_reintentar = false, updated_at = NOW()
      WHERE id = $1`, [id, fecha, nota || null, userId]);
}

export async function quitarAcuerdo(id) {
  await query(
    `UPDATE conversion_installments
        SET acuerdo_fecha = NULL, acuerdo_nota = NULL, acuerdo_por = NULL, acuerdo_at = NULL,
            impago_omitida_at = NULL, impago_omitida_motivo = NULL, impago_omitida_reintentar = false, updated_at = NOW()
      WHERE id = $1`, [id]);
}
