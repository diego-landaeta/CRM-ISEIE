import { query, getClient } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { anularEmitida } from '../invoices/invoices.model.js';
import { esFacturaEmitida } from '../invoices/invoices.inmutable.js';
import { createTask } from '../tasks/tasks.model.js';
import { logger } from '../../shared/utils/logger.js';

/*
  MOVER UNA MATRÍCULA Y SU VENTA A OTRO CAMPUS (CRM-ISEIE#845, gemela de CRM#1213).

  Hoy lo hacía soporte por SSH, con copia previa y sin rastro en el CRM.

  LO QUE VA EN LA TRANSACCIÓN (todo o nada): conversions.project_id,
  matriculas.project_id y la fila del historial. Las cuotas
  (conversion_installments) no tienen su propio project_id: cuelgan de
  conversion_id y se mueven solas.

  LO QUE VA DESPUÉS, FUERA de la transacción, y por qué: el abono de una
  factura emitida (si la hay) y Moodle son llamadas que ya tienen su propia
  atomicidad (anularEmitida abre su propia transacción) o no son de base de
  datos (Moodle es HTTP). Si cualquiera de las dos falla, el movimiento
  principal YA ESTÁ HECHO Y CONFIRMADO: no se deshace. Es la misma filosofía
  que baja-alumno.service.js con «pararCobros»: lo principal no espera a lo
  secundario, y lo secundario que falla se avisa, no se oculta.

  MOODLE, simplificado a propósito: si el alumno YA estaba matriculado DE
  VERDAD en Moodle en origen (matriculas_moodle.estado = 'hecha'), no existe en
  todo el CRM una función para desmatricular — así que SIEMPRE se deja como
  tarea, nunca se intenta solo la mitad (matricular en destino sin desmatricular
  en origen dejaría al alumno duplicado en dos Moodles). Si aún no estaba
  «hecha» (programada/lista/fallo), no ha tocado Moodle de verdad todavía: se
  puede mover sola la fila al campus nuevo, sin pedir confirmación aparte.
*/

async function facturaEmitidaDeLaVenta(conversionId) {
  const { rows } = await query(
    `SELECT id, codigo, tipo, estado, numero, anulada_at, total
       FROM invoices
      WHERE conversion_id = $1 AND tipo <> 'rectificativa' AND anulada_at IS NULL AND estado <> 'cancelada'
      ORDER BY id DESC`,
    [conversionId]
  );
  return rows.find((f) => esFacturaEmitida(f)) || null;
}

async function matriculaMoodleVigente(conversionId) {
  const { rows: [m] } = await query(
    `SELECT id, estado, cursos, moodle_user_id FROM matriculas_moodle
      WHERE conversion_id = $1 AND estado <> 'cancelada' ORDER BY id DESC LIMIT 1`,
    [conversionId]
  );
  return m || null;
}

/** Vista previa (GET), sin tocar nada: lo mismo que se verá al confirmar. */
export async function vistaPrevia({ matriculaId, campusPermitidos = null }) {
  const { rows: [m] } = await query(
    `SELECT m.id, m.project_id, m.conversion_id, m.nombre, p.nombre AS campus_nombre
       FROM matriculas m LEFT JOIN projects p ON p.id = m.project_id
      WHERE m.id = $1`, [matriculaId]);
  if (!m) throw new AppError('Matrícula no encontrada', 404, 'NOT_FOUND');

  let venta = null;
  let cuotas = { total: 0, pendientes: 0 };
  let factura = null;
  let moodle = null;

  if (m.conversion_id) {
    const { rows: [c] } = await query(
      `SELECT id, project_id, importe_total, producto_contratado FROM conversions WHERE id = $1`, [m.conversion_id]);
    venta = c || null;
    const { rows: [cu] } = await query(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE fecha_cobro IS NULL)::int AS pendientes
         FROM conversion_installments WHERE conversion_id = $1`, [m.conversion_id]);
    cuotas = { total: cu.total, pendientes: cu.pendientes };
    const f = await facturaEmitidaDeLaVenta(m.conversion_id);
    factura = f ? { id: f.id, codigo: f.codigo, total: Number(f.total) } : null;
    const mm = await matriculaMoodleVigente(m.conversion_id);
    moodle = mm ? { ya_matriculado: mm.estado === 'hecha', cursos: mm.cursos || [] } : null;
  }

  const { rows: campusDestino } = campusPermitidos
    ? await query(`SELECT id, nombre FROM projects WHERE id = ANY($1::int[]) AND id <> $2 ORDER BY nombre`, [campusPermitidos, m.project_id])
    : await query(`SELECT id, nombre FROM projects WHERE NOT COALESCE(es_prueba, false) AND id <> $1 ORDER BY nombre`, [m.project_id]);

  return {
    matricula_id: m.id,
    conversion_id: m.conversion_id,
    campus_origen: { id: m.project_id, nombre: m.campus_nombre },
    campus_destino_posibles: campusDestino,
    venta,
    cuotas,
    factura_emitida: factura,
    moodle,
  };
}

async function resolverMoodle({ conversionId, campusDestinoId, matricula, userId, motivo }) {
  const mm = await matriculaMoodleVigente(conversionId);
  if (!mm) return { accion: 'sin_moodle' };

  if (mm.estado !== 'hecha') {
    // No ha tocado Moodle de verdad todavía: se puede mover sola, sin riesgo.
    await query(
      `UPDATE matriculas_moodle
          SET project_id = $2, estado = 'programada', cursos = NULL, motivo = NULL,
              proximo_intento_at = NULL, updated_at = NOW()
        WHERE id = $1`,
      [mm.id, campusDestinoId]);
    return { accion: 'movida_sola' };
  }

  // Ya matriculado de verdad en el Moodle de origen: no existe función de
  // desmatricular. Siempre tarea, nunca a medias.
  const cursos = (mm.cursos || []).map((c) => c.curso_nombre || `curso id ${c.curso_moodle_id}`).join(', ') || 'sus cursos';
  const tarea = await createTask({
    title: `Mover de Moodle a ${matricula.nombre || 'un alumno'} (matrícula #${matricula.id})`,
    description: `Está matriculado de verdad en el Moodle del campus de origen, en: ${cursos}. `
      + `Al mover su matrícula de campus (motivo: ${motivo}), hace falta desmatricularlo allí y matricularlo a mano en el Moodle del campus nuevo: no hay una función para hacerlo solo.`,
    priority: 'alta',
    project_id: campusDestinoId,
    assigned_to: userId || null,
    created_by: userId,
  });
  return { accion: 'tarea', tarea_id: tarea.id };
}

/**
 * Mueve la matrícula (y su venta, si tiene) al campus de destino.
 *
 * `campusPermitidos`: null = ve todo el CRM (superadmin/soporte); si no, la
 * lista de sus campus — el destino tiene que estar en ella.
 */
export async function mover({ matriculaId, campusDestinoId, motivo, userId, campusPermitidos = null, abonarFactura = false }) {
  if (campusPermitidos && !campusPermitidos.map(Number).includes(Number(campusDestinoId))) {
    throw new AppError('No tienes acceso a ese campus', 403, 'FORBIDDEN');
  }

  const client = await getClient();
  let matricula; let conversionId; let campusOrigenId; let movimiento;
  try {
    await client.query('BEGIN');
    const { rows: [m] } = await client.query(
      `SELECT id, project_id, conversion_id, nombre FROM matriculas WHERE id = $1 FOR UPDATE`, [matriculaId]);
    if (!m) throw new AppError('Matrícula no encontrada', 404, 'NOT_FOUND');
    if (Number(m.project_id) === Number(campusDestinoId)) {
      throw new AppError('Esa matrícula ya está en ese campus', 400, 'MISMO_CAMPUS');
    }
    campusOrigenId = m.project_id;
    conversionId = m.conversion_id;

    if (conversionId) {
      const { rowCount } = await client.query(
        `UPDATE conversions SET project_id = $2, updated_at = NOW() WHERE id = $1`, [conversionId, campusDestinoId]);
      if (!rowCount) throw new AppError('Venta no encontrada', 404, 'CONVERSION_NOT_FOUND');
    }

    const { rows: [matriculaMovida] } = await client.query(
      `UPDATE matriculas SET project_id = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [matriculaId, campusDestinoId]);
    matricula = matriculaMovida;

    const { rows: [mov] } = await client.query(
      `INSERT INTO matriculas_movimientos_campus (matricula_id, conversion_id, campus_origen_id, campus_destino_id, motivo, user_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [matriculaId, conversionId, campusOrigenId, campusDestinoId, motivo, userId || null]);
    movimiento = mov;

    await client.query('COMMIT');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ya cerrada */ }
    throw err;
  } finally {
    client.release();
  }

  // Desde aquí el movimiento YA ESTÁ confirmado. Lo que sigue es secundario.
  let abono = null;
  let moodleResultado = { accion: 'sin_moodle' };

  if (conversionId) {
    if (abonarFactura) {
      const factura = await facturaEmitidaDeLaVenta(conversionId);
      if (factura) {
        try {
          const r = await anularEmitida(factura.id, { motivo: `Movida de campus: ${motivo}`, userId });
          abono = r.abono || null;
        } catch (err) {
          logger.error({ err: err.message, facturaId: factura.id }, 'mover-campus: no se pudo abonar la factura');
          abono = { error: err.message };
        }
      }
    }

    try {
      moodleResultado = await resolverMoodle({ conversionId, campusDestinoId, matricula, userId, motivo });
    } catch (err) {
      logger.error({ err: err.message, conversionId }, 'mover-campus: no se pudo resolver Moodle');
      moodleResultado = { accion: 'error', error: err.message };
    }

    await query(
      `UPDATE matriculas_movimientos_campus SET abono_factura_id = $2, moodle_resultado = $3::jsonb WHERE id = $1`,
      [movimiento.id, abono?.id || null, JSON.stringify(moodleResultado)]);
  }

  return {
    matricula,
    movimiento: { ...movimiento, abono_factura_id: abono?.id || null, moodle_resultado: moodleResultado },
    abono,
  };
}

/** El historial, leído desde la ficha de la matrícula o desde la de la venta. */
export async function historialDeMovimientos({ matriculaId = null, conversionId = null }) {
  const where = matriculaId ? 'mv.matricula_id = $1' : 'mv.conversion_id = $1';
  const { rows } = await query(
    `SELECT mv.id, mv.matricula_id, mv.conversion_id, mv.motivo, mv.abono_factura_id, mv.moodle_resultado, mv.created_at,
            po.nombre AS campus_origen_nombre, pd.nombre AS campus_destino_nombre, u.nombre AS usuario
       FROM matriculas_movimientos_campus mv
       LEFT JOIN projects po ON po.id = mv.campus_origen_id
       LEFT JOIN projects pd ON pd.id = mv.campus_destino_id
       LEFT JOIN users u ON u.id = mv.user_id
      WHERE ${where}
      ORDER BY mv.created_at DESC, mv.id DESC`,
    [matriculaId || conversionId]
  );
  return rows;
}