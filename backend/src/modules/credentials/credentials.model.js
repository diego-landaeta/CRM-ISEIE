import { query } from '../../shared/config/db.js';
import { encrypt, decrypt, maskSecret } from '../../shared/utils/crypto.js';

export async function list({ projectId, service }) {
  const conditions = ['ac.active = true'];
  const params = [];
  let idx = 1;
  if (projectId !== undefined) {
    conditions.push(projectId === null ? `ac.project_id IS NULL` : `ac.project_id = $${idx++}`);
    if (projectId !== null) params.push(projectId);
  }
  if (service) { conditions.push(`ac.service = $${idx++}`); params.push(service); }

  const { rows } = await query(
    `SELECT ac.id, ac.project_id, ac.service, ac.metadata, ac.active,
            ac.last_tested_at, ac.last_test_result, ac.created_at, ac.updated_at,
            ac.encrypted_value, ac.iv, ac.auth_tag,
            p.nombre as project_nombre
     FROM api_credentials ac
     LEFT JOIN projects p ON p.id = ac.project_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY ac.service, ac.project_id`,
    params
  );

  return rows.map(r => ({
    id: r.id,
    project_id: r.project_id,
    project_nombre: r.project_nombre,
    service: r.service,
    metadata: r.metadata,
    active: r.active,
    last_tested_at: r.last_tested_at,
    last_test_result: r.last_test_result,
    masked_value: maskSecret(secretoVisible(decrypt(r.encrypted_value, r.iv, r.auth_tag))),
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}

/**
 * `marcar: true` sella el «último uso» de la credencial (CRM#893). En ISEIE
 * leer no sellaba nada: solo lo hacía el Moodle del MCP, a mano. La clave de IA
 * lo pide cuando se usa de verdad (chat, Preguntar, lectura semanal) y no
 * cuando solo se mira si la hay (página de estado, «qué clave usa la IA»).
 *
 * `soloProduccion` lo manda la clave de IA, como en MultiCRM, pero aquí no
 * cambia nada: ISEIE no separa las claves por entorno (la #80 de MultiCRM).
 */
// eslint-disable-next-line no-unused-vars
export async function getDecryptedValue(service, projectId = null, { marcar = false, soloProduccion = false } = {}) {
  const { rows } = await query(
    `SELECT encrypted_value, iv, auth_tag FROM api_credentials
     WHERE service = $1 AND (project_id = $2 OR ($2::int IS NULL AND project_id IS NULL))
     AND active = true LIMIT 1`,
    [service, projectId]
  );
  if (!rows[0]) return null;
  if (marcar) marcarUso(service, projectId);
  return decrypt(rows[0].encrypted_value, rows[0].iv, rows[0].auth_tag);
}

/**
 * El secreto del que se enseñan los cuatro ultimos caracteres.
 *
 * Casi siempre es el valor entero. Pero Moodle guarda un JSON ({"url":…,"token":…}) y
 * sus ultimos cuatro caracteres son `a9"}`: comillas y llave, no el token. Si el valor es
 * un JSON con `token`, se enseña la cola del TOKEN. (Como en MultiCRM, #335.)
 */
export function secretoVisible(value) {
  const texto = String(value);
  if (texto.trim().startsWith('{')) {
    try {
      const o = JSON.parse(texto);
      if (o && typeof o.token === 'string' && o.token.length >= 4) return o.token;
      // Cuenta de servicio de Google (GA4, Search Console): el ID de la clave, que es
      // lo que enseña Google Cloud en «Claves». Nunca un trozo de `private_key`.
      if (o?.type === 'service_account') return String(o.private_key_id || o.client_email || '····');
      // La app de Meta (#842, gemela de CRM#1209): la cola del secreto, no la del JSON.
      if (o && typeof o.app_secret === 'string' && o.app_secret.length >= 4) return o.app_secret;
    } catch { /* no es JSON: vale el valor entero */ }
  }
  return texto;
}

/**
 * Sella en `metadata.last_used_at` cuando se uso por ultima vez una credencial.
 * Sin esperar y sin fallar: el sello no vale una excepcion. (Lo usa el Moodle
 * del MCP, como en MultiCRM.)
 */
export function marcarUso(service, projectId = null) {
  query(
    `UPDATE api_credentials
        SET metadata = COALESCE(metadata, '{}'::jsonb)
                       || jsonb_build_object('last_used_at', NOW()::text)
      WHERE service = $1
        AND (project_id = $2 OR ($2::int IS NULL AND project_id IS NULL))
        AND active = true`,
    [service, projectId]
  ).catch(() => { /* el sello no vale una excepcion */ });
}

// ISEIE no separa las claves por entorno (la #80 de MultiCRM): `entorno` y
// `userId`, si llegan (el Moodle los manda), no cambian nada aqui.
export async function upsert({ project_id, service, value, metadata }) {
  const { encrypted, iv, authTag } = encrypt(value);
  const pId = project_id || null;
  // Sin campus (la app de Meta, #842; el Brevo global) el UNIQUE (project_id, service)
  // no salta: en Postgres dos NULL no chocan, y cada guardado dejaria otra fila
  // activa de la que `getDecryptedValue` coge una cualquiera. Se actualiza la que hay.
  if (pId === null) {
    const { rows: hechas } = await query(
      `UPDATE api_credentials
          SET encrypted_value = $2, iv = $3, auth_tag = $4,
              metadata = COALESCE($5::jsonb, metadata), active = true, updated_at = NOW()
        WHERE id = (SELECT id FROM api_credentials
                     WHERE project_id IS NULL AND service = $1
                     ORDER BY active DESC, updated_at DESC LIMIT 1)
        RETURNING id, project_id, service, metadata, active, created_at, updated_at`,
      [service, encrypted, iv, authTag, metadata ? JSON.stringify(metadata) : null]
    );
    if (hechas[0]) return { ...hechas[0], masked_value: maskSecret(secretoVisible(value)) };
  }
  const { rows } = await query(
    `INSERT INTO api_credentials (project_id, service, encrypted_value, iv, auth_tag, metadata)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (project_id, service) DO UPDATE
       SET encrypted_value = EXCLUDED.encrypted_value,
           iv = EXCLUDED.iv,
           auth_tag = EXCLUDED.auth_tag,
           metadata = COALESCE(EXCLUDED.metadata, api_credentials.metadata),
           active = true,
           updated_at = NOW()
     RETURNING id, project_id, service, metadata, active, created_at, updated_at`,
    [pId, service, encrypted, iv, authTag, metadata ? JSON.stringify(metadata) : null]
  );
  const r = rows[0];
  return { ...r, masked_value: maskSecret(secretoVisible(value)) };
}

export async function remove(id) {
  await query(`UPDATE api_credentials SET active = false WHERE id = $1`, [id]);
}

export async function recordTestResult(id, result) {
  await query(
    `UPDATE api_credentials SET last_tested_at = NOW(), last_test_result = $1 WHERE id = $2`,
    [result, id]
  );
}
