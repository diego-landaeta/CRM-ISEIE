import { idDeFicha } from '../../shared/utils/idDeFicha.js';
import { query, getClient } from '../../shared/config/db.js';
import { PASO_CERRADO } from '../../shared/utils/pasoCerrado.js';
import { pasoQueToca, tacharPaso } from '../../shared/utils/tacharPaso.js';
import { EN_EL_PROCESO } from '../../shared/utils/enElProceso.js';
import { recolocarPasos } from '../../shared/utils/recolocarPasos.js';
import { logger } from '../../shared/utils/logger.js';
import { esRolDeGestora } from '../../shared/utils/roles.js';
import { AppError } from '../../shared/utils/AppError.js';
import { NORMALIZADO, MISMO_NOMBRE } from '../conversions/venta-repetida.js';
import { paisDeEntrada, sqlPaisDelLead, paisDelFormulario } from './pais.js';
import { deducirFormacion, notaDeLaFormacion } from './formacion-deducida.js';
import { gestoresDelReparto } from './reparto.js';
import { telefonoParaGuardar } from '../../shared/utils/normalizePhone.js';
import { SUSPENDIDO_EN_MOODLE, suspensionesListas } from './suspensiones-moodle.js';
import { VENTA_VENCIDA } from '../conversions/venta-vencida.js';

// ============================================================
// WEBHOOK + ROUND-ROBIN
// ============================================================

export async function findProjectBySlug(slug) {
  const { rows } = await query(
    `SELECT id, nombre, slug, webhook_api_key FROM projects WHERE slug = $1 AND active = true`,
    [slug]
  );
  return rows[0] || null;
}

export async function findDuplicateByEmail(email, projectId) {
  // Solo considera leads NO eliminados como duplicados normales.
  // Los eliminados por spam los detectamos aparte (findSpamMatch).
  const { rows } = await query(
    `SELECT id, nombre, email, status, producto_interes_id, responsable_id, created_at, fecha_solicitud
     FROM leads
     WHERE email = $1 AND project_id = $2 AND deleted_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [email, projectId]
  );
  return rows[0] || null;
}

// Clave canonica de un telefono para poder compararlo con otro. Se queda solo
// con los digitos —asi "+506 8319 8792", "50683198792" y "00506 83198792" son
// el mismo numero, que es justo lo que se escapaba en el #65— y colapsa el "1"
// de Mexico y el "9" de Argentina, que la gente escribe o no segun el dia.
const claveTelefono = (col) => {
  const d = `ltrim(regexp_replace(${col}, '[^0-9]', '', 'g'), '0')`;
  return `CASE
      WHEN length(${d}) < 7 THEN NULL
      WHEN left(${d}, 3) = '521' AND length(${d}) = 13 THEN '52' || substring(${d} from 4)
      WHEN left(${d}, 3) = '549' AND length(${d}) = 13 THEN '54' || substring(${d} from 4)
      ELSE ${d}
    END`;
};

// Detecta si esta ficha ya existe: por correo, por telefono O por usuario de
// WhatsApp. Cualquiera de los tres vale, porque muchos prospectos entran sin
// correo —los de WhatsApp casi todos— y ahi antes no habia deteccion ninguna.
// `excludeId` sirve para preguntar por una ficha ya guardada sin que se
// encuentre a si misma.
export async function findDuplicateByEmailOrPhone(email, telefono, projectId, whatsappUsuario = null, excludeId = null) {
  const cleanEmail = (email && String(email).trim().toLowerCase()) || null;
  const cleanTel = (telefono && String(telefono).trim()) || null;
  const cleanWa = (whatsappUsuario && String(whatsappUsuario).trim().replace(/^@+/, '').toLowerCase()) || null;
  if (!cleanEmail && !cleanTel && !cleanWa) return null;

  const claveEntrante = claveTelefono('$3::text');
  const claveFicha = claveTelefono('l.telefono');
  const porCorreo = `($2::text IS NOT NULL AND lower(l.email) = $2)`;
  const porTelefono = `($3::text IS NOT NULL AND ${claveFicha} IS NOT NULL AND ${claveFicha} = ${claveEntrante})`;
  const porWhatsapp = `($4::text IS NOT NULL AND lower(ltrim(l.whatsapp_usuario, '@')) = $4)`;

  const { rows } = await query(
    `SELECT l.id, l.nombre, l.email, l.telefono, l.whatsapp_usuario, l.status, l.producto_interes_id,
            l.responsable_id, l.created_at, l.fecha_solicitud,
            u.nombre AS responsable_nombre,
            ${porCorreo} AS match_by_email,
            ${porTelefono} AS match_by_phone,
            ${porWhatsapp} AS match_by_whatsapp
     FROM leads l
     LEFT JOIN users u ON u.id = l.responsable_id
     WHERE l.project_id = $1 AND l.deleted_at IS NULL
       AND ($5::int IS NULL OR l.id <> $5::int)
       AND (${porCorreo} OR ${porTelefono} OR ${porWhatsapp})
     ORDER BY ${porCorreo} DESC, l.created_at DESC
     LIMIT 1`,
    [projectId, cleanEmail, cleanTel, cleanWa, excludeId]
  );
  return rows[0] || null;
}

// #1021 - Venta: ficha parecida que ya tiene venta o cobro (gemela de CRM#1430).
// Mismo campus y mismo nombre completo normalizado (la regla de «venta
// repetida», CRM-ISEIE#574/CRM#898) + mismo curso de interés, o mismo correo,
// o mismo teléfono (normalizado con claveTelefono, igual que
// findDuplicateByEmailOrPhone). No importa cuándo se creó la otra ficha: lo
// que avisa es que YA tiene una venta (conversions) o un cobro de Stripe
// colgando, como en el caso de ICTESS (venta en una ficha, cobro de Stripe en
// la otra).
export async function findFichasParecidasConVentaOCobro({ projectId, leadId, nombre, email, telefono, productoInteresId }) {
  const cleanNombre = (nombre && String(nombre).trim()) || null;
  const cleanEmail = (email && String(email).trim().toLowerCase()) || null;
  const cleanTel = (telefono && String(telefono).trim()) || null;
  if (!cleanNombre && !cleanEmail && !cleanTel) return [];

  const claveEntrante = claveTelefono('$5::text');
  const claveFicha = claveTelefono('l.telefono');
  // Misma regla que «venta repetida» (CRM-ISEIE#574): nombre completo
  // normalizado, o uno que empieza por el otro palabra a palabra. Sin duplicarla.
  const porNombreCurso = `($4::int IS NOT NULL AND $6::text IS NOT NULL
       AND l.producto_interes_id = $4::int
       AND ${MISMO_NOMBRE(NORMALIZADO('l.nombre'), NORMALIZADO('$6::text'))})`;
  const porCorreo = `($3::text IS NOT NULL AND lower(l.email) = $3)`;
  const porTelefono = `($5::text IS NOT NULL AND ${claveFicha} IS NOT NULL AND ${claveFicha} = ${claveEntrante})`;

  const { rows } = await query(
    `SELECT l.id, l.nombre, l.email, l.telefono, l.responsable_id,
            EXISTS (SELECT 1 FROM conversions c WHERE c.lead_id = l.id) AS tiene_venta,
            EXISTS (SELECT 1 FROM stripe_payments sp WHERE sp.lead_id = l.id AND sp.status = 'succeeded') AS tiene_cobro,
            CASE
              WHEN ${porCorreo} THEN 'correo'
              WHEN ${porTelefono} THEN 'telefono'
              ELSE 'nombre_curso'
            END AS motivo
       FROM leads l
      WHERE l.project_id = $1
        AND ($2::int IS NULL OR l.id <> $2::int)
        AND l.deleted_at IS NULL
        AND (${porNombreCurso} OR ${porCorreo} OR ${porTelefono})`,
    [projectId, leadId || null, cleanEmail, productoInteresId || null, cleanTel, cleanNombre]
  );

  return rows
    .map((r) => ({
      id: r.id,
      nombre: r.nombre,
      email: r.email,
      telefono: r.telefono,
      // Para que sales.service.js pueda ocultar el contacto si la ficha es
      // de otra gestora fuera del alcance de quien vende (#1021/#1430).
      responsable_id: r.responsable_id,
      tiene_venta: r.tiene_venta,
      tiene_cobro: r.tiene_cobro,
      motivo: r.motivo,
    }))
    .filter((r) => r.tiene_venta || r.tiene_cobro);
}

/**
 * El 409 que devuelve el alta de una venta cuando hay otra ficha parecida
 * que ya tiene venta o cobro, y no se forzó (#1021/#1430, mismo patrón que
 * «venta repetida», CRM-ISEIE#574/venta-repetida.js).
 */
export function errorFichaParecida(fichas) {
  return new AppError(
    'Hay otra ficha parecida que ya tiene una venta o un cobro. Revisa si es la misma persona antes de seguir, o crea la venta igualmente.',
    409, 'FICHA_PARECIDA_CON_VENTA', { fichas });
}

// #102 - Todas las fichas del proyecto que comparten correo, telefono o usuario
// de WhatsApp con alguna otra. Devuelve una fila por ficha y clave compartida;
// encadenar las que se tocan (A comparte el correo con B, B el telefono con C)
// se hace en el servicio, que es donde se recorre un grafo con comodidad.
export async function findDuplicateKeys(projectId) {
  const { rows } = await query(
    `WITH base AS (
       SELECT l.id, l.email, l.telefono, l.whatsapp_usuario
       FROM leads l
       WHERE l.project_id = $1 AND l.deleted_at IS NULL
     ),
     claves AS (
       SELECT id, 'correo' AS por, lower(trim(email)) AS clave
         FROM base WHERE email IS NOT NULL AND trim(email) <> ''
       UNION ALL
       SELECT id, 'telefono' AS por, ${claveTelefono('telefono')} AS clave
         FROM base WHERE telefono IS NOT NULL
       UNION ALL
       SELECT id, 'whatsapp' AS por, lower(ltrim(trim(whatsapp_usuario), '@')) AS clave
         FROM base WHERE whatsapp_usuario IS NOT NULL AND trim(ltrim(whatsapp_usuario, '@')) <> ''
     ),
     repetidas AS (
       SELECT por, clave FROM claves
       WHERE clave IS NOT NULL AND clave <> ''
       GROUP BY por, clave HAVING count(DISTINCT id) > 1
     )
     SELECT c.id, c.por, c.clave
     FROM claves c
     JOIN repetidas r ON r.por = c.por AND r.clave = c.clave
     ORDER BY c.por, c.clave, c.id`,
    [projectId]
  );
  return rows;
}

// Los datos de las fichas repetidas, con lo que hace falta para decidir cual se
// queda: quien la lleva, cuanto historial tiene y —lo que mas pesa— si tiene
// alguna venta colgando.
export async function findLeadsForDuplicates(ids) {
  if (!ids || !ids.length) return [];
  const { rows } = await query(
    `SELECT l.id, l.nombre, l.email, l.telefono, l.whatsapp_usuario, l.status::text AS status,
            l.created_at, l.lead_duplicado_de, l.responsable_id, l.landing_url,
            u.nombre AS responsable_nombre,
            p.nombre AS producto_nombre,
            (SELECT count(*) FROM lead_interactions i WHERE i.lead_id = l.id) AS n_interacciones,
            (SELECT count(*) FROM conversions cv WHERE cv.lead_id = l.id) AS n_conversiones
     FROM leads l
     LEFT JOIN users u ON u.id = l.responsable_id
     LEFT JOIN products p ON p.id = l.producto_interes_id
     WHERE l.id = ANY($1::int[])
     ORDER BY l.created_at ASC, l.id ASC`,
    [ids]
  );
  return rows;
}

// Busca cualquier lead CONVERTIDO previo de este email en el proyecto.
// Sirve para detectar cross-sell: cliente que ya compró y ahora pregunta otro programa.
export async function findConvertedByEmail(email, projectId) {
  if (!email) return null;
  const { rows } = await query(
    `SELECT id, nombre, producto_interes_id
     FROM leads
     WHERE email = $1 AND project_id = $2 AND status = 'convertido' AND deleted_at IS NULL
     ORDER BY created_at DESC LIMIT 1`,
    [email, projectId]
  );
  return rows[0] || null;
}

// Devuelve todas las conversiones de un email en el proyecto (historial de compra).
export async function findPurchaseHistory(email, projectId) {
  if (!email) return [];
  const { rows } = await query(
    `SELECT c.id, c.producto_contratado, c.importe_total, c.importe_pagado,
            c.metodo_pago, c.fecha_conversion AS fecha_compra, c.created_at, c.lead_id
     FROM conversions c
     JOIN leads l ON l.id = c.lead_id
     WHERE l.email = $1 AND l.project_id = $2 AND l.deleted_at IS NULL
     ORDER BY c.fecha_conversion DESC NULLS LAST, c.created_at DESC`,
    [email, projectId]
  );
  return rows;
}

// Devuelve true si este email ya fue marcado como SPAM en este proyecto.
// Si lo es, el webhook crea el nuevo lead pero lo deja ya marcado como spam
// (no avanza round-robin, no notifica, ya queda fuera de listas).
export async function findSpamMatch(email, projectId) {
  if (!email) return null;
  const { rows } = await query(
    `SELECT id, deleted_at, deleted_motivo
     FROM leads
     WHERE email = $1 AND project_id = $2
       AND deleted_at IS NOT NULL AND deleted_reason = 'spam'
     ORDER BY deleted_at DESC LIMIT 1`,
    [email, projectId]
  );
  return rows[0] || null;
}

// Soft delete (superadmin). No purga: deja en DB para auditoria.
export async function softDeleteLead(leadId, { reason, motivo, userId }) {
  const { rows } = await query(
    `UPDATE leads
     SET deleted_at = NOW(),
         deleted_reason = $1,
         deleted_motivo = $2,
         deleted_by = $3,
         updated_at = NOW()
     WHERE id = $4 AND deleted_at IS NULL
     RETURNING id, project_id, email, deleted_reason`,
    [reason, motivo || null, userId, leadId]
  );
  return rows[0] || null;
}

// Fusiona una ficha con otra, o con VARIAS a la vez: mueve todo el historial de
// las que se cierran a la que se queda, las marca como duplicadas de ella y las
// deja en la papelera con el motivo. Antes solo se podia de dos en dos, y de la
// misma persona llega a haber tres y cuatro fichas (#102).
// Devuelve { winner_id, loser_ids, moved }.
export async function mergeLeads({ winnerId, loserId, loserIds, comment, userId }) {
  const perdedores = [...new Set(
    (Array.isArray(loserIds) && loserIds.length ? loserIds : [loserId])
      .map((x) => parseInt(x, 10))
      .filter((x) => Number.isInteger(x))
  )];
  if (!perdedores.length) throw new Error('No hay ninguna ficha que fusionar');

  const { getClient } = await import('../../shared/config/db.js');
  const c = await getClient();
  try {
    await c.query('BEGIN');

    const lw = await c.query(`SELECT id, project_id, deleted_at, nombre FROM leads WHERE id = $1`, [winnerId]);
    if (!lw.rows[0]) throw new Error('Lead no encontrado');
    if (lw.rows[0].deleted_at) throw new Error('No se pueden fusionar leads eliminados');

    // Se comprueban TODAS antes de mover nada: o entran todas o no entra
    // ninguna. Con varias fichas, quedarse a medias seria lo peor de todo.
    const fichas = {};
    for (const id of perdedores) {
      if (id === winnerId) throw new Error('No se puede fusionar un lead consigo mismo');
      const ll = await c.query(`SELECT id, project_id, deleted_at, nombre FROM leads WHERE id = $1`, [id]);
      if (!ll.rows[0]) throw new Error(`Lead #${id} no encontrado`);
      if (ll.rows[0].project_id !== lw.rows[0].project_id) throw new Error(`El lead #${id} es de otro proyecto`);
      if (ll.rows[0].deleted_at) throw new Error(`El lead #${id} ya está eliminado`);
      fichas[id] = ll.rows[0];
    }

    const moveTables = [
      'lead_interactions', 'lead_reminders', 'lead_utms',
      'lead_status_history', 'lead_audit_log',
      'conversions', 'matriculas',
      'email_sequence_runs', 'lead_emails',
      // La conversacion de WhatsApp tambien es historial: si no se mueve, el
      // chat se queda colgado de una ficha que esta en la papelera.
      'wa_conversaciones',
      // El dinero de la ficha (CRM#1452, Diego 07/12/2026): sus cargos de
      // Stripe y PayPal, sus links de pago y pedidos, y las facturas y datos
      // fiscales de sus ventas (que ya se mueven arriba). Antes se quedaban en
      // la ficha borrada: el siguiente cargo de esa persona no encontraba a
      // quién asociarse y su ficha no enseñaba sus facturas.
      'stripe_payments', 'paypal_payments', 'payment_links', 'woocommerce_orders',
      'invoices', 'factura_datos_fiscales',
    ];
    // Tablas 1-1 con UNIQUE(lead_id): si la que se queda ya tiene fila, el
    // UPDATE de la otra viola la constraint. Politica: gana la que se queda
    // (los UTMs del primer toque del original son los buenos).
    const oneToOneTables = new Set(['lead_utms']);

    const counts = {};
    const suma = (t, n) => {
      if (typeof n !== 'number') { counts[t] = counts[t] ?? n; return; }
      counts[t] = (typeof counts[t] === 'number' ? counts[t] : 0) + n;
    };

    for (const id of perdedores) {
      for (const t of moveTables) {
        try {
          if (oneToOneTables.has(t)) {
            const w = await c.query(`SELECT 1 FROM ${t} WHERE lead_id = $1 LIMIT 1`, [winnerId]);
            if (w.rowCount > 0) {
              const d = await c.query(`DELETE FROM ${t} WHERE lead_id = $1`, [id]);
              suma(t, `descartadas ${d.rowCount}`);
              continue;
            }
          }
          const r = await c.query(`UPDATE ${t} SET lead_id = $1 WHERE lead_id = $2`, [winnerId, id]);
          suma(t, r.rowCount);
        } catch (err) {
          // La tabla puede no existir en este entorno - se ignora.
          if (err.code !== '42P01') throw err;
          counts[t] = 'skipped';
        }
      }

      // CRM#1438: los «otros pagadores» pasan a la que se queda, sin repetir
      // correo; y el correo de la que se cierra, si es otro, queda como uno más:
      // así el próximo pago con ese correo encuentra la ficha que sigue viva.
      const { rows: [pag] } = await c.query(`SELECT to_regclass('lead_pagadores') IS NOT NULL AS hay`);
      if (pag?.hay) {
        await c.query(
          `DELETE FROM lead_pagadores p WHERE p.lead_id = $2
              AND EXISTS (SELECT 1 FROM lead_pagadores w WHERE w.lead_id = $1 AND LOWER(w.email) = LOWER(p.email))`,
          [winnerId, id]);
        const mp = await c.query('UPDATE lead_pagadores SET lead_id = $1 WHERE lead_id = $2', [winnerId, id]);
        suma('lead_pagadores', mp.rowCount);
        await c.query(
          `INSERT INTO lead_pagadores (lead_id, email, nota, created_by)
           SELECT $1, lower(btrim(p.email)), 'Correo de una ficha fusionada', $3
             FROM leads p, leads w
            WHERE p.id = $2 AND w.id = $1
              AND NULLIF(btrim(p.email), '') IS NOT NULL
              AND lower(btrim(p.email)) IS DISTINCT FROM lower(btrim(w.email))
           ON CONFLICT (lead_id, LOWER(email)) DO NOTHING`,
          [winnerId, id, userId || null]);
      }

      // La que se cierra apunta a la que se queda...
      await c.query(`UPDATE leads SET lead_duplicado_de = $1 WHERE id = $2`, [winnerId, id]);
      // ...y las que apuntaban a ella pasan a apuntar a la que se queda, para
      // que la cadena no se rompa al fusionar tres o cuatro fichas seguidas.
      await c.query(
        `UPDATE leads SET lead_duplicado_de = $1 WHERE lead_duplicado_de = $2 AND id <> $1`,
        [winnerId, id]
      );
      // ...y si la que se queda era la «duplicada» de esta, deja de serlo: su
      // original es ella misma ahora. Sin esto seguía con la etiqueta «Duplicado»
      // apuntando a una ficha de la papelera, y su aviso de la cola de revisión
      // seguía pendiente para siempre (14/12: 18 fichas así en producción).
      await c.query(
        `UPDATE leads SET lead_duplicado_de = NULL WHERE id = $1 AND lead_duplicado_de = $2`,
        [winnerId, id]
      );
      await c.query(
        `UPDATE lead_duplicate_review_queue
            SET status = 'merged', decided_by_user_id = $3, decided_at = NOW()
          WHERE status = 'pending' AND lead_id = $1 AND original_lead_id = $2`,
        [winnerId, id, userId || null]
      );

      await c.query(
        `INSERT INTO lead_interactions (lead_id, tipo, nota, created_by, fecha)
         VALUES ($1, 'nota', $2, $3, NOW())`,
        [winnerId, `\u{1F517} Fusionado con lead #${id} (${fichas[id].nombre || '\u2014'}). Comentario: ${comment}`, userId]
      );
      // Nota en la que se cierra (queda si se restaura desde papelera)
      await c.query(
        `INSERT INTO lead_interactions (lead_id, tipo, nota, created_by, fecha)
         VALUES ($1, 'nota', $2, $3, NOW())`,
        [id, `\u{274C} Fusionado en el lead #${winnerId} (${lw.rows[0].nombre || '\u2014'}). Lead cerrado por fusi\u00F3n. Comentario: ${comment}`, userId]
      );
      await c.query(
        `INSERT INTO lead_audit_log (lead_id, field_name, old_value, new_value, changed_by_user_id)
         VALUES ($1, 'fusion_winner', NULL, $2, $3), ($4, 'fusion_loser', NULL, $5, $3)`,
        [winnerId, String(id), userId, id, String(winnerId)]
      );
      await c.query(
        `UPDATE leads
         SET deleted_at = NOW(),
             deleted_reason = 'duplicado_manual',
             deleted_motivo = $1,
             deleted_by = $2,
             updated_at = NOW()
         WHERE id = $3`,
        [`Fusionado en lead #${winnerId}. ${comment}`, userId, id]
      );
    }

    await c.query('COMMIT');
    return { winner_id: winnerId, loser_id: perdedores[0], loser_ids: perdedores, moved: counts };
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  } finally {
    c.release();
  }
}

export async function restoreLead(leadId) {
  const { rows } = await query(
    `UPDATE leads
     SET deleted_at = NULL, deleted_reason = NULL, deleted_motivo = NULL, deleted_by = NULL, updated_at = NOW()
     WHERE id = $1
     RETURNING id`,
    [leadId]
  );
  return rows[0] || null;
}

export async function findProductByName(name, projectId) {
  const { rows } = await query(
    // Primero los del catálogo general (sin país): un producto de otra web de
    // catálogo (ie./fr., migración 355) con el mismo nombre no le gana.
    `SELECT id FROM products WHERE nombre ILIKE $1 AND project_id = $2 AND active = true
      ORDER BY (pais_catalogo IS NULL) DESC, id LIMIT 1`,
    [name, projectId]
  );
  return rows[0] || null;
}

// Busca por SKU exacto (case-insensitive, trim). Útil para multi-sitio donde
// los nombres difieren por idioma pero el SKU es el mismo.
export async function findProductBySku(sku, projectId) {
  if (!sku) return null;
  const { rows } = await query(
    `SELECT id FROM products
     WHERE LOWER(TRIM(sku)) = LOWER(TRIM($1)) AND project_id = $2 AND active = true
     ORDER BY (pais_catalogo IS NULL) DESC, id
     LIMIT 1`,
    [sku, projectId]
  );
  return rows[0] || null;
}

// Extrae el último segmento de una URL (slug del producto).
function urlSlug(landingUrl) {
  if (!landingUrl) return null;
  try {
    const u = new URL(landingUrl);
    const parts = u.pathname.split('/').filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : null;
  } catch { return null; }
}
function urlHost(landingUrl) {
  if (!landingUrl) return null;
  try { return new URL(landingUrl).hostname; } catch { return null; }
}

// Busca por SLUG final de la landing_url. Útil cuando hay multi-sitio
// (subdominios o dominios distintos) que comparten estructura de URL:
// https://es.foo.com/curso-x/  y  https://mx.foo.com/curso-x/
// Mapea ambos al mismo producto del catálogo CRM por el último segmento.
// También consulta la tabla product_url_aliases para slugs aprendidos.
export async function findProductByLandingSlug(landingUrl, projectId) {
  const slug = urlSlug(landingUrl);
  if (!slug) return null;

  // 1) Slug aprendido (tabla product_url_aliases)
  const aliasRes = await query(
    `SELECT product_id FROM product_url_aliases WHERE project_id = $1 AND url_slug = $2 LIMIT 1`,
    [projectId, slug]
  );
  if (aliasRes.rows[0]) return { id: aliasRes.rows[0].product_id, _via: 'alias' };

  // 2) Slug nativo de algún producto (url_info termina con ese slug)
  const { rows } = await query(
    `SELECT id FROM products
     WHERE project_id = $1 AND active = true
       AND (
         url_info ILIKE '%/' || $2 || '/' OR
         url_info ILIKE '%/' || $2 OR
         url_info = $2
       )
     ORDER BY (pais_catalogo IS NULL) DESC, id
     LIMIT 1`,
    [projectId, slug]
  );
  return rows[0] || null;
}

// Aprende: cuando un gestor vincula un lead a un producto, guardamos
// el slug de la landing_url como alias. Los futuros leads desde esa
// URL se vincularán automáticamente.
export async function learnUrlAlias({ projectId, productId, landingUrl, userId }) {
  const slug = urlSlug(landingUrl);
  if (!slug) return null;
  const host = urlHost(landingUrl);
  // Si el slug coincide con el url_info nativo del producto, no creamos alias
  // (ya se resolverá vía findProductByLandingSlug paso 2).
  const own = await query(
    `SELECT id FROM products WHERE id = $1 AND (url_info ILIKE '%/' || $2 || '/' OR url_info ILIKE '%/' || $2)`,
    [productId, slug]
  );
  if (own.rows.length > 0) return { skipped: true, reason: 'native_match' };
  // Upsert por (project_id, url_slug)
  const { rows } = await query(
    `INSERT INTO product_url_aliases (project_id, product_id, url_slug, source_host, created_by)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (project_id, url_slug) DO UPDATE
       SET product_id = EXCLUDED.product_id, source_host = EXCLUDED.source_host, created_at = NOW()
     RETURNING id, product_id, url_slug, source_host`,
    [projectId, productId, slug, host, userId]
  );
  return rows[0];
}

// Lista aliases por producto
export async function listProductAliases(projectId, productId) {
  const { rows } = await query(
    `SELECT id, url_slug, source_host, created_at FROM product_url_aliases
     WHERE project_id = $1 AND product_id = $2 ORDER BY created_at DESC`,
    [projectId, productId]
  );
  return rows;
}

export async function deleteProductAlias(aliasId, projectId) {
  await query(`DELETE FROM product_url_aliases WHERE id = $1 AND project_id = $2`, [aliasId, projectId]);
}

// Si forcedResponsableId viene, valida que el user tenga acceso al proyecto
// y está disponible; si todo OK, salta el round-robin y le asigna directo.
// Si no viene, ejecuta round-robin tradicional.
export async function createLeadWithRoundRobin({ projectId, nombre, email, telefono, whatsappUsuario = null, productoInteresId, notas, landingUrl, duplicadoDe, reincidente = false, esPropuesto = false, propuestoDe = null, utms, customFields, forcedResponsableId = null, skipRoundRobin = false, advanceRoundRobinAnyway = false, idempotencyKey = null, preferirGestoraDelDuplicado = false, origenMeta = null, formacionDeducida = undefined }) {
  // LA FORMACIÓN, SI NO VIENE (#1241, gemela de CRM#1625): se deduce del anuncio
  // de Meta, de la ficha por la que entró o de su primer WhatsApp
  // (`formacion-deducida.js`). Aquí, porque por aquí pasan todas las altas. Nunca
  // pisa una que venga. Va ANTES de abrir la transacción (solo lee, y así no
  // alarga el bloqueo de la rueda) y con la conexión normal: un fallo aquí no
  // puede tumbar el alta. `_createLeadCore` la deduce antes (la necesita para
  // saber si es reincidente) y la pasa ya hecha en `formacionDeducida` (null =
  // se miró y no hay).
  let deducida = formacionDeducida || null;
  if (!productoInteresId && formacionDeducida === undefined) {
    try {
      deducida = await deducirFormacion(projectId, { origenMeta, landingUrl, utms, customFields, notas, telefono });
    } catch (err) {
      logger.warn({ err: err.message, projectId }, 'formación deducida: no se pudo mirar');
    }
  }
  // La que venga manda: la deducida solo cuenta si es la que se va a guardar.
  if (deducida && productoInteresId && Number(productoInteresId) !== Number(deducida.productId)) deducida = null;
  if (!productoInteresId && deducida) productoInteresId = deducida.productId;

  const client = await getClient();
  try {
    await client.query('BEGIN');

    // Round-robin: lock queue state. Si no existe, lo creamos en este
    // mismo lock (no perdemos asignación al primer lead del proyecto).
    let queueRows;
    {
      const r = await client.query(
        `SELECT id, last_assigned_index FROM project_queue_state WHERE project_id = $1 FOR UPDATE`,
        [projectId]
      );
      queueRows = r.rows;
      if (queueRows.length === 0) {
        const ins = await client.query(
          `INSERT INTO project_queue_state (project_id, last_assigned_index)
           VALUES ($1, -1) RETURNING id, last_assigned_index`,
          [projectId]
        );
        queueRows = ins.rows;
      }
    }

    // Quien entra en el reparto: la lista de `reparto.js`, la misma que usan la
    // asignacion por actividad y la pantalla de «a quien le toca».
    //
    // Aqui habia una copia con `ORDER BY up.orden_cola` a secas. En ISEIE cuatro
    // gestoras tienen `orden_cola = 0` (revisado el 18/11/2026), y con el empate
    // Postgres no promete el mismo orden entre dos consultas: la rueda guarda una
    // POSICION, asi que la misma posicion podia apuntar a otra persona y una
    // recibir dos seguidos y otra ninguno, sin error y sin rastro. `reparto.js`
    // desempata por id (gemela de lo que MultiCRM ya hace).
    const gestorRows = await gestoresDelReparto(
      (sql, params) => client.query(sql, params),
      projectId
    );

    let responsableId = null;
    let assignmentSource = 'round_robin';

    // LA MISMA PERSONA, LA MISMA GESTORA (Diego, 14/12/2026).
    //
    // Si quien entra por un formulario ya tiene ficha en este campus, el
    // prospecto es para la gestora de esa ficha: va por delante de la rueda, de
    // lo que mande Make y de la asignación por actividad. En un campus, una gestora
    // daba de alta a quien le escribía por WhatsApp; al rellenar luego el
    // formulario, el turno se lo daba a otra, y la misma persona acababa con dos
    // fichas y dos gestoras escribiéndole.
    //
    // Solo si esa gestora sigue en el reparto de hoy (activa, disponible, sin
    // ausencia, no de colaboraciones): si no, se reparte como siempre. Y la
    // rueda no se mueve: a la siguiente no se le quita su turno.
    //
    // Solo las altas automáticas lo piden (`preferirGestoraDelDuplicado`); la que
    // crea una gestora a mano se queda con ella.
    if (preferirGestoraDelDuplicado && duplicadoDe && !skipRoundRobin) {
      const { rows: orig } = await client.query(
        `SELECT responsable_id FROM leads WHERE id = $1`, [duplicadoDe]
      );
      const suya = orig[0]?.responsable_id ? Number(orig[0].responsable_id) : null;
      if (suya && gestorRows.some((g) => Number(g.id) === suya)) {
        responsableId = suya;
        assignmentSource = 'misma_gestora_que_su_ficha';
      }
    }

    // Asignación forzada (Make ya decidió quién lo recibe).
    // Validamos que el user tenga acceso ACTIVO al proyecto. No exigimos
    // disponibilidad porque Make decidió a propósito y a veces se quiere
    // asignar a alguien aunque esté de baja (queda en su cola pendiente).
    if (forcedResponsableId && !responsableId) {
      const { rows: access } = await client.query(
        `SELECT u.id FROM users u
         JOIN user_projects up ON up.user_id = u.id AND up.project_id = $1 AND up.active = true
         WHERE u.id = $2 AND u.active = true AND u.role IN ('admin', 'gestor', 'lider_equipo', 'superadmin')
           AND NOT COALESCE(u.gestor_colaboraciones, false)`,
        [projectId, forcedResponsableId]
      );
      if (access.length > 0) {
        responsableId = access[0].id;
        assignmentSource = 'webhook';
      }
      // Si no tiene acceso, caemos a round-robin (no fallar el webhook).
    }

    if (!responsableId && !skipRoundRobin && gestorRows.length > 0) {
      const gestores = gestorRows.map(r => r.id);
      const lastIndex = queueRows[0].last_assigned_index;
      const nextIndex = (lastIndex + 1) % gestores.length;
      responsableId = gestores[nextIndex];

      await client.query(
        `UPDATE project_queue_state SET last_assigned_index = $1, last_assigned_user_id = $2, updated_at = NOW() WHERE project_id = $3`,
        [nextIndex, responsableId, projectId]
      );
    } else if (advanceRoundRobinAnyway && assignmentSource !== 'misma_gestora_que_su_ficha' && gestorRows.length > 0) {
      // Lead manual creado por gestor: se queda con quien lo creó (forcedResponsableId)
      // pero avanzamos la cola igual para que el siguiente lead automatico no le toque otra vez.
      const gestores = gestorRows.map(r => r.id);
      const lastIndex = queueRows[0].last_assigned_index;
      const nextIndex = (lastIndex + 1) % gestores.length;
      await client.query(
        `UPDATE project_queue_state SET last_assigned_index = $1, last_assigned_user_id = $2, updated_at = NOW() WHERE project_id = $3`,
        [nextIndex, gestores[nextIndex], projectId]
      );
    }

    // Crear lead. EL TELÉFONO, CON SU PREFIJO (17/11/2026): por aquí pasan todas las
    // altas, y el webhook de formularios, el de tokens y la admisión lo traían tal
    // cual («56 912345678», sin «+»). Normalizado aquí, ninguna vía se lo salta.
    const { rows: leadRows } = await client.query(
      `INSERT INTO leads (project_id, nombre, email, telefono, whatsapp_usuario, producto_interes_id, responsable_id, notas, landing_url, lead_duplicado_de, reincidente, es_propuesto, propuesto_de, custom_fields, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING id, project_id, nombre, email, telefono, whatsapp_usuario, status, responsable_id, lead_duplicado_de, reincidente, es_propuesto, propuesto_de, fecha_solicitud, created_at`,
      [projectId, nombre, email, telefonoParaGuardar(telefono), whatsappUsuario || null, productoInteresId, responsableId, notas, landingUrl, duplicadoDe, reincidente, esPropuesto, propuestoDe,
       customFields ? JSON.stringify(customFields) : '{}', idempotencyKey]
    );
    const lead = leadRows[0];

    // El país de entrada (#221): el subdominio por el que entró y la tabla de su
    // campus. Va aquí porque por aquí pasan TODAS las altas (webhook, Make,
    // formularios, alta manual, admisión). Sin dirección o sin tabla, nada.
    // Si la dirección no da país, el que puso en el formulario (15/12/2026).
    const pais = (await paisDeEntrada(client, projectId, landingUrl || utms?.landing_url || null))
      || paisDelFormulario(customFields);
    if (pais) {
      await client.query('UPDATE leads SET pais_origen = $2 WHERE id = $1', [lead.id, pais]);
      lead.pais_origen = pais;
    }

    // Guardar UTMs si hay datos relevantes. Antes esto SOLO insertaba si había
    // utm_source/medium/campaign, ignorando canal_detectado. Resultado: al crear
    // manualmente con "WhatsApp" el canal no se guardaba. Ahora también dispara
    // si viene canal o landing_url.
    if (
      utms && (
        utms.utm_source || utms.utm_medium || utms.utm_campaign ||
        utms.canal_detectado || utms.landing_url || utms.referrer || utms.gclid || utms.ttclid || utms.ctwa_clid ||
        utms.fbc || utms.fbp || utms.client_ip || utms.user_agent
      )
    ) {
      await client.query(
        `INSERT INTO lead_utms (lead_id, utm_source, utm_medium, utm_campaign, utm_content, utm_term, landing_url, canal_detectado, referrer, fbc, fbp, client_ip, user_agent, gclid, ttclid, ctwa_clid)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
        [lead.id, utms.utm_source, utms.utm_medium, utms.utm_campaign, utms.utm_content, utms.utm_term, utms.landing_url, utms.canal_detectado, utms.referrer || null,
         utms.fbc || null, utms.fbp || null, utms.client_ip || null, utms.user_agent || null, utms.gclid || null, utms.ttclid || null, utms.ctwa_clid || null]
      );
    }

    await client.query('COMMIT');
    // Y en su historial, de dónde salió la formación: quien la vea sabe que no la
    // eligió nadie y puede cambiarla.
    if (deducida) {
      await query(
        `INSERT INTO lead_interactions (lead_id, tipo, nota, created_by, fecha) VALUES ($1, 'nota', $2, NULL, NOW())`,
        [lead.id, notaDeLaFormacion(deducida.regla, deducida.productId)]
      ).catch((err) => logger.warn({ err: err.message, leadId: lead.id }, 'formación deducida: sin nota en el historial'));
    }
    return { ...lead, responsableId, assignmentSource, formacionDeducida: deducida };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Buscar user por email (case-insensitive). Devuelve null si no existe.
export async function findUserByEmail(email) {
  if (!email) return null;
  const { rows } = await query(
    // CRM-ISEIE#1008/CRM#1401: quien ya no trabaja aquí no puede ser responsable forzado por Make.
    `SELECT id, email, nombre, role, active FROM users
      WHERE LOWER(email) = LOWER($1) AND NOT ya_no_trabaja_aqui LIMIT 1`,
    [email]
  );
  if (rows[0]) return rows[0];
  return usuariaPorCorreoAnterior(email);
}

// El correo ANTERIOR de una gestora (30/12/2026). Make asigna por correo y a
// veces sigue mandando el viejo después de cambiarlo aquí: el prospecto se iba
// a otra sin avisar. Se busca en el Registro, donde queda cada cambio.
//   · Si alguien tiene hoy ese correo, es de esa persona: aquí no se mira.
//   · Si lo tuvieron varias, vale el cambio más reciente.
// Solo sirve para asignar prospectos: con el correo viejo no se entra.
async function usuariaPorCorreoAnterior(email) {
  const { rows } = await query(
    `SELECT u.id, u.email, u.nombre, u.role, u.active
       FROM user_activity_log r
       JOIN users u ON u.id::text = r.details->>'usuario_id'
      WHERE r.action = 'usuario.cambiar_correo'
        AND LOWER(r.details->>'de') = LOWER($1)
        AND NOT EXISTS (SELECT 1 FROM users x WHERE LOWER(x.email) = LOWER($1))
        AND u.active AND NOT u.ya_no_trabaja_aqui
      ORDER BY r.id DESC LIMIT 1`,
    [email]
  );
  if (!rows[0]) return null;
  logger.warn({ userId: rows[0].id }, 'Prospecto asignado por el correo anterior de la gestora: falta cambiarlo en Make');
  return rows[0];
}

// Buscar user por NOMBRE dentro de un proyecto. Útil para que Make pase
// "Dayana" o "Ana" y el CRM resuelva al gestor correcto.
// Match: el primer "token" del nombre del user empieza por la entrada
// (Dayana → "Dayana Comercial", Ana → "Ana Comercial", Samantha → "Samantha Ictess").
// Restringido a users activos asignados al proyecto.
export async function findProjectUserByName(name, projectId) {
  if (!name || !projectId) return null;
  const cleaned = String(name).trim();
  if (!cleaned) return null;
  const { rows } = await query(
    `SELECT u.id, u.email, u.nombre, u.role, u.active
     FROM users u
     JOIN user_projects up ON up.user_id = u.id AND up.active = true
     WHERE up.project_id = $1
       AND u.active = true
       AND NOT u.ya_no_trabaja_aqui
       AND (u.nombre ILIKE $2 || ' %' OR u.nombre ILIKE $2 OR SPLIT_PART(u.nombre, ' ', 1) ILIKE $2)
     ORDER BY (CASE WHEN SPLIT_PART(u.nombre, ' ', 1) ILIKE $2 THEN 0 ELSE 1 END)
     LIMIT 1`,
    [projectId, cleaned]
  );
  return rows[0] || null;
}

// Idempotency: si Make reintenta con el mismo idempotency_key dentro de 24h,
// devolvemos el lead que ya creamos en lugar de duplicar.
export async function findLeadByIdempotencyKey(projectId, key) {
  if (!key) return null;
  const { rows } = await query(
    `SELECT id, responsable_id FROM leads
     WHERE project_id = $1 AND idempotency_key = $2 AND created_at > NOW() - INTERVAL '24 hours'
     LIMIT 1`,
    [projectId, key]
  );
  return rows[0] || null;
}

// ============================================================
// LISTADO + DETALLE
// ============================================================

// Calcula el ORDER BY segun la preferencia del usuario.
// - 'recent_value': agrupa por DIA mas reciente y dentro de cada día por precio DESC (DEFAULT)
// - 'value':    precio DESC, fecha DESC (siempre los caros arriba aunque sean viejos)
// - 'recent':   fecha DESC sin importar precio
// - 'urgency':  score combinado: vencidos primero, luego valor*frescura exp
// Calcula el ORDER BY segun la preferencia del usuario.
// DEFAULT = 'recent': orden CRONOLOGICO puro (fecha), mas reciente primero.
// `dir` ('asc'|'desc', def 'desc') invierte el orden cronologico en todos los modos.
function buildOrderBy(sort, dir = 'desc') {
  const D = String(dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const FECHA = `COALESCE(l.fecha_solicitud, l.created_at)`;
  if (sort === 'value') {
    return `COALESCE(prod.precio, 0) DESC NULLS LAST, ${FECHA} ${D}`;
  }
  if (sort === 'urgency') {
    // Score: precio * exp(-edad_dias / 7). Asi un lead de 100 hoy supera a uno
    // de 300 de hace 14 dias. Tambien empuja los que tienen recordatorio vencido.
    return `
      (CASE WHEN EXISTS (SELECT 1 FROM lead_reminders r WHERE r.lead_id = l.id AND r.completado = false AND r.fecha_recordatorio < CURRENT_DATE) THEN 1 ELSE 0 END) DESC,
      (COALESCE(prod.precio, 0) * EXP(-EXTRACT(EPOCH FROM (NOW() - ${FECHA})) / 604800)) DESC NULLS LAST,
      ${FECHA} ${D}
    `;
  }
  if (sort === 'recent_value') {
    return `
      DATE(${FECHA}) ${D},
      COALESCE(prod.precio, 0) DESC NULLS LAST,
      ${FECHA} ${D}
    `;
  }
  // default 'recent' — CRONOLOGICO puro. l.id como desempate estable.
  return `${FECHA} ${D} NULLS LAST, l.id ${D}`;
}

/*
  QUE ES UN PROSPECTO Y NO UN CLIENTE (06/10).

  Prospectos escondia todo lo que estuviera en «convertido», y Clientes solo
  enseña lo que tiene al menos una venta. Una ficha en «convertido» SIN venta
  no salia en ninguna de las dos. Paso en MultiCRM con Orlando Villalobos
  (ICTESS): se le registro la venta, se borro como «Error al cargar», la ficha
  se quedo en «convertido» y desaparecio. Igual aqui, por paridad.

  Asi que un «convertido» sin ninguna venta sigue siendo prospecto: sale en la
  lista, con su estado, para que alguien lo vea y lo arregle.
*/
const NO_ES_CLIENTE = (a = 'l') => `(${a}.status <> 'convertido'
     OR NOT EXISTS (SELECT 1 FROM conversions cx WHERE cx.lead_id = ${a}.id))`;


/**
 * La condición de búsqueda de un prospecto por texto (gemela de CRM#591), la
 * misma en la lista (`findAll`) y en los totales de su cabecera (`getStats`).
 * Nombre y usuario de WhatsApp sin acentos (`unaccent`, migración 248), correo
 * y teléfono tal cual, y el teléfono también por sus cifras si lo escrito es
 * un teléfono («626 27 64 14» encuentra «+34626276414»).
 * `col` pone delante de cada columna su tabla («l.» o nada); `idx`, el primer
 * número de parámetro libre. Devuelve la condición, sus parámetros y el
 * siguiente número libre; sin término, null.
 */
export function condicionDeBusqueda(search, { col = '', idx, conNif = false }) {
  // El termino se recorta SIEMPRE. Los nombres se pegan desde WhatsApp y vienen
  // con un espacio delante o detras; sin recortarlo el patron queda
  // "% Javier Alfonso%", que no casa con un nombre que empieza en "Javier", y la
  // pantalla sale vacia como si el cliente no existiera. Paso el 16/09 con la
  // ficha de Javier Cifuentes.
  const termino = typeof search === 'string' ? search.trim() : '';
  if (!termino) return null;
  const params = [`%${termino}%`];
  const conds = [
    `unaccent(COALESCE(${col}nombre, '')) ILIKE unaccent($${idx})`,
    `${col}email ILIKE $${idx}`,
    `${col}telefono ILIKE $${idx}`,
    `unaccent(COALESCE(${col}whatsapp_usuario, '')) ILIKE unaccent($${idx})`,
  ];
  // Y el NIF, SOLO si se pide (`conNif`, 21/12/2026): con él se busca al
  // cliente de una factura para asociarla a su venta. Por defecto no: el MCP
  // usa esta misma búsqueda y nunca toca el NIF.
  if (conNif) conds.push(`${col}identificacion_fiscal ILIKE $${idx}`);
  let siguiente = idx + 1;
  // Teléfonos con espacios. Solo si lo escrito es un teléfono (cifras, espacios,
  // +, guiones, paréntesis): «F-2026/123» o «Ana 3» no deben acabar buscando por
  // las cifras sueltas.
  const soloDigitos = termino.replace(/\D/g, '');
  if (/^[\d\s+().-]+$/.test(termino) && soloDigitos.length >= 3) {
    conds.push(`regexp_replace(COALESCE(${col}telefono, ''), '\\D', '', 'g') LIKE $${siguiente}`);
    params.push(`%${soloDigitos}%`);
    siguiente += 1;
  }
  // Por el número de la ficha (Diego, 22/12): exacto, «1234» o «#1234».
  const ficha = idDeFicha(termino);
  if (ficha) conds.push(`${col}id = ${ficha}`);
  return { sql: `(${conds.join(' OR ')})`, params, siguiente };
}

/*
  LAS DOS ALERTAS DEL DASHBOARD (gemela de CRM#884; #534 del 360, parte 5):
  «Sin gestora» y «Sin actividad». Son botones que llevan a Prospectos ya
  filtrado, así que la cifra y la lista tienen que salir de la MISMA condición:
  si no, la tarjeta dice 566 y la lista enseña otra cosa. Las usan la cifra
  (`getStats`, `getTodaySummary`) y el filtro rápido de la lista (`FILTROS_RAPIDOS`).
*/
/** Sin gestora: nadie lo lleva y sigue abierto. `a`: alias de `leads`. */
export const SIN_GESTORA = (a = 'l') =>
  `(${a}.responsable_id IS NULL AND ${a}.status NOT IN ('convertido', 'no_interesado'))`;
/**
 * Sin actividad: abierto y sin moverse más días que la alerta de su campus
 * (`projects.dias_alerta_inactividad`), contando desde lo último de la ficha:
 * su última interacción o su último cambio.
 */
export const SIN_ACTIVIDAD = (a = 'l') =>
  `(${a}.status NOT IN ('convertido', 'no_interesado')
    AND EXTRACT(DAY FROM NOW() - GREATEST(${a}.updated_at,
          COALESCE((SELECT MAX(li.fecha) FROM lead_interactions li WHERE li.lead_id = ${a}.id), ${a}.created_at)))
        > (SELECT pa.dias_alerta_inactividad FROM projects pa WHERE pa.id = ${a}.project_id))`;

/**
 * Los filtros rápidos, en SQL (gemela de la #132 del 360).
 *
 * Estaban en `LeadsPage.tsx`, aplicados sobre `leads`, que es UNA PÁGINA de 20
 * de `total`. Así que `?qf=tomorrow` no enseñaba los de mañana: enseñaba los de
 * mañana que cayeran en la página que estuvieras mirando. Y los contadores de
 * las pestañas, igual: decían «3» y en la base había doce.
 *
 * Una sola definición para la lista, los contadores (`contarFiltrosRapidos`) y
 * la exportación. `lead_reminders.fecha_recordatorio` es `date`: `CURRENT_DATE`
 * de aquí y la fecha de la pantalla son el mismo día, sin zona por medio.
 *
 * Los de la cola (vencidos, hoy, mañana, semana, sin recordatorio, sin contacto
 * y urgentes) cuentan desde el inicio del proceso (`EN_EL_PROCESO`), como la
 * cola; las dos alertas del Dashboard, el stock entero.
 * Validados como enum en `lead.validation.js`: el valor elige un fragmento de SQL.
 */
const PROXIMO = `(SELECT MIN(r.fecha_recordatorio) FROM lead_reminders r
                   WHERE r.lead_id = l.id AND r.completado = false)`;
const ULTIMO_CONTACTO = `(SELECT MAX(i.fecha) FROM lead_interactions i WHERE i.lead_id = l.id)`;
// «Sin tocar» = ni una interacción Y todavía en la entrada del embudo.
const SIN_TOCAR = `(${ULTIMO_CONTACTO} IS NULL AND l.status IN ('nuevo', 'por_contactar'))`;
const desdeElInicio = (cond) => `(${EN_EL_PROCESO('l')} AND ${cond})`;

export const FILTROS_RAPIDOS = {
  // `NULL < CURRENT_DATE` es NULL y no pasa: «sin recordatorio» no es «atrasado».
  get overdue() { return desdeElInicio(`${PROXIMO} < CURRENT_DATE`); },
  get today() { return desdeElInicio(`${PROXIMO} = CURRENT_DATE`); },
  get tomorrow() { return desdeElInicio(`${PROXIMO} = CURRENT_DATE + 1`); },
  get week() { return desdeElInicio(`${PROXIMO} BETWEEN CURRENT_DATE AND CURRENT_DATE + 7`); },
  get 'no-reminder'() { return desdeElInicio(`${PROXIMO} IS NULL`); },
  get 'no-contact'() { return desdeElInicio(SIN_TOCAR); },
  // Con un OR: en el navegador se sumaba vencidos + hoy + sin contacto y quien
  // estaba vencido Y sin contactar contaba dos veces.
  get urgent() { return desdeElInicio(`(${PROXIMO} <= CURRENT_DATE OR ${SIN_TOCAR})`); },
  // Las alertas del Dashboard (gemela de CRM#884): la misma condición que su cifra.
  get 'sin-gestora'() { return SIN_GESTORA('l'); },
  get 'sin-actividad'() { return SIN_ACTIVIDAD('l'); },
};

/**
 * Cuántos hay en cada filtro rápido, de UNA consulta (gemela de la #132 del 360),
 * con las mismas cadenas de `FILTROS_RAPIDOS` y la misma regla que el listado:
 * sin borrados y, salvo que se pidan, sin clientes. `responsableId` (uno o una
 * lista) recorta a lo de una gestora o su equipo.
 */
export async function contarFiltrosRapidos({ projectId, projectIds, responsableId, includeConverted = false }) {
  const cond = ['l.deleted_at IS NULL'];
  const params = [];
  let i = 1;
  if (Array.isArray(projectIds) && projectIds.length > 0) {
    cond.push(`l.project_id = ANY($${i++}::int[])`);
    params.push(projectIds);
  } else if (projectId) {
    cond.push(`l.project_id = $${i++}`);
    params.push(projectId);
  } else {
    // Como el listado: sin campus no se cuenta nada.
    return { overdue: 0, today: 0, tomorrow: 0, week: 0, no_reminder: 0, no_contact: 0, urgent: 0, total: 0 };
  }
  if (responsableId) {
    cond.push(`l.responsable_id = ANY($${i++}::int[])`);
    params.push([].concat(responsableId).map(Number));
  }
  if (!includeConverted) cond.push(NO_ES_CLIENTE());

  const cuenta = (clave) => `COUNT(*) FILTER (WHERE ${FILTROS_RAPIDOS[clave]})::int`;
  const { rows } = await query(
    `SELECT ${cuenta('overdue')}     AS overdue,
            ${cuenta('today')}       AS today,
            ${cuenta('tomorrow')}    AS tomorrow,
            ${cuenta('week')}        AS week,
            ${cuenta('no-reminder')} AS no_reminder,
            ${cuenta('no-contact')}  AS no_contact,
            ${cuenta('urgent')}      AS urgent,
            COUNT(*)::int            AS total
       FROM leads l
      WHERE ${cond.join(' AND ')}`,
    params,
  );
  return rows[0];
}

export async function findAll({ projectId, projectIds, status, pasoProceso, responsableId, unassigned, canal, paisEntrada = null, productId, search, page, limit, includeConverted, dateFrom, dateTo, sort, dir, duplicated, reincidente, conConversion, installmentStatus, qf, suspendidoMoodle, porNif = false }) {
  const conditions = [];
  const params = [];
  let paramIdx = 1;
  // El filtro rápido del servidor: SQL fijo, sin parámetros.
  if (qf && Object.prototype.hasOwnProperty.call(FILTROS_RAPIDOS, qf)) conditions.push(FILTROS_RAPIDOS[qf]);

  // Vista multi-proyecto: si llega projectIds (array) filtra por IN, sino por projectId único
  if (Array.isArray(projectIds) && projectIds.length > 0) {
    conditions.push(`l.project_id = ANY($${paramIdx++}::int[])`);
    params.push(projectIds);
  } else if (projectId) {
    conditions.push(`l.project_id = $${paramIdx++}`);
    params.push(projectId);
  } else {
    // Sin filtro de proyecto no devolvemos nada (seguridad)
    return { leads: [], total: 0, page, limit, totalPages: 0 };
  }

  // Excluir leads eliminados (soft delete)
  conditions.push(`l.deleted_at IS NULL`);

  // Filtro duplicados (solo admin/superadmin a nivel ruta).
  if (duplicated) {
    conditions.push(`l.lead_duplicado_de IS NOT NULL`);
  }

  // Filtro reincidentes — lead que repite consulta del mismo producto.
  if (reincidente) {
    conditions.push(`l.reincidente = TRUE`);
  }

  // "Clientes" incluye tanto los leads marcados como convertidos como aquellos
  // que conservan una venta. Así, eliminar una conversión no oculta al cliente.
  if (conConversion) {
    conditions.push(`(
      l.status = 'convertido'
      OR EXISTS (SELECT 1 FROM conversions c WHERE c.lead_id = l.id)
    )`);
  }
  if (conConversion && installmentStatus) {
    const hasInstallments = `EXISTS (
      SELECT 1
      FROM conversion_installments ci_filter
      JOIN conversions c_filter ON c_filter.id = ci_filter.conversion_id
      WHERE c_filter.lead_id = l.id
    )`;
    const hasPendingInstallments = `EXISTS (
      SELECT 1
      FROM conversion_installments ci_filter
      JOIN conversions c_filter ON c_filter.id = ci_filter.conversion_id
      WHERE c_filter.lead_id = l.id
        AND ci_filter.fecha_cobro IS NULL
    )`;

    if (installmentStatus === 'pending') {
      conditions.push(hasPendingInstallments);
    } else if (installmentStatus === 'completed') {
      conditions.push(`${hasInstallments} AND NOT ${hasPendingInstallments}`);
    } else if (installmentStatus === 'no_plan') {
      conditions.push(`NOT ${hasInstallments}`);
    }
  }
  // Con suspensión en Moodle (gemela de CRM#531): siguen suspendidos (la cuenta o un curso)
  // según el último aviso del plugin. Solo con SUSPENSIONES_MOODLE_EN_PRODUCCION y la
  // migración 333 aplicada (`suspensionesListas`): si no, no sale nadie (nunca «todos»).
  // SQL fijo, sin parámetros: no toca `paramIdx`.
  const conSuspensiones = (suspendidoMoodle || conConversion) && await suspensionesListas();
  if (suspendidoMoodle) conditions.push(conSuspensiones ? SUSPENDIDO_EN_MOODLE('l') : 'FALSE');
  if (status) {
    conditions.push(`l.status = $${paramIdx++}`);
    params.push(status);
  } else if (!includeConverted && !conConversion) {
    conditions.push(NO_ES_CLIENTE());
  }
  /* EN QUE PASO DEL PROCESO VA.
     El paso «en curso» es el primero pendiente que aun no ha llegado su turno:
     si ya hubo N contactos de verdad --las notas no cuentan-- eso cierra el
     paso n.o N. Se calcula igual que en la cola del dia para que la lista y la
     cola no puedan decir cosas distintas de la misma persona.

     Quien no tiene agenda --los de antes del proceso-- no sale con ningun paso
     elegido, y es lo correcto: no estan en el proceso. Tampoco quien entro antes
     del 01/09 aunque le quede agenda escrita de antes (ver enElProceso.js). */
  if (pasoProceso) {
    conditions.push(`${EN_EL_PROCESO('l')} AND (SELECT ls.clave FROM lead_steps ls
                       WHERE ls.lead_id = l.id AND ls.estado = 'pendiente'
                         AND NOT ${PASO_CERRADO('ls')}
                       ORDER BY ls.orden LIMIT 1) = $${paramIdx++}`);
    params.push(pasoProceso);
  }
  if (unassigned) {
    conditions.push(`l.responsable_id IS NULL`);
  } else if (responsableId) {
    // Una persona o una lista (el equipo de una administradora, 09/11/2026).
    conditions.push(`l.responsable_id = ANY($${paramIdx++}::int[])`);
    params.push([].concat(responsableId).map(Number));
  }
  if (canal) {
    conditions.push(`EXISTS (SELECT 1 FROM lead_utms lu WHERE lu.lead_id = l.id AND lu.canal_detectado = $${paramIdx++})`);
    params.push(canal);
  }
  // País de entrada (#221): un código ISO o `sin_pais`.
  if (paisEntrada) {
    conditions.push(`${sqlPaisDelLead('l')} = $${paramIdx++}`);
    params.push(paisEntrada);
  }
  if (productId) {
    conditions.push(conConversion
      ? `(
          EXISTS (
            SELECT 1 FROM conversions cprod
            WHERE cprod.lead_id = l.id
              AND (
                cprod.producto_contratado_id = $${paramIdx}
                OR (cprod.producto_contratado_id IS NULL AND l.producto_interes_id = $${paramIdx})
              )
          )
          OR (
            l.status = 'convertido'
            AND NOT EXISTS (SELECT 1 FROM conversions cprod_any WHERE cprod_any.lead_id = l.id)
            AND l.producto_interes_id = $${paramIdx}
          )
        )`
      : `l.producto_interes_id = $${paramIdx}`);
    paramIdx++;
    params.push(productId);
  }
  const busqueda = condicionDeBusqueda(search, { col: 'l.', idx: paramIdx, conNif: porNif === true });
  if (busqueda) {
    conditions.push(busqueda.sql);
    params.push(...busqueda.params);
    paramIdx = busqueda.siguiente;
  }

  // Filtro por rango de fechas (sobre fecha_solicitud, fallback created_at).
  // IMPORTANTE: fecha_solicitud/created_at son timestamptz. Si comparamos contra
  // un date string 'YYYY-MM-DD' sin TZ, Postgres usa la TZ de sesión (UTC) y
  // descuadra ±2h en Madrid (verano). Resultado: "Hoy" muestra leads de "Ayer"
  // y viceversa. Forzamos interpretación en la TZ de la app.
  const APP_TZ = process.env.APP_TIMEZONE || 'Europe/Madrid';
  if (conConversion) {
    // En Clientes, el rango corresponde a la última compra, no a la fecha en
    // que se creó/importó el lead.
    const lastPurchase = `(SELECT MAX(cdate.fecha_conversion) FROM conversions cdate WHERE cdate.lead_id = l.id)`;
    if (dateFrom) {
      conditions.push(`${lastPurchase} >= $${paramIdx++}::date`);
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push(`${lastPurchase} < ($${paramIdx++}::date + INTERVAL '1 day')`);
      params.push(dateTo);
    }
  } else {
    if (dateFrom) {
      conditions.push(`COALESCE(l.fecha_solicitud, l.created_at) >= ($${paramIdx++}::text || ' 00:00:00')::timestamp AT TIME ZONE '${APP_TZ}'`);
      params.push(dateFrom);
    }
    if (dateTo) {
      // dateTo inclusivo: hasta el final del día (en la TZ del usuario).
      conditions.push(`COALESCE(l.fecha_solicitud, l.created_at) < (($${paramIdx++}::text || ' 00:00:00')::timestamp AT TIME ZONE '${APP_TZ}' + INTERVAL '1 day')`);
      params.push(dateTo);
    }
  }

  const where = 'WHERE ' + conditions.join(' AND ');
  const offset = (page - 1) * limit;

  const countResult = await query(`SELECT COUNT(*) FROM leads l ${where}`, params);
  const total = parseInt(countResult.rows[0].count);

  const clientStatsSelect = conConversion ? `,
            client_stats.conversiones,
            client_stats.total_compras,
            client_stats.total_pagado,
            client_stats.pendiente,
            client_stats.ultima_compra,
            client_stats.cursos,
            client_stats.programas,
            client_stats.total_cuotas,
            client_stats.cuotas_pagadas,
            client_stats.cuotas_pendientes,
            client_stats.total_pagos,
            client_stats.proximo_vencimiento${conSuspensiones ? `,
            ${SUSPENDIDO_EN_MOODLE('l')} AS suspendido_moodle` : ''}` : '';
  const clientStatsJoin = conConversion ? `
     LEFT JOIN LATERAL (
       -- Compras, facturado, cobrado y pendiente de cada cliente, como en MultiCRM:
       -- los pide la consulta «clientes» de Claude (MCP, #325 parte 2).
       SELECT (SELECT COUNT(*)::int FROM conversions cs WHERE cs.lead_id = l.id) AS conversiones,
              (SELECT COALESCE(SUM(cs.importe_total), 0)::numeric FROM conversions cs WHERE cs.lead_id = l.id) AS total_compras,
              (SELECT COALESCE(SUM(cs.importe_pagado), 0)::numeric FROM conversions cs WHERE cs.lead_id = l.id) AS total_pagado,
              (SELECT COALESCE(SUM(cs.importe_total - cs.importe_pagado), 0)::numeric FROM conversions cs WHERE cs.lead_id = l.id) AS pendiente,
              (SELECT MAX(cs.fecha_conversion) FROM conversions cs WHERE cs.lead_id = l.id) AS ultima_compra,
              ARRAY(
                SELECT DISTINCT ccur.producto_contratado
                FROM conversions ccur
                WHERE ccur.lead_id = l.id
                  AND NULLIF(BTRIM(ccur.producto_contratado), '') IS NOT NULL
                ORDER BY ccur.producto_contratado
              ) AS cursos,
              ARRAY(
                SELECT program_name
                FROM (
                  SELECT DISTINCT COALESCE(
                    NULLIF(BTRIM(ccourse.producto_contratado), ''),
                    pcourse.nombre,
                    pcontact.nombre
                  ) AS program_name
                  FROM conversions ccourse
                  LEFT JOIN products pcourse ON pcourse.id = ccourse.producto_contratado_id
                  LEFT JOIN products pcontact ON pcontact.id = l.producto_interes_id
                  WHERE ccourse.lead_id = l.id
                  UNION ALL
                  SELECT pcontact.nombre AS program_name
                  FROM products pcontact
                  WHERE pcontact.id = l.producto_interes_id
                    AND NOT EXISTS (
                      SELECT 1 FROM conversions ccourse_any WHERE ccourse_any.lead_id = l.id
                    )
                ) client_programs
                WHERE program_name IS NOT NULL
                ORDER BY program_name
              ) AS programas,
              (
                SELECT COUNT(*)::int
                FROM conversion_installments ci
                JOIN conversions ci_conv ON ci_conv.id = ci.conversion_id
                WHERE ci_conv.lead_id = l.id
              ) AS total_cuotas,
              (
                SELECT COUNT(*)::int
                FROM conversion_installments ci
                JOIN conversions ci_conv ON ci_conv.id = ci.conversion_id
                WHERE ci_conv.lead_id = l.id
                  AND ci.fecha_cobro IS NOT NULL
              ) AS cuotas_pagadas,
              (
                SELECT COUNT(*)::int
                FROM conversion_installments ci
                JOIN conversions ci_conv ON ci_conv.id = ci.conversion_id
                WHERE ci_conv.lead_id = l.id
                  AND ci.fecha_cobro IS NULL
              ) AS cuotas_pendientes,
              (
                SELECT COUNT(*)::int
                FROM conversion_payments cp
                JOIN conversions cp_conv ON cp_conv.id = cp.conversion_id
                WHERE cp_conv.lead_id = l.id
                  AND COALESCE(cp.notas, '') NOT ILIKE 'Backfill%'
              ) AS total_pagos,
              (
                SELECT MIN(ci.fecha_vencimiento)
                FROM conversion_installments ci
                JOIN conversions ci_conv ON ci_conv.id = ci.conversion_id
                WHERE ci_conv.lead_id = l.id
                  AND ci.fecha_cobro IS NULL
              ) AS proximo_vencimiento
     ) client_stats ON TRUE` : '';

  const { rows } = await query(
    `SELECT l.id, l.nombre, l.email, l.telefono, l.whatsapp_usuario, l.status, l.fecha_solicitud, l.dossier_enviado, l.lead_duplicado_de,
            l.reincidente, l.es_propuesto, l.propuesto_de, l.updated_at, l.created_at,
            l.landing_url,
            l.pais_origen,
            l.project_id,
            l.responsable_id,
            proj.nombre AS proyecto_nombre,
            proj.slug AS proyecto_slug,
            u.nombre as responsable_nombre,
            u.active as responsable_activo,
            lu.canal_detectado, lu.utm_source, lu.utm_campaign,
            prod.nombre as producto_interes,
            l.producto_interes_id,
            prod.precio as producto_precio,
            prod.moneda as producto_moneda,
            (SELECT MAX(fecha) FROM lead_interactions WHERE lead_id = l.id) AS last_interaction_at,
            (SELECT MIN(fecha_recordatorio) FROM lead_reminders WHERE lead_id = l.id AND completado = false) AS next_reminder_at,
            p.dias_alerta_inactividad,
            EXTRACT(DAY FROM NOW() - GREATEST(l.updated_at, COALESCE((SELECT MAX(fecha) FROM lead_interactions WHERE lead_id = l.id), l.created_at)))::int AS dias_inactivo,
            EXISTS(SELECT 1 FROM lead_spam_reports sr WHERE sr.lead_id = l.id AND sr.status = 'pending') AS has_pending_spam_report
            ${clientStatsSelect}
     FROM leads l
     LEFT JOIN users u ON u.id = l.responsable_id
     LEFT JOIN lead_utms lu ON lu.lead_id = l.id
     LEFT JOIN projects p ON p.id = l.project_id
     LEFT JOIN projects proj ON proj.id = l.project_id
     LEFT JOIN products prod ON prod.id = l.producto_interes_id
     ${clientStatsJoin}
     ${where}
     ORDER BY ${idDeFicha(search) ? `(l.id = ${idDeFicha(search)}) DESC, ` : ''}${buildOrderBy(sort, dir)}
     LIMIT $${paramIdx++} OFFSET $${paramIdx++}`,
    [...params, limit, offset]
  );

  return { leads: rows, total, page, limit, totalPages: Math.ceil(total / limit) };
}

// Lookup mínimo para validar existencia + obtener campos clave (status,
// project_id, responsable_id, nombre, email, telefono). Más barato que findById
// (no hace los joins de producto/responsable/proyecto). Lo usan changeStatus,
// addInteraction, addReminder, reassign, softDelete, etc.
export async function findByIdLight(id) {
  const { rows } = await query(
    `SELECT id, status, project_id, responsable_id, nombre, email, telefono, deleted_at
     FROM leads WHERE id = $1`,
    [id]
  );
  const r = rows[0];
  if (!r || r.deleted_at) return null;
  return r;
}

export async function findById(id) {
  const { rows } = await query(
    `SELECT l.*,
            u.nombre as responsable_nombre, u.email as responsable_email,
            p.nombre as proyecto_nombre, p.slug as proyecto_slug,
            pr.nombre as producto_nombre,
            pr.nombre as producto_interes,
            pr.precio as producto_precio,
            pr.moneda as producto_moneda,
            -- Huecos de las plantillas del proceso (#88): la ficha ofrece el
            -- mensaje del paso ya escrito y estos dos salen del catalogo.
            -- fecha_inicio_texto llego de WordPress como «marzo 2026» y se
            -- manda tal cual: es lo que dice la web.
            pr.fecha_inicio_texto,
            pr.fecha_cierre_convocatoria
     FROM leads l
     LEFT JOIN users u ON u.id = l.responsable_id
     LEFT JOIN projects p ON p.id = l.project_id
     LEFT JOIN products pr ON pr.id = l.producto_interes_id
     WHERE l.id = $1`,
    [id]
  );
  if (!rows[0]) return null;

  const lead = rows[0];

  // UTMs
  const { rows: utmRows } = await query(`SELECT * FROM lead_utms WHERE lead_id = $1`, [id]);
  lead.utms = utmRows[0] || null;

  // Status history
  const { rows: historyRows } = await query(
    `SELECT lsh.*, u.nombre as changed_by_nombre
     FROM lead_status_history lsh
     LEFT JOIN users u ON u.id = lsh.changed_by
     WHERE lsh.lead_id = $1 ORDER BY lsh.changed_at DESC`,
    [id]
  );
  lead.statusHistory = historyRows;

  // Interactions
  const { rows: interactionRows } = await query(
    `SELECT li.*, u.nombre as created_by_nombre
     FROM lead_interactions li
     LEFT JOIN users u ON u.id = li.created_by
     WHERE li.lead_id = $1 ORDER BY li.fecha DESC`,
    [id]
  );
  lead.interactions = interactionRows;

  // Reminders
  const { rows: reminderRows } = await query(
    `SELECT lr.*, u.nombre as created_by_nombre
     FROM lead_reminders lr
     LEFT JOIN users u ON u.id = lr.created_by
     WHERE lr.lead_id = $1 ORDER BY lr.fecha_recordatorio ASC`,
    [id]
  );
  lead.reminders = reminderRows;

  // Audit log (cambios de campos editables)
  const { rows: auditRows } = await query(
    `SELECT la.id, la.field_name, la.old_value, la.new_value, la.changed_at,
            la.changed_by_user_id, u.nombre as changed_by_nombre
     FROM lead_audit_log la
     LEFT JOIN users u ON u.id = la.changed_by_user_id
     WHERE la.lead_id = $1 ORDER BY la.changed_at DESC`,
    [id]
  );
  lead.auditLog = auditRows;

  // Programas secundarios (#18 multi-cursos)
  const { rows: spRows } = await query(
    `SELECT lp.id, lp.product_id, p.nombre AS product_nombre,
            lp.responsable_id, u.nombre AS responsable_nombre,
            lp.status, lp.notas, lp.added_at, lp.added_via,
            lp.added_by_user_id, au.nombre AS added_by_nombre
     FROM lead_products lp
     LEFT JOIN products p ON p.id = lp.product_id
     LEFT JOIN users u ON u.id = lp.responsable_id
     LEFT JOIN users au ON au.id = lp.added_by_user_id
     WHERE lp.lead_id = $1 ORDER BY lp.added_at DESC`,
    [id]
  );
  lead.secondaryProducts = spRows;

  return lead;
}

// ============================================================
// OPERACIONES
// ============================================================

export async function updateStatus(leadId, statusNuevo, statusAnterior, changedBy) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    await client.query(`UPDATE leads SET status = $1, updated_at = NOW() WHERE id = $2`, [statusNuevo, leadId]);
    await client.query(
      `INSERT INTO lead_status_history (lead_id, status_anterior, status_nuevo, changed_by) VALUES ($1, $2, $3, $4)`,
      [leadId, statusAnterior, statusNuevo, changedBy]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * @param {{ tachar?: boolean }} [opciones] `tachar: false` si quien llama ya marca
 *   él el paso (el botón de la cola).
 */
export async function createInteraction(leadId, tipo, nota, createdBy, fecha, { tachar = true } = {}) {
  // Antes de apuntarlo: después, la regla ya contaría este contacto (tacharPaso.js).
  const paso = tachar && tipo !== 'nota' ? await pasoQueToca(leadId) : null;
  const { rows } = await query(
    `INSERT INTO lead_interactions (lead_id, tipo, nota, created_by, fecha)
     VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, NOW()))
     RETURNING id, lead_id, tipo, nota, fecha, created_by`,
    [leadId, tipo, nota, createdBy, fecha || null]
  );
  // El contacto tacha el paso que tocaba, uno por persona y día (Diego, 22/12).
  if (paso) await tacharPaso(paso, rows[0]?.id);
  // Un contacto puede cerrar el paso que toca: los que quedan se cuentan desde
  // él, no desde la entrada (Diego, 10/10; ver recolocarPasos.js).
  if (tipo !== 'nota') await recolocarSinRomper(leadId);
  return rows[0];
}

async function recolocarSinRomper(leadId) {
  try {
    await recolocarPasos([leadId]);
  } catch (err) {
    // La agenda se puede recolocar más tarde; el contacto no se puede perder.
    logger.warn({ err: err.message, leadId }, 'No se pudo recolocar la agenda tras el contacto');
  }
}

// Devuelve la interacción si pertenece al lead indicado. Usado para checks de
// autoría/pertenencia antes de update/delete.
export async function findInteractionById(interactionId) {
  const { rows } = await query(
    `SELECT id, lead_id, tipo, nota, fecha, created_by
     FROM lead_interactions WHERE id = $1`,
    [interactionId]
  );
  return rows[0] || null;
}

export async function updateInteraction(interactionId, fields) {
  const sets = [];
  const params = [];
  let idx = 1;
  if (fields.tipo !== undefined) { sets.push(`tipo = $${idx++}`); params.push(fields.tipo); }
  if (fields.nota !== undefined) { sets.push(`nota = $${idx++}`); params.push(fields.nota); }
  if (fields.fecha !== undefined) { sets.push(`fecha = $${idx++}::timestamptz`); params.push(fields.fecha); }
  if (!sets.length) return null;
  params.push(interactionId);
  const { rows } = await query(
    `UPDATE lead_interactions SET ${sets.join(', ')} WHERE id = $${idx}
     RETURNING id, lead_id, tipo, nota, fecha, created_by`,
    params
  );
  return rows[0] || null;
}

export async function deleteInteraction(interactionId) {
  await query(`DELETE FROM lead_interactions WHERE id = $1`, [interactionId]);
}

export async function createReminder(leadId, fechaRecordatorio, nota, createdBy) {
  const { rows } = await query(
    `INSERT INTO lead_reminders (lead_id, fecha_recordatorio, nota, created_by) VALUES ($1, $2, $3, $4)
     RETURNING id, lead_id, fecha_recordatorio, nota, completado, created_by`,
    [leadId, fechaRecordatorio, nota, createdBy]
  );
  return rows[0];
}

/**
 * Marca el recordatorio como hecho y apunta cuándo y quién (#169, migración 329): así sale
 * en «Qué ha pasado hoy». Si ya estaba completado, se queda con la primera fecha.
 */
export async function completeReminder(reminderId, userId = null) {
  await query(
    `UPDATE lead_reminders
        SET completado = true,
            completado_at = COALESCE(completado_at, NOW()),
            completado_por = COALESCE(completado_por, $2)
      WHERE id = $1`,
    [reminderId, userId]
  );
}

export async function reassignLead(leadId, newResponsableId) {
  await query(`UPDATE leads SET responsable_id = $1, updated_at = NOW() WHERE id = $2`, [newResponsableId, leadId]);
}

// Re-aplica round-robin a los leads con responsable_id IS NULL del proyecto.
// Avanza el cursor (last_assigned_index) y devuelve resumen.
export async function reassignPendingRoundRobin(projectId) {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    // La misma lista y el mismo orden que el alta (`reparto.js`): reasignar los
    // pendientes tiene que repartir entre exactamente la misma gente y con la
    // misma posicion de la rueda, o el cursor apunta a otra persona.
    const gestores = await gestoresDelReparto(
      (sql, params) => client.query(sql, params),
      projectId
    );

    if (gestores.length === 0) {
      await client.query('ROLLBACK');
      return { reassigned: 0, total_pending: 0, reason: 'NO_ACTIVE_GESTORES' };
    }
    const gestorIds = gestores.map((g) => g.id);

    const { rows: pending } = await client.query(
      // `deleted_at IS NULL` faltaba: sin el, esto repartia tambien las fichas
      // borradas y las marcadas como spam (arreglo de MultiCRM 93bdf4a7).
      //
      // Y solo los ABIERTOS (14/12/2026): la misma condición que «Sin gestora»
      // de Prospectos. El botón «asignar pendientes» repartía también las ventas
      // cerradas y los «no interesado» que no llevaba nadie: el 17/11, en Psiko,
      // 537 fichas a partes iguales entre tres gestoras, 18 de ellas ventas que
      // entraron solas por la web. Una venta sin vendedora se atribuye a la
      // responsable del prospecto, así que a cada una le salieron 6 ventas que
      // no había hecho. Lo cerrado no es trabajo pendiente: se queda como está.
      `SELECT id FROM leads l
       WHERE l.project_id = $1 AND l.deleted_at IS NULL AND ${SIN_GESTORA('l')}
       ORDER BY l.created_at ASC`,
      [projectId]
    );

    if (pending.length === 0) {
      await client.query('ROLLBACK');
      return { reassigned: 0, total_pending: 0 };
    }

    const { rows: queueRows } = await client.query(
      `SELECT id, last_assigned_index FROM project_queue_state WHERE project_id = $1 FOR UPDATE`,
      [projectId]
    );

    let cursor = queueRows.length > 0 ? queueRows[0].last_assigned_index : -1;
    let lastUserId = null;

    for (const lead of pending) {
      cursor = (cursor + 1) % gestorIds.length;
      const userId = gestorIds[cursor];
      lastUserId = userId;
      await client.query(
        `UPDATE leads SET responsable_id = $1, updated_at = NOW() WHERE id = $2`,
        [userId, lead.id]
      );
    }

    if (queueRows.length > 0) {
      await client.query(
        `UPDATE project_queue_state SET last_assigned_index = $1, last_assigned_user_id = $2, updated_at = NOW() WHERE project_id = $3`,
        [cursor, lastUserId, projectId]
      );
    } else {
      await client.query(
        `INSERT INTO project_queue_state (project_id, last_assigned_index, last_assigned_user_id) VALUES ($1, $2, $3)`,
        [projectId, cursor, lastUserId]
      );
    }

    await client.query('COMMIT');
    return { reassigned: pending.length, total_pending: pending.length };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function updateLead(id, fields) {
  const sets = [];
  const params = [];
  let idx = 1;

  const allowed = ['nombre', 'email', 'telefono', 'whatsapp_usuario', 'notas', 'producto_interes_id', 'custom_fields'];
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) {
      sets.push(`${key} = $${idx++}`);
      params.push(key === 'custom_fields' ? JSON.stringify(fields[key]) : fields[key]);
    }
  }

  if (sets.length === 0) return null;

  sets.push(`updated_at = NOW()`);
  params.push(id);

  const { rows } = await query(
    `UPDATE leads SET ${sets.join(', ')} WHERE id = $${idx}
     RETURNING id, nombre, email, telefono, notas, producto_interes_id, custom_fields, status, responsable_id, updated_at`,
    params
  );
  return rows[0] || null;
}

export async function getLeadProjectId(leadId) {
  const { rows } = await query(`SELECT project_id FROM leads WHERE id = $1`, [leadId]);
  return rows[0]?.project_id || null;
}

// ============================================================
// DASHBOARD STATS
// ============================================================

// Panel "Hoy" - actividad del dia, reminders pendientes, alertas
export async function getTodaySummary({ userId, role, soloSuyo, personas, projectId, projectIds = null }) {
  // Usamos parametros para evitar SQL injection
  // Solo lo suyo: la gestora, el project manager y quien tiene la gestora añadida (02/11,
  // `soloLoSuyo` de shared/utils/roles.js). Sin `soloSuyo`, por el rol, como antes.
  // `personas` (09/11/2026): el alcance comercial ya calculado --ella sola, o
  // ella y su equipo (`alcanceComercial`)--. null = sin límite por persona.
  const userIdParam = personas !== undefined
    ? (Array.isArray(personas) && personas.length ? personas.map(Number) : null)
    : ((soloSuyo ?? esRolDeGestora(role)) ? [Number(userId)] : null);
  // Uno o varios campus en la MISMA consulta (#224). Con una empresa elegida
  // el Dashboard pedia esto una vez por campus —siete con CEDIA, cada una con
  // seis consultas seguidas— y sumaba en el navegador. Ahora es una sola
  // peticion con la lista y la suma la hace Postgres.
  const pidParam = Array.isArray(projectIds) && projectIds.length
    ? projectIds.map(Number)
    : (projectId ? [Number(projectId)] : null);

  const { rows: remRows } = await query(
    `SELECT lr.id, lr.lead_id, lr.fecha_recordatorio, lr.nota,
            l.nombre as lead_nombre, l.email as lead_email, l.status as lead_status,
            CASE WHEN lr.fecha_recordatorio < CURRENT_DATE THEN true ELSE false END as vencido
     FROM lead_reminders lr
     JOIN leads l ON l.id = lr.lead_id
     WHERE lr.completado = false
       AND lr.fecha_recordatorio <= CURRENT_DATE
       AND ($1::int[] IS NULL OR lr.created_by = ANY($1::int[]))
       AND ($2::int[] IS NULL OR l.project_id = ANY($2::int[]))
     ORDER BY lr.fecha_recordatorio ASC, lr.id DESC
     LIMIT 20`,
    [userIdParam, pidParam]
  );

  const { rows: nuevosHoy } = await query(
    `SELECT COUNT(*) FROM leads l
     WHERE l.fecha_solicitud::date = CURRENT_DATE
       AND ($1::int[] IS NULL OR l.responsable_id = ANY($1::int[]))
       AND ($2::int[] IS NULL OR l.project_id = ANY($2::int[]))`,
    [userIdParam, pidParam]
  );

  const { rows: nuevosSemana } = await query(
    `SELECT COUNT(*) FROM leads l
     WHERE l.fecha_solicitud >= CURRENT_DATE - INTERVAL '7 days'
       AND ($1::int[] IS NULL OR l.responsable_id = ANY($1::int[]))
       AND ($2::int[] IS NULL OR l.project_id = ANY($2::int[]))`,
    [userIdParam, pidParam]
  );

  // Los nuevos del mes (gemela de CRM#884: la tarjeta «Prospectos» del Dashboard).
  const { rows: nuevosMes } = await query(
    `SELECT COUNT(*) FROM leads l
     WHERE l.deleted_at IS NULL
       AND COALESCE(l.fecha_solicitud, l.created_at) >= date_trunc('month', CURRENT_DATE)
       AND ($1::int[] IS NULL OR l.responsable_id = ANY($1::int[]))
       AND ($2::int[] IS NULL OR l.project_id = ANY($2::int[]))`,
    [userIdParam, pidParam]
  );

  // La misma condición que el filtro «Sin actividad» de Prospectos (gemela de
  // CRM#884): la alerta del Dashboard lleva a esa lista y tienen que dar lo
  // mismo. Antes contaba también los borrados.
  const { rows: inactivos } = await query(
    `SELECT COUNT(*)
     FROM leads l
     WHERE l.deleted_at IS NULL
       AND ${SIN_ACTIVIDAD('l')}
       AND ($1::int[] IS NULL OR l.responsable_id = ANY($1::int[]))
       AND ($2::int[] IS NULL OR l.project_id = ANY($2::int[]))`,
    [userIdParam, pidParam]
  );

  const { rows: cobrosVencidos } = await query(
    `SELECT COUNT(*)
     FROM conversions c
     LEFT JOIN leads l ON l.id = c.lead_id
     WHERE c.importe_pagado < c.importe_total
       -- Con plan, por sus cuotas; sin plan, por el compromiso, salvo suscripción activa (CRM#1570).
       AND ${VENTA_VENCIDA('c')}
       AND ($1::int[] IS NULL OR l.responsable_id = ANY($1::int[]))
       AND ($2::int[] IS NULL OR c.project_id = ANY($2::int[]))`,
    [userIdParam, pidParam]
  );

  const { rows: ingresosHoy } = await query(
    `SELECT COALESCE(SUM(cp.importe), 0) as total
     FROM conversion_payments cp
     JOIN conversions c ON c.id = cp.conversion_id
     LEFT JOIN leads l ON l.id = c.lead_id
     WHERE cp.fecha = CURRENT_DATE
       AND ($1::int[] IS NULL OR l.responsable_id = ANY($1::int[]))
       AND ($2::int[] IS NULL OR c.project_id = ANY($2::int[]))`,
    [userIdParam, pidParam]
  );

  return {
    reminders_pendientes: remRows,
    nuevos_hoy: parseInt(nuevosHoy[0].count),
    nuevos_semana: parseInt(nuevosSemana[0].count),
    nuevos_mes: parseInt(nuevosMes[0].count),
    inactivos: parseInt(inactivos[0].count),
    cobros_vencidos: parseInt(cobrosVencidos[0].count),
    ingresos_hoy: Number(ingresosHoy[0].total),
  };
}

export async function getStats(projectId, { responsableId = null, dateFrom = null, dateTo = null, productId = null, canal = null, paisEntrada = null, search = null, status = null, includeConverted = false, conConversion = false } = {}) {
  // Los chips de stats deben reflejar los mismos filtros que el listado, no el
  // total global del proyecto. WHERE incremental igual que findAll.
  // `projectId` puede ser una LISTA de campus (#224): el Dashboard con una
  // empresa pide todos de una vez en vez de uno por uno.
  const params = [Array.isArray(projectId) ? projectId.map(Number) : [Number(projectId)]];
  let idx = 2;
  const extra = [];
  if (responsableId) { extra.push(`responsable_id = ANY($${idx++}::int[])`); params.push([].concat(responsableId).map(Number)); }
  if (productId)     { extra.push(`producto_interes_id = $${idx++}`); params.push(productId); }
  const APP_TZ = process.env.APP_TIMEZONE || 'Europe/Madrid';
  if (dateFrom) {
    extra.push(`COALESCE(fecha_solicitud, created_at) >= ($${idx++}::text || ' 00:00:00')::timestamp AT TIME ZONE '${APP_TZ}'`);
    params.push(dateFrom);
  }
  if (dateTo) {
    extra.push(`COALESCE(fecha_solicitud, created_at) < (($${idx++}::text || ' 00:00:00')::timestamp AT TIME ZONE '${APP_TZ}' + INTERVAL '1 day')`);
    params.push(dateTo);
  }
  if (canal) {
    extra.push(`EXISTS (SELECT 1 FROM lead_utms lu WHERE lu.lead_id = leads.id AND lu.canal_detectado = $${idx++})`);
    params.push(canal);
  }
  if (paisEntrada) { extra.push(`${sqlPaisDelLead('')} = $${idx++}`); params.push(paisEntrada); }
  // La misma búsqueda que la lista: sin acentos y el teléfono por cifras.
  const busqueda = condicionDeBusqueda(search, { idx });
   if (busqueda) {
    extra.push(busqueda.sql);
    params.push(...busqueda.params);
    idx = busqueda.siguiente;
  }
  // Mismo criterio que findAll (revision de Diego, gemela de CRM#868, sobre
  // CRM-ISEIE#533/628): si piden un status concreto, la tarjeta cuenta
  // exactamente lo mismo que la tabla. Si no, se excluyen los convertidos
  // como siempre, salvo que pidan lo contrario explicitamente (el Dashboard,
  // que nunca filtra por status).
  if (conConversion) {
    extra.push(`EXISTS (SELECT 1 FROM conversions c WHERE c.lead_id = leads.id)`);
  }
  if (status) {
    extra.push(`status = $${idx++}`);
    params.push(status);
  } else if (!includeConverted && !conConversion) {
    extra.push(NO_ES_CLIENTE('leads'));
  }
  const where = extra.length ? ` AND ${extra.join(' AND ')}` : '';

  const { rows } = await query(
    `SELECT
       COUNT(*) as total,
       COUNT(*) FILTER (WHERE status = 'nuevo') as nuevos,
       COUNT(*) FILTER (WHERE status = 'por_contactar') as por_contactar,
       COUNT(*) FILTER (WHERE status = 'contactado') as contactados,
       COUNT(*) FILTER (WHERE status = 'en_seguimiento') as en_seguimiento,
       COUNT(*) FILTER (WHERE status = 'convertido') as convertidos,
       COUNT(*) FILTER (WHERE status = 'no_interesado') as no_interesados,
       COUNT(*) FILTER (WHERE status = 'proxima_convocatoria') as proxima_convocatoria,
       -- La misma condición que el filtro «Sin gestora» de Prospectos (gemela de CRM#884).
       COUNT(*) FILTER (WHERE ${SIN_GESTORA('leads')}) as sin_asignar
     FROM leads WHERE project_id = ANY($1::int[]) AND deleted_at IS NULL${where}`,
    params
  );
  return rows[0];
}

// Dashboard summary: igual que getStats pero ventana de N días + breakdown
// de leads recientes. Usado por GET /api/leads/dashboard-summary.
export async function getDashboardSummary(projectId, { days = 30, responsableId = null } = {}) {
  const params = [projectId, days];
  let respFilter = '';
  if (responsableId) {
    params.push([].concat(responsableId).map(Number));
    respFilter = ` AND responsable_id = ANY($3::int[])`;
  }
  const { rows } = await query(
    `SELECT
       COUNT(*) as total,
       COUNT(*) FILTER (WHERE created_at >= NOW() - ($2 || ' days')::interval) as leads_periodo,
       COUNT(*) FILTER (WHERE status = 'nuevo') as nuevos,
       COUNT(*) FILTER (WHERE status = 'por_contactar') as por_contactar,
       COUNT(*) FILTER (WHERE status = 'contactado') as contactados,
       COUNT(*) FILTER (WHERE status = 'en_seguimiento') as en_seguimiento,
       COUNT(*) FILTER (WHERE status = 'convertido') as convertidos,
       COUNT(*) FILTER (WHERE status = 'no_interesado') as no_interesados,
       COUNT(*) FILTER (WHERE status = 'proxima_convocatoria') as proxima_convocatoria,
       COUNT(*) FILTER (WHERE responsable_id IS NULL AND status NOT IN ('convertido','no_interesado')) as sin_asignar
             FROM leads WHERE project_id = $1 AND deleted_at IS NULL${respFilter}`,
    params
  );
  return { ...rows[0], days };
}
