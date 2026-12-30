import { query, getClient } from '../../shared/config/db.js';
import { conPosibleStripe } from './cuota-ya-cobrada.js';
import { AppError } from '../../shared/utils/AppError.js';
import { recalcularCobrado } from './cobrado.js';
import { antesDeBorrarCobro, COLUMNAS_DEL_BLOQUEO, conBloqueoDelCobro, cobroOcupado } from './cobro-facturado.js';
import { saldarCuotas, cargosStripeSueltos, cobroSueltoDeLaVenta, MARGEN } from './saldar-cuotas.js';

/** El mismo día, `meses` después; si ese mes no lo tiene, su último día (31/01 → 28/02 → 31/03). */
export function sumarMeses(iso, meses) {
  const d = new Date(`${(iso instanceof Date ? iso.toISOString() : String(iso)).slice(0, 10)}T00:00:00Z`);
  const [anio, mes] = [d.getUTCFullYear(), d.getUTCMonth() + meses];
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes, Math.min(d.getUTCDate(), ultimo))).toISOString().slice(0, 10);
}

export async function listByConversion(conversionId) {
  // Se añade la factura emitida por el pago de cada cuota (por payment_id) para
  // poder verla desde el plan de cuotas. Y el método y la referencia de su
  // cobro, que es lo que enseña «Editar pago» (una cuota saldada con un abono
  // no siempre tiene su propio `metodo`).
  const { rows } = await query(
    `SELECT ci.*, f.id AS factura_id, f.codigo AS factura_codigo, f.estado AS factura_estado,
            cp.metodo AS pago_metodo, cp.referencia AS pago_referencia,
            -- Anulada y a cero (CRM#1230) y si se puede deshacer: la misma regla
            -- que el servidor al deshacer (cobro-facturado.js).
            f.anulada_at IS NOT NULL AS factura_anulada,
            ${COLUMNAS_DEL_BLOQUEO('ci.payment_id')}
       FROM conversion_installments ci
       LEFT JOIN invoices f ON f.payment_id = ci.payment_id AND f.tipo <> 'proforma' AND f.estado <> 'cancelada'
       LEFT JOIN conversion_payments cp ON cp.id = ci.payment_id
      WHERE ci.conversion_id = $1 ORDER BY ci.numero ASC`,
    [conversionId]
  );
  // CRM#1339: a cada cuota pendiente, el cargo de Stripe sin enlazar que puede ser ella.
  return conPosibleStripe(conversionId, rows.map(conBloqueoDelCobro));
}

export async function generateInstallments(conversionId, numCuotas, importeTotal, fechaInicio, customInstallments = null, concepto = null) {
  const conceptoVal = concepto && String(concepto).trim() ? String(concepto).trim().slice(0, 160) : null;
  // Si llega customInstallments, lo usa tal cual. Si no, distribuye N cuotas
  // iguales mensuales desde fechaInicio (comportamiento original).
  const c = await getClient();
  try {
    await c.query('BEGIN');
    // Borra anteriores no cobradas
    await c.query(`DELETE FROM conversion_installments WHERE conversion_id = $1 AND fecha_cobro IS NULL`, [conversionId]);
    // Las nuevas van DETRÁS de las ya cobradas (CRM#888): numerar desde 1 chocaba
    // con la cuota 1 cobrada (número repetido) y el plan no se podía rehacer.
    const { rows: [{ ultima }] } = await c.query(
      'SELECT COALESCE(MAX(numero), 0)::int AS ultima FROM conversion_installments WHERE conversion_id = $1',
      [conversionId]);

    if (Array.isArray(customInstallments) && customInstallments.length > 0) {
      for (let i = 0; i < customInstallments.length; i++) {
        const cuota = customInstallments[i];
        const importe = Number(cuota.importe_previsto);
        const fecha = cuota.fecha_vencimiento;
        // El controlador ya lo valida (CRM#923); esto es la red por si otro camino
        // llama aquí: un dato mal escrito es un 400, no un 500.
        if (!isFinite(importe) || importe <= 0) throw new AppError(`Cuota ${i + 1}: importe inválido`, 400, 'VALIDATION_ERROR');
        if (!fecha) throw new AppError(`Cuota ${i + 1}: fecha de vencimiento requerida`, 400, 'VALIDATION_ERROR');
        await c.query(
          `INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento, concepto)
           VALUES ($1, $2, $3, $4, $5)`,
          [conversionId, ultima + i + 1, importe, fecha, conceptoVal]
        );
      }
    } else {
      const importeCuota = Math.round((Number(importeTotal) / numCuotas) * 100) / 100;
      for (let i = 0; i < numCuotas; i++) {
        const venc = sumarMeses(fechaInicio, i);
        const importe = i === numCuotas - 1
          // ultima cuota = total - sum(anteriores) para evitar redondeos
          ? Math.round((Number(importeTotal) - importeCuota * (numCuotas - 1)) * 100) / 100
          : importeCuota;
        await c.query(
          `INSERT INTO conversion_installments (conversion_id, numero, importe_previsto, fecha_vencimiento, concepto)
           VALUES ($1, $2, $3, $4, $5)`,
          [conversionId, ultima + i + 1, importe, venc, conceptoVal]
        );
      }
    }
    // Los cobros que ya hay y no saldan ninguna cuota saldan las nuevas, en
    // orden (CRM#888). Si el plan es «lo que queda» tras un pago inicial, ese
    // pago queda fuera: el plan suma menos que el total.
    await saldarCuotas(c, conversionId);
    await c.query('COMMIT');
    return await listByConversion(conversionId);
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}

export async function update(id, data) {
  const allowed = ['fecha_vencimiento', 'importe_previsto', 'enviar_email', 'notas', 'concepto'];
  const sets = []; const params = []; let idx = 1;
  for (const k of allowed) {
    if (data[k] !== undefined) { sets.push(`${k} = $${idx++}`); params.push(data[k]); }
  }
  if (!sets.length) return null;
  sets.push(`updated_at = NOW()`);
  params.push(id);
  const { rows } = await query(`UPDATE conversion_installments SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`, params);
  return rows[0];
}

// `referencia`: la del banco en una transferencia o un depósito (migración 206).
//
// ANTES DE APUNTAR, MIRAR SI YA ESTÁ PAGADA (CRM#888). 18/11: una gestora apuntó
// a mano la cuota 2 de una venta que ya la tenía pagada por Stripe en
// septiembre, y salió otra factura. La cuota salía pendiente porque el pago
// inicial no saldaba ninguna. Ahora, primero los cobros sueltos de la venta
// saldan sus cuotas; si con eso esta queda pagada, se dice cuál la paga
// (`ya_pagada`) y no se apunta nada. Y sin `confirmar`, se avisa (`aviso`) si
// hay un cargo de Stripe sin enlazar de este cliente por ese importe, si ya
// hay un cobro de la venta sin enlazar a ninguna cuota por ese importe y a
// menos de 3 días (CRM#1444: quedó "fuera del plan" pero puede que ya sea el
// de esta cuota), o si la venta ya está cobrada y esto la pasaría. Con
// `confirmar`, el de Stripe y el de la venta ya cobrada se saltan a
// propósito; el del cobro suelto, no: «apuntarlo igualmente» enlaza la cuota
// a ese cobro (`ya_pagada`) en vez de crear otro (CRM-ISEIE#867).
export async function markPaid(id, { fecha_cobro, importe_cobrado, metodo, notas, referencia }, { confirmar = false } = {}) {
  const c = await getClient();
  try {
    await c.query('BEGIN');
    const { rows: instRows } = await c.query(`SELECT * FROM conversion_installments WHERE id = $1 FOR UPDATE`, [id]);
    let inst = instRows[0];
    if (!inst) { await c.query('ROLLBACK'); return null; }
    if (inst.fecha_cobro) { await c.query('ROLLBACK'); throw new Error('Cuota ya cobrada'); }

    const saldadas = await saldarCuotas(c, inst.conversion_id);
    if (saldadas.length) {
      const { rows: tras } = await c.query('SELECT * FROM conversion_installments WHERE id = $1', [id]);
      inst = tras[0];
      if (inst?.fecha_cobro) {
        const { rows: cobro } = await c.query(
          `SELECT cp.id, cp.importe::float8 AS importe, cp.fecha::text AS fecha, f.codigo AS factura
             FROM conversion_payments cp
             LEFT JOIN invoices f ON f.payment_id = cp.id AND f.tipo <> 'proforma' AND f.estado <> 'cancelada'
            WHERE cp.id = $1 LIMIT 1`, [inst.payment_id]);
        await c.query('COMMIT');
        return { ...inst, ya_pagada: true, cobro: cobro[0] || null };
      }
    }

    const importe = Number(importe_cobrado || inst.importe_previsto);
    if (!confirmar) {
      const [cargo] = await cargosStripeSueltos((s, p) => c.query(s, p), inst.conversion_id, { importe });
      if (cargo) {
        await c.query('COMMIT'); // lo saldado arriba es cierto con o sin este cobro
        return { ...inst, aviso: 'CARGO_STRIPE_SUELTO', cargo };
      }
      const { rows: [v] } = await c.query(
        `SELECT importe_total::float8 AS total,
                COALESCE((SELECT SUM(importe) FROM conversion_payments WHERE conversion_id = $1), 0)::float8 AS cobrado
           FROM conversions WHERE id = $1`, [inst.conversion_id]);
      if (v && v.cobrado + importe > v.total + MARGEN) {
        await c.query('COMMIT');
        return { ...inst, aviso: 'PAGO_DE_MAS', total: v.total, cobrado: v.cobrado };
      }
    }
    // Un cobro de la venta sin enlazar a ninguna cuota (quedó "fuera del plan"
    // en el paso anterior), con este mismo importe y a menos de 3 días: es el
    // de esta cuota, se confirme o no (CRM#1444, gemela CRM-ISEIE#867). Sin
    // `confirmar` se avisa (si la venta ya se cobraría de más, ese aviso manda
    // primero, CRM#888); con `confirmar`, «apuntarlo igualmente» no crea un
    // cobro repetido: enlaza la cuota al que ya existe y queda `ya_pagada`.
    const [cobro] = await cobroSueltoDeLaVenta((s, p) => c.query(s, p), inst.conversion_id, { importe, fecha: fecha_cobro });
    if (cobro) {
      if (!confirmar) {
        await c.query('COMMIT');
        return { ...inst, aviso: 'COBRO_SUELTO_DE_LA_VENTA', cobro };
      }
      const { rows: enlazada } = await c.query(
        `UPDATE conversion_installments
            SET fecha_cobro = $1, importe_cobrado = $2, metodo = $3, payment_id = $4, updated_at = NOW()
          WHERE id = $5 RETURNING *`,
        [cobro.fecha, cobro.importe, cobro.metodo, cobro.id, id]
      );
      await c.query('COMMIT');
      return { ...enlazada[0], ya_pagada: true, cobro };
    }
    // Crear payment
    const { rows: payRows } = await c.query(
      `INSERT INTO conversion_payments (conversion_id, importe, fecha, notas, metodo, referencia)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [inst.conversion_id, importe_cobrado || inst.importe_previsto, fecha_cobro, notas || `Cuota ${inst.numero}`, metodo || null, referencia || null]
    );
    // importe_pagado = suma de los pagos, con el de esta cuota dentro (#692).
    await recalcularCobrado(c, inst.conversion_id);
    // Marcar cuota
    const { rows } = await c.query(
      `UPDATE conversion_installments
         SET fecha_cobro = $1, importe_cobrado = $2, metodo = $3, payment_id = $4, updated_at = NOW()
       WHERE id = $5 RETURNING *`,
      [fecha_cobro, importe_cobrado || inst.importe_previsto, metodo || null, payRows[0].id, id]
    );
    await c.query('COMMIT');
    return rows[0];
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}

// Edita un pago YA registrado (fecha_cobro / importe_cobrado / metodo).
// Mantiene en sync el conversion_payment correspondiente y el importe_pagado
// de la conversión (suma/resta el diff de importe).
//
// EL MÉTODO TAMBIÉN (15/10). El diálogo «Editar pago» enseñaba el desplegable
// de la forma de pago, pero no se mandaba ni se guardaba: cambiarlo no hacía
// nada y nadie se enteraba. Ahora se guarda en la cuota y en su cobro, y se
// devuelve `metodo_antes` para que el webhook de transferencias (206) sepa si
// el cobro acaba de pasar A transferencia o depósito.
export async function editPaid(id, { fecha_cobro, importe_cobrado, metodo, referencia }) {
  const c = await getClient();
  try {
    await c.query('BEGIN');
    const { rows: instRows } = await c.query(`SELECT * FROM conversion_installments WHERE id = $1 FOR UPDATE`, [id]);
    const inst = instRows[0];
    if (!inst) { await c.query('ROLLBACK'); return null; }
    if (!inst.fecha_cobro) { await c.query('ROLLBACK'); throw new Error('Cuota no pagada'); }

    const newImporte = importe_cobrado !== undefined ? Number(importe_cobrado) : Number(inst.importe_cobrado);
    const newFecha = fecha_cobro || inst.fecha_cobro;
    const diff = newImporte - Number(inst.importe_cobrado);
    // El método que vale es el del COBRO: una cuota saldada con un abono tiene
    // `payment_id` pero no siempre su propio `metodo`.
    let metodoAntes = inst.metodo || null;
    if (inst.payment_id) {
      const { rows: pg } = await c.query('SELECT metodo FROM conversion_payments WHERE id = $1', [inst.payment_id]);
      metodoAntes = pg[0]?.metodo || metodoAntes;
    }
    const newMetodo = metodo !== undefined ? (metodo || null) : metodoAntes;

    // Actualizar conversion_payment vinculado
    if (inst.payment_id) {
      await c.query(
        `UPDATE conversion_payments
            SET importe = $1, fecha = $2, metodo = $4,
                referencia = CASE WHEN $5::boolean THEN $6 ELSE referencia END
          WHERE id = $3`,
        [newImporte, newFecha, inst.payment_id, newMetodo, referencia !== undefined, referencia || null]
      );
    }
    // Si cambió el monto, importe_pagado vuelve a ser la suma de los pagos (#692).
    if (diff !== 0) await recalcularCobrado(c, inst.conversion_id);
    // Actualizar cuota
    const { rows } = await c.query(
      `UPDATE conversion_installments
         SET fecha_cobro = $1, importe_cobrado = $2, metodo = $4, updated_at = NOW()
       WHERE id = $3 RETURNING *`,
      [newFecha, newImporte, id, newMetodo]
    );
    await c.query('COMMIT');
    return { ...rows[0], metodo_antes: metodoAntes };
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally { c.release(); }
}

// Deshace el pago de una cuota: borra el conversion_payment, resta del
// importe_pagado de la conversión, y devuelve la cuota a estado "pendiente".
// Si el cobro tiene factura, se niega con la misma regla y el mismo texto que
// «Eliminar pago» (cobro-facturado.js, CRM#1228 + CRM#1230).
export async function unpay(id, { userId = null, ip = null } = {}) {
  const c = await getClient();
  try {
    await c.query('BEGIN');
    const { rows: instRows } = await c.query(`SELECT * FROM conversion_installments WHERE id = $1 FOR UPDATE`, [id]);
    const inst = instRows[0];
    if (!inst) { await c.query('ROLLBACK'); return null; }
    if (!inst.fecha_cobro) { await c.query('ROLLBACK'); throw new Error('Cuota no estaba pagada'); }
    // Con factura vigente, no: la factura se quedaba huérfana y luego se
    // enganchaba sola a otro cobro del mismo importe (CRM-ISEIE#856). Anulada y
    // a cero, sí (CRM-ISEIE#858). Bloquea el cobro, mira la comisión y deja el rastro.
    const { comisionPagada } = await antesDeBorrarCobro(c, {
      paymentId: inst.payment_id, conversionId: inst.conversion_id, accion: 'deshacer_pago_cuota', userId, ip,
    });

    // Borrar payment (cascade pone payment_id de la cuota en NULL automaticamente)
    if (inst.payment_id) {
      await c.query(`DELETE FROM conversion_payments WHERE id = $1`, [inst.payment_id]);
    }
    // Lo que queda de los pagos (#692).
    await recalcularCobrado(c, inst.conversion_id);
    // Limpiar la cuota
    const { rows } = await c.query(
      `UPDATE conversion_installments
         SET fecha_cobro = NULL, importe_cobrado = NULL, metodo = NULL, payment_id = NULL, updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id]
    );
    await c.query('COMMIT');
    return { ...rows[0], comision_pagada: comisionPagada };
  } catch (err) {
    await c.query('ROLLBACK');
    throw cobroOcupado(err) || err;
  } finally { c.release(); }
}

export async function remove(id) {
  // Permite borrar SOLO cuotas no cobradas (las pagadas hay que deshacer primero con unpay)
  await query(`DELETE FROM conversion_installments WHERE id = $1 AND fecha_cobro IS NULL`, [id]);
}
