import { query, getClient } from '../../shared/config/db.js';
import { deleteFromR2 } from '../../shared/services/r2.service.js';
import { diaDeMadrid } from '../../shared/utils/diaDeMadrid.js';
import { logger } from '../../shared/utils/logger.js';
import { borradoActivo } from './interruptor.js';

/**
 * Borrado de las capturas de meses ya pagados (#1329). Solo se borra la imagen:
 * la fila, las horas y el porcentaje de actividad se quedan. No tiene vuelta, así
 * que ante la duda no se borra.
 *
 * Un mes (de Madrid) de una persona está pagado cuando:
 *   - ha terminado;
 *   - cada empresa a la que factura tiene ese mes una factura viva y pagada, o
 *     ha dicho que no le factura, y al menos una está pagada;
 *   - han pasado `dias_tras_pago` desde el último de esos pagos.
 * Sin ficha de colaborador, sin factura, con el pago deshecho o con la factura
 * anulada sin otra pagada en su lugar, las capturas se quedan. También mientras
 * un administrador lo tenga parado para esa persona (`conservar`).
 */
export const LOTE = 100;
const MAX_LOTES = 50;

// $1: hoy, en Madrid.
const ELEGIBLES = `
  WITH vivas AS (
    SELECT id, user_id, momento, r2_key, bytes,
           date_trunc('month', momento AT TIME ZONE 'Europe/Madrid')::date AS periodo
      FROM horas_capturas WHERE r2_key IS NOT NULL AND imagen_borrada_at IS NULL
  ), meses AS (
    SELECT DISTINCT user_id, periodo FROM vivas
  ), pares AS (
    SELECT m.user_id, m.periodo, ce.colaborador_id, ce.issuer_id
      FROM meses m JOIN colaboradores co ON co.user_id = m.user_id
      JOIN colaborador_empresas ce ON ce.colaborador_id = co.id
       AND ce.created_at < (m.periodo + INTERVAL '1 month') AT TIME ZONE 'Europe/Madrid'
    UNION
    SELECT m.user_id, m.periodo, f.colaborador_id, f.issuer_id
      FROM meses m JOIN colaboradores co ON co.user_id = m.user_id
      JOIN facturas_colaborador f ON f.colaborador_id = co.id AND f.periodo = m.periodo
  ), situacion AS (
    SELECT p.user_id, p.periodo,
           MAX(f.pagada_at) FILTER (WHERE f.anulada_at IS NULL) AS pagada,
           COALESCE(BOOL_OR(f.anulada_at IS NULL AND f.sin_factura_at IS NOT NULL), false) AS sin_factura
      FROM pares p
      LEFT JOIN facturas_colaborador f
        ON f.colaborador_id = p.colaborador_id AND f.issuer_id = p.issuer_id AND f.periodo = p.periodo
     GROUP BY p.user_id, p.periodo, p.colaborador_id, p.issuer_id
  ), pagados AS (
    SELECT s.user_id, s.periodo
      FROM situacion s
     WHERE NOT EXISTS (SELECT 1 FROM horas_ajustes a WHERE a.user_id = s.user_id AND a.conservar)
     GROUP BY s.user_id, s.periodo
    HAVING BOOL_AND(s.pagada IS NOT NULL OR s.sin_factura)
       AND (s.periodo + INTERVAL '1 month')::date <= $1::date
       AND MAX(s.pagada) + COALESCE(
             (SELECT dias_tras_pago FROM horas_ajustes WHERE user_id = s.user_id),
             (SELECT dias_tras_pago FROM horas_ajustes WHERE user_id IS NULL),
             10) <= $1::date
  ), elegibles AS (
    SELECT v.* FROM vivas v JOIN pagados p USING (user_id, periodo)
  )`;

/** Ensayo: lo que se borraría hoy, sin tocar nada. */
export async function ensayo(ahora = new Date(), correr = query) {
  const { rows } = await correr(
    `${ELEGIBLES}
     SELECT e.user_id, u.nombre AS persona, to_char(e.periodo, 'YYYY-MM') AS mes,
            COUNT(*)::int AS capturas, COALESCE(SUM(e.bytes), 0)::bigint AS bytes
       FROM elegibles e JOIN users u ON u.id = e.user_id
      GROUP BY e.user_id, u.nombre, e.periodo
      ORDER BY u.nombre, e.periodo`,
    [diaDeMadrid(ahora)],
  );
  const meses = rows.map((r) => ({ ...r, bytes: Number(r.bytes) }));
  return { capturas: meses.reduce((n, r) => n + r.capturas, 0), meses };
}

async function unLote(ahora, saltar, tamano) {
  const cliente = await getClient();
  try {
    await cliente.query('BEGIN');
    const { rows: [turno] } = await cliente.query("SELECT pg_try_advisory_xact_lock(hashtext('horas_borrado')) AS mio");
    if (!turno.mio) { await cliente.query('COMMIT'); return null; }
    // Mientras dura el lote, deshacer un pago o anular una factura espera.
    await cliente.query(
      `SELECT f.id FROM facturas_colaborador f JOIN colaboradores co ON co.id = f.colaborador_id
        WHERE co.user_id IS NOT NULL AND f.pagada_at IS NOT NULL FOR SHARE OF f`,
    );
    const { rows } = await cliente.query(
      `${ELEGIBLES}
       SELECT id, user_id, r2_key, bytes, to_char(periodo, 'YYYY-MM') AS mes
         FROM elegibles WHERE NOT (id = ANY($2::text[])) ORDER BY momento, id LIMIT $3`,
      [diaDeMadrid(ahora), saltar, tamano],
    );
    const borradas = [];
    const fallidas = [];
    for (const c of rows) {
      try {
        await deleteFromR2(c.r2_key);
        borradas.push(c);
      } catch (err) {
        fallidas.push(c.id);
        logger.warn({ err: err.message, captura: c.id }, 'horas: no se pudo borrar una captura');
      }
    }
    if (rows.length) {
      await cliente.query('UPDATE horas_capturas SET imagen_borrada_at = NOW() WHERE id = ANY($1::text[])',
        [borradas.map((c) => c.id)]);
      const detalle = {};
      for (const c of borradas) {
        const k = `${c.user_id} ${c.mes}`;
        detalle[k] ||= { user_id: c.user_id, mes: c.mes, capturas: 0 };
        detalle[k].capturas += 1;
      }
      await cliente.query('INSERT INTO horas_borrados (borradas, fallidas, bytes, detalle) VALUES ($1, $2, $3, $4)',
        [borradas.length, fallidas.length, borradas.reduce((n, c) => n + (c.bytes || 0), 0),
          JSON.stringify(Object.values(detalle))]);
    }
    await cliente.query('COMMIT');
    return { vistas: rows.length, borradas: borradas.length, fallidas };
  } catch (err) {
    await cliente.query('ROLLBACK');
    throw err;
  } finally {
    cliente.release();
  }
}

/** Borra por lotes. Con el interruptor apagado no hace nada. */
export async function borrarPagadas({ ahora = new Date(), lote = LOTE, maxLotes = MAX_LOTES } = {}) {
  let borradas = 0;
  const saltar = [];
  for (let i = 0; i < maxLotes; i += 1) {
    // Se mira en cada lote: apagarlo lo para.
    if (!borradoActivo()) break;
    const r = await unLote(ahora, saltar, lote);
    if (!r) break;
    borradas += r.borradas;
    saltar.push(...r.fallidas);
    if (r.vistas < lote) break;
  }
  if (borradas || saltar.length) logger.info({ borradas, fallidas: saltar.length }, 'horas: capturas de meses pagados borradas');
  return { borradas, fallidas: saltar.length };
}
