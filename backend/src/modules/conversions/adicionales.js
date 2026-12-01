/*
  ADICIONALES DE LA VENTA (CRM#1298 / CRM-ISEIE#913, Diego 30/11/2026).

  Un adicional es algo que se vende con la formación pero no es formación: hoy,
  solo la Apostilla de La Haya (el producto del catálogo con `servicio`, ver la
  migración 333). Es una línea más de la venta (`conversion_items`), con su
  importe editable, y por eso:

    · CUENTA EN LA VENTA: suma al total, a lo cobrado, a los informes y a la
      comisión de la gestora (las comisiones van por lo cobrado).
    · NO LLEVA EL DESCUENTO de la formación (la 333: «sin descuento»).
    · NO ES EL CURSO DE LA VENTA: ni da nombre a la venta ni la quita de su
      curso (antes, formación + apostilla eran «dos cursos» y la venta se
      quedaba sin ninguno).
    · SALE DESGLOSADA EN LA FACTURA, como una línea propia. Diego: «son dos
      ítems y su IVA es único al final en ambos, como una factura normal». El
      IVA es el de la factura, el de siempre; aquí no se toca.

  ¿En qué factura va? Las facturas son por cobro, así que se reparte el cobro:

    1. Vendida con la venta (lo normal): el primer cobro paga primero el
       adicional y lo que sobra es formación. Si el cobro no llega, el resto
       del adicional va en el siguiente.
    2. Añadida DESPUÉS a una venta que ya tenía facturas (`cobro_aparte`):
       Diego: «dos facturas aparte». Ese adicional tiene su propio cobro
       (origen 'adicional', origen_ref = la línea), y su factura lleva solo el
       adicional. Los demás cobros de la venta siguen siendo formación.
*/
import { query, getClient } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

/** Los `product_id` de esa lista que son un servicio (adicional), no una formación. */
export async function productosAdicionales(productIds) {
  const ids = [...new Set((productIds || []).filter((x) => x != null).map(Number))];
  if (!ids.length) return new Set();
  const { rows } = await query(
    `SELECT id FROM products WHERE id = ANY($1::int[]) AND servicio IS NOT NULL`, [ids]);
  return new Set(rows.map((r) => Number(r.id)));
}

/**
 * Marca en las líneas que llegan al crear la venta cuáles son adicionales
 * (`adicional: true`). Lo usa el alta de la venta para el nombre, el curso y
 * el descuento.
 */
export async function marcarAdicionales(items) {
  if (!Array.isArray(items) || !items.length) return items;
  const servicios = await productosAdicionales(items.map((it) => it?.product_id));
  return items.map((it) => ({ ...it, adicional: it?.product_id != null && servicios.has(Number(it.product_id)) }));
}

/** Las líneas adicionales de una venta, con lo que vale cada una. */
export async function lineasAdicionales(conversionId, db = { query }) {
  const { rows } = await db.query(
    `SELECT ci.id, ci.descripcion, ci.cantidad, ci.precio_unitario, ci.subtotal,
            ci.cobro_aparte, p.servicio, ci.product_id
       FROM conversion_items ci
       JOIN products p ON p.id = ci.product_id
      WHERE ci.conversion_id = $1 AND p.servicio IS NOT NULL
      ORDER BY ci.orden, ci.id`, [conversionId]);
  return rows.map((r) => ({
    id: Number(r.id),
    descripcion: r.descripcion,
    servicio: r.servicio,
    product_id: Number(r.product_id),
    importe: r2(r.subtotal ?? Number(r.cantidad || 1) * Number(r.precio_unitario || 0)),
    cobro_aparte: !!r.cobro_aparte,
  }));
}

/**
 * Lo ya facturado de cada línea adicional, en las facturas vivas de la venta
 * (ni canceladas ni anuladas con su abono). `excluirFacturaId`: la que se está
 * rehaciendo, que no cuenta.
 */
async function facturadoPorLinea(conversionId, excluirFacturaId = null) {
  const { rows } = await query(
    `SELECT (it->>'conversion_item_id')::int AS item,
            SUM(COALESCE(NULLIF(it->>'cantidad', '')::numeric, 1)
                * COALESCE(NULLIF(it->>'precio_unitario', '')::numeric, 0)) AS facturado
       FROM invoices i
       CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(i.items) = 'array' THEN i.items ELSE '[]'::jsonb END) it
      WHERE i.conversion_id = $1 AND i.tipo = 'normal' AND i.estado <> 'cancelada'
        AND i.anulada_at IS NULL
        AND ($2::int IS NULL OR i.id <> $2)
        AND (it ? 'conversion_item_id')
      GROUP BY 1`, [conversionId, excluirFacturaId]);
  return new Map(rows.map((r) => [Number(r.item), r2(r.facturado)]));
}

/**
 * Las líneas de la factura de UN cobro, con los adicionales desglosados.
 *
 *   conceptoFormacion  el texto de la línea de formación de siempre
 *                      («Producto/servicio: servicio académico, …»).
 *   monto              lo que se factura (lo cobrado).
 *   paymentId          el cobro; si es el cobro propio de un adicional
 *                      (origen 'adicional'), la factura es solo ese adicional.
 *
 * Devuelve `[{ descripcion, cantidad: 1, precio_unitario, conversion_item_id? }]`.
 * Sin adicionales, una sola línea, como antes. Nunca lanza: si algo falla al
 * leer, factura como siempre (una línea), que es lo que había.
 */
export async function lineasDeLaFactura({ conversionId, monto, conceptoFormacion, paymentId = null, excluirFacturaId = null }) {
  const total = r2(monto);
  const solo = [{ descripcion: conceptoFormacion, cantidad: 1, precio_unitario: total }];
  try {
    const adicionales = await lineasAdicionales(conversionId);
    if (!adicionales.length) return solo;
    const facturado = await facturadoPorLinea(conversionId, excluirFacturaId);
    const pendiente = (a) => r2(Math.max(0, a.importe - (facturado.get(a.id) || 0)));

    // El cobro propio de un adicional: solo ese adicional.
    if (paymentId) {
      const { rows: [pago] } = await query(
        `SELECT origen, origen_ref FROM conversion_payments WHERE id = $1`, [paymentId]);
      if (pago?.origen === 'adicional') {
        const a = adicionales.find((x) => String(x.id) === String(pago.origen_ref));
        if (a) return [{ descripcion: a.descripcion, cantidad: 1, precio_unitario: total, conversion_item_id: a.id }];
      }
    }

    // Un cobro de la venta: primero lo que falta de los adicionales vendidos
    // con ella (no los de cobro aparte), y el resto es formación.
    let queda = total;
    const lineas = [];
    for (const a of adicionales.filter((x) => !x.cobro_aparte)) {
      const parte = r2(Math.min(pendiente(a), queda));
      if (parte <= 0) continue;
      lineas.push({ descripcion: a.descripcion, cantidad: 1, precio_unitario: parte, conversion_item_id: a.id });
      queda = r2(queda - parte);
    }
    if (!lineas.length) return solo;
    if (queda > 0) lineas.unshift({ descripcion: conceptoFormacion, cantidad: 1, precio_unitario: queda });
    return lineas;
  } catch {
    return solo;
  }
}

/**
 * Las líneas de una factura por la venta ENTERA (la proforma que pasa a
 * factura): la formación por lo que no es adicional y cada adicional entero.
 */
export async function lineasDeLaVentaEntera({ conversionId, total, conceptoFormacion }) {
  const t = r2(total);
  try {
    const adicionales = await lineasAdicionales(conversionId);
    const suma = r2(adicionales.reduce((s, a) => s + a.importe, 0));
    if (!adicionales.length || suma > t) return [{ descripcion: conceptoFormacion, cantidad: 1, precio_unitario: t }];
    const lineas = adicionales.map((a) => ({ descripcion: a.descripcion, cantidad: 1, precio_unitario: a.importe, conversion_item_id: a.id }));
    if (t - suma > 0) lineas.unshift({ descripcion: conceptoFormacion, cantidad: 1, precio_unitario: r2(t - suma) });
    return lineas;
  } catch {
    return [{ descripcion: conceptoFormacion, cantidad: 1, precio_unitario: t }];
  }
}

/** El producto del adicional en el campus (hoy: la apostilla), activo. */
export async function productoDelAdicional(projectId, servicio = 'apostilla') {
  const { rows: [p] } = await query(
    `SELECT id, nombre, precio FROM products
      WHERE project_id = $1 AND servicio = $2 AND active
      ORDER BY id LIMIT 1`, [projectId, servicio]);
  return p || null;
}

/**
 * Lo que la ficha de la venta enseña de sus adicionales: cada uno con su
 * importe, lo facturado y si le falta su cobro propio.
 */
export async function resumen(conversionId) {
  const adicionales = await lineasAdicionales(conversionId);
  if (!adicionales.length) return [];
  const facturado = await facturadoPorLinea(conversionId);
  const { rows: cobros } = await query(
    `SELECT origen_ref, COALESCE(SUM(importe), 0) AS cobrado FROM conversion_payments
      WHERE conversion_id = $1 AND origen = 'adicional' GROUP BY origen_ref`, [conversionId]);
  const cobradoAparte = new Map(cobros.map((c) => [String(c.origen_ref), r2(c.cobrado)]));
  return adicionales.map((a) => ({
    ...a,
    facturado: r2(facturado.get(a.id) || 0),
    // Solo tiene sentido en los de cobro aparte: lo que le falta por cobrar.
    pendiente_de_cobro: a.cobro_aparte ? r2(Math.max(0, a.importe - (cobradoAparte.get(String(a.id)) || 0))) : null,
  }));
}

/**
 * Añadir un adicional a una venta YA CREADA (desde su ficha).
 *
 * Sube el total de la venta (y su base e IVA, con el IVA que ya tenía), deja
 * la línea, y si la venta ya tiene facturas, la marca de cobro aparte: su
 * factura será otra (Diego, 30/11). Si la venta no tenía líneas, antes se
 * guarda la de su formación, para que la venta siga cuadrando con ellas.
 */
export async function anadir(conversionId, { servicio = 'apostilla', importe }, userId = null) {
  const precio = r2(importe);
  if (!(precio > 0)) throw new AppError('El importe del adicional tiene que ser mayor que cero.', 400, 'IMPORTE_NO_VALIDO');
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [v] } = await client.query(
      `SELECT id, project_id, lead_id, producto_contratado, producto_contratado_id, importe_total,
              iva_pct, iva_exento, subtotal_bruto
         FROM conversions WHERE id = $1 FOR UPDATE`, [conversionId]);
    if (!v) throw new AppError('Esa venta no existe.', 404, 'NOT_FOUND');
    const { rows: [p] } = await client.query(
      `SELECT id, nombre FROM products WHERE project_id = $1 AND servicio = $2 AND active ORDER BY id LIMIT 1`,
      [v.project_id, servicio]);
    if (!p) throw new AppError('Este campus no tiene ese adicional en su catálogo (Productos).', 409, 'SIN_PRODUCTO');
    const ya = await lineasAdicionales(conversionId, client);
    if (ya.some((a) => a.servicio === servicio)) {
      throw new AppError(`Esta venta ya tiene «${p.nombre}». Para cambiar el importe, quítalo y vuelve a añadirlo.`, 409, 'YA_TIENE');
    }
    const { rows: [f] } = await client.query(
      `SELECT count(*)::int AS n FROM invoices
        WHERE conversion_id = $1 AND tipo = 'normal' AND estado <> 'cancelada' AND anulada_at IS NULL AND numero IS NOT NULL`,
      [conversionId]);
    const aparte = f.n > 0;

    const { rows: [lin] } = await client.query(
      `SELECT count(*)::int AS n, COALESCE(MAX(orden), -1) AS orden FROM conversion_items WHERE conversion_id = $1`, [conversionId]);
    if (lin.n === 0) {
      const t = r2(v.importe_total);
      await client.query(
        `INSERT INTO conversion_items (conversion_id, product_id, descripcion, cantidad, precio_unitario, subtotal, orden)
         VALUES ($1, $2, $3, 1, $4, $4, 0)`,
        [conversionId, v.producto_contratado_id, v.producto_contratado || 'Formación', t]);
      lin.orden = 0;
    }
    const { rows: [item] } = await client.query(
      `INSERT INTO conversion_items (conversion_id, product_id, descripcion, cantidad, precio_unitario, subtotal, orden, cobro_aparte)
       VALUES ($1, $2, $3, 1, $4, $4, $5, $6) RETURNING id`,
      [conversionId, p.id, p.nombre, precio, Number(lin.orden) + 1, aparte]);

    // El precio del adicional es precio final, como el de la formación: el IVA
    // de la venta (si lo lleva) va dentro.
    const total = r2(Number(v.importe_total) + precio);
    const pct = v.iva_exento ? 0 : Number(v.iva_pct || 0);
    const base = pct > 0 ? r2(total / (1 + pct / 100)) : total;
    await client.query(
      `UPDATE conversions
          SET importe_total = $2, base_imponible = $3, iva_importe = $4,
              subtotal_bruto = COALESCE(subtotal_bruto, 0) + $5, updated_at = NOW()
        WHERE id = $1`,
      [conversionId, total, base, r2(total - base), precio]);
    await client.query('COMMIT');
    return { item_id: Number(item.id), cobro_aparte: aparte, importe_total: total, project_id: v.project_id, lead_id: v.lead_id, nombre: p.nombre };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Quitar un adicional de la venta. Solo si ninguna factura lo lleva y no tiene
 * cobro propio: lo facturado no se toca (se anula con su abono).
 */
export async function quitar(conversionId, itemId, userId = null) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [v] } = await client.query(
      `SELECT id, importe_total, importe_pagado, iva_pct, iva_exento FROM conversions WHERE id = $1 FOR UPDATE`, [conversionId]);
    if (!v) throw new AppError('Esa venta no existe.', 404, 'NOT_FOUND');
    const a = (await lineasAdicionales(conversionId, client)).find((x) => x.id === Number(itemId));
    if (!a) throw new AppError('Ese adicional no está en esta venta.', 404, 'NOT_FOUND');
    const facturado = (await facturadoPorLinea(conversionId)).get(a.id) || 0;
    if (facturado > 0) {
      throw new AppError('Ese adicional ya está en una factura. Para quitarlo, anula esa factura con su abono.', 409, 'FACTURADO');
    }
    const { rows: [c] } = await client.query(
      `SELECT count(*)::int AS n FROM conversion_payments WHERE conversion_id = $1 AND origen = 'adicional' AND origen_ref = $2`,
      [conversionId, String(a.id)]);
    if (c.n > 0) throw new AppError('Ese adicional ya tiene su cobro. Quita antes el cobro.', 409, 'COBRADO');
    const total = r2(Number(v.importe_total) - a.importe);
    if (total + 0.001 < Number(v.importe_pagado || 0)) {
      throw new AppError('Sin el adicional, la venta quedaría por debajo de lo ya cobrado.', 409, 'POR_DEBAJO_DE_LO_COBRADO');
    }
    // Su ficha en «Apostillas» no se borra (lleva su historial): se cancela y se dice por qué.
    const { rows: fichas } = await client.query(
      `UPDATE apostillas SET estado = 'cancelada', estado_desde = NOW(), updated_at = NOW()
        WHERE conversion_item_id = $1 AND estado <> 'cancelada' RETURNING id`, [a.id]);
    for (const f of fichas) {
      await client.query(
        `INSERT INTO apostilla_eventos (apostilla_id, tipo, a, nota, user_id) VALUES ($1, 'estado', 'cancelada', $2, $3)`,
        [f.id, 'Se quitó de la venta', userId]);
    }
    await client.query(`DELETE FROM conversion_items WHERE id = $1`, [a.id]);
    const pct = v.iva_exento ? 0 : Number(v.iva_pct || 0);
    const base = pct > 0 ? r2(total / (1 + pct / 100)) : total;
    await client.query(
      `UPDATE conversions SET importe_total = $2, base_imponible = $3, iva_importe = $4,
              subtotal_bruto = GREATEST(0, COALESCE(subtotal_bruto, 0) - $5), updated_at = NOW()
        WHERE id = $1`, [conversionId, total, base, r2(total - base), a.importe]);
    await client.query('COMMIT');
    return { importe_total: total };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
