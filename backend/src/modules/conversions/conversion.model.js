import { query, getClient } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { COBRADO_DE, recalcularCobrado } from './cobrado.js';
import { saldarCuotas, cargosStripeSueltos, notaDeDiferencia } from './saldar-cuotas.js';
import { activa as matriculaMoodleActiva } from '../matricula-moodle/matricula-moodle.config.js';
import { condicionDeCompartidas } from './compartidas.js';
// La parte de cada gestora en una venta compartida: UNA sola forma (#875).
import { esDeLaGestora } from './parteDeGestora.js';
import { CLASE_FACTURA, FACTURA_REAL } from '../invoices/clase.sql.js';
import { antesDeBorrarCobro, COLUMNAS_DEL_BLOQUEO, conBloqueoDelCobro, negarSiLaVentaNoSeBorra, cobroOcupado, negarSiTieneFactura } from './cobro-facturado.js';
import { comoLista } from '../../shared/utils/ambito.js';
import { VENTA_VENCIDA, SUSCRIPCION_SIN_PLAN } from './venta-vencida.js';

// EL DÍA DE UNA VENTA ES EL DE MADRID (#693). `CURRENT_DATE` es el día en la
// zona de la sesión de PostgreSQL, que en el servidor no tiene por qué ser la
// de la oficina: una venta registrada a las 00:30 de España quedaba con fecha
// de ayer si la base va en UTC. Mismo criterio que informes y correos
// (`APP_TIMEZONE`, por defecto Europe/Madrid). Validado: solo letras, '/', '_',
// '+', '-' (es un nombre de zona, va dentro del SQL).
const ZONA_APP = /^[A-Za-z_+\-/]+$/.test(process.env.APP_TIMEZONE || '')
  ? process.env.APP_TIMEZONE : 'Europe/Madrid';
export const HOY_EN_LA_OFICINA = `(NOW() AT TIME ZONE '${ZONA_APP}')::date`;

const LEAD_EXISTS_SQL = `SELECT id, project_id FROM leads WHERE id = $1`;

export async function leadBelongsToProject(leadId, projectId) {
  const { rows } = await query(LEAD_EXISTS_SQL, [leadId]);
  if (!rows[0]) return false;
  return rows[0].project_id === projectId;
}

export async function create(data) {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const {
      lead_id,
      project_id,
      producto_contratado,
      producto_contratado_id,
      importe_total,
      importe_pagado,
      metodo_pago,
      metodo_pago_inicial,   // método REAL del pago inicial (tarjeta, transferencia…)
      referencia_pago_inicial, // su referencia: nº de operación o el link/cobro de Stripe (24/11)
      fecha_compromiso_pago,
      fecha_conversion,
      notas_pago,
      items,             // array opcional [{descripcion, cantidad, precio_unitario, product_id?}]
      iva_pct,           // default 21
      iva_incluido,      // default false (sumar IVA al subtotal)
      iva_exento,        // default false
      descuento_tipo,    // 'none' | 'pct' | 'monto'
      descuento_valor,   // % o monto fijo
      subtotal_bruto,    // precio base antes de descuento/IVA (modo simple)
    } = data;

    const ivaPctVal = Number(iva_pct ?? 21);
    const isExento = !!iva_exento;
    const isIncluido = !!iva_incluido;
    const descTipo = ['pct', 'monto'].includes(descuento_tipo) ? descuento_tipo : 'none';
    const descVal = Number(descuento_valor || 0);

    // 1) Subtotal bruto: suma de items, o el importe_total ingresado (modo simple)
    const hasItems = Array.isArray(items) && items.length > 0;
    const subtotalBruto = hasItems
      ? items.reduce((s, it) => s + Number(it.cantidad || 1) * Number(it.precio_unitario || 0), 0)
      : Number(subtotal_bruto ?? importe_total ?? 0);

    // 2) Descuento. Solo sobre la formación: los adicionales (la apostilla,
    // CRM#1298) van sin descuento (Diego, 25/11: «sin descuento»).
    const sinDescuento = hasItems
      ? items.filter((it) => it?.adicional).reduce((s, it) => s + Number(it.cantidad || 1) * Number(it.precio_unitario || 0), 0)
      : 0;
    const conDescuento = Math.max(0, subtotalBruto - sinDescuento);
    let descImporte = 0;
    if (descTipo === 'pct') descImporte = conDescuento * descVal / 100;
    else if (descTipo === 'monto') descImporte = Math.min(descVal, conDescuento);
    descImporte = Number(descImporte.toFixed(2));

    // 3) Neto tras descuento
    const neto = Number((subtotalBruto - descImporte).toFixed(2));

    // 4) Base + IVA + total
    let base, ivaImp, total;
    if (isExento) {
      base = neto; ivaImp = 0; total = neto;
    } else if (isIncluido) {
      total = neto;
      base = neto / (1 + ivaPctVal / 100);
      ivaImp = total - base;
    } else {
      base = neto;
      ivaImp = base * ivaPctVal / 100;
      total = base + ivaImp;
    }
    base = Number(base.toFixed(2)); ivaImp = Number(ivaImp.toFixed(2)); total = Number(total.toFixed(2));
    const finalImporte = total;

    /*
      EL CURSO SALE DE LAS LINEAS CUANDO NO VIENE PUESTO (#41).

      Una venta con varios articulos nacia SIEMPRE sin curso: el dialogo manda
      `producto_contratado_id: null` a proposito --son varias lineas, no cabe
      una sola FK-- y el texto queda como «1x Curso A + 2x Curso B», que no
      cruza con nada del catalogo.

      Consecuencia: NINGUN PROFESOR COBRA COMISION por ellas, y se quedan en la
      lista del #41 para siempre. Son 321 ventas asi entre los dos CRM.

      Pero las lineas SI guardan su `product_id`. Si todas las que lo tienen
      apuntan al MISMO curso --lo normal: una venta de un curso partida en
      varias lineas, o con cantidad-- entonces ese es el curso de la venta y se
      pone.

      Si apuntan a cursos DISTINTOS no se inventa nada: ahi de verdad no hay un
      curso unico, y la venta sale en la lista del #41 para mirarla a mano. Es
      la misma regla que el cruce por nombre: con dos candidatos, ninguno.
    */
    let cursoId = producto_contratado_id || null;
    if (!cursoId && Array.isArray(items) && items.length) {
      const deLasLineas = [...new Set(
        items.filter((it) => !it?.adicional).map((it) => it?.product_id).filter((x) => x != null).map(Number)
      )];
      if (deLasLineas.length === 1) cursoId = deLasLineas[0];
    }

    // INSERT conversion (IVA + descuento)
    const { rows: convRows } = await client.query(
      `INSERT INTO conversions
        (lead_id, project_id, producto_contratado, producto_contratado_id, importe_total, importe_pagado,
         metodo_pago, fecha_compromiso_pago, fecha_conversion, notas_pago,
         iva_pct, iva_incluido, iva_exento, base_imponible, iva_importe,
         subtotal_bruto, descuento_tipo, descuento_valor, descuento_importe)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::date, ${HOY_EN_LA_OFICINA}), $10,
               $11, $12, $13, $14, $15, $16, $17, $18, $19)
       RETURNING *`,
      [lead_id, project_id, producto_contratado, cursoId,
       finalImporte, importe_pagado, metodo_pago, fecha_compromiso_pago, fecha_conversion, notas_pago,
       isExento ? 0 : ivaPctVal, isIncluido, isExento, base, ivaImp,
       Number(subtotalBruto.toFixed(2)), descTipo, descVal, descImporte]
    );
    const conversion = convRows[0];

    // La solicitud de admisión de esa persona (#198): suele llegar ANTES que la
    // venta («una solicitud llega antes de que haya venta», Diego 01/10). Si está
    // en este campus y aún no tiene venta, se une ahora a esta (la más reciente).
    await client.query(
      `UPDATE matriculas SET conversion_id = $1, updated_at = NOW()
        WHERE id = (SELECT id FROM matriculas
                     WHERE project_id = $2 AND lead_id = $3 AND conversion_id IS NULL
                     ORDER BY COALESCE(webhook_received_at, created_at) DESC, id DESC
                     LIMIT 1)`,
      [conversion.id, project_id, lead_id]
    );

    // INSERT items (si vienen)
    if (Array.isArray(items) && items.length > 0) {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const cant = Number(it.cantidad || 1);
        const precio = Number(it.precio_unitario || 0);
        const subt = Number((cant * precio).toFixed(2));
        await client.query(
          `INSERT INTO conversion_items
            (conversion_id, product_id, descripcion, cantidad, precio_unitario, subtotal, orden)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [conversion.id, it.product_id || null, it.descripcion || 'Artículo sin descripción',
           cant, precio, subt, i]
        );
      }
    }

    // Si hay importe_pagado > 0, crear primer payment. Guardamos su id en la
    // conversión devuelta para que el servicio pueda facturar ESE abono inicial.
    if (Number(importe_pagado) > 0) {
      const { rows: firstPay } = await client.query(
        `INSERT INTO conversion_payments (conversion_id, importe, fecha, notas, metodo, referencia)
         VALUES ($1, $2, COALESCE($3::date, ${HOY_EN_LA_OFICINA}), $4, $5, $6) RETURNING id, importe, metodo`,
        [conversion.id, importe_pagado, fecha_conversion, 'Pago inicial',
         (metodo_pago_inicial || (metodo_pago && metodo_pago !== 'fraccionado' ? metodo_pago : 'tarjeta')),
         referencia_pago_inicial || null]
      );
      conversion._initial_payment_id = firstPay[0].id;
      conversion._initial_payment_importe = Number(firstPay[0].importe);
      // Para el webhook de transferencias (206): el servicio avisa tras el COMMIT.
      conversion._initial_payment_metodo = firstPay[0].metodo;
    }

    // Fecha de inicio del curso (#767). Aparte del INSERT y solo si llega: así
    // crear una venta sin ella no depende de que la migración 311 esté puesta.
    if (data.fecha_inicio) {
      await client.query('UPDATE conversions SET fecha_inicio = $2 WHERE id = $1', [conversion.id, data.fecha_inicio]);
      conversion.fecha_inicio = data.fecha_inicio;
    }

    // El pago inicial es el único cobro que no pasa por `recalcularCobrado`
    // (el campo se escribe en el INSERT): la matrícula en Moodle se programa
    // aquí, en la misma transacción. Apagado el interruptor, no hace nada.
    if (Number(importe_pagado) > 0 && matriculaMoodleActiva()) {
      const { alCambiarElCobro } = await import('../matricula-moodle/matricula-moodle.service.js');
      await alCambiarElCobro(client, conversion.id, { antes: 0, ahora: Number(importe_pagado) });
    }

    // Cambiar status del lead a convertido
    await client.query(
      `UPDATE leads SET status = 'convertido', updated_at = NOW() WHERE id = $1`,
      [lead_id]
    );

    // Historial
    await client.query(
      `INSERT INTO lead_status_history (lead_id, status_anterior, status_nuevo, changed_by)
       SELECT $1, status, 'convertido', $2 FROM leads WHERE id = $1`,
      [lead_id, data.changed_by || null]
    );

    await client.query('COMMIT');
    return conversion;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function findById(id) {
  const { rows } = await query(
    // Lo cobrado, de los pagos (#692): «Cobrado 430 €» con «Pagos registrados
    // (0)» era el campo guardado contra la lista de abajo. `importe_pagado`
    // pisa al de `c.*` (va después); el guardado se devuelve aparte para que
    // la pantalla avise si no cuadra. Pendiente nunca negativo: lo cobrado de
    // más va en su propio campo.
    `SELECT c.*,
            -- Suscripción de Stripe activa sin plan de cuotas (CRM#1570): no sale «vencida».
            ${SUSCRIPCION_SIN_PLAN('c')} AS suscripcion_sin_plan,
            -- Vencida con la regla de todo el CRM (CRM#1570): con plan, por sus cuotas.
            (${VENTA_VENCIDA('c')} AND cob.cobrado < c.importe_total - 0.005) AS vencida,
            l.nombre as lead_nombre, l.email as lead_email,
            p.nombre as proyecto_nombre, p.slug as proyecto_slug,
            cob.cobrado AS importe_pagado,
            c.importe_pagado AS importe_pagado_guardado,
            GREATEST(c.importe_total - cob.cobrado, 0) AS importe_pendiente,
            GREATEST(cob.cobrado - c.importe_total, 0) AS cobrado_de_mas
     FROM conversions c
     CROSS JOIN LATERAL (SELECT ${COBRADO_DE('c')} AS cobrado) cob
     LEFT JOIN leads l ON l.id = c.lead_id
     LEFT JOIN projects p ON p.id = c.project_id
     WHERE c.id = $1`,
    [id]
  );
  if (!rows[0]) return null;
  const conversion = rows[0];

  // Items de la conversion (multi-product)
  const { rows: items } = await query(
    `SELECT id, product_id, descripcion, cantidad, precio_unitario, subtotal, orden
     FROM conversion_items
     WHERE conversion_id = $1
     ORDER BY orden ASC`,
    [id]
  );
  conversion.items = items;

  // Cada pago trae SU factura (una factura por pago). Enlazamos por payment_id
  // e incluimos los datos de cliente para que el front sepa si faltan datos.
  const { rows: payments } = await query(
    `SELECT cp.id, cp.importe, cp.fecha, cp.notas, cp.metodo, cp.referencia, cp.created_at,
            -- Un cobro puede saldar más de una cuota (CRM#888): «3, 4», y una
            -- sola fila por cobro (con el JOIN salía repetido).
            (SELECT string_agg(ci.numero::text, ', ' ORDER BY ci.numero)
               FROM conversion_installments ci WHERE ci.payment_id = cp.id) AS cuota_numero,
            (cp.metodo = 'tarjeta_stripe' OR EXISTS (
              SELECT 1 FROM stripe_payments sp
               WHERE sp.conversion_payment_id = cp.id AND sp.status = 'succeeded'
            )) AS pagado_por_stripe,
            i.id  AS factura_id, i.codigo AS factura_codigo, i.estado AS factura_estado,
            i.tipo AS factura_tipo, i.cliente_nif, i.cliente_direccion, i.cliente_ciudad,
            i.cliente_cp, i.cliente_pais, i.items AS factura_items,
            -- La factura salió sola sin mandarse: «la envía la gestora» (#764, 24/11).
            i.envio_nota AS factura_envio_nota, i.sent_to_email AS factura_enviada_a,
            i.anulada_at IS NOT NULL AS factura_anulada,
            -- Si se puede borrar y por qué no: la misma regla que el borrado (CRM#1228 + #1230).
            ${COLUMNAS_DEL_BLOQUEO('cp.id')}
       FROM conversion_payments cp
       LEFT JOIN invoices i ON i.payment_id = cp.id AND i.estado <> 'cancelada'
      WHERE cp.conversion_id = $1
      ORDER BY cp.fecha DESC, cp.id DESC`,
    [id]
  );
  conversion.payments = payments.map(conBloqueoDelCobro);

  // Cuotas (plan de pago fraccionado) con la factura de la cuota ya cobrada.
  const { rows: installments } = await query(
    `SELECT ci.id, ci.numero, ci.importe_previsto, ci.fecha_vencimiento,
            ci.fecha_cobro, ci.importe_cobrado, ci.metodo, ci.payment_id,
            ci.cobro_auto_cancelado_el, ci.cobro_auto_cancelado_motivo, ci.notas,
            -- CRM#1438: devuelta, en disputa o disputa perdida/ganada (migración 374).
            ci.incidencia, ci.incidencia_at, ci.incidencia_nota,
            (ci.metodo = 'tarjeta_stripe' OR EXISTS (
              SELECT 1 FROM stripe_payments sp
               WHERE sp.conversion_payment_id = ci.payment_id AND sp.status = 'succeeded'
            )) AS pagado_por_stripe,
            i.id AS factura_id, i.codigo AS factura_codigo, i.estado AS factura_estado,
            i.tipo AS factura_tipo, i.cliente_nif, i.cliente_direccion, i.cliente_ciudad,
            i.cliente_cp, i.cliente_pais, i.anulada_at IS NOT NULL AS factura_anulada,
            ${COLUMNAS_DEL_BLOQUEO('ci.payment_id')}
       FROM conversion_installments ci
       LEFT JOIN invoices i ON i.payment_id = ci.payment_id AND i.estado <> 'cancelada'
      WHERE ci.conversion_id = $1
      ORDER BY ci.numero ASC`,
    [id]
  );
  conversion.installments = installments.map(conBloqueoDelCobro);
  return conversion;
}

export async function findByLead(leadId) {
  // Devuelve payments y refunds embebidos (json_agg) para evitar N+1 desde el front.
  const { rows } = await query(
    `SELECT c.*,
            -- Suscripción de Stripe activa sin plan de cuotas (CRM#1570): no sale «vencida».
            ${SUSCRIPCION_SIN_PLAN('c')} AS suscripcion_sin_plan,
            -- Vencida con la regla de todo el CRM (CRM#1570): con plan, por sus cuotas.
            (${VENTA_VENCIDA('c')} AND cob.cobrado < c.importe_total - 0.005) AS vencida,
            -- De los pagos, como el detalle de la venta (#692).
            cob.cobrado AS importe_pagado,
            GREATEST(c.importe_total - cob.cobrado, 0) AS importe_pendiente,
            GREATEST(cob.cobrado - c.importe_total, 0) AS cobrado_de_mas,
            COALESCE((SELECT json_agg(ci_row ORDER BY ci_row.orden)
                      FROM (
                        SELECT id, product_id, descripcion, cantidad, precio_unitario, subtotal, orden
                          FROM conversion_items WHERE conversion_id = c.id
                      ) ci_row), '[]'::json) AS items,
            COALESCE((SELECT json_agg(cp_row ORDER BY cp_row.fecha DESC, cp_row.id DESC)
                      FROM (
                        SELECT id, importe, fecha, notas, created_at
                          FROM conversion_payments WHERE conversion_id = c.id
                      ) cp_row), '[]'::json) AS payments,
            (SELECT COUNT(*) FROM conversion_payments WHERE conversion_id = c.id) AS payments_count,
            COALESCE((SELECT json_agg(cr_row ORDER BY cr_row.fecha DESC, cr_row.id DESC)
                      FROM (
                        SELECT cr.id, cr.importe, cr.fecha, cr.motivo, cr.created_at,
                               u.nombre AS created_by_nombre
                          FROM conversion_refunds cr
                          LEFT JOIN users u ON u.id = cr.created_by
                         WHERE cr.conversion_id = c.id
                      ) cr_row), '[]'::json) AS refunds,
            COALESCE((SELECT SUM(importe) FROM conversion_refunds WHERE conversion_id = c.id), 0) AS refunds_total
     FROM conversions c
     CROSS JOIN LATERAL (SELECT ${COBRADO_DE('c')} AS cobrado) cob
     WHERE c.lead_id = $1
     ORDER BY c.fecha_conversion DESC, c.id DESC`,
    [leadId]
  );
  return rows;
}

export async function findAll({ projectId, projectIds = null, leadId, responsableId, pendiente, vencido, pendingBilling, producto, compartidas = null, cobradoDeMas, from, to, page, limit }) {
  const conditions = [];
  const params = [];
  let idx = 1;

  // Un campus o los de una empresa (#73): aquí dentro son lo mismo, una lista.
  // La misma en la lista, en las tarjetas y en «Por proyecto».
  const lista = comoLista(projectId, projectIds);
  if (lista) { conditions.push(`c.project_id = ANY($${idx++}::int[])`); params.push(lista); }
  if (leadId) { conditions.push(`c.lead_id = $${idx++}`); params.push(leadId); }
  if (responsableId) { conditions.push(esDeLaGestora('c', `$${idx++}`)); params.push([].concat(responsableId).map(Number)); }
  // Pagada o no, por lo que suman sus pagos (#692), no por el campo guardado.
  if (pendiente === 'true') { conditions.push(`${COBRADO_DE('c')} < c.importe_total`); }
  if (pendiente === 'false') { conditions.push(`${COBRADO_DE('c')} >= c.importe_total`); }
  // CRM-ISEIE#1024: ventas con más cobrado que su importe total.
  if (cobradoDeMas === 'true') { conditions.push(`${COBRADO_DE('c')} > c.importe_total + 0.005`); }
  if (vencido === 'true') {
    // Con plan, por sus cuotas; sin plan, por el compromiso, salvo suscripción activa (CRM#1570).
    conditions.push(`${VENTA_VENCIDA('c')} AND ${COBRADO_DE('c')} < c.importe_total`);
  }
  // pendingBilling: conversion sin importe (backfill u otras a completar)
  if (pendingBilling === 'true') {
    conditions.push(`(c.importe_total = 0 OR c.notas_pago LIKE 'Backfill 2026-06-16%')`);
  }
  if (producto) { conditions.push(`TRIM(c.producto_contratado) = $${idx++}`); params.push(String(producto).trim()); }
  // Solo compartidas o solo enteras (#163). Cambia qué ventas salen, no cuánto
  // le cuenta cada una a la gestora: eso lo sigue diciendo `conversion_reparto`.
  const deCompartidas = condicionDeCompartidas(compartidas, 'c');
  if (deCompartidas) conditions.push(deCompartidas);
  if (from) { conditions.push(`c.fecha_conversion >= $${idx++}`); params.push(from); }
  if (to) { conditions.push(`c.fecha_conversion <= $${idx++}`); params.push(to); }

  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const offset = (page - 1) * limit;

  // JOIN a leads necesario si filtramos por l.responsable_id
  const countJoin = 'LEFT JOIN leads l ON l.id = c.lead_id';
  // Totales sobre TODO el filtro, no sobre la pagina: las tarjetas de arriba
  // sumaban solo las filas visibles y por eso no cuadraban nunca.
  const { rows: countRows } = await query(
    `SELECT COUNT(*) AS count,
            COALESCE(SUM(c.importe_total), 0) AS total_importe,
            -- «Cobrado de esas ventas» y «Pendiente», de los pagos (#692). Lo
            -- pendiente no baja de 0 venta a venta: una cobrada de más no
            -- puede tapar lo que deben otras. Lo de más va aparte.
            COALESCE(SUM(cob.cobrado), 0) AS total_pagado,
            COALESCE(SUM(GREATEST(c.importe_total - cob.cobrado, 0)), 0) AS total_pendiente,
            COALESCE(SUM(GREATEST(cob.cobrado - c.importe_total, 0)), 0) AS total_cobrado_de_mas,
            COUNT(*) FILTER (WHERE cob.cobrado > c.importe_total + 0.005) AS ventas_cobradas_de_mas,
            COALESCE(SUM(COALESCE(c.iva_importe, c.importe_total * 0.21 / 1.21)), 0) AS total_iva,
            -- Cuantas de estas ventas tienen factura de verdad. Una proforma no
            -- cuenta: es un presupuesto, no obliga a nadie. Una anulada tampoco.
            COUNT(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM invoices i
               WHERE i.conversion_id = c.id
                 AND ${FACTURA_REAL}
            )) AS facturadas,
            /*
              «Sin factura» no significa lo mismo en todos los casos: la mayoria
              estan marcadas NO REQUIERE FACTURA --una decision tomada, no un
              descuido-- y otras no tienen importe. Meterlas en el mismo saco
              convierte la unica cifra que hay que vigilar en ruido.
            */
            COUNT(*) FILTER (WHERE c.factura_no_requerida IS TRUE) AS no_requiere_factura,
            COUNT(*) FILTER (WHERE
              NOT EXISTS (SELECT 1 FROM invoices i
                           WHERE i.conversion_id = c.id
                             AND ${FACTURA_REAL})
              AND c.factura_no_requerida IS NOT TRUE
              AND COALESCE(c.importe_total, 0) > 0
            ) AS pendientes_de_facturar
       FROM conversions c
       CROSS JOIN LATERAL (SELECT ${COBRADO_DE('c')} AS cobrado) cob
       ${countJoin} ${where}`,
    params
  );
  const total = parseInt(countRows[0].count);
  const totales = {
    importe: Number(countRows[0].total_importe),
    pagado: Number(countRows[0].total_pagado),
    pendiente: Number(countRows[0].total_pendiente),
    cobradoDeMas: {
      n: Number(countRows[0].ventas_cobradas_de_mas),
      importe: Number(countRows[0].total_cobrado_de_mas),
    },
    iva: Number(countRows[0].total_iva),
    facturadas: Number(countRows[0].facturadas),
    sinFactura: total - Number(countRows[0].facturadas),
    // De las que no tienen factura: cuantas es porque no la necesitan y cuantas
    // estan de verdad pendientes.
    noRequiereFactura: Number(countRows[0].no_requiere_factura),
    pendientesDeFacturar: Number(countRows[0].pendientes_de_facturar),
  };

  /*
    Por que Facturacion enseña mas filas que Ventas en el mismo dia.

    Diego, el 09/09: «pongo ventas del 8 al 8 y sale 1». Y salia bien: ese dia
    hubo UNA venta nueva y DOS facturas, porque la otra era una cuota de una
    venta de julio. Una venta a plazos emite una factura por cada cobro, y esas
    facturas caen en el mes en que se cobran, no en el que se vendio.

    Ventas cuenta VENTAS y Facturacion cuenta FACTURAS: las dos cifras son
    correctas y distintas. Lo que faltaba era que la pantalla lo dijera. Asi que
    se cuentan aparte las facturas del periodo que pertenecen a ventas
    anteriores, que son exactamente las que sobran al comparar.
  */
  let facturasDeAntes = { n: 0, importe: 0 };
  let facturadoEnPeriodo = { n: 0, importe: 0 };
  /*
    LAS FACTURAS DEL PERIODO, REPARTIDAS COMO LAS VE FACTURACION.

    Diego: «dice que hay 1 venta y 2 cuotas en ISEIH y yo solo veo 1 y 1.
    Necesito que eso use los datos de facturacion». Tenia razon: aqui se
    contaban cuotas por fecha de COBRO y alli por fecha de FACTURA, y 52 de los
    142 cobros facturados de 2026 llevan fechas distintas. Dos pantallas que
    cuentan cosas distintas no coinciden nunca, y explicarlo no arregla nada.

    Ahora se cuentan FACTURAS por fecha de emision, con la MISMA regla que el
    listado de Facturacion --`CLASE_FACTURA`, en un fichero compartido--. Lo
    que dice esta tarjeta es exactamente lo que se ve alli con las mismas
    fechas: si no coincide, es un fallo, no una explicacion pendiente.
  */
  const vacio = () => ({ n: 0, importe: 0 });
  let facturasPorClase = { venta: vacio(), cuota: vacio(), parte: vacio(), suelta: vacio() };
  if (from && to) {
    const args = [from, to];
    // El mismo recorte de proyecto que el resto de la consulta, pero sobre la
    // factura: si se esta mirando una sociedad, sus facturas y no las demas.
    let alcance = 'TRUE';
    if (lista) { args.push(lista); alcance = `i.project_id = ANY($3::int[])`; }
    // Los mismos recortes que la lista y que «Por proyecto»: gestora y curso.
    // Sin esto la tarjeta decia 3 cuotas y la lista enseñaba 1 al filtrar.
    let porGestora = '', porProducto = '';
    if (responsableId) { args.push([].concat(responsableId).map(Number)); porGestora = `AND ${esDeLaGestora('cv', `$${args.length}`)}`; }
    if (producto) { args.push(String(producto).trim()); porProducto = `AND TRIM(cv.producto_contratado) = $${args.length}`; }
    // Y el «Reparto» (#163, revisión de Diego 05/11). Con `cv` en LEFT JOIN, una
    // factura suelta (sin venta) no es compartida: no sale con «Solo
    // compartidas» y sí con «Solo enteras», que es lo que da la condición.
    const repartoCv = condicionDeCompartidas(compartidas, 'cv');
    const porReparto = repartoCv ? `AND ${repartoCv}` : '';
    const { rows: [fa] } = await query(
      `WITH f AS (
         SELECT i.total, cv.id AS venta_id, cv.fecha_conversion, ${CLASE_FACTURA} AS clase
           FROM invoices i
           LEFT JOIN conversions cv ON cv.id = i.conversion_id
           LEFT JOIN leads l ON l.id = cv.lead_id
          WHERE ${FACTURA_REAL}
            AND i.fecha_emision >= $1 AND i.fecha_emision <= $2
            AND ${alcance} ${porGestora} ${porProducto} ${porReparto}
       )
       SELECT COUNT(*)::int AS n_todas,
              COALESCE(SUM(total), 0) AS importe_todas,
              -- Las que no son de una venta de este periodo: cuotas de ventas
              -- anteriores, o facturas sueltas sin venta detras.
              COUNT(*) FILTER (WHERE venta_id IS NULL OR fecha_conversion < $1)::int AS n_de_antes,
              COALESCE(SUM(total) FILTER (WHERE venta_id IS NULL OR fecha_conversion < $1), 0) AS importe_de_antes,
              COUNT(*) FILTER (WHERE clase = 'venta')::int  AS n_venta,
              COALESCE(SUM(total) FILTER (WHERE clase = 'venta'), 0)  AS i_venta,
              COUNT(*) FILTER (WHERE clase = 'cuota')::int  AS n_cuota,
              COALESCE(SUM(total) FILTER (WHERE clase = 'cuota'), 0)  AS i_cuota,
              COUNT(*) FILTER (WHERE clase = 'parte')::int  AS n_parte,
              COALESCE(SUM(total) FILTER (WHERE clase = 'parte'), 0)  AS i_parte,
              COUNT(*) FILTER (WHERE clase = 'suelta')::int AS n_suelta,
              COALESCE(SUM(total) FILTER (WHERE clase = 'suelta'), 0) AS i_suelta
         FROM f`,
      args);
    facturasDeAntes = { n: Number(fa.n_de_antes), importe: Number(fa.importe_de_antes) };
    facturadoEnPeriodo = { n: Number(fa.n_todas), importe: Number(fa.importe_todas) };
    facturasPorClase = {
      venta:  { n: Number(fa.n_venta),  importe: Number(fa.i_venta) },
      cuota:  { n: Number(fa.n_cuota),  importe: Number(fa.i_cuota) },
      parte:  { n: Number(fa.n_parte),  importe: Number(fa.i_parte) },
      suelta: { n: Number(fa.n_suelta), importe: Number(fa.i_suelta) },
    };
  }
  totales.facturasDeAntes = facturasDeAntes;
  totales.facturadoEnPeriodo = facturadoEnPeriodo;
  totales.facturasPorClase = facturasPorClase;
  /*
    POR PROYECTO, cuando se mira una empresa entera.

    Diego: «si veo una empresa, ver cuales de esos proyectos se recibio ventas
    y las cuotas». Con CEDIA elegida la tarjeta suma siete campus y no dice de
    cual es cada euro. Se reparte con las MISMAS reglas que las tarjetas: las
    ventas por fecha de venta, las cuotas por factura y clase compartida. Suma
    de la columna = tarjeta, o es un fallo.
  */
  let porProyecto = [];
  if (from && to) {
    const args = [from, to];
    let alcanceC = 'TRUE', alcanceI = 'TRUE';
    if (lista) { args.push(lista); alcanceC = `c.project_id = ANY($${args.length}::int[])`; alcanceI = `i.project_id = ANY($${args.length}::int[])`; }
    // Los MISMOS recortes que las tarjetas --gestora y curso--, o la columna no
    // sumaria la tarjeta en cuanto se filtre. Salio en la revision.
    let porGestora = '', porProducto = '';
    if (responsableId) { args.push([].concat(responsableId).map(Number)); porGestora = `AND ${esDeLaGestora('c', `$${args.length}`)}`; }
    if (producto) { args.push(String(producto).trim()); porProducto = `AND TRIM(c.producto_contratado) = $${args.length}`; }
    // Y el «Reparto» (#163): la columna tiene que sumar la tarjeta con el filtro puesto.
    const repartoC = condicionDeCompartidas(compartidas, 'c');
    const porReparto = repartoC ? `AND ${repartoC}` : '';
    const { rows } = await query(
      `WITH v AS (
         SELECT c.project_id, COUNT(*)::int AS ventas, COALESCE(SUM(c.importe_total), 0) AS importe_ventas
           FROM conversions c
           LEFT JOIN leads l ON l.id = c.lead_id
          WHERE c.fecha_conversion >= $1 AND c.fecha_conversion <= $2 AND ${alcanceC} ${porGestora} ${porProducto} ${porReparto}
          GROUP BY c.project_id),
       q AS (
         SELECT i.project_id, COUNT(*)::int AS cuotas, COALESCE(SUM(i.total), 0) AS importe_cuotas
           FROM invoices i
           JOIN conversions c ON c.id = i.conversion_id
           LEFT JOIN leads l ON l.id = c.lead_id
          WHERE ${FACTURA_REAL} AND i.fecha_emision >= $1 AND i.fecha_emision <= $2 AND ${alcanceI} ${porGestora} ${porProducto} ${porReparto}
            AND ${CLASE_FACTURA} = 'cuota'
          GROUP BY i.project_id)
       SELECT pr.id AS project_id, pr.nombre,
              COALESCE(v.ventas, 0) AS ventas, COALESCE(v.importe_ventas, 0) AS importe_ventas,
              COALESCE(q.cuotas, 0) AS cuotas, COALESCE(q.importe_cuotas, 0) AS importe_cuotas
         FROM projects pr
         LEFT JOIN v ON v.project_id = pr.id
         LEFT JOIN q ON q.project_id = pr.id
        WHERE (v.ventas IS NOT NULL OR q.cuotas IS NOT NULL)
        ORDER BY COALESCE(v.importe_ventas, 0) + COALESCE(q.importe_cuotas, 0) DESC, pr.nombre`,
      args);
    porProyecto = rows.map((r) => ({
      project_id: r.project_id, nombre: r.nombre,
      ventas: { n: Number(r.ventas), importe: Number(r.importe_ventas) },
      cuotas: { n: Number(r.cuotas), importe: Number(r.importe_cuotas) },
    }));
  }
  totales.porProyecto = porProyecto;


  /*
    El dinero que ENTRO en estas fechas, partido en dos.

    Diego: «tienes que poner ventas, mensualidades cobradas o cuotas cobradas».
    No se puede hacer por `es_mensualidad`: esa columna esta a false en todas las
    ventas, nadie la marca nunca. Lo que si esta en los datos es cual fue el
    PRIMER cobro de cada venta.

      · matricula — el primer cobro de una venta. Dinero de una venta nueva.
      · cuota     — cualquier cobro posterior. Una mensualidad de algo que ya
                    estaba vendido, aunque entre este mes.

    Es la misma regla que `ES_MATRICULA` de los informes, a proposito: otra
    definicion aqui haria que las dos pantallas dieran cifras distintas para la
    misma pregunta.
  */
  let cobrosDelPeriodo = {
    matricula: { n: 0, importe: 0 },
    cuotas: { n: 0, importe: 0 },
  };
  if (from && to) {
    const args = [from, to];
    let alcance = 'TRUE';
    if (lista) { args.push(lista); alcance = 'c.project_id = ANY($3::int[])'; }
    const { rows: [cb] } = await query(
      `WITH cobros AS (
         SELECT cp.importe,
                (NOT c.es_mensualidad AND NOT EXISTS (
                   SELECT 1 FROM conversion_payments p0
                    WHERE p0.conversion_id = cp.conversion_id
                      AND (p0.fecha < cp.fecha
                           OR (p0.fecha = cp.fecha AND p0.id < cp.id))
                 )) AS es_matricula
           FROM conversion_payments cp
           JOIN conversions c ON c.id = cp.conversion_id
          WHERE cp.fecha >= $1 AND cp.fecha <= $2 AND ${alcance}
       )
       SELECT COUNT(*) FILTER (WHERE es_matricula)::int AS n_matricula,
              COALESCE(SUM(importe) FILTER (WHERE es_matricula), 0) AS importe_matricula,
              COUNT(*) FILTER (WHERE NOT es_matricula)::int AS n_cuotas,
              COALESCE(SUM(importe) FILTER (WHERE NOT es_matricula), 0) AS importe_cuotas
         FROM cobros`,
      args);
    cobrosDelPeriodo = {
      matricula: { n: Number(cb.n_matricula), importe: Number(cb.importe_matricula) },
      cuotas: { n: Number(cb.n_cuotas), importe: Number(cb.importe_cuotas) },
    };
  }
  totales.cobrosDelPeriodo = cobrosDelPeriodo;

  const { rows } = await query(
    `SELECT c.id, c.lead_id, c.project_id, c.producto_contratado,
            -- De los pagos (#692): la columna «Pagado» y el estado de la fila.
            c.importe_total, cob.cobrado AS importe_pagado,
            GREATEST(c.importe_total - cob.cobrado, 0) AS importe_pendiente,
            c.fecha_compromiso_pago, c.metodo_pago,
            c.fecha_conversion, c.created_at,
            l.nombre as lead_nombre, l.email as lead_email,
            COALESCE(c.vendedora_id, l.responsable_id) AS responsable_id,
            COALESCE(uv.nombre, u.nombre) AS responsable_nombre,
            -- Atendida entre dos gestoras. Sin esto la fila enseña una sola
            -- —la del lead— y la venta repartida parece que no se reparte:
            -- Daniela dio una por perdida el 21/09 porque la lista no lo decia.
            EXISTS (SELECT 1 FROM conversion_vendedoras cv
                     WHERE cv.conversion_id = c.id) AS compartida,
            (SELECT string_agg(u2.nombre, ' + ' ORDER BY u2.nombre)
               FROM conversion_vendedoras cv
               JOIN users u2 ON u2.id = cv.user_id
              WHERE cv.conversion_id = c.id) AS reparto_nombres,
            p.nombre as proyecto_nombre
     FROM conversions c
     CROSS JOIN LATERAL (SELECT ${COBRADO_DE('c')} AS cobrado) cob
     LEFT JOIN leads l ON l.id = c.lead_id
     LEFT JOIN users u ON u.id = l.responsable_id
     LEFT JOIN users uv ON uv.id = c.vendedora_id
     LEFT JOIN projects p ON p.id = c.project_id
     ${where}
     ORDER BY c.fecha_conversion DESC, c.id DESC
     LIMIT $${idx++} OFFSET $${idx++}`,
    [...params, limit, offset]
  );

  return { conversions: rows, total, totales, page, limit, totalPages: Math.ceil(total / limit) };
}

/**
 * Las cuotas FACTURADAS en un periodo, una por una.
 *
 * Diego: «tiene que decir cuales son las cuotas y su numero de factura».
 *
 * Son facturas, no cobros: la misma lista, con la misma regla y las mismas
 * fechas, que se ve en Facturacion con la etiqueta CUOTA. Antes listaba cobros
 * por fecha de cobro y salian dos donde Facturacion enseñaba una --la de Laura
 * Estrada: cobrada el 8, facturada el 9--. Ahora suma exactamente lo que dice la
 * tarjeta, porque es la misma consulta.
 *
 * Se devuelve tambien el dia del cobro, por si no es el de la factura: es el
 * dato que explica el desfase cuando alguien lo mira desde el otro lado.
 */
export async function cuotasDelPeriodo({
  projectId = null, projectIds = null, from, to, responsableId = null, compartidas = null, limit = 300,
} = {}) {
  if (!from || !to) return [];
  const args = [from, to];
  
  let alcance = 'TRUE';
  // Un campus o los de una empresa (#73).
  const lista = comoLista(projectId, projectIds);
  if (lista) { args.push(lista); alcance = `i.project_id = ANY($${args.length}::int[])`; }
  let porGestora = '';
  if (responsableId) {
    args.push([].concat(responsableId).map(Number));
    porGestora = `AND ${esDeLaGestora('c', `$${args.length}`)}`;
  }
  // El «Reparto» (#163): la lista de cuotas, igual que la tarjeta.
  const repartoC = condicionDeCompartidas(compartidas, 'c');
  const porReparto = repartoC ? `AND ${repartoC}` : '';
  args.push(limit);

  const { rows } = await query(
    `SELECT i.id AS factura_id, i.codigo AS factura, i.fecha_emision AS fecha, i.total AS importe,
            c.id AS venta_id, c.fecha_conversion AS fecha_de_la_venta,
            COALESCE(NULLIF(TRIM(i.cliente_nombre), ''), l.nombre) AS cliente,
            COALESCE(p.nombre, NULLIF(TRIM(c.producto_contratado), '')) AS producto,
            -- El dia del cobro, que casi nunca es el de la factura.
            cp.fecha AS cobro_fecha
       FROM invoices i
       JOIN conversions c ON c.id = i.conversion_id
       LEFT JOIN leads l ON l.id = c.lead_id
       LEFT JOIN products p ON p.id = c.producto_contratado_id
       LEFT JOIN conversion_payments cp ON cp.id = i.payment_id
      WHERE ${FACTURA_REAL}
        AND i.fecha_emision >= $1 AND i.fecha_emision <= $2
        AND ${alcance} ${porGestora} ${porReparto}
        AND ${CLASE_FACTURA} = 'cuota'
      ORDER BY i.fecha_emision DESC, i.numero DESC
      LIMIT $${args.length}`,
    args);
  return rows;
}

/**
 * La lista de Ventas con fechas puestas: ventas del periodo + cuotas facturadas
 * del periodo, cada fila con su etiqueta.
 *
 * Diego: «ahi abajo debe de decirme cual es cuota y cual es venta». La lista
 * eran solo ventas por fecha de venta, y el 8/9 salia UNA fila cuando
 * Facturacion enseñaba dos: la venta de Maria Jose y la cuota de Mary Flor.
 *
 * Las cuotas salen de las FACTURAS --por fecha de emision y con la regla
 * compartida de clase.sql.js--, no de los cobros: es lo que hace que esta lista
 * y Facturacion tengan exactamente las mismas filas para las mismas fechas.
 *
 * Las facturas de clase «venta» NO se añaden: esa venta ya esta en la lista
 * como venta. Las «suelta» tampoco: no cuelgan de ninguna venta y esta es la
 * pantalla de ventas. Las «parte» si, marcadas: son papel de mas de una venta
 * que ya se ve, y esconderlas volveria a descuadrar el recuento de facturas.
 */
export async function filasDelPeriodo({
  projectId = null, projectIds = null, from, to, responsableId = null, producto = null, compartidas = null, cobradoDeMas = null, page = 1, limit = 50,
} = {}) {
  if (!from || !to) return { filas: [], total: 0 };
  const args = [from, to];

  let alcanceC = 'TRUE';
  let alcanceI = 'TRUE';
  // Un campus o los de una empresa (#73).
  const lista = comoLista(projectId, projectIds);
  if (lista) { args.push(lista); alcanceC = `c.project_id = ANY($${args.length}::int[])`; alcanceI = `i.project_id = ANY($${args.length}::int[])`; }
  let porGestora = '';
  if (responsableId) {
    args.push([].concat(responsableId).map(Number));
    porGestora = `AND ${esDeLaGestora('c', `$${args.length}`)}`;
  }
  let porProducto = '';
  if (producto) {
    args.push(String(producto).trim());
    porProducto = `AND TRIM(c.producto_contratado) = $${args.length}`;
  }
  // Solo compartidas o solo enteras (#163): de la venta, también para sus cuotas.
  const deCompartidas = condicionDeCompartidas(compartidas, 'c');
  const porCompartidas = deCompartidas ? `AND ${deCompartidas}` : '';
  // CRM-ISEIE#1024: es un dato de la venta, no de cada cuota facturada por
  // separado; con el filtro puesto, las filas de factura (cuota/parte) se
  // quedan fuera.
  const soloCobradoDeMas = cobradoDeMas === 'true';
  const porCobradoDeMas = soloCobradoDeMas ? `AND ${COBRADO_DE('c')} > c.importe_total + 0.005` : '';
  args.push(limit, (Math.max(1, page) - 1) * limit);

  const { rows } = await query(
    `WITH ventas AS (
       SELECT 'venta'::text AS tipo, c.id AS venta_id, c.id AS clave_id, NULL::int AS factura_id,
              c.fecha_conversion AS fecha, c.fecha_conversion AS fecha_de_la_venta,
              c.lead_id, l.nombre::text AS cliente, c.producto_contratado::text AS producto,
              c.importe_total AS total, ${COBRADO_DE('c')} AS pagado, -- de los pagos (#692)
              -- Todas sus facturas, para verlas en la fila de la venta.
              (SELECT string_agg(x.codigo, ', ' ORDER BY x.numero) FROM invoices x
                WHERE x.conversion_id = c.id AND x.tipo <> 'proforma' AND x.estado <> 'cancelada') AS factura,
              COALESCE(c.factura_no_requerida, false) AS factura_no_requerida,
              -- Atendida entre dos gestoras. La fila lo dice para que no
              -- parezca que la venta esta contada a medias por un error.
              EXISTS (SELECT 1 FROM conversion_vendedoras cv WHERE cv.conversion_id = c.id) AS compartida
         FROM conversions c
         LEFT JOIN leads l ON l.id = c.lead_id
        WHERE c.fecha_conversion >= $1 AND c.fecha_conversion <= $2
          AND ${alcanceC} ${porGestora} ${porProducto} ${porCompartidas} ${porCobradoDeMas}
     ),
     facturas AS (
       SELECT (${CLASE_FACTURA})::text AS tipo, c.id AS venta_id, i.id AS clave_id, i.id AS factura_id,
              i.fecha_emision AS fecha, c.fecha_conversion AS fecha_de_la_venta,
              c.lead_id, COALESCE(NULLIF(TRIM(i.cliente_nombre), ''), l.nombre)::text AS cliente,
              COALESCE(p.nombre, NULLIF(TRIM(c.producto_contratado), ''))::text AS producto,
              i.total AS total,
              CASE WHEN i.estado = 'pagada' THEN i.total ELSE 0 END AS pagado,
              i.codigo::text AS factura,
              false AS factura_no_requerida,
              EXISTS (SELECT 1 FROM conversion_vendedoras cv WHERE cv.conversion_id = c.id) AS compartida
         FROM invoices i
         JOIN conversions c ON c.id = i.conversion_id
         LEFT JOIN leads l ON l.id = c.lead_id
         LEFT JOIN products p ON p.id = c.producto_contratado_id
        WHERE ${FACTURA_REAL}
          AND i.fecha_emision >= $1 AND i.fecha_emision <= $2
          AND ${alcanceI} ${porGestora} ${porProducto} ${porCompartidas}
     ),
     filas AS (
       SELECT * FROM ventas
       UNION ALL
       SELECT * FROM facturas WHERE tipo IN ('cuota', 'parte')${soloCobradoDeMas ? ' AND false' : ''}
     )
     SELECT *, COUNT(*) OVER () AS total_filas
       FROM filas
      ORDER BY fecha DESC, (tipo = 'venta') DESC, clave_id DESC
      LIMIT $${args.length - 1} OFFSET $${args.length}`,
    args);
  return { filas: rows, total: rows.length ? Number(rows[0].total_filas) : 0 };
}

export async function update(id, fields) {
  // `fecha_inicio` (#767) solo se escribe si llega: sin la 311, el resto sigue igual.
  const allowed = ['producto_contratado', 'producto_contratado_id', 'importe_total', 'metodo_pago', 'fecha_compromiso_pago', 'fecha_conversion', 'notas_pago', 'fecha_inicio'];
  const sets = [];
  const params = [];
  let idx = 1;

  for (const key of allowed) {
    if (fields[key] !== undefined) {
      sets.push(`${key} = $${idx++}`);
      params.push(fields[key]);
    }
  }
  if (!sets.length) return null;
  sets.push(`updated_at = NOW()`);
  params.push(id);

  const { rows } = await query(
    `UPDATE conversions SET ${sets.join(', ')} WHERE id = $${idx} RETURNING *`,
    params
  );
  return rows[0];
}

// opts.allowOverpay: permite registrar un cobro que supere el importe_total de la venta.
// Lo usa el cobro automático de Stripe: el dinero entró de verdad, y cuando excede el total
// lo que suele estar mal es el total previsto, no el cobro. El flujo manual sigue bloqueado.
// `referencia`: la del banco en una transferencia o un depósito (migración 206).
export async function addPayment(conversionId, { importe, fecha, notas, metodo, referencia, origen, origen_ref }, opts = {}) {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    // Verificar que la conversion existe y lock
    // Lo cobrado, de los pagos (#692): partir del acumulado arrastraba
    // cualquier desfase de antes a la venta para siempre.
    const { rows: convRows } = await client.query(
      `SELECT c.id, c.importe_total, ${COBRADO_DE('c')} AS cobrado
         FROM conversions c WHERE c.id = $1 FOR UPDATE`,
      [conversionId]
    );
    if (!convRows[0]) {
      await client.query('ROLLBACK');
      return { error: 'NOT_FOUND' };
    }

    const nuevoTotal = Number(convRows[0].cobrado) + Number(importe);
    if (!opts.allowOverpay && nuevoTotal > Number(convRows[0].importe_total)) {
      await client.query('ROLLBACK');
      return { error: 'OVERPAY' };
    }

    // UN COBRO QUE YA ENTRÓ SOLO NO SE APUNTA OTRA VEZ A MANO (#766).
    //
    // La casilla «duplicado permitido» es para dos cobros de verdad iguales
    // (dos cuotas el mismo día). Pero si el que ya está lo registró el CRM desde
    // PayPal o desde el extracto del banco, el de la mano es ese mismo dinero:
    // ahí la casilla no vale. Va ANTES del aviso de duplicado normal para que la
    // pantalla no pregunte «¿registrarlo igualmente?» y luego diga que no.
    // Solo se mira en lo que apunta una persona (`opts.manual`); los registros
    // automáticos ya buscan su equivalente antes.
    if (opts.manual) {
      const { rows: auto } = await client.query(
        `SELECT id, importe, fecha, notas, metodo, origen FROM conversion_payments
          WHERE conversion_id = $1
            -- Los cobros de un adicional (CRM#1298) también los apunta una
            -- persona: no son «un cobro que entró solo».
            AND origen IS NOT NULL AND origen <> 'adicional'
            AND ABS(importe - $2::numeric) < 0.01
            AND ABS(fecha - COALESCE($3::date, CURRENT_DATE)) <= 3
          ORDER BY id LIMIT 1`,
        [conversionId, importe, fecha]
      );
      if (auto[0]) {
        await client.query('ROLLBACK');
        return { error: 'DUPLICATE_AUTOMATICO', existing: auto[0] };
      }
    }

    // ESE PAGO YA ENTRÓ POR STRIPE (CRM#888). Si hay un cargo de Stripe cobrado
    // y sin enlazar de este cliente por el mismo importe, apuntarlo a mano lo
    // cuenta dos veces (y acaba con dos facturas). Se avisa como un duplicado:
    // la pantalla pregunta y, si de verdad es otro pago, se sigue.
    if (opts.manual && !opts.allowDuplicate) {
      const [cargo] = await cargosStripeSueltos((s, p) => client.query(s, p), conversionId, { importe });
      if (cargo) {
        await client.query('ROLLBACK');
        return { error: 'CARGO_STRIPE_SUELTO', existing: cargo };
      }
    }

    // Anti-duplicado: el mismo importe en la misma venta con menos de 3 dias
    // de diferencia es casi siempre el mismo cobro metido dos veces (a mano y
    // por la sincronizacion de Stripe). Se puede forzar con allowDuplicate.
    if (!opts.allowDuplicate) {
      const { rows: dup } = await client.query(
        `SELECT id, importe, fecha, notas, metodo FROM conversion_payments
          WHERE conversion_id = $1
            AND ABS(importe - $2::numeric) < 0.01
            AND ABS(fecha - COALESCE($3::date, CURRENT_DATE)) <= 3
          ORDER BY id LIMIT 1`,
        [conversionId, importe, fecha]
      );
      if (dup[0]) {
        await client.query('ROLLBACK');
        return { error: 'DUPLICATE', existing: dup[0] };
      }
    }

    // INSERT payment
    // `origen`/`origen_ref` (#766): de dónde vino el cobro (PayPal, el banco) y su
    // id allí. Hay un índice único detrás: el mismo cobro no entra dos veces.
    const { rows: payRows } = await client.query(
      `INSERT INTO conversion_payments (conversion_id, importe, fecha, notas, metodo, referencia, origen, origen_ref)
       VALUES ($1, $2, COALESCE($3, CURRENT_DATE), $4, $5, $6, $7, $8)
       RETURNING *`,
      [conversionId, importe, fecha, notas, metodo || null, referencia || null, origen || null, origen_ref || null]
    );

    // importe_pagado = suma de los pagos, con este ya dentro (#692).
    await recalcularCobrado(client, conversionId);

    // LA VENTA DE UN LINK CUENTA EL DÍA DE SU PRIMER COBRO (Diego, 03/12/2026).
    // Desde el 24/11 la venta nace al crear el link (links-pago.venta.js), con la
    // fecha de ese día. Si el alumno paga semanas después, la venta quedaba en un
    // mes sin cobro y el cobro en otro mes sin venta: Karla veía 500 € cobrados en
    // diciembre y 0 ventas. Con el primer cobro, la venta pasa a la fecha de ese
    // cobro. Solo las que creó el link (sus notas) y solo hacia delante.
    await client.query(
      `UPDATE conversions c SET fecha_conversion = $2::date, updated_at = NOW()
        WHERE c.id = $1
          AND c.notas_pago LIKE 'Venta creada por el CRM al crear el link de pago%'
          AND c.fecha_conversion < $2::date
          AND (SELECT count(*) FROM conversion_payments p WHERE p.conversion_id = c.id) = 1`,
      [conversionId, payRows[0].fecha]);

    // Si la venta tiene plan de cuotas, el cobro salda la primera pendiente por
    // número, con su fecha y su importe; y con él, cualquier cobro de antes que
    // se hubiera quedado sin cuota (CRM#888). Antes solo saldaba si llegaba
    // para la cuota entera y empezando por la «más antigua»: un pago inicial
    // suelto hacía que el cobro de septiembre saldara la cuota 1.
    // Con `cuotaId` (el link de pago de UNA cuota, plan de pago del 19/11/2026),
    // el cobro salda esa cuota y no la primera pendiente.
    // Si Stripe dice qué cuota es (la factura del cobro automático), manda Stripe
    // aunque haya otra antes pendiente (CRM#309): esa tiene su propio reintento.
    // CRM#1438: la diferencia con lo previsto queda anotada en la cuota.
    const cuotaPedida = opts.cuotaId ? Number(opts.cuotaId) : null;
    if (cuotaPedida) {
      const { rows: [prev] } = await client.query(
        'SELECT importe_previsto FROM conversion_installments WHERE id = $1 AND conversion_id = $2',
        [cuotaPedida, conversionId]);
      const nota = prev ? notaDeDiferencia(importe, prev.importe_previsto) : null;
      await client.query(
        `UPDATE conversion_installments
            SET fecha_cobro = $1::date, importe_cobrado = $2, payment_id = $3, metodo = $4,
                notas = CASE WHEN $7::text IS NULL THEN notas ELSE concat_ws(' · ', NULLIF(notas, ''), $7::text) END,
                updated_at = NOW()
          WHERE id = $5 AND conversion_id = $6 AND fecha_cobro IS NULL`,
        [payRows[0].fecha, importe, payRows[0].id, metodo || null, cuotaPedida, conversionId, nota]);
    }
    await saldarCuotas(client, conversionId);

    await client.query('COMMIT');
    return { payment: payRows[0], nuevoImportePagado: nuevoTotal };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Devuelve { conversion_id, lead_id, responsable_id } del pago para RBAC.
export async function getPaymentOwnership(paymentId) {
  const { query } = await import('../../shared/config/db.js');
  const { rows } = await query(
    `SELECT cp.id AS payment_id, cp.conversion_id, c.lead_id, l.responsable_id, l.project_id
     FROM conversion_payments cp
     JOIN conversions c ON c.id = cp.conversion_id
     JOIN leads l ON l.id = c.lead_id
     WHERE cp.id = $1`,
    [paymentId]
  );
  return rows[0] || null;
}

/**
 * Borrar un cobro.
 *
 * Hacia solo la mitad: quitaba el pago y restaba el importe, pero dejaba la
 * CUOTA marcada como cobrada y la FACTURA viva y en «pagada». Las claves
 * ajenas son ON DELETE SET NULL, asi que el enlace se iba en silencio y lo
 * demas se quedaba diciendo que ese dinero entro.
 *
 * Paso de verdad con las facturas 2026/0101 y 0102: se creo la venta a las
 * 14:14:07, se cobro la cuota a las 14:14:40 y se borro el pago a las 14:15:30.
 * La cuota siguio «cobrada» y la factura «pagada», de un dinero que ya no
 * existia.
 *
 * Ahora hace lo mismo que `unpay`, que si lo hacia bien, y ademas NO deja
 * borrar un cobro que ya tiene factura emitida: eso no se deshace borrando, se
 * deshace anulándola (CRM#793). Anulada y a cero, el cobro ya se puede borrar
 * (CRM-ISEIE#858). La regla es la de «Deshacer el pago»: cobro-facturado.js.
 */
export async function deletePayment(paymentId, { userId = null, ip = null } = {}) {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `SELECT id, conversion_id, importe FROM conversion_payments WHERE id = $1`,
      [paymentId]
    );
    if (!rows[0]) {
      await client.query('ROLLBACK');
      return null;
    }

    // Una factura emitida no se borra por detras, salvo anulada y a cero. La
    // regla (y su texto) es la misma que en «Deshacer el pago» de una cuota:
    // `cobro-facturado.js` (CRM-ISEIE#856 + #858). Ahí se bloquea el cobro, se
    // mira la comisión de la gestora y se deja el rastro.
    const { comisionPagada } = await antesDeBorrarCobro(client, {
      paymentId, conversionId: rows[0].conversion_id, accion: 'eliminar_pago', userId, ip,
    });

    // La cuota vuelve a pendiente. Sin esto seguiria diciendo que se cobro.
    await client.query(
      `UPDATE conversion_installments
          SET fecha_cobro = NULL, importe_cobrado = NULL, metodo = NULL,
              payment_id = NULL, updated_at = NOW()
        WHERE payment_id = $1`,
      [paymentId]
    );

    await client.query(`DELETE FROM conversion_payments WHERE id = $1`, [paymentId]);
    // Lo que queda de los pagos, no «lo de antes menos este» (#692).
    await recalcularCobrado(client, rows[0].conversion_id);

    await client.query('COMMIT');
    return { ...rows[0], comision_pagada: comisionPagada };
  } catch (err) {
    await client.query('ROLLBACK');
    throw cobroOcupado(err) || err;
  } finally {
    client.release();
  }
}

/**
 * Mover un cobro de una venta a otra (CRM#1433/CRM-ISEIE#1024): para cuando
 * se apuntó en la venta equivocada. Mismo tope del pendiente que un cobro
 * nuevo, pero mirado en la venta DESTINO. No se mueve un cobro con factura
 * emitida (mismo motivo que `deletePayment`), y la cuota que tuviera en la
 * venta de origen vuelve a pendiente: ese cobro ya no es suyo.
 */
export async function movePayment(paymentId, destinoConversionId, { comentario = null, userId = null, ip = null } = {}) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [pago] } = await client.query(
      `SELECT cp.id, cp.conversion_id, cp.importe, cp.origen, c.project_id, c.lead_id
         FROM conversion_payments cp JOIN conversions c ON c.id = cp.conversion_id
        WHERE cp.id = $1 FOR UPDATE`,
      [paymentId]
    );
    if (!pago) { await client.query('ROLLBACK'); return { error: 'NOT_FOUND' }; }
    if (pago.conversion_id === Number(destinoConversionId)) { await client.query('ROLLBACK'); return { error: 'SAME_CONVERSION' }; }
    // Un cobro de un adicional (CRM#1298) apunta a una línea de la venta de
    // origen por origen_ref: moverlo dejaría a la vieja pidiéndolo de nuevo
    // y a la nueva sin nada que lo explique (revisión de molinangel).
    if (pago.origen === 'adicional') { await client.query('ROLLBACK'); return { error: 'PAYMENT_IS_ADICIONAL' }; }
    // Una devolución ya registrada de este cobro: la venta vieja se queda
    // restando un dinero que ya no tiene y la nueva lo contaría entero
    // (revisión de molinangel).
    const { rows: devolucionYa } = await client.query(
      `SELECT 1 FROM conversion_refunds WHERE payment_id = $1 LIMIT 1`,
      [paymentId]
    );
    if (devolucionYa[0]) { await client.query('ROLLBACK'); return { error: 'PAYMENT_HAS_REFUND' }; }
    // Factura con número (incluida una proforma numerada: es serie fiscal,
    // revisión de Diego del 28/11) o comisión de tutor ya pagada: misma regla
    // que para borrar el cobro (antes esto solo miraba `tipo <> 'proforma'`,
    // revisión de molinangel del 14/12 y del 28/12).
    await negarSiTieneFactura(client, paymentId);
    const { rows: [destino] } = await client.query(
      `SELECT c.id, c.importe_total, c.project_id, c.lead_id, ${COBRADO_DE('c')} AS cobrado FROM conversions c WHERE c.id = $1 FOR UPDATE`,
      [destinoConversionId]
    );
    if (!destino) { await client.query('ROLLBACK'); return { error: 'DESTINO_NOT_FOUND' }; }
    // Mismo campus siempre (revisión de Diego, 14/12): otra empresa, otra serie de facturas.
    if (destino.project_id !== pago.project_id) { await client.query('ROLLBACK'); return { error: 'DISTINTO_CAMPUS' }; }
    const nuevoTotalDestino = Number(destino.cobrado) + Number(pago.importe);
    // Margen de 0,005€: sin él, sumar decimales puede dar un OVERPAY falso
    // (revisión de molinangel).
    if (nuevoTotalDestino > Number(destino.importe_total) + 0.005) { await client.query('ROLLBACK'); return { error: 'OVERPAY' }; }
    await client.query(
      `UPDATE conversion_installments SET fecha_cobro = NULL, importe_cobrado = NULL, metodo = NULL, payment_id = NULL, updated_at = NOW() WHERE payment_id = $1`,
      [paymentId]
    );
    await client.query(`UPDATE conversion_payments SET conversion_id = $2 WHERE id = $1`, [paymentId, destinoConversionId]);
    // El cargo original (Stripe, PayPal o del extracto del banco) se quedaba
    // apuntando a la venta vieja (revisión de Diego, 14/12).
    await client.query(`UPDATE stripe_payments SET conversion_id = $2 WHERE conversion_payment_id = $1`, [paymentId, destinoConversionId]);
    await client.query(`UPDATE paypal_payments SET conversion_id = $2 WHERE conversion_payment_id = $1`, [paymentId, destinoConversionId]);
    await client.query(`UPDATE movimientos_banco SET conversion_id = $2 WHERE conversion_payment_id = $1`, [paymentId, destinoConversionId]);
    // Si el cobro esperaba su factura en la cola de la facturación pausada,
    // esa fila seguía apuntando a la venta vieja (revisión de molinangel).
    await client.query(
      `UPDATE facturacion_cola_pausa SET conversion_id = $2 WHERE payment_id = $1 AND procesado_at IS NULL`,
      [paymentId, destinoConversionId]
    );
    // Comisiones de tutor PENDIENTES de este cobro: eran del curso/tutor de la
    // venta vieja y ya no valen para la nueva. Se borran (no se marcan
    // "revertida": con el mismo tutor el índice único impediría crear la
    // correcta en la próxima reconciliación — revisión de molinangel). Las ya
    // pagadas bloquean arriba.
    await client.query(
      `DELETE FROM tutor_commissions WHERE payment_id = $1 AND estado = 'pendiente'`,
      [paymentId]
    );
    await recalcularCobrado(client, pago.conversion_id);
    await recalcularCobrado(client, destinoConversionId);
    // La cuota de la venta destino que este cobro cubre seguía "pendiente"
    // hasta que se reconciliaba (revisión de molinangel).
    await saldarCuotas(client, destinoConversionId);
    // Rastro del movimiento: quién, de qué venta a cuál y por qué (revisión de
    // Diego, 14/12 y 28/12 — es dinero, no puede quedar sin rastro). En las dos
    // fichas si son alumnos distintos.
    if (userId) {
      await client.query(
        `INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, 'cobro_movido', $2::jsonb, $3)`,
        [userId, JSON.stringify({
          payment_id: Number(paymentId), importe: Number(pago.importe),
          origen_conversion_id: pago.conversion_id, destino_conversion_id: Number(destinoConversionId), comentario,
        }), ip]
      );
      const nota = `Cobro de ${Number(pago.importe).toFixed(2)}€ movido ${pago.lead_id === destino.lead_id ? 'a otra venta del mismo alumno' : 'a la venta de otro alumno'}. Motivo: ${comentario}`;
      for (const leadId of new Set([pago.lead_id, destino.lead_id].filter(Boolean))) {
        await client.query(
          `INSERT INTO lead_interactions (lead_id, tipo, nota, created_by, fecha) VALUES ($1, 'nota', $2, $3, NOW())`,
          [leadId, nota, userId]
        );
      }
    }
    await client.query('COMMIT');
    return { origenId: pago.conversion_id, destinoId: Number(destinoConversionId) };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Buscar venta destino de CUALQUIER alumno del mismo campus que el cobro de
 * origen (CRM-ISEIE#1143, construida desde cero: no se encontró su rama en el
 * remoto). Antes «Unir a otra venta» solo ofrecía las demás ventas del MISMO
 * lead; con un cobro apuntado al alumno equivocado no había forma de
 * arreglarlo sin tocar la base a mano. El campus y el acceso al cobro de
 * origen los exige ya la guardia de la ruta (`:paymentId`); aquí dentro,
 * además, el alcance de quien busca si lleva uno (defensa en profundidad:
 * el PATCH que mueve de verdad vuelve a comprobar RBAC en el destino).
 */
export async function buscarDestino(paymentId, q, { responsableIds = null, limit = 10 } = {}) {
  const { rows: [origen] } = await query(
    `SELECT c.id AS conversion_id, c.project_id FROM conversion_payments cp
       JOIN conversions c ON c.id = cp.conversion_id WHERE cp.id = $1`,
    [paymentId]
  );
  if (!origen) return null;
  const cond = ['c.project_id = $1', 'c.id <> $2', '(l.nombre ILIKE $3 OR l.email ILIKE $3)'];
  const params = [origen.project_id, origen.conversion_id, `%${q}%`];
  let idx = 4;
  if (responsableIds) { cond.push(`l.responsable_id = ANY($${idx++}::int[])`); params.push(responsableIds); }
  params.push(limit);
  const { rows } = await query(
    `SELECT c.id, c.lead_id, c.producto_contratado, c.importe_total,
            ${COBRADO_DE('c')} AS importe_pagado,
            GREATEST(c.importe_total - ${COBRADO_DE('c')}, 0) AS importe_pendiente,
            l.nombre AS lead_nombre, l.email AS lead_email
       FROM conversions c
       LEFT JOIN leads l ON l.id = c.lead_id
      WHERE ${cond.join(' AND ')}
      ORDER BY c.id DESC
      LIMIT $${idx}`,
    params
  );
  return rows;
}

/**
 * Devolver lo que sobra de UN cobro (CRM#1433/CRM-ISEIE#1024, revisión del
 * equipo del 28/12): «Devolver» borraba el pago ENTERO aunque solo una parte
 * fuera de más. Con un único pago de 650€ en una venta de 500, se perdían
 * los 500€ de verdad cobrados. Ahora se reduce el propio cobro a lo que de
 * verdad corresponde; solo se borra entero cuando es ÍNTEGRAMENTE lo que
 * sobra (mismo caso de antes, sigue igual que «Quitar»).
 */
export async function refundExcess(paymentId, { userId = null, ip = null, comentario = null } = {}) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [pago] } = await client.query(
      `SELECT cp.id, cp.conversion_id, cp.importe, c.importe_total, ${COBRADO_DE('c')} AS cobrado
         FROM conversion_payments cp JOIN conversions c ON c.id = cp.conversion_id
        WHERE cp.id = $1 FOR UPDATE`,
      [paymentId]
    );
    if (!pago) { await client.query('ROLLBACK'); return { error: 'NOT_FOUND' }; }
    const cobradoDeMas = Math.max(Number(pago.cobrado) - Number(pago.importe_total), 0);
    if (cobradoDeMas < 0.005) { await client.query('ROLLBACK'); return { error: 'NOT_OVERPAID' }; }
    const exceso = Math.min(cobradoDeMas, Number(pago.importe));
    const nuevoImporte = Number(pago.importe) - exceso;

    if (nuevoImporte < 0.005) {
      // Es íntegramente lo que sobra: se borra, como ya hacía «Devolver».
      const { comisionPagada } = await antesDeBorrarCobro(client, {
        paymentId, conversionId: pago.conversion_id, accion: 'devolver_exceso', userId, ip,
      });
      await client.query(
        `UPDATE conversion_installments SET fecha_cobro = NULL, importe_cobrado = NULL, metodo = NULL, payment_id = NULL, updated_at = NOW() WHERE payment_id = $1`,
        [paymentId]
      );
      await client.query(`DELETE FROM conversion_payments WHERE id = $1`, [paymentId]);
      await recalcularCobrado(client, pago.conversion_id);
      await client.query('COMMIT');
      return { conversionId: pago.conversion_id, devuelto: exceso, importeFinal: 0, borrado: true, comisionPagada };
    }

    // Queda parte real cobrada: se reduce el cobro, no se borra entero.
    await negarSiTieneFactura(client, paymentId);
    await client.query(`UPDATE conversion_payments SET importe = $2 WHERE id = $1`, [paymentId, nuevoImporte]);
    await recalcularCobrado(client, pago.conversion_id);
    if (userId) {
      await client.query(
        `INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, 'cobro_reducido_devolucion', $2::jsonb, $3)`,
        [userId, JSON.stringify({
          payment_id: Number(paymentId), conversion_id: pago.conversion_id,
          importe_anterior: Number(pago.importe), importe_nuevo: nuevoImporte, devuelto: exceso, comentario,
        }), ip]
      );
    }
    await client.query('COMMIT');
    return { conversionId: pago.conversion_id, devuelto: exceso, importeFinal: nuevoImporte, borrado: false };
  } catch (err) {
    await client.query('ROLLBACK');
    throw cobroOcupado(err) || err;
  } finally {
    client.release();
  }
}

export async function deleteConversion(id) {
  // Los cobros se van por cascada y las facturas se quedarían sin cobro ni
  // venta (SET NULL): la regla va aquí, con la venta y sus cobros bloqueados
  // para que no entre a la vez una factura o un cobro (CRM-ISEIE#862).
  //
  // Moodle y Stripe, DESPUÉS de esa comprobación (revisión de Diego, 28/11):
  // antes iban delante, y si entre la comprobación previa y esta entraba una
  // factura, el 409 llegaba con la matrícula y las cuotas ya canceladas y la
  // venta viva.
  const client = await getClient();
  // ¿Se han cancelado ya las cuotas en Stripe? Eso no se deshace: si el borrado
  // falla después, el 409 tiene que decirlo (revisión de Diego, 01/12).
  let stripeCancelado = false;
  try {
    await client.query('BEGIN');
    await negarSiLaVentaNoSeBorra(client, id, { bloquear: true });
    // Matrícula en Moodle (#767): la que aún no está hecha se cancela; la fila
    // se queda (sin venta) para saber qué pasó. En esta transacción: si algo
    // falla después, vuelve a estar como estaba. Apagado el interruptor, nada.
    if (matriculaMoodleActiva()) {
      const { alBorrarLaVenta } = await import('../matricula-moodle/matricula-moodle.service.js');
      await alBorrarLaVenta(id, client);
    }
    // Cobro automático (309): si Stripe tenía cuotas programadas, se cancelan:
    // borrada la venta, el CRM ya no sabría de ellas y Stripe las seguiría
    // cobrando. Es lo último antes del DELETE, porque no tiene vuelta atrás;
    // si Stripe no deja o no contesta a tiempo, 409 y no se borra nada.
    const { antesDeBorrarLaVenta } = await import('../links-pago/links-pago.cobro-auto.js');
    stripeCancelado = await antesDeBorrarLaVenta(id);
    await client.query(`DELETE FROM conversions WHERE id = $1`, [id]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    // Interbloqueo con otro cambio a la vez (QA de la PR, 30/11): PostgreSQL
    // aborta una de las dos. No se ha borrado nada; un 409 claro, no un 500.
    if (err?.code === '40P01') {
      throw new AppError('Esta venta se estaba cambiando a la vez desde otro sitio y no se ha borrado. Inténtalo de nuevo.'
        + (stripeCancelado
          ? ' Ojo: sus cuotas programadas en Stripe ya se han cancelado y el cobro automático no cobrará más; al reintentar se borra sin volver a cancelarlas.'
          : ''),
        409, 'VENTA_OCUPADA');
    }
    throw err;
  } finally {
    client.release();
  }
}

// Valores distintos de producto para el desplegable de filtros. Va aparte de
// findAll porque el listado esta paginado y no ve el catalogo completo.
export async function listProductos({ projectId, projectIds = null, responsableId }) {
  const cond = ["TRIM(COALESCE(c.producto_contratado, '')) <> ''"];
  const params = [];
  let idx = 1;
  // Un campus o los de una empresa (#73).
  const listaP = comoLista(projectId, projectIds);
  if (listaP) { cond.push(`c.project_id = ANY($${idx++}::int[])`); params.push(listaP); }
  if (responsableId) { cond.push(esDeLaGestora('c', `$${idx++}`)); params.push([].concat(responsableId).map(Number)); }
  const { rows } = await query(
    `SELECT DISTINCT TRIM(c.producto_contratado) AS producto
       FROM conversions c
       LEFT JOIN leads l ON l.id = c.lead_id
      WHERE ${cond.join(' AND ')}
      ORDER BY 1`,
    params
  );
  return rows.map(r => r.producto);
}
