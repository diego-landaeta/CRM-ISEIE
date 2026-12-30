import { query, getClient } from '../../shared/config/db.js';

/* ─── Las reglas ─── */

export async function listar(projectId) {
  const { rows } = await query(
    `SELECT a.*, t.name AS plantilla, COALESCE(t.active, false) AS plantilla_activa, u.nombre AS encendida_por_nombre,
            COALESCE(e.enviados, 0)::int AS enviados, COALESCE(e.ensayados, 0)::int AS ensayados,
            COALESCE(e.omitidos, 0)::int AS omitidos, COALESCE(e.fallidos, 0)::int AS fallidos
       FROM automatizaciones a
       LEFT JOIN email_templates t ON t.id = a.template_id
       LEFT JOIN users u ON u.id = a.encendida_por
       LEFT JOIN LATERAL (
         SELECT COUNT(*) FILTER (WHERE estado = 'enviado') AS enviados, COUNT(*) FILTER (WHERE estado = 'ensayo') AS ensayados,
                COUNT(*) FILTER (WHERE estado = 'omitido') AS omitidos, COUNT(*) FILTER (WHERE estado = 'fallido') AS fallidos
           FROM automatizaciones_ejecuciones x
          WHERE x.automatizacion_id = a.id AND x.created_at > NOW() - INTERVAL '30 days'
       ) e ON true
      WHERE a.project_id = $1
      ORDER BY a.id`,
    [projectId],
  );
  return rows;
}

/** Lo que se puede elegir en las condiciones: formaciones y gestoras del campus. */
export async function opciones(projectId) {
  const [productos, gestoras] = await Promise.all([
    query('SELECT id, nombre FROM products WHERE project_id = $1 AND active ORDER BY nombre', [projectId]),
    query(
      `SELECT u.id, u.nombre FROM users u JOIN user_projects up ON up.user_id = u.id
        WHERE up.project_id = $1 AND up.active AND u.active ORDER BY u.nombre`, [projectId]),
  ]);
  return { productos: productos.rows, gestoras: gestoras.rows };
}

export async function porId(id, projectId) {
  const { rows } = await query('SELECT * FROM automatizaciones WHERE id = $1 AND project_id = $2', [id, projectId]);
  return rows[0] || null;
}

export async function activas(projectId) {
  const { rows } = await query(
    `SELECT * FROM automatizaciones WHERE project_id = $1 AND modo <> 'apagada' AND disparador = 'prospecto_nuevo' ORDER BY id`,
    [projectId],
  );
  return rows;
}

export async function crear(projectId, d, userId) {
  const { rows } = await query(
    `INSERT INTO automatizaciones (project_id, nombre, condiciones, template_id, creado_por, actualizado_por)
     VALUES ($1, $2, $3, $4, $5, $5) RETURNING *`,
    [projectId, d.nombre, JSON.stringify(d.condiciones || {}), d.template_id, userId],
  );
  return rows[0];
}

export async function cambiar(id, projectId, d, userId) {
  const { rows } = await query(
    `UPDATE automatizaciones SET
        nombre = COALESCE($3, nombre), template_id = COALESCE($4, template_id),
        condiciones = COALESCE($5::jsonb, condiciones), modo = COALESCE($6::varchar, modo),
        encendida_por = CASE WHEN $6::varchar = 'encendida' AND modo <> 'encendida' THEN $7 ELSE encendida_por END,
        encendida_at = CASE WHEN $6::varchar = 'encendida' AND modo <> 'encendida' THEN NOW() ELSE encendida_at END,
        actualizado_por = $7, updated_at = NOW()
      WHERE id = $1 AND project_id = $2 RETURNING *`,
    [id, projectId, d.nombre ?? null, d.template_id ?? null, d.condiciones ? JSON.stringify(d.condiciones) : null, d.modo ?? null, userId],
  );
  return rows[0] || null;
}

export async function borrar(id, projectId) {
  const { rowCount } = await query('DELETE FROM automatizaciones WHERE id = $1 AND project_id = $2', [id, projectId]);
  return rowCount > 0;
}

/** La plantilla, si es del campus o común y está activa. */
export async function plantilla(id, projectId) {
  const { rows } = await query(
    'SELECT id, name, subject, body_html FROM email_templates WHERE id = $1 AND active AND (project_id = $2 OR project_id IS NULL)',
    [id, projectId],
  );
  return rows[0] || null;
}

/** Las secuencias que ya contestan al momento cuando entra un prospecto en este campus. */
export async function secuenciasAlMomento(projectId) {
  const { rows } = await query(
    `SELECT nombre FROM email_sequences
      WHERE project_id = $1 AND active AND trigger_event = 'lead_created'
        AND COALESCE((steps->0->>'delay_hours')::numeric, 0) = 0`,
    [projectId],
  );
  return rows.map((r) => r.nombre);
}

/* ─── El prospecto, con lo que miran las condiciones y la plantilla ─── */

const PROSPECTO = `
  SELECT l.id, l.project_id, l.nombre, l.email, l.telefono, l.created_at, l.deleted_at,
         l.pais_origen AS pais, l.producto_interes_id AS producto_id, l.responsable_id AS gestora_id,
         pr.nombre AS producto, p.nombre AS campus, u.nombre AS gestora, ut.canal_detectado::text AS canal
    FROM leads l
    JOIN projects p ON p.id = l.project_id
    LEFT JOIN products pr ON pr.id = l.producto_interes_id
    LEFT JOIN users u ON u.id = l.responsable_id
    LEFT JOIN LATERAL (SELECT canal_detectado FROM lead_utms WHERE lead_id = l.id LIMIT 1) ut ON true`;

export async function prospecto(leadId) {
  const { rows } = await query(`${PROSPECTO} WHERE l.id = $1`, [leadId]);
  return rows[0] || null;
}

export async function ultimosProspectos(projectId, cuantos) {
  const { rows } = await query(
    `${PROSPECTO} WHERE l.project_id = $1 AND l.deleted_at IS NULL ORDER BY l.created_at DESC, l.id DESC LIMIT $2`,
    [projectId, cuantos],
  );
  return rows;
}

/* ─── Las ejecuciones ─── */

/**
 * Apunta que la regla actúa con este prospecto, UNA vez. Si a esa persona ya se
 * le ha contestado (o se le va a contestar) en 24 h por la misma formación —o
 * sin saber cuál—, queda «omitido»: es el mismo formulario por dos caminos.
 * El cerrojo por correo hace que dos altas a la vez se miren una detrás de otra.
 * Devuelve la fila, o null si ya estaba apuntada.
 */
export async function apuntar({ regla, p, ensayo, estado, asunto = null, motivo = null }) {
  const c = await getClient();
  try {
    await c.query('BEGIN');
    let final = estado;
    let porque = motivo;
    if (p.email && estado !== 'omitido') {
      await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`automatizacion:${p.project_id}:${p.email.toLowerCase()}`]);
      const { rows: [antes] } = await c.query(
        `SELECT e.lead_id FROM automatizaciones_ejecuciones e JOIN leads l ON l.id = e.lead_id
          WHERE e.project_id = $1 AND e.ensayo = $2 AND e.lead_id <> $3 AND LOWER(l.email) = LOWER($4)
            AND e.estado IN ('pendiente', 'enviando', 'enviado', 'ensayo')
            AND e.created_at > NOW() - INTERVAL '24 hours'
            AND (l.producto_interes_id IS NULL OR $5::int IS NULL OR l.producto_interes_id = $5::int)
          LIMIT 1`,
        [p.project_id, ensayo, p.id, p.email, p.producto_id],
      );
      if (antes) { final = 'omitido'; porque = `Ya se le contestó en las últimas 24 h (prospecto #${antes.lead_id})`; }
    }
    const { rows } = await c.query(
      `INSERT INTO automatizaciones_ejecuciones (automatizacion_id, project_id, lead_id, ensayo, estado, asunto, motivo, proximo_intento_at)
       VALUES ($1, $2, $3, $4, $5::varchar, $6, $7, CASE WHEN $5::varchar = 'pendiente' THEN NOW() END)
       ON CONFLICT (automatizacion_id, lead_id, ensayo) DO NOTHING RETURNING *`,
      [regla.id, p.project_id, p.id, ensayo, final, asunto, porque],
    );
    await c.query('COMMIT');
    return rows[0] || null;
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

/** Se la queda un solo proceso: la marca «enviando» y suma el intento. */
export async function reclamar(id) {
  const { rows } = await query(
    `UPDATE automatizaciones_ejecuciones SET estado = 'enviando', intentos = intentos + 1, updated_at = NOW()
      WHERE id = $1 AND estado = 'pendiente' AND proximo_intento_at <= NOW() RETURNING *`,
    [id],
  );
  return rows[0] || null;
}

export async function cerrar(id, estado, { motivo = null, asunto = null, reintentarEnMs = null } = {}) {
  const { rows } = await query(
    `UPDATE automatizaciones_ejecuciones
        SET estado = $2, motivo = $3, asunto = COALESCE($4, asunto), updated_at = NOW(),
            proximo_intento_at = CASE WHEN $5::bigint IS NULL THEN NULL ELSE NOW() + $5::bigint * INTERVAL '1 millisecond' END
      WHERE id = $1 RETURNING *`,
    [id, estado, motivo ? String(motivo).slice(0, 500) : null, asunto, reintentarEnMs],
  );
  return rows[0];
}

/** Las que toca enviar; y las que se quedaron «enviando» al reiniciar, otra vez a la cola. */
export async function pendientes(limite = 20) {
  await query(
    `UPDATE automatizaciones_ejecuciones SET estado = 'pendiente', proximo_intento_at = NOW(), updated_at = NOW()
      WHERE estado = 'enviando' AND updated_at < NOW() - INTERVAL '10 minutes'`,
  );
  const { rows } = await query(
    `SELECT id FROM automatizaciones_ejecuciones WHERE estado = 'pendiente' AND proximo_intento_at <= NOW()
      ORDER BY proximo_intento_at LIMIT $1`, [limite],
  );
  return rows.map((r) => r.id);
}

export async function ejecuciones(id, projectId, limite = 50) {
  const { rows } = await query(
    `SELECT e.id, e.lead_id, l.nombre AS prospecto, e.ensayo, e.estado, e.asunto, e.motivo, e.intentos, e.proximo_intento_at, e.created_at
       FROM automatizaciones_ejecuciones e JOIN leads l ON l.id = e.lead_id
      WHERE e.automatizacion_id = $1 AND e.project_id = $2 ORDER BY e.id DESC LIMIT $3`,
    [id, projectId, limite],
  );
  return rows;
}

export async function volverALaCola(ejecucionId, projectId) {
  const { rows } = await query(
    `UPDATE automatizaciones_ejecuciones SET estado = 'pendiente', intentos = 0, motivo = NULL, proximo_intento_at = NOW(), updated_at = NOW()
      WHERE id = $1 AND project_id = $2 AND estado = 'fallido' RETURNING id`,
    [ejecucionId, projectId],
  );
  return rows[0]?.id || null;
}
