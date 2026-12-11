import { query, getClient } from '../../shared/config/db.js';

/**
 * Productos › Formaciones: los módulos con el `orden` fuera de 1…n (CRM-ISEIE#876, gemela de CRM#1258).
 *
 * Desde CRM#1215 todo el que escribe `product_modules.orden` lo deja 1…n
 * (`ordenDeLaPosicion`). Lo guardado antes por la ficha, el importador de
 * conectores o la API de módulos puede estar 0…n-1, o con huecos. Se ve y se
 * manda bien a Moodle (todo se lee por `ORDER BY orden, id`), pero el número no
 * es el de la sección. Esto hace desde la pantalla lo que #1226 dejó como dos
 * consultas SQL en sus «Pasos para Diego»: ver cuáles y renumerarlas.
 *
 * El orden que DEBE tener cada módulo es su posición, 1…n, según el orden que ya
 * tiene (`orden, id`): renumerar no cambia qué módulo va antes de cuál, y no toca
 * nada más (ni títulos, ni horas, ni días de desbloqueo, ni `updated_at`).
 *
 * `campus`: la lista de campus a los que se recorta (`campusParaRecortar`), o
 * `null` para quien ve el CRM entero (super admin y soporte).
 */

// Cada módulo con el orden que debe tener: su posición dentro de su formación.
const DEBE = `
  SELECT pm.id, pm.product_id, pm.orden,
         row_number() OVER (PARTITION BY pm.product_id ORDER BY pm.orden, pm.id) AS debe
    FROM product_modules pm
    JOIN products p ON p.id = pm.product_id
   WHERE ($1::int[] IS NULL OR p.project_id = ANY($1::int[]))`;

/**
 * Las formaciones con algún módulo fuera de sitio, por campus. Solo lee.
 * Devuelve `{ total, modulos, campus: [{ project_id, campus, formaciones: [...] }] }`.
 */
export async function formacionesFueraDeOrden(campus) {
  const { rows } = await query(
    `WITH x AS (${DEBE})
     SELECT p.id, p.nombre, p.active, p.project_id, pr.nombre AS campus,
            count(*)::int AS modulos,
            count(*) FILTER (WHERE x.orden <> x.debe)::int AS fuera,
            min(x.orden)::int AS desde, max(x.orden)::int AS hasta
       FROM x
       JOIN products p ON p.id = x.product_id
       JOIN projects pr ON pr.id = p.project_id
      GROUP BY p.id, p.nombre, p.active, p.project_id, pr.id, pr.nombre
     HAVING count(*) FILTER (WHERE x.orden <> x.debe) > 0
      ORDER BY lower(pr.nombre), pr.id, lower(p.nombre), p.id`,
    [campus]
  );

  const porCampus = new Map();
  for (const r of rows) {
    const pid = Number(r.project_id);
    if (!porCampus.has(pid)) porCampus.set(pid, { project_id: pid, campus: r.campus, formaciones: [] });
    porCampus.get(pid).formaciones.push({
      id: Number(r.id), nombre: r.nombre, activa: r.active,
      modulos: r.modulos, fuera: r.fuera, desde: r.desde, hasta: r.hasta,
    });
  }
  return {
    total: rows.length,
    modulos: rows.reduce((s, r) => s + r.fuera, 0),
    campus: [...porCampus.values()],
  };
}

/**
 * Renumera 1…n los módulos de las formaciones fuera de sitio, en una transacción.
 *
 * Hoy no hay restricción única sobre `(product_id, orden)` (migración 045: solo un
 * índice normal). Aun así va en dos pasos, para no chocar consigo mismo si algún día
 * la hay: Postgres comprueba una única fila a fila, y pasar 0…5 a 1…6 de golpe pondría
 * un 1 donde todavía hay otro 1. Primero cada módulo a tocar recibe `-debe` (negativo,
 * sin choque con nada de 1…n) y después se le da la vuelta.
 *
 * Antes bloquea las formaciones que va a tocar (por id, para no cruzarse con quien
 * guarda una ficha a la vez, que bloquea su producto con `FOR UPDATE`), y después
 * vuelve a calcular dentro del bloqueo. Lo apunta en el Registro: una fila por campus,
 * con cuántas formaciones y módulos tocó, para que cada admin la vea en el suyo.
 */
export async function ordenarModulos(campus, { userId = null, ip = null } = {}) {
  const db = await getClient();
  try {
    await db.query('BEGIN');
    await db.query(
      `SELECT p.id FROM products p
        WHERE p.id IN (SELECT x.product_id FROM (${DEBE}) x WHERE x.orden <> x.debe)
        ORDER BY p.id
          FOR UPDATE OF p`,
      [campus]
    );
    const { rows } = await db.query(
      `UPDATE product_modules pm SET orden = -x.debe
         FROM (${DEBE}) x
        WHERE pm.id = x.id AND pm.orden <> x.debe
        RETURNING pm.id, pm.product_id`,
      [campus]
    );
    if (rows.length) {
      await db.query('UPDATE product_modules SET orden = -orden WHERE id = ANY($1::int[])', [rows.map((r) => r.id)]);
    }

    const porFormacion = new Map();
    for (const r of rows) porFormacion.set(Number(r.product_id), (porFormacion.get(Number(r.product_id)) || 0) + 1);
    const tocadas = [...porFormacion.keys()];

    let porCampus = [];
    if (tocadas.length) {
      const { rows: f } = await db.query(
        `SELECT p.id, p.project_id, pr.nombre AS campus FROM products p JOIN projects pr ON pr.id = p.project_id
          WHERE p.id = ANY($1::int[]) ORDER BY lower(pr.nombre), pr.id, p.id`,
        [tocadas]
      );
      const m = new Map();
      for (const r of f) {
        const pid = Number(r.project_id);
        if (!m.has(pid)) m.set(pid, { project_id: pid, campus: r.campus, formaciones: 0, modulos: 0, ids: [] });
        const c = m.get(pid);
        c.formaciones += 1;
        c.modulos += porFormacion.get(Number(r.id));
        c.ids.push(Number(r.id));
      }
      porCampus = [...m.values()];
      if (userId) {
        for (const c of porCampus) {
          await db.query(
            'INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3::jsonb, $4)',
            [userId, 'products.ordenar_modulos', JSON.stringify({
              project_id: c.project_id, campus: c.campus, formaciones: c.formaciones, modulos: c.modulos, product_ids: c.ids,
            }), ip || null]
          );
        }
      }
    }

    await db.query('COMMIT');
    return {
      formaciones: tocadas.length,
      modulos: rows.length,
      campus: porCampus.map(({ project_id, campus: nombre, formaciones, modulos }) => ({ project_id, campus: nombre, formaciones, modulos })),
    };
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    db.release();
  }
}
