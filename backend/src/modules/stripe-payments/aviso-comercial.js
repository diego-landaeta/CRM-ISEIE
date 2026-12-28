import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { margenDeCuota } from '../conversions/saldar-cuotas.js';
import { NORMALIZADO, MISMO_NOMBRE } from '../conversions/venta-repetida.js';
import { DE_UN_PAGADOR, DIAS_CUOTA } from './conciliacion.model.js';

/*
  AVISO A LA COMERCIAL DE UN PAGO SIN ASOCIAR (CRM#1438, punto 4).

  Un cargo de Stripe que el enlace automático no supo asociar se quedaba en
  Conciliación, donde solo entran administración y soporte. La comercial que
  lleva la venta no se enteraba, y el alumno salía con la cuota «vencida».

  Al final de cada sincronización, para cada cargo sin asociar de los últimos
  30 días (con una hora de margen, para que el enlace automático tenga su
  oportunidad) se busca LA venta más probable del mismo campus:
    1. la de la ficha con ese correo o con ese correo entre sus «otros
       pagadores»;
    2. si no, la del mismo nombre;
    3. si no, la que tiene una cuota PENDIENTE del mismo importe (con la
       tolerancia de Cobros) que vence a 15 días o menos del cargo.
  Solo si en el primer nivel que encuentra algo hay UNA venta: con dos, no se
  adivina y el cargo sigue en Conciliación. Se avisa a la vendedora de la venta
  (o, si no tiene, a quien lleva la ficha) en la campana, una sola vez por
  cargo, y ella lo apunta con un clic desde la ficha («Pagos que parecen de
  esta ficha»).
*/

const DIAS_ATRAS = 30;

/** De varias candidatas {cargo_id, conversion_id, nivel}, la única del mejor nivel de cada cargo. */
export function elegirProbables(filas) {
  const porCargo = new Map();
  for (const f of filas) {
    if (!porCargo.has(f.cargo_id)) porCargo.set(f.cargo_id, []);
    porCargo.get(f.cargo_id).push(f);
  }
  const elegidas = [];
  for (const lista of porCargo.values()) {
    const mejor = Math.min(...lista.map((f) => f.nivel));
    const ventas = [...new Set(lista.filter((f) => f.nivel === mejor).map((f) => f.conversion_id))];
    if (ventas.length === 1) elegidas.push(lista.find((f) => f.nivel === mejor));
  }
  return elegidas;
}

const POR_NIVEL = { 1: 'el correo', 2: 'el nombre', 3: 'una cuota pendiente del mismo importe' };

/** Las ventas candidatas de los cargos sin asociar de esos campus. Sin `conAvisados`, solo los que aún no se avisaron. */
export async function candidatas(projectIds, margen, { conAvisados = false } = {}) {
  const { rows } = await query(
    `WITH k AS (
       SELECT sp.id, sp.project_id, sp.amount, sp.stripe_created_at::date AS dia,
              NULLIF(lower(btrim(sp.customer_email)), '') AS email,
              ${NORMALIZADO('sp.customer_name')} AS nombre
         FROM stripe_payments sp
        WHERE sp.project_id = ANY($1::int[])
          AND sp.status = 'succeeded'
          AND sp.conversion_payment_id IS NULL
          AND COALESCE(sp.refunded, false) = false
          AND COALESCE(sp.disputed, false) = false
          AND UPPER(COALESCE(sp.currency, 'EUR')) = 'EUR'
          ${conAvisados ? '' : 'AND sp.aviso_comercial_at IS NULL'}
          AND sp.stripe_created_at > NOW() - make_interval(days => ${DIAS_ATRAS})
          AND sp.stripe_created_at < NOW() - interval '1 hour'
        LIMIT 300
     )
     SELECT k.id AS cargo_id, c.id AS conversion_id, c.lead_id,
            COALESCE(c.vendedora_id, l.responsable_id) AS avisar_a,
            l.nombre AS alumno, k.amount::float8 AS importe,
            CASE WHEN (k.email IS NOT NULL AND lower(btrim(l.email)) = k.email)
                      OR ${DE_UN_PAGADOR('l.id', 'k.email')} THEN 1
                 WHEN ${MISMO_NOMBRE(NORMALIZADO('l.nombre'), 'k.nombre')} THEN 2
                 ELSE 3 END AS nivel
       FROM k
       JOIN conversions c ON c.project_id = k.project_id
       JOIN leads l ON l.id = c.lead_id AND l.deleted_at IS NULL
      WHERE (k.email IS NOT NULL AND lower(btrim(l.email)) = k.email)
         OR ${DE_UN_PAGADOR('l.id', 'k.email')}
         OR ${MISMO_NOMBRE(NORMALIZADO('l.nombre'), 'k.nombre')}
         OR EXISTS (SELECT 1 FROM conversion_installments ci
                     WHERE ci.conversion_id = c.id AND ci.fecha_cobro IS NULL
                       AND ABS(ci.importe_previsto - k.amount) <= $2::numeric
                       AND ABS(ci.fecha_vencimiento - k.dia) <= ${DIAS_CUOTA})`,
    [projectIds, margen],
  );
  return rows;
}

/**
 * Avisa de los cargos sin asociar que parecen de una venta. Devuelve cuántos.
 * Nunca lanza: va al final de la sincronización y no puede tumbarla.
 */
export async function avisarCargosSinAsociar(projectIds, { notificar } = {}) {
  const ids = (Array.isArray(projectIds) ? projectIds : [projectIds]).map(Number).filter(Boolean);
  if (!ids.length) return 0;
  try {
    const margen = await margenDeCuota(query);
    const elegidas = elegirProbables(await candidatas(ids, margen));
    if (!elegidas.length) return 0;
    const avisar = notificar || (await import('../notifications/notifications.service.js')).notifyUsers;
    let avisados = 0;
    for (const e of elegidas) {
      // Se marca antes de avisar: si dos sincronizaciones coinciden, solo una lo apunta.
      const { rowCount } = await query(
        `UPDATE stripe_payments SET aviso_comercial_at = NOW(), aviso_comercial_conversion_id = $2
          WHERE id = $1 AND aviso_comercial_at IS NULL AND conversion_payment_id IS NULL`,
        [e.cargo_id, e.conversion_id]);
      if (!rowCount || !e.avisar_a) continue;
      const euros = Number(e.importe).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      await avisar({
        targetUserIds: [e.avisar_a],
        type: 'pago_sin_asociar',
        title: `Un pago de ${euros} € parece de ${e.alumno || 'tu venta'}`,
        message: `Entró por Stripe y no se pudo asociar solo (casa por ${POR_NIVEL[e.nivel]}). Si es suyo, apúntalo con un clic en su ficha.`,
        link_path: `/leads/${e.lead_id}`,
        metadata: { lead_id: e.lead_id, conversion_id: e.conversion_id, stripe_payment_id: e.cargo_id },
      }).catch(() => {});
      avisados++;
    }
    return avisados;
  } catch (err) {
    if (err?.code !== '42703' && err?.code !== '42P01') {
      logger.warn({ err: err.message }, 'pagos sin asociar: no se pudo avisar a las comerciales');
    }
    return 0;
  }
}

/** Los pagos sin asociar que se avisaron como de una venta de esa ficha (para la ficha). */
export async function sugeridosDeLaFicha(leadId) {
  try {
    const { rows } = await query(
      `SELECT sp.id, sp.amount::float8 AS importe, sp.stripe_created_at::date::text AS fecha,
              sp.customer_name AS titular, sp.customer_email AS correo,
              c.id AS conversion_id, c.producto_contratado AS programa
         FROM stripe_payments sp
         JOIN conversions c ON c.id = sp.aviso_comercial_conversion_id
        WHERE c.lead_id = $1
          AND sp.conversion_payment_id IS NULL
          AND sp.status = 'succeeded'
          AND COALESCE(sp.refunded, false) = false
        ORDER BY sp.stripe_created_at DESC
        LIMIT 20`,
      [leadId]);
    return rows;
  } catch (err) {
    if (err?.code === '42703') return [];
    throw err;
  }
}
