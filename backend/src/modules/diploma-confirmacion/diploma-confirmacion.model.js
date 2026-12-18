import { query } from '../../shared/config/db.js';

/*
  Confirmación de datos del diploma (#768) · la base.

  Una fila viva de `diploma_confirmaciones` por matrícula de Certifex (migración
  308 en ISEIE, 291 en el 360). Pedirla otra vez anula la anterior.
*/

/** La confirmación viva de una matrícula (la que no está anulada). */
export async function deLaMatricula(matriculaId) {
  const { rows } = await query(
    `SELECT * FROM diploma_confirmaciones WHERE matricula_id = $1 AND estado <> 'anulado' LIMIT 1`,
    [matriculaId]);
  return rows[0] || null;
}

/** Las vivas de varias matrículas, por id de matrícula. */
export async function deLasMatriculas(matriculaIds = []) {
  if (!matriculaIds.length) return new Map();
  const { rows } = await query(
    `SELECT * FROM diploma_confirmaciones
      WHERE matricula_id = ANY($1::bigint[]) AND estado <> 'anulado'`,
    [matriculaIds]);
  return new Map(rows.map((r) => [Number(r.matricula_id), r]));
}

export async function porId(id) {
  const { rows } = await query('SELECT * FROM diploma_confirmaciones WHERE id = $1', [id]);
  return rows[0] || null;
}

/**
 * La confirmación de un enlace. Solo si sigue pendiente y no ha caducado: un
 * enlace usado (token_hash a NULL), caducado o bloqueado por intentos no
 * encuentra nada, y quien lo abre ve «este enlace ya no vale».
 */
export async function porTokenHash(hash) {
  const { rows } = await query(
    `SELECT d.*, p.nombre AS campus, p.logo_url, p.theme_color,
            to_jsonb(p) ->> 'color_cabecera' AS color_cabecera
       FROM diploma_confirmaciones d
       LEFT JOIN projects p ON p.id = d.project_id
      WHERE d.token_hash = $1 AND d.estado = 'pendiente' AND d.caduca_at > NOW()`,
    [hash]);
  return rows[0] || null;
}

/** Crea la confirmación. Si otra llamada se adelantó (índice único), devuelve null. */
export async function crear(d) {
  const { rows } = await query(
    `INSERT INTO diploma_confirmaciones
       (matricula_id, centro, project_id, lead_id, token_hash, caduca_at,
        nombre_propuesto, documento_propuesto, curso_nombre, horas, fecha_diploma, pedido_por, token_semilla)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT DO NOTHING
     RETURNING *`,
    [d.matriculaId, d.centro, d.projectId ?? null, d.leadId ?? null, d.tokenHash, d.caducaAt,
      d.nombre ?? null, d.documento ?? null, d.curso ?? null, d.horas ?? null, d.fecha ?? null, d.pedidoPor ?? null,
      d.semilla ?? null]);
  return rows[0] || null;
}

/** Anula la viva de una matrícula (para pedirla de nuevo). Solo si aún no se emitió. */
export async function anular(id) {
  const { rows } = await query(
    `UPDATE diploma_confirmaciones
        SET estado = 'anulado', token_hash = NULL, token_semilla = NULL, updated_at = NOW()
      WHERE id = $1 AND estado <> 'anulado' AND nexpediente IS NULL
      RETURNING *`,
    [id]);
  return rows[0] || null;
}

export async function marcarEnvio(id, { para = null, error = null, simulado = false }) {
  await query(
    `UPDATE diploma_confirmaciones
        SET enviado_a = COALESCE($2, enviado_a),
            enviado_at = CASE WHEN $3::text IS NULL THEN NOW() ELSE enviado_at END,
            envio_error = $3, envio_simulado = $4, updated_at = NOW()
      WHERE id = $1`,
    [id, para, error, simulado]);
}

/** Un envío con errores. Al llegar al tope, el enlace deja de valer. */
export async function sumarIntento(id, maximo) {
  const { rows } = await query(
    `UPDATE diploma_confirmaciones
        SET intentos = intentos + 1,
            token_hash = CASE WHEN intentos + 1 >= $2 THEN NULL ELSE token_hash END,
            token_semilla = CASE WHEN intentos + 1 >= $2 THEN NULL ELSE token_semilla END,
            updated_at = NOW()
      WHERE id = $1 AND estado = 'pendiente'
      RETURNING *`,
    [id, maximo]);
  return rows[0] || null;
}

/**
 * Guarda la respuesta y QUEMA el enlace en la misma sentencia: solo entra el
 * primero que llegue (dos envíos a la vez no guardan los dos).
 */
export async function guardarRespuesta(id, { estado, nombre, documento, comentario, ip }) {
  const { rows } = await query(
    `UPDATE diploma_confirmaciones
        SET estado = $2, nombre_confirmado = $3, documento_confirmado = $4, comentario = $5,
            respondido_at = NOW(), respondido_ip = $6, token_hash = NULL, token_semilla = NULL, updated_at = NOW()
      WHERE id = $1 AND estado = 'pendiente' AND token_hash IS NOT NULL
      RETURNING *`,
    [id, estado, nombre, documento, comentario, ip]);
  return rows[0] || null;
}

export async function marcarAplicado(id, error = null) {
  const { rows } = await query(
    `UPDATE diploma_confirmaciones
        SET aplicado_at = CASE WHEN $2::text IS NULL THEN NOW() ELSE aplicado_at END,
            aplicar_error = $2, updated_at = NOW()
      WHERE id = $1
      RETURNING *`,
    [id, error ? String(error).slice(0, 500) : null]);
  return rows[0] || null;
}

/** Día 7 sin respuesta: vale lo que hay. El enlace deja de servir. */
export async function vencer(id) {
  const { rows } = await query(
    `UPDATE diploma_confirmaciones
        SET estado = 'vencido', token_hash = NULL, token_semilla = NULL, updated_at = NOW()
      WHERE id = $1 AND estado = 'pendiente' AND caduca_at <= NOW()
      RETURNING *`,
    [id]);
  return rows[0] || null;
}

/**
 * Enlace nuevo (reenvío): el anterior deja de valer y el plazo vuelve a contar. Los
 * recordatorios (#878) también: son de este plazo y de este enlace.
 */
export async function renovarEnlace(id, { tokenHash, caducaAt, semilla = null }) {
  const { rows } = await query(
    `UPDATE diploma_confirmaciones
        SET token_hash = $2, caduca_at = $3, intentos = 0, token_semilla = $4,
            recordatorio_1_at = NULL, recordatorio_2_at = NULL, recordatorio_error = NULL,
            updated_at = NOW()
      WHERE id = $1 AND estado = 'pendiente'
      RETURNING *`,
    [id, tokenHash, caducaAt, semilla]);
  return rows[0] || null;
}

/** Las que han pasado su plazo sin respuesta. */
export async function vencidas(limite = 100) {
  const { rows } = await query(
    `SELECT id FROM diploma_confirmaciones
      WHERE estado = 'pendiente' AND caduca_at <= NOW()
      ORDER BY caduca_at LIMIT $1`,
    [limite]);
  return rows;
}

// ── Los recordatorios (#878) ────────────────────────────────────────────────
//
// Dos, sobre el plazo del enlace vigente (empieza en `caduca_at - días`):
//   1 · a los 3 días sin respuesta;
//   2 · el día antes de caducar (`caduca_at - 1 día`).
// Si cuando pasa la vuelta ya toca el 2 y el 1 no salió (el proceso estuvo
// parado), sale solo el 2: no dos correos seguidos. Solo las pendientes con
// enlace vivo, con correo del alumno y con la semilla del enlace (las de antes de
// la migración 365 no la tienen).

/** Las que tienen un recordatorio por mandar, y cuál (1 o 2). */
export async function porRecordar(diasDePlazo, limite = 100) {
  const { rows } = await query(
    `SELECT id, centro,
            CASE WHEN caduca_at - INTERVAL '1 day' <= NOW() THEN 2 ELSE 1 END AS cual
       FROM diploma_confirmaciones
      WHERE estado = 'pendiente' AND token_hash IS NOT NULL AND token_semilla IS NOT NULL
        AND enviado_a IS NOT NULL AND caduca_at > NOW()
        AND recordatorio_2_at IS NULL
        AND (caduca_at - INTERVAL '1 day' <= NOW()
             OR (recordatorio_1_at IS NULL
                 AND caduca_at - make_interval(days => $1::int) + INTERVAL '3 days' <= NOW()))
      ORDER BY caduca_at LIMIT $2`,
    [diasDePlazo, limite]);
  return rows.map((r) => ({ ...r, cual: Number(r.cual) }));
}

/**
 * Se queda con el recordatorio ANTES de mandarlo: apunta la hora solo si nadie lo
 * hizo ya. Dos vueltas a la vez (o un reinicio a medias) no mandan dos: la segunda
 * no encuentra nada que apuntar. Devuelve la fila, o null si otra se adelantó o ya
 * no toca (contestó, venció o se reenvió entre medias).
 */
export async function apuntarRecordatorio(id, cual) {
  const columna = cual === 2 ? 'recordatorio_2_at' : 'recordatorio_1_at';
  const { rows } = await query(
    `UPDATE diploma_confirmaciones
        SET ${columna} = NOW(), recordatorio_error = NULL, updated_at = NOW()
      WHERE id = $1 AND estado = 'pendiente' AND token_hash IS NOT NULL AND caduca_at > NOW()
        AND ${columna} IS NULL AND recordatorio_2_at IS NULL
      RETURNING *`,
    [id]);
  return rows[0] || null;
}

/** El recordatorio no salió: el motivo queda a la vista. No se reintenta. */
export async function errorRecordatorio(id, error) {
  await query(
    'UPDATE diploma_confirmaciones SET recordatorio_error = $2, updated_at = NOW() WHERE id = $1',
    [id, String(error || 'no enviado').slice(0, 500)]);
}

/**
 * El diploma que salió: con qué datos y cuándo. Solo la primera vez. Parte de lo
 * confirmado y encima va lo que se mandó de verdad a Certifex al emitir (`datos`:
 * el documento que tenía entonces, las horas y la formación del programa).
 */
export async function registrarEmision(matriculaId, { nexpediente, datos }) {
  const { rows } = await query(
    `UPDATE diploma_confirmaciones
        SET nexpediente = $2, emitido_at = NOW(), updated_at = NOW(),
            datos_emision = jsonb_strip_nulls(jsonb_build_object(
              'nombre', COALESCE(nombre_confirmado, nombre_propuesto),
              'documento', COALESCE(documento_confirmado, documento_propuesto),
              'curso', curso_nombre, 'horas', horas, 'fecha', fecha_diploma,
              'origen', estado)) || jsonb_strip_nulls($3::jsonb)
      WHERE matricula_id = $1 AND estado IN ('confirmado', 'corregido', 'vencido') AND nexpediente IS NULL
      RETURNING id`,
    [matriculaId, nexpediente, JSON.stringify(datos)]);
  return rows[0] || null;
}

/**
 * Un diploma revertido (#351, gemela de CRM#624): su número queda anulado en Certifex y la
 * matrícula vuelve a «Aprobados sin diploma». Se suelta aquí para que, al volver a emitir,
 * `registrarEmision` apunte el número nuevo (solo escribe si `nexpediente IS NULL`) y
 * `registrarEnvioDiploma` lo encuentre. Lo anulado no se pierde: queda en
 * `certifex_reversiones` y en Certifex. Solo lo no enviado: un diploma enviado no se revierte.
 */
export async function soltarEmision(nexpediente) {
  const { rowCount } = await query(
    `UPDATE diploma_confirmaciones
        SET nexpediente = NULL, emitido_at = NULL, datos_emision = NULL, updated_at = NOW()
      WHERE nexpediente = $1 AND diploma_enviado_at IS NULL`,
    [nexpediente]);
  return rowCount;
}

/** El correo con el diploma salió (aviso aprobado en el panel). */
export async function registrarEnvioDiploma(nexpedientes = []) {
  if (!nexpedientes.length) return 0;
  const { rowCount } = await query(
    `UPDATE diploma_confirmaciones
        SET diploma_enviado_at = NOW(), updated_at = NOW()
      WHERE nexpediente = ANY($1::text[]) AND estado <> 'anulado'`,
    [nexpedientes]);
  return rowCount;
}

/** Los proyectos del CRM con lo que hace falta para la marca del correo y la página. */
export async function proyectos() {
  const { rows } = await query(
    `SELECT id, nombre, slug, logo_url, emoji, theme_color FROM projects WHERE NOT COALESCE(es_prueba, false)`);
  return rows;
}

/**
 * La ficha del alumno en ESE campus, por su correo (#791): la que tiene una venta en él,
 * luego la del campus, la más reciente. Nunca la de otro campus: el mismo alumno puede
 * tener ficha en varios, y la confirmación es del campus del aviso. Sin ninguna, null.
 * (Antes vivía en diploma-confirmacion.moodle.js como `leadDelAlumno`; ahora la usan el
 * aviso de Moodle y `pedir()`.)
 */
export async function leadEnElCampus(projectId, email) {
  const e = String(email || '').trim().toLowerCase();
  if (!e || !projectId) return null;
  const { rows } = await query(
    `SELECT l.id, l.nombre
       FROM leads l
      WHERE l.deleted_at IS NULL AND lower(btrim(l.email)) = $2
        AND (l.project_id = $1 OR EXISTS (SELECT 1 FROM conversions c WHERE c.lead_id = l.id AND c.project_id = $1))
      ORDER BY EXISTS (SELECT 1 FROM conversions c WHERE c.lead_id = l.id AND c.project_id = $1) DESC,
               (l.project_id = $1) DESC, l.id DESC
      LIMIT 1`,
    [projectId, e]);
  return rows[0] ? { id: Number(rows[0].id), nombre: rows[0].nombre } : null;
}

/**
 * El diploma en la ficha del alumno (#791): sus confirmaciones vivas, la más reciente
 * primero. Lo que hace falta para decir «datos pedidos», «contestados» o «emitido»; sin el
 * enlace, la IP ni el documento.
 *
 * `campusPermitidos`: los campus de quien mira (null si ve todo el CRM). Una ficha puede
 * tener confirmaciones de otro campus (una venta allí, o las filas de antes de #1135 que se
 * unieron por correo a la ficha de cualquier campus): solo salen las de sus campus, como en
 * el avance de Moodle.
 */
export async function deLaFicha(leadId, { campusPermitidos = null } = {}) {
  const { rows } = await query(
    `SELECT d.matricula_id, d.centro, d.project_id, p.nombre AS campus, d.estado, d.curso_nombre,
            d.created_at AS pedido_at, d.caduca_at, d.enviado_at, d.envio_simulado, d.envio_error,
            d.respondido_at, d.aplicado_at, d.aplicar_error, d.nexpediente, d.emitido_at, d.diploma_enviado_at,
            d.recordatorio_1_at, d.recordatorio_2_at, d.recordatorio_error
       FROM diploma_confirmaciones d
       LEFT JOIN projects p ON p.id = d.project_id
      WHERE d.lead_id = $1 AND d.estado <> 'anulado'
        AND ($2::int[] IS NULL OR d.project_id = ANY($2))
      ORDER BY d.created_at DESC, d.id DESC
      LIMIT 20`,
    [leadId, campusPermitidos]);
  return rows.map((r) => ({ ...r, matricula_id: Number(r.matricula_id) }));
}
