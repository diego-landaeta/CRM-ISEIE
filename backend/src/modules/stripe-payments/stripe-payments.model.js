import { idDeFicha } from '../../shared/utils/idDeFicha.js';
import { query } from '../../shared/config/db.js';
import { comoLista } from '../../shared/utils/ambito.js';
import { recalcularCobrado } from '../conversions/cobrado.js';

export async function upsertPayment(p) {
  const { rows } = await query(
    `INSERT INTO stripe_payments (
       project_id, stripe_id, type, status, amount, currency,
       customer_email, customer_name, customer_stripe_id,
       description, metadata, payment_method,
       disputed, dispute_status, dispute_reason,
       refunded, refunded_amount, stripe_created_at, synced_at, fee_amount, net_amount
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,to_timestamp($18),NOW(),$19,$20)
     ON CONFLICT (project_id, stripe_id) DO UPDATE SET
       status=EXCLUDED.status, amount=EXCLUDED.amount,
       customer_email=EXCLUDED.customer_email, customer_name=EXCLUDED.customer_name,
       description=EXCLUDED.description, metadata=EXCLUDED.metadata,
       payment_method=EXCLUDED.payment_method,
       disputed=EXCLUDED.disputed, dispute_status=EXCLUDED.dispute_status,
       dispute_reason=EXCLUDED.dispute_reason,
       refunded=EXCLUDED.refunded, refunded_amount=EXCLUDED.refunded_amount,
       fee_amount=COALESCE(EXCLUDED.fee_amount, stripe_payments.fee_amount),
       net_amount=COALESCE(EXCLUDED.net_amount, stripe_payments.net_amount),
       synced_at=NOW(), updated_at=NOW()
     RETURNING id, conversion_id`,
    [
      p.project_id, p.stripe_id, p.type, p.status, p.amount, p.currency,
      p.customer_email, p.customer_name, p.customer_stripe_id,
      p.description, p.metadata ? JSON.stringify(p.metadata) : null, p.payment_method,
      !!p.disputed, p.dispute_status, p.dispute_reason,
      !!p.refunded, p.refunded_amount, p.stripe_created_at,
      p.fee_amount ?? null, p.net_amount ?? null,
    ]
  );
  return rows[0];
}

export async function findLeadByEmail(projectId, email) {
  if (!email) return null;
  const { rows } = await query(
    `SELECT id, status FROM leads WHERE project_id=$1 AND LOWER(email)=LOWER($2) AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`,
    [projectId, email]
  );
  return rows[0] || null;
}

/**
 * La ficha de la que ese correo es «otro pagador» (CRM#1438): un familiar o la
 * empresa que paga por el alumno, apuntado en su ficha. Solo si es de UNA ficha
 * del campus: si el mismo correo paga por dos alumnos, no se adivina (null).
 * Sin la 374 (42P01), como antes: null.
 */
export async function findLeadByPagador(projectId, email) {
  if (!email) return null;
  try {
    const { rows } = await query(
      `SELECT DISTINCT l.id, l.status, l.nombre, l.responsable_id
         FROM lead_pagadores lp
         JOIN leads l ON l.id = lp.lead_id AND l.deleted_at IS NULL
        WHERE l.project_id = $1 AND LOWER(lp.email) = LOWER(btrim($2))
        LIMIT 2`,
      [projectId, email]);
    return rows.length === 1 ? rows[0] : null;
  } catch (err) {
    if (err?.code === '42P01') return null;
    throw err;
  }
}

export async function findConversionByLeadId(leadId) {
  // Con la formación: la puerta 6 (gemela de CRM#848) la necesita para no colgar
  // la compra de un curso nuevo en la venta de otro.
  const { rows } = await query(`SELECT id, importe_total, importe_pagado, producto_contratado_id FROM conversions WHERE lead_id=$1 ORDER BY id DESC LIMIT 1`, [leadId]);
  return rows[0] || null;
}

/**
 * Las ventas del campus de TODAS las fichas vivas con ese correo, la más reciente
 * primero (puerta 6, gemela de CRM#848).
 *
 * `findLeadByEmail` se queda con la ficha más nueva, y un duplicado se crea siempre
 * como ficha nueva (`lead_duplicado_de`): si la alumna volvió a rellenar un
 * formulario después de comprar, la ficha nueva no tiene venta y el cargo se
 * quedaba «sin asociar» aunque la venta estuviera en la ficha de antes.
 */
export async function ventasPorCorreo(projectId, email, { pagador = false } = {}) {
  if (!email) return [];
  // `pagador` (CRM#1438): el correo es de «otro pagador» de la ficha, no el suyo.
  const deQuien = pagador
    ? 'EXISTS (SELECT 1 FROM lead_pagadores lp WHERE lp.lead_id = l.id AND LOWER(lp.email) = LOWER(btrim($2)))'
    : 'LOWER(l.email) = LOWER($2)';
  const { rows } = await query(
    `SELECT c.id, c.lead_id, c.importe_total, c.importe_pagado, c.producto_contratado_id,
            l.nombre AS lead_nombre, l.responsable_id
       FROM conversions c
       JOIN leads l ON l.id = c.lead_id
      WHERE c.project_id = $1 AND l.project_id = $1
        AND ${deQuien} AND l.deleted_at IS NULL
      ORDER BY c.fecha_conversion DESC NULLS LAST, c.id DESC
      LIMIT 50`,
    [projectId, email]
  );
  return rows;
}

/**
 * La venta de una suscripción de Stripe en este campus (puerta 6): la que la tiene
 * apuntada (#747) o, si aún no, la de otro cargo de esa misma suscripción que ya
 * esté asociado. Con dos ventas distintas no se adivina: null.
 */
export async function ventaDeLaSuscripcion(projectId, suscripcionId) {
  if (!suscripcionId) return null;
  const { rows } = await query(
    `SELECT DISTINCT c.id, c.lead_id, c.importe_total, c.importe_pagado, c.producto_contratado_id,
            l.nombre AS lead_nombre, l.responsable_id
       FROM conversions c
       LEFT JOIN leads l ON l.id = c.lead_id
      WHERE c.project_id = $1
        AND (c.stripe_subscription_id = $2
             OR c.id IN (SELECT sp.conversion_id FROM stripe_payments sp
                          WHERE sp.project_id = $1 AND sp.stripe_subscription_id = $2
                            AND sp.conversion_id IS NOT NULL))
      LIMIT 2`,
    [projectId, suscripcionId]
  );
  return rows.length === 1 ? rows[0] : null;
}

/** Apunta en el cargo de qué suscripción viene (o que no viene de ninguna). */
export async function guardarSuscripcionDelCargo(stripePaymentId, suscripcionId) {
  await query(
    `UPDATE stripe_payments SET stripe_subscription_id = $2, suscripcion_buscada = true WHERE id = $1`,
    [stripePaymentId, suscripcionId || null]
  );
}

/**
 * ¿Hay ya en el campus un cobro apuntado por ese dinero (mismo importe, a tres
 * días) que no esté atado a ningún cargo de Stripe? Casi siempre es la asesora,
 * que registró la venta con otro correo. Antes de crear una venta por una compra
 * directa se mira esto: si lo hay, no se crea nada y lo mira una persona.
 */
export async function hayCobroEquivalenteEnElCampus(projectId, importe, fecha) {
  const { rows } = await query(
    `SELECT 1
       FROM conversion_payments cp
       JOIN conversions c ON c.id = cp.conversion_id
      WHERE c.project_id = $1
        AND ABS(cp.importe::numeric - $2::numeric) < 0.01
        AND ABS(cp.fecha - $3::date) <= 3
        AND NOT EXISTS (SELECT 1 FROM stripe_payments sp WHERE sp.conversion_payment_id = cp.id)
      LIMIT 1`,
    [projectId, importe, fecha]
  );
  return rows.length > 0;
}

/**
 * Los cargos de compras en la web (llevan el pedido de WooCommerce en `metadata`)
 * que siguen sin venta pasado el tiempo de espera (puerta 6). Mismo suelo que
 * `listPendientesDeAsociar`, y además solo los de los últimos `dias`: encender
 * esto no crea de golpe las ventas de todo el histórico.
 */
export async function listComprasDirectasSinVenta(projectId, { esperaHoras = 24, dias = 30, limit = 25 } = {}) {
  const { rows } = await query(
    `SELECT id, project_id, stripe_id, status, amount, currency, customer_email, customer_name,
            customer_stripe_id, metadata,
            EXTRACT(EPOCH FROM stripe_created_at)::bigint AS stripe_created_at,
            conversion_id, conversion_payment_id, lead_id
       FROM stripe_payments
      WHERE project_id = $1
        AND status = 'succeeded'
        AND COALESCE(refunded, false) = false
        AND conversion_id IS NULL
        AND conversion_payment_id IS NULL
        AND UPPER(COALESCE(currency, 'EUR')) = 'EUR'
        AND COALESCE(metadata, '{}'::jsonb) ? 'order_id'
        AND stripe_created_at < NOW() - make_interval(hours => $2::int)
        AND stripe_created_at > NOW() - make_interval(days => $3::int)
        AND stripe_created_at::date > COALESCE(
          (SELECT s.stripe_ok_hasta FROM invoicing_status s WHERE s.project_id = $1),
          (SELECT pr.created_at::date FROM projects pr WHERE pr.id = $1),
          DATE '1900-01-01')
      ORDER BY stripe_created_at ASC
      LIMIT $4`,
    [projectId, esperaHoras, dias, limit]
  );
  return rows;
}

export async function linkPayment(stripePaymentId, { leadId, conversionId, conversionPaymentId, userId, method }) {
  await query(
    `UPDATE stripe_payments SET
       lead_id=$1, conversion_id=$2, conversion_payment_id=$3,
       linked_by=$4, link_method=$5, linked_at=NOW(), updated_at=NOW()
     WHERE id=$6`,
    [leadId, conversionId, conversionPaymentId, userId, method, stripePaymentId]
  );
}

// Detecta el duplicado REAL: el mismo cobro ya registrado a mano por la asesora
// (mismo importe y fecha a menos de 4 días) en esa venta. Se ignoran los pagos que
// ya vienen de Stripe para no confundir mensualidades iguales de meses distintos.
export async function findPagoDuplicado(conversionId, importe, fecha, stripeId = null) {
  // Primero, el criterio fuerte: el MISMO cargo ya registrado. Un id de Stripe no
  // se repite jamas, asi que si ya aparece en las notas de un cobro, ese cobro es
  // este — da igual que la venta se haya reorganizado despues o que la fecha no
  // cuadre. Sin esto, reorganizar una venta o perder el enlace hacia que el
  // reintento de "cargos sin asociar" registrara el cobro por segunda vez.
  if (stripeId) {
    // El id EXACTO, no un trozo: con LIKE '%id%', «ch_x_r1» coincidía con la nota
    // de «ch_x_r10» y el cargo se daba por duplicado (la prueba de los 30 cargos
    // de stripeCobroUnaVez680 fallaba a ratos por eso). Delante y detrás, nada que
    // pueda ser parte de un id (letra, número o guion bajo).
    // Los ids de Stripe solo llevan letras, números y guion bajo: así no hay nada que escapar.
    const idStripe = String(stripeId);
    const idExacto = /^[A-Za-z0-9_]+$/.test(idStripe) ? `(^|[^A-Za-z0-9_])${idStripe}([^A-Za-z0-9_]|$)` : null;
    const { rows: porId } = idExacto === null ? { rows: [] } : await query(
      `SELECT cp.id FROM conversion_payments cp
        WHERE cp.notas ~ $1
        ORDER BY cp.id LIMIT 1`,
      [idExacto]
    );
    if (porId[0]) return porId[0];
  }
  // Y si no, el de siempre: lo registro una persona a mano, con el mismo importe
  // y una fecha muy proxima en la misma venta.
  //
  // El importe se compara CON UN MARGEN DE UN EURO, no exacto.
  //
  // Exigirlo clavado dejaba cobros imposibles de asociar por unos centimos. El
  // caso que lo destapo: Maria Fernanda Garces: Stripe cobro 284,58 € y la
  // gestora lo habia apuntado como 284,50 —lo que decia su plan de cuotas—, ocho
  // centimos de diferencia. Al asociarlo, el CRM no reconocia el cobro que ya
  // estaba y creaba OTRO: la venta pasaba a contar 2.207,40 € cobrados en vez de
  // 1.922,90. El sintoma que llega es «no me deja asociar»; el daño real es el
  // dinero contado dos veces.
  //
  // Un euro es margen de sobra para un redondeo del plan de cuotas y demasiado
  // poco para confundir dos cobros distintos, que en estas ventas se llevan
  // mensualidades enteras. Y si hubiera varios candidatos, gana el mas parecido,
  // no el de id mas bajo.
  //
  // Un cobro que entró por PayPal o por el banco (`origen`, #766) no es nunca el
  // de un cargo de Stripe (CRM#906): con el mismo importe y fecha, el cargo se
  // quedaba enganchado a él y el dinero de Stripe no se apuntaba.
  const { rows } = await query(
    `SELECT cp.id
       FROM conversion_payments cp
      WHERE cp.conversion_id = $1
        AND ABS(cp.importe::numeric - $2::numeric) <= 1.00
        AND ABS(cp.fecha - $3::date) <= 3
        AND cp.origen IS NULL
        AND NOT EXISTS (SELECT 1 FROM stripe_payments sp WHERE sp.conversion_payment_id = cp.id)
      ORDER BY ABS(cp.importe::numeric - $2::numeric), cp.id
      LIMIT 1`,
    [conversionId, importe, fecha]
  );
  return rows[0] || null;
}

export async function createConversionPayment(conversionId, amount, fecha, notas) {
  const { rows } = await query(
    `INSERT INTO conversion_payments (conversion_id, importe, fecha, notas) VALUES ($1,$2,$3,$4) RETURNING id`,
    [conversionId, amount, fecha, notas]
  );
  return rows[0].id;
}

// El cobro ya está apuntado en `conversion_payments`: lo cobrado de la venta
// pasa a ser la suma de sus pagos (#692). Antes se sumaba el cargo y se topaba
// en el total (`LEAST`): si Stripe cobraba de más, la venta decía «pagada» con
// menos de lo que sumaban sus pagos, y Análisis enseñaba más cobrado que
// vendido. El importe se deja en la firma por compatibilidad.
export async function updateConversionPaid(conversionId, _addAmount) {
  await recalcularCobrado({ query }, conversionId);
}

// Las condiciones del listado, en un solo sitio: las usan tanto listPayments
// como getStats. Antes getStats solo miraba el proyecto, asi que los totales de
// arriba ignoraban el rango de fechas y el resto de filtros de abajo.
function construirFiltro({ projectId, projectIds = null, status, linked, search, from, to, facturables, sinEquivalente }) {
  // Un campus o varios (los de quien pide, #428): siempre como lista. Sin
  // ninguno, una lista vacía, que no casa con nada (nunca «todos»).
  const conds = ['sp.project_id = ANY($1::int[])'];
  const params = [comoLista(projectId, projectIds) || []];
  let i = 2;
  if (status) { conds.push(`sp.status = $${i++}`); params.push(status); }
  if (linked === 'yes') conds.push('sp.conversion_id IS NOT NULL');
  if (linked === 'no')  conds.push('sp.conversion_id IS NULL');
  // sinEquivalente=1 → ademas de no estar enlazado, que NO haya ya un cobro
  // apuntado a mano por ese mismo dinero.
  //
  // Que un cargo no este enlazado casi nunca significa que falte el dinero: la
  // gestora ya lo registro en su venta y lo unico que no cuadra es el correo o
  // la razon social con la que pago el cliente. Diego, 16/09: «recuerda que
  // Stripe pasa a cola de facturacion en automatico, igual que las proformas»
  // --y por eso el mismo importe salia dos veces, en la cola como Manual y en
  // Facturas como «sin asociar»--.
  //
  // Es la MISMA regla que ya usaba el vigilante en MultiCRM, que de 106 cargos
  // sueltos avisaba solo de los reales. La pantalla se habia quedado con el
  // criterio tonto.
  //
  // En «Pagos Stripe» NO se aplica: ahi se entra precisamente a enlazarlos.
  if (sinEquivalente) {
    conds.push(`NOT EXISTS (
      SELECT 1 FROM conversion_payments cp
       WHERE ABS(cp.importe - sp.amount) < 0.01
         AND cp.fecha BETWEEN sp.stripe_created_at::date - 3
                          AND sp.stripe_created_at::date + 3)`);
  }
  // facturables=1 → solo cobros que REALMENTE tocaría facturar: los posteriores a
  // la primera factura emitida por la sociedad del proyecto. Si esa sociedad aún
  // no factura (o empezó después), no se marca nada. Se deriva del dato, así que
  // no hay que configurar fechas de arranque a mano.
  if (facturables) {
    // Un cobro fallido/no cobrado nunca es facturable: solo los realmente cobrados.
    conds.push(`sp.status = 'succeeded'`);
    // El corte es el de la cola de facturacion: lo anterior ya se facturo fuera
    // del CRM y no hay que asociarlo. Antes se usaba la fecha de la PRIMERA
    // factura de la sociedad, que en ISEIE es de enero: colaba casi trescientos
    // cobros ya resueltos y la pantalla enseñaba los primeros cincuenta.
    // Si el proyecto no tiene corte puesto, se cae a la primera factura, y si
    // tampoco la hay, AL DIA EN QUE EL PROYECTO ENTRO AL CRM.
    //
    // Ese ultimo escalon es la regla: un proyecto factura desde que esta en el
    // CRM, no desde antes. Lo de antes se llevo fuera y ya esta resuelto; que
    // reaparezca aqui solo sirve para volver a facturarlo. El suelo era 1900,
    // y con el se colaban 576 cobros anteriores al alta de su proyecto —514
    // solo de Psiko Aprende, con el primero de enero de 2025—.
    //
    // Sigue mandando el corte puesto a mano: si alguien necesita recuperar algo
    // anterior, mueve `al_dia_hasta` hacia atras y aparece.
    conds.push(`sp.stripe_created_at::date > COALESCE(
      (SELECT st.al_dia_hasta FROM invoicing_status st WHERE st.project_id = sp.project_id),
      (SELECT MIN(f.fecha_emision) FROM invoices f
        WHERE f.issuer_id = (SELECT pr.sociedad_emisora_id FROM projects pr WHERE pr.id = sp.project_id)
          AND f.tipo <> 'proforma' AND f.numero IS NOT NULL),
      (SELECT pr3.created_at::date FROM projects pr3 WHERE pr3.id = sp.project_id),
      DATE '1900-01-01')`);
    // Y el cliente NO tiene ya una factura en la sociedad (por email o nombre):
    // evita que aparezcan cobros de ventas ya facturadas manualmente.
    conds.push(`NOT EXISTS (
      SELECT 1 FROM invoices f
       WHERE f.issuer_id = (SELECT pr2.sociedad_emisora_id FROM projects pr2 WHERE pr2.id = sp.project_id)
         AND f.tipo <> 'proforma' AND f.estado <> 'cancelada'
         AND ( (sp.customer_email IS NOT NULL AND LOWER(f.cliente_email) = LOWER(sp.customer_email))
            OR (sp.customer_name  IS NOT NULL AND LOWER(f.cliente_nombre) = LOWER(sp.customer_name)) ))`);
  }
  // Recortado: un espacio pegado al nombre dejaba el buscador a cero.
  const termino = typeof search === 'string' ? search.trim() : '';
  if (termino) { conds.push(`(LOWER(sp.customer_email) LIKE $${i} OR LOWER(sp.customer_name) LIKE $${i} OR sp.stripe_id LIKE $${i}${idDeFicha(termino) ? ` OR sp.lead_id = ${idDeFicha(termino)}` : ''})`); params.push(`%${termino.toLowerCase()}%`); i++; }
  if (from) { conds.push(`sp.stripe_created_at >= $${i++}`); params.push(from); }
  if (to)   { conds.push(`sp.stripe_created_at <= $${i++}`); params.push(to); }
  return { where: conds.join(' AND '), params };
}

export async function listPayments({ projectId, projectIds = null, status, linked, search, from, to, facturables, sinEquivalente, page = 1, limit = 50 }) {
  const { where, params } = construirFiltro({ projectId, projectIds, status, linked, search, from, to, facturables, sinEquivalente });
  const offset = (page - 1) * limit;
  const { rows } = await query(
    // Se añade a QUÉ pertenece el cobro: el curso/concepto de la conversión y la
    // factura emitida por ese pago concreto (si ya existe).
    `SELECT sp.*, l.nombre AS lead_nombre,
            cv.producto_contratado,
            f.codigo AS factura_codigo
     FROM stripe_payments sp
     LEFT JOIN leads l ON l.id = sp.lead_id
     LEFT JOIN conversions cv ON cv.id = sp.conversion_id
     LEFT JOIN invoices f ON f.payment_id = sp.conversion_payment_id AND f.tipo <> 'proforma'
     WHERE ${where}
     ORDER BY sp.stripe_created_at DESC
     LIMIT ${limit} OFFSET ${offset}`,
    params
  );
  const { rows: c } = await query(`SELECT COUNT(*)::int AS total FROM stripe_payments sp WHERE ${where}`, params);
  return { rows, total: c[0].total };
}

export async function getById(id) {
  const { rows } = await query(
    `SELECT sp.*, l.nombre AS lead_nombre, l.email AS lead_email
     FROM stripe_payments sp
     LEFT JOIN leads l ON l.id = sp.lead_id
     WHERE sp.id = $1`,
    [id]
  );
  return rows[0] || null;
}

/** El campus de una venta, o null si no existe (#428: asociar solo dentro del campus del cargo). */
export async function campusDeLaVenta(conversionId) {
  const { rows } = await query('SELECT project_id FROM conversions WHERE id = $1', [conversionId]);
  return rows[0] ? Number(rows[0].project_id) : null;
}

/** El campus de un prospecto, o null si no existe. */
export async function campusDelLead(leadId) {
  const { rows } = await query('SELECT project_id FROM leads WHERE id = $1', [leadId]);
  return rows[0] ? Number(rows[0].project_id) : null;
}

export async function listProjectsWithStripe() {
  // Un campus que usa la cuenta de otro (Stripe prestado, 332) no tiene vuelta
  // propia: la de su dueño le trae sus cargos. Aunque guarde una clave, no se
  // sincroniza aparte (sería la misma cuenta dos veces).
  const { rows } = await query(
    `SELECT DISTINCT i.project_id FROM project_integrations i
       JOIN projects p ON p.id = i.project_id
     WHERE i.provider = 'stripe' AND i.active = true AND i.encrypted_value IS NOT NULL
       AND p.stripe_prestado_de IS NULL`
  );
  return rows.map(r => r.project_id);
}

// Los totales de la cabecera responden al MISMO filtro que el listado: si
// arriba pone un rango de fechas, las cifras son de ese rango. Antes eran
// siempre las del historico completo y no cuadraban con lo que se veia debajo.
export async function getStats({ projectId, projectIds = null, status, linked, search, from, to, facturables, sinEquivalente }) {
  const { where, params } = construirFiltro({ projectId, projectIds, status, linked, search, from, to, facturables, sinEquivalente });
  const { rows } = await query(
    `SELECT
       COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE sp.status='succeeded')::int AS succeeded,
       COUNT(*) FILTER (WHERE sp.status='failed')::int AS failed,
       COUNT(*) FILTER (WHERE sp.disputed=true)::int AS disputed,
       COUNT(*) FILTER (WHERE sp.refunded=true)::int AS refunded,
       COUNT(*) FILTER (WHERE sp.conversion_id IS NULL AND sp.status='succeeded')::int AS unlinked,
       COALESCE(SUM(sp.amount) FILTER (WHERE sp.status='succeeded'), 0) AS total_cobrado,
       COALESCE(SUM(sp.refunded_amount), 0) AS total_refunded
     FROM stripe_payments sp WHERE ${where}`,
    params
  );
  return rows[0];
}

export async function getSyncState(projectId) {
  const { rows } = await query(`SELECT * FROM stripe_sync_state WHERE project_id=$1`, [projectId]);
  return rows[0] || null;
}

export async function upsertSyncState(projectId, fields) {
  const cols = ['project_id', ...Object.keys(fields)];
  const vals = [projectId, ...Object.values(fields)];
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(',');
  const updates = Object.keys(fields).map((k, i) => `${k}=$${i + 2}`).join(', ');
  await query(
    `INSERT INTO stripe_sync_state (${cols.join(',')}) VALUES (${placeholders})
     ON CONFLICT (project_id) DO UPDATE SET ${updates}`,
    vals
  );
}

// Cargos ya importados que siguen sin asociar a una venta. La sincronizacion los
// reintenta en cada pasada: si mientras tanto el lead se convirtio, o alguien
// deshizo una asociacion, en el siguiente Sincronizar se vuelven a enganchar.
/**
 * Los cargos que tienen VENTA pero se quedaron SIN COBRO (19/10, venta 595 de Dayana:
 * se borró el cobro al que estaban enganchados). La segunda pasada de Sincronizar los
 * vuelve a enganchar al cobro equivalente que ya esté apuntado, sin crear ninguno.
 */
export async function listConVentaSinCobro(projectId, limit = 500) {
  const { rows } = await query(
    `SELECT id, stripe_id, status, amount, currency,
            EXTRACT(EPOCH FROM stripe_created_at)::bigint AS stripe_created_at,
            conversion_id, conversion_payment_id, lead_id, link_method, linked_by
       FROM stripe_payments
      WHERE project_id = $1
        AND status = 'succeeded'
        AND COALESCE(refunded, false) = false
        AND conversion_id IS NOT NULL
        AND conversion_payment_id IS NULL
      ORDER BY stripe_created_at DESC
      LIMIT $2`,
    [projectId, limit]
  );
  return rows;
}

export async function listPendientesDeAsociar(projectId, limit = 500, { email = null } = {}) {
  const { rows } = await query(
    `SELECT id, project_id, stripe_id, status, amount, currency, customer_email, customer_name,
            customer_stripe_id, metadata,
            EXTRACT(EPOCH FROM stripe_created_at)::bigint AS stripe_created_at,
            conversion_id, conversion_payment_id, lead_id
       FROM stripe_payments
      WHERE project_id = $1
        AND status = 'succeeded'
        AND COALESCE(refunded, false) = false
        AND conversion_payment_id IS NULL
        AND conversion_id IS NULL
        -- los de otra moneda hay que reconvertir antes: si no, entran
        -- pesos o colones como si fueran euros
        AND UPPER(COALESCE(currency, 'EUR')) = 'EUR'
        -- Los anteriores a la fecha de revision ya se miraron uno a uno:
        -- lo que quedo sin cliente se dejo asi a proposito. Y si nadie ha
        -- puesto esa fecha, el suelo es el dia que el proyecto entro al CRM:
        -- misma regla que la cola de facturables, para que las dos pantallas
        -- no digan cosas distintas del mismo cobro.
        AND stripe_created_at::date > COALESCE(
          (SELECT s.stripe_ok_hasta FROM invoicing_status s WHERE s.project_id = $1),
          (SELECT pr.created_at::date FROM projects pr WHERE pr.id = $1),
          DATE '1900-01-01')
        -- CRM#1438: solo los de un correo (al apuntar un «otro pagador» en la ficha).
        AND ($3::text IS NULL OR LOWER(btrim(customer_email)) = LOWER(btrim($3)))
      ORDER BY stripe_created_at DESC
      LIMIT $2`,
    [projectId, limit, email]
  );
  return rows;
}

/**
 * Las columnas dispute_* del cargo, al dia con la disputa guardada (#396). Las
 * lee la pantalla de Pagos Stripe; la de Disputas lee `stripe_disputes`.
 * `d` es la fila de `stripe_disputes` (importes ya en unidades).
 */
export async function marcarDisputaEnElCargo(projectId, chargeId, d) {
  if (!chargeId || !d) return;
  await query(
    `UPDATE stripe_payments SET
       disputed = true,
       dispute_id = $1, dispute_status = $2, dispute_reason = $3,
       dispute_amount = $4, dispute_evidence_due_by = $5,
       updated_at = NOW()
     WHERE project_id = $6 AND stripe_id = $7`,
    [d.dispute_id, d.status, d.reason, d.amount, d.evidence_due_by, projectId, chargeId]
  );
}
