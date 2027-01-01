import { query } from '../../shared/config/db.js';
import { decrypt } from '../../shared/utils/crypto.js';
import { logger } from '../../shared/utils/logger.js';
// Un id, una lista o nada → lista de enteros para `= ANY($n::int[])`. En el 360 es
// `comoIds` de shared/utils/roles.js; aquí, local, para no tocar roles.js de ISEIE.
function comoIds(v) {
  if (v == null || v === '') return null;
  const lista = (Array.isArray(v) ? v : [v]).map(Number).filter((n) => Number.isFinite(n));
  // Una lista que se queda vacía no casa con nada: nunca «sin filtro».
  return lista.length ? lista : [-1];
}

/*
  Zadarma (CRM#137): lo que se lee y se escribe en la base. SQL directo.

  Las credenciales viven en `project_integrations` (provider = 'zadarma'), con
  el mismo cifrado que Stripe: la CLAVE en las columnas de la fila y el SECRETO
  dentro de `config_public`, con su propio iv y su etiqueta (como el whsec_ de
  Stripe; ver integrations.controller.js). Migración 395 para lo demás (la 384 en el 360).
*/

const TZ_POR_DEFECTO = 'Europe/Madrid';

// Integraciones ya no deja guardar una zona que no existe; si quedara alguna de
// antes, el aviso usa Madrid en vez de fallar en Postgres y perder la llamada.
function zonaUsable(zona) {
  if (!zona) return TZ_POR_DEFECTO;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zona });
    return zona;
  } catch {
    logger.warn({ zona }, 'zadarma: zona horaria no válida guardada; se usa Europe/Madrid');
    return TZ_POR_DEFECTO;
  }
}

function descifrarFila(fila) {
  const c = fila.config_public || {};
  if (!fila.encrypted_value || !c.zadarma_secret_encrypted) return null;
  try {
    return {
      projectId: Number(fila.project_id),
      clave: decrypt(fila.encrypted_value, fila.iv, fila.auth_tag),
      secreto: decrypt(c.zadarma_secret_encrypted, c.zadarma_secret_iv, c.zadarma_secret_auth_tag),
      zonaHoraria: zonaUsable(c.zona_horaria),
    };
  } catch (err) {
    // Una ENCRYPTION_KEY cambiada deja la fila ilegible: ese campus queda como
    // «no conectado», y se apunta para que alguien lo mire.
    logger.warn({ project_id: fila.project_id, err: err.message }, 'zadarma: credencial no descifrable');
    return null;
  }
}

/** Las credenciales de un campus, o null si no está conectado (sin fila, apagado o sin secreto). */
export async function credencialesDelCampus(projectId) {
  const { rows } = await query(
    `SELECT project_id, encrypted_value, iv, auth_tag, config_public
       FROM project_integrations
      WHERE project_id = $1 AND provider = 'zadarma' AND active`,
    [projectId]
  );
  return rows[0] ? descifrarFila(rows[0]) : null;
}

/** Todos los campus con Zadarma conectado: para saber de qué cuenta es un aviso. */
export async function credencialesDeTodos() {
  const { rows } = await query(
    `SELECT project_id, encrypted_value, iv, auth_tag, config_public
       FROM project_integrations
      WHERE provider = 'zadarma' AND active AND encrypted_value IS NOT NULL
      ORDER BY project_id`
  );
  return rows.map(descifrarFila).filter(Boolean);
}

/**
 * Los campus con Zadarma conectado que alcanza esta persona, con SU extensión
 * en cada uno (null si no tiene). `campus` null = todos (superadmin, soporte).
 */
export async function estadoParaLaPersona(userId, campus) {
  const { rows } = await query(
    `SELECT pi.project_id, up.zadarma_extension AS extension,
            p.sociedad_emisora_id AS issuer_id, COALESCE(i.razon_social, p.nombre) AS empresa
       FROM project_integrations pi
       JOIN projects p ON p.id = pi.project_id
       LEFT JOIN invoice_issuers i ON i.id = p.sociedad_emisora_id
       LEFT JOIN user_projects up
              ON up.project_id = pi.project_id AND up.user_id = $1 AND up.active
      WHERE pi.provider = 'zadarma' AND pi.active
        AND pi.encrypted_value IS NOT NULL
        AND pi.config_public ? 'zadarma_secret_encrypted'
        AND ($2::int[] IS NULL OR pi.project_id = ANY($2::int[]))
      ORDER BY pi.project_id`,
    [userId, campus]
  );
  return rows.map((r) => ({
    project_id: Number(r.project_id),
    extension: r.extension || null,
    // La cuenta es de la empresa: el teléfono deja elegir desde cuál se llama.
    issuer_id: r.issuer_id == null ? null : Number(r.issuer_id),
    empresa: r.empresa || null,
  }));
}

/** ¿Alguno de estos campus tiene Zadarma conectado? */
export async function algunoConectado(projectIds) {
  const { rows } = await query(
    `SELECT 1 FROM project_integrations
      WHERE provider = 'zadarma' AND active AND encrypted_value IS NOT NULL
        AND project_id = ANY($1::int[])
      LIMIT 1`,
    [projectIds]
  );
  return rows.length > 0;
}

export async function leadParaLlamar(leadId) {
  const { rows } = await query(
    `SELECT id, project_id, nombre, telefono, responsable_id
       FROM leads WHERE id = $1 AND deleted_at IS NULL`,
    [leadId]
  );
  return rows[0] || null;
}

export async function extensionDe(userId, projectId) {
  const { rows } = await query(
    `SELECT zadarma_extension FROM user_projects
      WHERE user_id = $1 AND project_id = $2 AND active`,
    [userId, projectId]
  );
  return rows[0]?.zadarma_extension || null;
}

/** El nombre de una persona, para decir quién está llamando. */
export async function nombreDe(userId) {
  const { rows } = await query('SELECT nombre FROM users WHERE id = $1', [userId]);
  return rows[0]?.nombre || 'Otra persona';
}

export async function apuntarPedida({ projectId, leadId, userId, extension, numero }) {
  const { rows } = await query(
    `INSERT INTO llamadas_pedidas (project_id, lead_id, user_id, extension, numero)
     VALUES ($1, $2, $3, $4, $5) RETURNING id, pedida_at`,
    [projectId, leadId, userId, extension, numero]
  );
  return rows[0];
}

// ─── Extensiones (las edita el admin desde Integraciones) ──────────────────

/**
 * Las personas activas de un campus, con su extensión. Quién PUEDE llamar no se
 * decide aquí por el rol: lo filtra el servicio con el permiso `zadarma.llamar`
 * (revisión de Diego del 10/11: un rol a medida con el permiso no salía).
 */
export async function personasDelCampus(projectId) {
  const { rows } = await query(
    `SELECT u.id AS user_id, u.nombre, u.role, up.zadarma_extension AS extension
       FROM user_projects up
       JOIN users u ON u.id = up.user_id
      WHERE up.project_id = $1 AND up.active AND u.active
      ORDER BY (up.zadarma_extension IS NULL), u.nombre`,
    [projectId]
  );
  return rows;
}

/**
 * Pone (o quita, con null) la extensión de cada persona en el campus. En una
 * transacción: o entran todas o ninguna. Solo personas que ya están en el
 * campus: devuelve los ids que no lo están, para decirlo.
 */
export async function ponerExtensiones(client, projectId, lista) {
  const ids = lista.map((x) => x.user_id);
  // Las extensiones que se van a dar y que aún guarda quien ya no cuenta: una
  // fila apagada del campus o una persona desactivada. Se le quitan, para que
  // no se le atribuyan llamadas de otra.
  const nuevas = lista.map((x) => x.extension).filter(Boolean);
  if (nuevas.length) {
    await client.query(
      `UPDATE user_projects up SET zadarma_extension = NULL
         FROM users u
        WHERE u.id = up.user_id AND up.project_id = $1
          AND up.zadarma_extension = ANY($2::text[])
          AND (NOT up.active OR NOT u.active)`,
      [projectId, nuevas]
    );
  }
  await client.query(
    `UPDATE user_projects SET zadarma_extension = NULL
      WHERE project_id = $1 AND user_id = ANY($2::int[])`,
    [projectId, ids]
  );
  const fuera = [];
  for (const { user_id: userId, extension } of lista) {
    const r = await client.query(
      `UPDATE user_projects SET zadarma_extension = $3
        WHERE project_id = $1 AND user_id = $2 AND active`,
      [projectId, userId, extension]
    );
    if (!r.rowCount) fuera.push(userId);
  }
  return fuera;
}

// ─── Avisos de Zadarma ──────────────────────────────────────────────────────

/**
 * De quién es una llamada. La extensión puede ser de varias personas (Diego,
 * 23/12), así que manda quien pulsó el botón para ese número con esa extensión en
 * las dos horas anteriores. Si nadie lo pulsó, la dueña de la extensión solo si es
 * UNA: compartida, queda «Sin asignar» en vez de apuntársela a quien no fue.
 */
export async function gestoraDeLaExtension({ extension, projectIds, cola9, inicio, zonaHoraria }) {
  if (!extension) return null;
  if (cola9?.length === 9) {
    const { rows: [p] } = await query(
      `SELECT p.user_id, p.project_id
         FROM llamadas_pedidas p
         JOIN users u ON u.id = p.user_id AND u.active
        WHERE p.extension = $1 AND p.project_id = ANY($2::int[])
          AND right(regexp_replace(p.numero, '[^0-9]', '', 'g'), 9) = $3
          AND p.pedida_at BETWEEN ($4::timestamp AT TIME ZONE $5) - interval '2 hours'
                              AND ($4::timestamp AT TIME ZONE $5) + interval '10 minutes'
        ORDER BY p.pedida_at DESC
        LIMIT 1`,
      [String(extension), projectIds, cola9, inicio, zonaHoraria]
    );
    if (p) return { userId: Number(p.user_id), projectId: Number(p.project_id) };
  }
  const { rows } = await query(
    // Solo quien sigue activa: una llamada no se atribuye a quien se fue aunque
    // su fila conserve la extensión (queda «Sin asignar» hasta que se reasigne).
    `SELECT up.user_id, min(up.project_id) AS project_id
       FROM user_projects up
       JOIN users u ON u.id = up.user_id AND u.active
      WHERE up.zadarma_extension = $1 AND up.project_id = ANY($2::int[]) AND up.active
      GROUP BY up.user_id
      LIMIT 2`,
    [String(extension), projectIds]
  );
  return rows.length === 1 ? { userId: Number(rows[0].user_id), projectId: Number(rows[0].project_id) } : null;
}

/**
 * El prospecto de una llamada. Primero, el que pulsó la gestora en las dos
 * horas anteriores al inicio con ese número; si no, el que tiene ese teléfono
 * (los 9 últimos dígitos, el mismo criterio que WhatsApp) en esos campus,
 * prefiriendo uno de la gestora y el más reciente.
 */
export async function leadDeLaLlamada({ cola9, userId, projectIds, inicio, zonaHoraria }) {
  if (userId) {
    const { rows } = await query(
      `SELECT p.lead_id, p.project_id
         FROM llamadas_pedidas p
         JOIN leads l ON l.id = p.lead_id AND l.deleted_at IS NULL
        WHERE p.user_id = $1 AND right(regexp_replace(p.numero, '[^0-9]', '', 'g'), 9) = $2
          AND p.project_id = ANY($3::int[])
          AND p.pedida_at BETWEEN ($4::timestamp AT TIME ZONE $5) - interval '2 hours'
                              AND ($4::timestamp AT TIME ZONE $5) + interval '10 minutes'
        ORDER BY p.pedida_at DESC
        LIMIT 1`,
      [userId, cola9, projectIds, inicio, zonaHoraria]
    );
    if (rows[0]) return { leadId: Number(rows[0].lead_id), projectId: Number(rows[0].project_id) };
  }
  const { rows } = await query(
    `SELECT l.id, l.project_id
       FROM leads l
      WHERE l.deleted_at IS NULL
        AND l.project_id = ANY($1::int[])
        AND COALESCE(l.telefono, '') <> ''
        AND right(regexp_replace(l.telefono, '[^0-9]', '', 'g'), 9) = $2
      ORDER BY (l.responsable_id IS NOT DISTINCT FROM $3) DESC, l.created_at DESC
      LIMIT 1`,
    [projectIds, cola9, userId || null]
  );
  return rows[0] ? { leadId: Number(rows[0].id), projectId: Number(rows[0].project_id) } : null;
}

/**
 * Guarda la llamada. Si ese `pbx_call_id` ya estaba, no hace nada y devuelve
 * null: es el mismo aviso repetido (Zadarma reintenta si no contestamos a
 * tiempo). Lo mismo si ya estaba su `huella_firmada`: el mismo aviso firmado
 * reenviado con otro `pbx_call_id` (que Zadarma no firma) tampoco suma.
 * Sin destino en el ON CONFLICT: vale cualquiera de los dos índices únicos.
 */
export async function guardarLlamada(l) {
  const { rows } = await query(
    `INSERT INTO llamadas (project_id, lead_id, user_id, extension, numero, direccion, inicio,
                           duracion_seg, contestada, estado, grabada, call_id_with_rec, pbx_call_id, huella_firmada)
     VALUES ($1, $2, $3, $4, $5, $6, ($7::timestamp AT TIME ZONE $8), $9, $10, $11, $12, $13, $14, $15)
     ON CONFLICT DO NOTHING
     RETURNING id, inicio`,
    [l.projectId, l.leadId, l.userId, l.extension, l.numero, l.direccion, l.inicio, l.zonaHoraria,
     l.duracion, l.contestada, l.estado, l.grabada, l.callIdWithRec, l.pbxCallId, l.huellaFirmada || null]
  );
  return rows[0] || null;
}

/**
 * Las llamadas salientes que nadie marcó desde el CRM (app de Zadarma, extensión
 * compartida) quedan sin gestora. Pero quien llama suele apuntar la llamada en la
 * ficha: si en esos minutos la apuntó UNA sola persona en ese prospecto, la llamada
 * es suya. Con dos personas distintas no se decide. El apunte se enlaza a la llamada
 * más cercana, para no contarlo dos veces; las demás (reintentos) solo cogen gestora.
 *
 * Se decide con el plazo cerrado: la tarea pasa cada diez minutos y, si no esperara, se
 * quedaría con la primera que apunta aunque luego apunte otra. También espera a los
 * reintentos que pueden compartir apunte: el primero lo enlaza y los demás lo perderían.
 */
export async function asignarPorElApunte({ dias = 7, minutos = 30, projectIds = null } = {}) {
  const { rows } = await query(
    `WITH pares AS (
       SELECT ll.id AS llamada_id, i.id AS interaccion_id, i.created_by,
              abs(extract(epoch FROM i.created_at - ll.inicio)) AS lejos
         FROM llamadas ll
         JOIN lead_interactions i ON i.lead_id = ll.lead_id AND i.tipo::text = 'llamada'
          AND i.created_at BETWEEN ll.inicio - interval '5 minutes' AND ll.inicio + make_interval(mins => $2)
         JOIN users u ON u.id = i.created_by AND u.active
        WHERE ll.user_id IS NULL AND ll.direccion = 'saliente'
          AND ll.inicio > now() - make_interval(days => $1)
          AND ll.inicio < now() - make_interval(mins => $2)
          AND NOT EXISTS (
            SELECT 1 FROM llamadas r
             WHERE r.lead_id = ll.lead_id AND r.direccion = 'saliente' AND r.user_id IS NULL
               AND r.inicio >= now() - make_interval(mins => $2)
               AND r.inicio <= ll.inicio + make_interval(mins => $2) + interval '5 minutes')
          AND ($3::int[] IS NULL OR ll.project_id = ANY($3::int[]))
          -- El apunte de otra llamada ya registrada no vale para esta.
          AND NOT EXISTS (SELECT 1 FROM llamadas o WHERE o.interaccion_id = i.id)
     ), de_una AS (
       SELECT llamada_id, min(created_by) AS user_id FROM pares
        GROUP BY llamada_id HAVING count(DISTINCT created_by) = 1
     ), cercana AS (
       SELECT DISTINCT ON (interaccion_id) interaccion_id, llamada_id
         FROM pares JOIN de_una USING (llamada_id) ORDER BY interaccion_id, lejos, llamada_id
     ), enlace AS (
       SELECT llamada_id, min(interaccion_id) AS interaccion_id FROM cercana GROUP BY llamada_id
     )
     UPDATE llamadas ll
        SET user_id = d.user_id, interaccion_id = COALESCE(ll.interaccion_id, e.interaccion_id)
       FROM de_una d LEFT JOIN enlace e USING (llamada_id)
      WHERE ll.id = d.llamada_id AND ll.user_id IS NULL
      RETURNING ll.id`,
    [dias, minutos, projectIds]
  );
  return rows.length;
}

/** Otra perdida del mismo número hace poco: quien insiste cuatro veces seguidas es UN aviso. */
export async function yaHuboPerdida({ llamadaId, numero, minutos = 30 }) {
  const { rows } = await query(
    `SELECT 1 FROM llamadas ll JOIN llamadas esta ON esta.id = $1
      WHERE ll.id < esta.id AND ll.numero = $2 AND ll.direccion = 'entrante' AND NOT ll.contestada
        AND ll.project_id = esta.project_id
        AND ll.inicio BETWEEN esta.inicio - make_interval(mins => $3) AND esta.inicio + make_interval(mins => $3)
      LIMIT 1`, [llamadaId, numero, minutos]);
  return rows.length > 0;
}

/** Quién atiende a ese prospecto (si sigue activa) y cómo se llama él. */
export async function fichaDeLaLlamada(leadId) {
  const { rows: [r] } = await query(
    `SELECT l.id, l.nombre, u.id AS responsable_id FROM leads l
       LEFT JOIN users u ON u.id = l.responsable_id AND u.active WHERE l.id = $1`, [leadId]);
  return r || null;
}

export async function enlazarInteraccion(llamadaId, interaccionId) {
  await query('UPDATE llamadas SET interaccion_id = $2 WHERE id = $1', [llamadaId, interaccionId]);
}

// ─── El reporte por gestora (Actividad por comercial, #203) ────────────────

/**
 * Llamadas de Zadarma por gestora y periodo, con el día de Madrid como el resto
 * de «Actividad por comercial». `responsableId`: el alcance de quien pide (una
 * gestora, ella; quien lleva un equipo, ella y su equipo; null, todas). Las
 * llamadas sin gestora (extensión sin dueña) salen en «Sin asignar» solo a
 * quien lo ve todo.
 */
export async function llamadasPorGestora({ projectIds, responsableId, desde, hasta }) {
  const params = [projectIds, desde, hasta];
  let porPersona = '';
  if (responsableId) {
    params.push(comoIds(responsableId));
    porPersona = `AND ll.user_id = ANY($${params.length}::int[])`;
  }
  const { rows } = await query(
    `SELECT ll.user_id, u.nombre AS comercial,
            COUNT(*)::int                                              AS llamadas,
            COUNT(*) FILTER (WHERE ll.direccion = 'saliente')::int     AS salientes,
            COUNT(*) FILTER (WHERE ll.direccion = 'entrante')::int     AS entrantes,
            COUNT(*) FILTER (WHERE ll.contestada)::int                 AS contestadas,
            COUNT(*) FILTER (WHERE NOT ll.contestada)::int             AS no_contestadas,
            COALESCE(SUM(ll.duracion_seg), 0)::int                     AS segundos,
            COUNT(DISTINCT ll.lead_id)::int                            AS personas
       FROM llamadas ll
       LEFT JOIN users u ON u.id = ll.user_id
      WHERE ll.project_id = ANY($1::int[])
        AND (ll.inicio AT TIME ZONE 'Europe/Madrid')::date >= $2::date
        AND (ll.inicio AT TIME ZONE 'Europe/Madrid')::date <= $3::date
        ${porPersona}
      GROUP BY ll.user_id, u.nombre`,
    params
  );
  return rows;
}

/**
 * Las últimas llamadas, para el historial del teléfono. `responsableId`: el alcance de quien
 * pide; null, todas (también las que no tienen dueña).
 */
export async function ultimasLlamadas({ projectIds, responsableId, limite = 50 }) {
  const params = [projectIds];
  let deQuien = '';
  if (responsableId != null) {
    params.push(comoIds(responsableId));
    deQuien = 'AND ll.user_id = ANY($2::int[])';
  }
  const { rows } = await query(
    `SELECT ll.id, ll.lead_id, l.nombre AS lead_nombre, ll.numero, ll.direccion, ll.inicio,
            ll.duracion_seg, ll.contestada, ll.estado, u.nombre AS persona
       FROM llamadas ll
       LEFT JOIN leads l ON l.id = ll.lead_id AND l.deleted_at IS NULL
       LEFT JOIN users u ON u.id = ll.user_id
      WHERE ll.project_id = ANY($1::int[]) ${deQuien}
      ORDER BY ll.inicio DESC, ll.id DESC
      LIMIT ${Number(limite)}`,
    params
  );
  return rows;
}
