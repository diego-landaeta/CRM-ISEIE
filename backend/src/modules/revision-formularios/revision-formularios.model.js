import { query } from '../../shared/config/db.js';

const filas = async (sql, params) => (await query(sql, params)).rows;

// ── Lo que se revisa ─────────────────────────────────────────────────────────
/** Los webhooks activos de los campus (o de uno). */
export const formularios = (projectId = null) => filas(
  `SELECT f.id, f.project_id, f.nombre, f.field_mapping, f.awaiting_sample, f.awaiting_since, p.nombre AS campus
     FROM form_templates f JOIN projects p ON p.id = f.project_id
    WHERE f.kind = 'webhook' AND f.active AND ($1::int IS NULL OR f.project_id = $1)
    ORDER BY p.nombre, f.id`, [projectId]);

export const envios = (formId, estados, desde, hasta) => filas(
  `SELECT id, status, payload, created_at FROM form_template_events
    WHERE form_template_id = $1 AND status = ANY($2::text[]) AND created_at > $3 AND created_at <= $4 ORDER BY id`,
  [formId, estados, desde, hasta]);

/** Lo último que entró de cada uno de esos correos, en el campus. */
export const fichasDe = (projectId, correos, desde) => filas(
  `SELECT LOWER(TRIM(email)) AS correo, MAX(created_at) AS entro FROM leads
    WHERE project_id = $1 AND LOWER(TRIM(email)) = ANY($2::text[]) AND created_at > $3 GROUP BY 1`,
  [projectId, correos, desde]);

/** Altas del mismo correo en el mismo campus a 15 minutos o menos de la anterior. */
export const dobles = (projectId, desde) => filas(
  `SELECT x.id, x.project_id, x.created_at, p.nombre AS campus FROM (
     SELECT id, project_id, created_at,
            LAG(created_at) OVER (PARTITION BY project_id, LOWER(TRIM(email)) ORDER BY created_at, id) AS anterior
       FROM leads
      WHERE deleted_at IS NULL AND TRIM(COALESCE(email, '')) <> ''
        AND created_at > $2::timestamptz - INTERVAL '15 minutes' AND ($1::int IS NULL OR project_id = $1)
   ) x JOIN projects p ON p.id = x.project_id
    WHERE x.created_at > $2 AND x.anterior >= x.created_at - INTERVAL '15 minutes' ORDER BY x.id`,
  [projectId, desde]);

export const correosDelCampus = (projectId, desde) => filas(
  'SELECT DISTINCT LOWER(TRIM(email)) AS correo FROM leads WHERE project_id = $1 AND created_at > $2 AND email IS NOT NULL', [projectId, desde]);

/** Lo que llegó al CRM, entrara o diera error (los errores ya se cuentan aparte). */
export const enviosDelCampus = (projectId, desde) => filas(
  `SELECT e.payload, f.field_mapping FROM form_template_events e JOIN form_templates f ON f.id = e.form_template_id
    WHERE f.project_id = $1 AND e.status IN ('success', 'error') AND e.created_at > $2`, [projectId, desde]);

// ── Configuración ────────────────────────────────────────────────────────────
export const exclusiones = (projectId = null) => filas(
  `SELECT e.id, e.project_id, e.tipo, e.form_template_id, e.valor, f.nombre AS formulario
     FROM revision_formularios_exclusiones e LEFT JOIN form_templates f ON f.id = e.form_template_id
    WHERE $1::int IS NULL OR e.project_id = $1 ORDER BY e.id`, [projectId]);
export const crearExclusion = (projectId, { tipo, form_template_id: formId = null, valor = '' }, userId) => filas(
  `INSERT INTO revision_formularios_exclusiones (project_id, tipo, form_template_id, valor, created_by)
   VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING id`, [projectId, tipo, formId, valor, userId]);
export const borrarExclusion = (id, projectId) => filas(
  'DELETE FROM revision_formularios_exclusiones WHERE id = $1 AND project_id = $2 RETURNING id', [id, projectId]);

export const esWebhookDelCampus = async (formId, projectId) => (await filas(
  `SELECT 1 FROM form_templates WHERE id = $1 AND project_id = $2 AND kind = 'webhook'`, [formId, projectId])).length > 0;

export const cruces = (projectId = null) => filas(
  `SELECT c.*, p.nombre AS campus, f.nombre AS formulario
     FROM revision_formularios_cruces c JOIN projects p ON p.id = c.project_id JOIN form_templates f ON f.id = c.form_template_id
    WHERE $1::int IS NULL OR c.project_id = $1 ORDER BY p.nombre`, [projectId]);
/** Sin clave nueva (`clave` null) se queda la que hubiera. */
export const guardarCruce = (projectId, d, clave, userId) => (clave ? filas(
  `INSERT INTO revision_formularios_cruces
     (project_id, form_template_id, url, formularios_web, activo, clave_cifrada, clave_iv, clave_tag, updated_by)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
   ON CONFLICT (project_id) DO UPDATE SET form_template_id = $2, url = $3, formularios_web = $4, activo = $5,
     clave_cifrada = $6, clave_iv = $7, clave_tag = $8, updated_by = $9, updated_at = NOW() RETURNING project_id`,
  [projectId, d.form_template_id, d.url, d.formularios_web, d.activo, clave.encrypted, clave.iv, clave.authTag, userId]) : filas(
  `UPDATE revision_formularios_cruces SET form_template_id = $2, url = $3, formularios_web = $4, activo = $5, updated_by = $6, updated_at = NOW()
    WHERE project_id = $1 RETURNING project_id`,
  [projectId, d.form_template_id, d.url, d.formularios_web, d.activo, userId]));

// ── Las pasadas y sus marcas ─────────────────────────────────────────────────
/** Se queda con la pasada de hoy, o nada si ya está hecha. La fallida o a medias, a la media hora. */
export const empezarPasada = async (dia) => (await filas(
  `INSERT INTO revision_formularios_pasadas AS p (dia, estado) VALUES ($1, 'en_curso')
   ON CONFLICT (dia) DO UPDATE SET estado = 'en_curso', intentos = p.intentos + 1, empezada_at = NOW()
     WHERE p.estado <> 'hecha' AND p.empezada_at < NOW() - INTERVAL '30 minutes'
   RETURNING dia`, [dia])).length > 0;
export const acabarPasada = (dia, estado, hallazgos = [], avisado = false) => query(
  `UPDATE revision_formularios_pasadas SET estado = $2, hallazgos = $3, avisado = $4, acabada_at = NOW() WHERE dia = $1`,
  [dia, estado, JSON.stringify(hallazgos), avisado]);
/** Los días que se empezaron y no se acabaron desde la última buena. */
export const diasSinAcabar = (hoy) => filas(
  `SELECT to_char(dia, 'DD/MM') AS dia FROM revision_formularios_pasadas
    WHERE dia < $1 AND estado <> 'hecha' AND dia > COALESCE((SELECT MAX(dia) FROM revision_formularios_pasadas WHERE estado = 'hecha'), '-infinity')
    ORDER BY revision_formularios_pasadas.dia`, [hoy]);
export const ultimaPasada = async () => (await filas(
  `SELECT to_char(dia, 'YYYY-MM-DD') AS dia, estado, hallazgos, avisado, acabada_at FROM revision_formularios_pasadas ORDER BY revision_formularios_pasadas.dia DESC LIMIT 1`))[0] || null;

export const marcas = async () => new Map((await filas('SELECT clave, marca FROM revision_formularios_avisados')).map((r) => [r.clave, r.marca]));
export const guardarMarcas = (lista) => query(
  `INSERT INTO revision_formularios_avisados (clave, marca)
   SELECT x.clave, x.marca FROM jsonb_to_recordset($1::jsonb) AS x(clave text, marca jsonb)
   ON CONFLICT (clave) DO UPDATE SET marca = EXCLUDED.marca, avisado_at = NOW()`, [JSON.stringify(lista)]);
/** Lo que ya se puede mirar otra vez: si vuelve a fallar, se avisa de nuevo. */
export const olvidarSinMirar = (siguen) => query(
  `DELETE FROM revision_formularios_avisados WHERE clave LIKE 'sin_mirar:%' AND NOT (clave = ANY($1::text[]))`, [siguen]);

export const superAdmins = () => filas(`SELECT email FROM users WHERE role = 'superadmin' AND active AND email IS NOT NULL ORDER BY id`);
