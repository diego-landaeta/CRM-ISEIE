import { query } from '../../shared/config/db.js';
import { encrypt, decrypt, maskSecret } from '../../shared/utils/crypto.js';

export async function list({ projectId, service, entorno }) {
  const conditions = ['ac.active = true'];
  const params = [];
  let idx = 1;
  if (projectId !== undefined) {
    conditions.push(projectId === null ? `ac.project_id IS NULL` : `ac.project_id = $${idx++}`);
    if (projectId !== null) params.push(projectId);
  }
  if (service) { conditions.push(`ac.service = $${idx++}`); params.push(service); }
  if (entorno) { conditions.push(`ac.entorno = $${idx++}`); params.push(entorno); }

  const { rows } = await query(
    `SELECT ac.id, ac.project_id, ac.service, ac.entorno, ac.metadata, ac.active,
            ac.last_tested_at, ac.last_test_result, ac.created_at, ac.updated_at,
            ac.encrypted_value, ac.iv, ac.auth_tag,
            p.nombre as project_nombre,
            quien.nombre AS puesta_por
     FROM api_credentials ac
     LEFT JOIN projects p ON p.id = ac.project_id
     LEFT JOIN users quien ON quien.id = (ac.metadata->>'updated_by')::int
     WHERE ${conditions.join(' AND ')}
     ORDER BY ac.service, ac.project_id, ac.entorno`,
    params
  );

  return rows.map(r => ({
    id: r.id,
    project_id: r.project_id,
    project_nombre: r.project_nombre,
    service: r.service,
    entorno: r.entorno,
    metadata: r.metadata,
    active: r.active,
    last_tested_at: r.last_tested_at,
    last_test_result: r.last_test_result,
    masked_value: maskSecret(secretoVisible(decrypt(r.encrypted_value, r.iv, r.auth_tag))),
    // CRM-ISEIE#894 (Diego, revisión del 16/12): quién lo puso (de metadata.updated_by,
    // como en CRM) y cuándo se usó por última vez (de metadata.last_used_at), para
    // la pantalla de Claves y variables.
    puesta_por: r.puesta_por,
    last_used_at: r.metadata?.last_used_at || null,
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
 * `soloProduccion: true` se queda solo con la fila de 'produccion' (y no
 * encuentra nada si solo hay una de 'pruebas'). Sin ese flag (fuera de
 * producción), si hay las dos, gana 'pruebas'; si solo hay 'produccion', esa
 * (molinangel, revisión del 30/12: antes 'produccion' ganaba siempre que
 * existiera, aunque no se exigiera — la clave de pruebas nunca se usaba).
 */
export async function getDecryptedValue(service, projectId = null, { marcar = false, soloProduccion = false } = {}) {
  // Diego, revisión del 16/12: en producción (NODE_ENV=production) nunca se cae a
  // una clave de 'pruebas', aunque nadie pida soloProduccion — sería usar sin darse
  // cuenta una clave de prueba en el CRM de verdad. En staging sí se cae.
  const exigirProduccion = soloProduccion || process.env.NODE_ENV === 'production';
  const { rows } = await query(
    `SELECT encrypted_value, iv, auth_tag FROM api_credentials
     WHERE service = $1 AND (project_id = $2 OR ($2::int IS NULL AND project_id IS NULL))
       AND active = true
       AND ($3::boolean IS NOT TRUE OR entorno = 'produccion')
     ORDER BY (entorno = 'pruebas') DESC
     LIMIT 1`,
    [service, projectId, exigirProduccion]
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

// CRM-ISEIE#894: cada fila es de 'produccion' o 'pruebas' (antes solo existía
// 'produccion' en la práctica). `(xmax = 0) AS creado` es el truco de Postgres
// para saber, en el mismo INSERT ... ON CONFLICT, si se creó una fila nueva o
// se actualizó una que ya había — lo usa el Registro para anotar
// `credencial.crear` o `credencial.cambiar` sin una segunda consulta.
// `updatedBy` (Diego, revisión del 16/12, como en CRM): quién hizo este guardado,
// para la columna «Quién y cuándo» de Claves y variables. Se MEZCLA dentro de
// metadata con `||`, no se sobrescribe: un COALESCE a secas habría borrado
// `last_used_at` del guardado anterior en cuanto alguien cambiara la clave.
export async function upsert({ project_id, service, entorno = 'produccion', value, metadata, updatedBy = null }) {
  const { encrypted, iv, authTag } = encrypt(value);
  const pId = project_id || null;
  const metaConQuien = { ...(metadata || {}), ...(updatedBy ? { updated_by: updatedBy } : {}) };
  const { rows } = await query(
    `INSERT INTO api_credentials (project_id, service, entorno, encrypted_value, iv, auth_tag, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (COALESCE(project_id, -1), service, entorno) DO UPDATE
       SET encrypted_value = EXCLUDED.encrypted_value,
           iv = EXCLUDED.iv,
           auth_tag = EXCLUDED.auth_tag,
           metadata = COALESCE(api_credentials.metadata, '{}'::jsonb) || COALESCE(EXCLUDED.metadata, '{}'::jsonb),
           active = true,
           updated_at = NOW()
     RETURNING id, project_id, service, entorno, metadata, active, created_at, updated_at, (xmax = 0) AS creado`,
    [pId, service, entorno, encrypted, iv, authTag, Object.keys(metaConQuien).length ? JSON.stringify(metaConQuien) : null]
  );
  const r = rows[0];
  return { ...r, masked_value: maskSecret(secretoVisible(value)) };
}

// Antes de borrar hace falta saber qué se borró (servicio, proyecto, entorno)
// para que el Registro pueda anotarlo sin una segunda consulta.
export async function remove(id) {
  const { rows } = await query(
    `UPDATE api_credentials SET active = false WHERE id = $1
     RETURNING id, project_id, service, entorno`,
    [id]
  );
  return rows[0] || null;
}

export async function recordTestResult(id, result) {
  await query(
    `UPDATE api_credentials SET last_tested_at = NOW(), last_test_result = $1 WHERE id = $2`,
    [result, id]
  );
}

/**
 * Los huecos de paridad (CRM-ISEIE#894, como en CRM): por cada (proyecto,
 * servicio) que tiene una credencial activa, ¿está en los dos entornos o
 * falta una? Solo devuelve los que tienen un hueco.
 */
export async function paridad() {
  const { rows } = await query(
    `SELECT ac.project_id, p.nombre AS project_nombre, ac.service,
            bool_or(ac.entorno = 'produccion') AS tiene_produccion,
            bool_or(ac.entorno = 'pruebas') AS tiene_pruebas
       FROM api_credentials ac
       LEFT JOIN projects p ON p.id = ac.project_id
      WHERE ac.active = true
      GROUP BY ac.project_id, p.nombre, ac.service
     HAVING NOT (bool_or(ac.entorno = 'produccion') AND bool_or(ac.entorno = 'pruebas'))
      ORDER BY ac.service, ac.project_id`
  );
  return rows.map(r => ({
    project_id: r.project_id,
    project_nombre: r.project_nombre,
    service: r.service,
    falta_en: r.tiene_produccion ? 'pruebas' : 'produccion',
    esta_en: r.tiene_produccion ? 'produccion' : 'pruebas',
  }));
}

/**
 * El valor entero de una credencial (CRM-ISEIE#894, como en CRM): solo para
 * quien tiene `credentials.revelar`. El controller decide, por `service`,
 * si esta fila se puede revelar antes de llamar aquí.
 */
export async function revelar(id) {
  const { rows } = await query(
    `SELECT id, project_id, service, entorno, encrypted_value, iv, auth_tag
       FROM api_credentials WHERE id = $1 AND active = true`,
    [id]
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    project_id: r.project_id,
    service: r.service,
    entorno: r.entorno,
    value: decrypt(r.encrypted_value, r.iv, r.auth_tag),
  };
}

