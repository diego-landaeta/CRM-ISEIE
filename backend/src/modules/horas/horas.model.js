import { query, getClient } from '../../shared/config/db.js';

const COLUMNAS_AJUSTES = ['capturas', 'cada_min', 'pausa_min', 'guardar_dias', 'dias_tras_pago', 'conservar'];

// ── Equipos (la clave se guarda solo como huella) ──────────────────────────
export async function crearEquipo({ userId, nombre, tokenHash, dias }) {
  const { rows: [r] } = await query(
    `INSERT INTO horas_equipos (user_id, nombre, token_hash, caduca_at)
     VALUES ($1, $2, $3, NOW() + make_interval(days => $4)) RETURNING id`,
    [userId, nombre, tokenHash, dias],
  );
  return r;
}

export async function equipoPorHuella(tokenHash) {
  const { rows: [r] } = await query(
    `UPDATE horas_equipos e SET last_used_at = NOW()
       FROM users u
      WHERE e.token_hash = $1 AND e.revoked_at IS NULL AND e.caduca_at > NOW() AND u.id = e.user_id
  RETURNING e.id AS equipo_id, u.id AS user_id, u.nombre, u.role, u.active`,
    [tokenHash],
  );
  return r || null;
}

export async function revocarEquipo(equipoId) {
  await query('UPDATE horas_equipos SET revoked_at = NOW() WHERE id = $1', [equipoId]);
}

// ── Aviso ──────────────────────────────────────────────────────────────────
export async function avisoAceptado(userId, version) {
  const { rows } = await query('SELECT 1 FROM horas_avisos WHERE user_id = $1 AND version = $2', [userId, version]);
  return rows.length > 0;
}

export async function aceptarAviso({ userId, version, equipoId, ip }) {
  await query(
    `INSERT INTO horas_avisos (user_id, version, equipo_id, ip) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, version) DO NOTHING`,
    [userId, version, equipoId, ip],
  );
}

// ── Proyectos ──────────────────────────────────────────────────────────────
export async function proyectosDe(userId, todos) {
  const { rows } = await query(
    todos
      ? 'SELECT id, nombre FROM projects ORDER BY nombre'
      : `SELECT p.id, p.nombre FROM user_projects up JOIN projects p ON p.id = up.project_id
          WHERE up.user_id = $1 AND up.active = true ORDER BY p.nombre`,
    todos ? [] : [userId],
  );
  return rows;
}

// ── Tareas propias ─────────────────────────────────────────────────────────
const TAREA = 'id, user_id, project_id, nombre, archivada_at, created_at, updated_at';

/** Las activas de una persona. */
export async function tareasDe(userId) {
  const { rows } = await query(
    `SELECT t.id, t.nombre, t.project_id, p.nombre AS proyecto, t.created_at
       FROM horas_tareas t LEFT JOIN projects p ON p.id = t.project_id
      WHERE t.user_id = $1 AND t.archivada_at IS NULL
      ORDER BY t.nombre, t.id`,
    [userId],
  );
  return rows;
}

export async function crearTarea({ userId, projectId, nombre }) {
  const { rows: [r] } = await query(
    `INSERT INTO horas_tareas (user_id, project_id, nombre) VALUES ($1, $2, $3) RETURNING ${TAREA}`,
    [userId, projectId, nombre],
  );
  return r;
}

export async function cambiarTarea(id, { projectId, nombre }) {
  const { rows: [r] } = await query(
    `UPDATE horas_tareas SET project_id = $2, nombre = $3, updated_at = NOW() WHERE id = $1 RETURNING ${TAREA}`,
    [id, projectId, nombre],
  );
  return r;
}

// ── Tramos ─────────────────────────────────────────────────────────────────
const consultasDeTramo = (correr) => ({
  async porId(id) {
    const { rows: [r] } = await correr('SELECT id, user_id, inicio, fin, abierto FROM horas_tramos WHERE id = $1', [id]);
    return r || null;
  },
  async tarea(id) {
    const { rows: [r] } = await correr(`SELECT ${TAREA} FROM horas_tareas WHERE id = $1`, [id]);
    return r || null;
  },
  async archivarTarea(id) {
    await correr('UPDATE horas_tareas SET archivada_at = NOW(), updated_at = NOW() WHERE id = $1', [id]);
  },
  async insertar(t) {
    await correr(
      `INSERT INTO horas_tramos (id, user_id, equipo_id, project_id, tarea_id, nota, inicio, fin, abierto, tarifa, moneda)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [t.id, t.userId, t.equipoId, t.projectId, t.tareaId, t.nota, t.inicio, t.fin, t.abierto, t.tarifa, t.moneda],
    );
  },
  async actualizar(id, { fin, abierto, nota }) {
    await correr('UPDATE horas_tramos SET fin = $2, abierto = $3, nota = $4, updated_at = NOW() WHERE id = $1',
      [id, fin, abierto, nota]);
  },
});

/**
 * Una transacción con bloqueo por persona: sus envíos van de uno en uno (un
 * reintento que llega a la vez no parece un solape). El solape lo impide la base.
 */
export async function conBloqueoDePersona(userId, fn) {
  const cliente = await getClient();
  try {
    await cliente.query('BEGIN');
    await cliente.query("SELECT pg_advisory_xact_lock(hashtext('horas_tramos'), $1)", [userId]);
    const resultado = await fn(consultasDeTramo((t, p) => cliente.query(t, p)));
    await cliente.query('COMMIT');
    return resultado;
  } catch (err) {
    await cliente.query('ROLLBACK');
    throw err;
  } finally {
    cliente.release();
  }
}

export const tramoPorId = (id) => consultasDeTramo(query).porId(id);

/** Los tramos de una persona que tocan ese intervalo. */
export async function tramosEntre(userId, desde, hasta) {
  const { rows } = await query(
    `SELECT t.id, t.inicio, t.fin, t.abierto, t.nota, t.project_id, p.nombre AS proyecto, t.tarea_id, ta.nombre AS tarea
       FROM horas_tramos t LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN horas_tareas ta ON ta.id = t.tarea_id
      WHERE t.user_id = $1 AND t.fin > $2 AND t.inicio < $3
      ORDER BY t.inicio`,
    [userId, desde, hasta],
  );
  return rows;
}

// ── Tarifa ─────────────────────────────────────────────────────────────────
/** Lo acordado por hora en facturas de colaboradores, por sociedad. */
export async function tarifasDe(userId) {
  const { rows } = await query(
    `SELECT ce.issuer_id, ce.tarifa_hora, ce.moneda
       FROM colaboradores c JOIN colaborador_empresas ce ON ce.colaborador_id = c.id
      WHERE c.user_id = $1 AND c.activo AND ce.tarifa_hora IS NOT NULL`,
    [userId],
  );
  return rows;
}

export async function sociedadDelProyecto(projectId) {
  const { rows: [r] } = await query('SELECT sociedad_emisora_id AS id FROM projects WHERE id = $1', [projectId]);
  return r?.id ?? null;
}

/** Los tramos de todas las personas que tocan ese intervalo (para «Equipo»). */
export async function tramosDeTodos(desde, hasta) {
  const { rows } = await query(
    `SELECT t.user_id, u.nombre AS persona, t.inicio, t.fin, t.tarea_id, ta.nombre AS tarea, p.nombre AS proyecto
       FROM horas_tramos t JOIN users u ON u.id = t.user_id
       LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN horas_tareas ta ON ta.id = t.tarea_id
      WHERE t.fin > $1 AND t.inicio < $2`,
    [desde, hasta],
  );
  return rows;
}

/** Los tramos abiertos que llegan al menos hasta ese momento: quién trabaja ahora. */
export async function tramosAbiertosHasta(limite) {
  const { rows } = await query(
    `SELECT t.user_id, u.nombre, t.inicio, t.fin, ta.nombre AS tarea, p.nombre AS proyecto
       FROM horas_tramos t JOIN users u ON u.id = t.user_id
       LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN horas_tareas ta ON ta.id = t.tarea_id
      WHERE t.abierto AND t.fin >= $1
      ORDER BY u.nombre, t.inicio`,
    [limite],
  );
  return rows;
}

/** Quién usa el contador (o puede por su rol) y quién tiene ajustes propios. */
export async function personasDelContador() {
  const { rows } = await query(
    `SELECT u.id AS user_id, u.nombre, a.capturas, a.cada_min, a.pausa_min, COALESCE(a.conservar, false) AS conservar
       FROM users u LEFT JOIN horas_ajustes a ON a.user_id = u.id
      WHERE u.active = true
        AND (u.role::text IN ('colaborador', 'tutor_redactor') OR a.id IS NOT NULL
             OR EXISTS (SELECT 1 FROM horas_equipos e WHERE e.user_id = u.id))
      ORDER BY u.nombre`,
  );
  return rows;
}

// ── Capturas ───────────────────────────────────────────────────────────────
export async function capturaPorId(id) {
  const { rows: [r] } = await query(
    'SELECT id, user_id, r2_key, imagen_borrada_at FROM horas_capturas WHERE id = $1', [id],
  );
  return r || null;
}

export async function insertarCaptura(c) {
  await query(
    `INSERT INTO horas_capturas (id, tramo_id, user_id, momento, segundos, actividad, programa, r2_key, bytes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (id) DO NOTHING`,
    [c.id, c.tramoId, c.userId, c.momento, c.segundos, c.actividad, c.programa, c.r2Key, c.bytes],
  );
}

export async function capturasDelDia(userId, dia) {
  const { rows } = await query(
    `SELECT id, tramo_id, momento, segundos, actividad, programa,
            (r2_key IS NOT NULL AND imagen_borrada_at IS NULL) AS con_imagen
       FROM horas_capturas
      WHERE user_id = $1 AND (momento AT TIME ZONE 'Europe/Madrid')::date = $2
      ORDER BY momento`,
    [userId, dia],
  );
  return rows;
}

// ── Alcance ────────────────────────────────────────────────────────────────
/** ¿La persona es de alguna de esas sociedades? (por sus campus o como colaboradora) */
export async function personaEnAmbito(userId, ambito) {
  const { rows } = await query(
    `SELECT 1
      WHERE EXISTS (SELECT 1 FROM user_projects up JOIN projects p ON p.id = up.project_id
                     WHERE up.user_id = $1 AND up.active = true AND p.sociedad_emisora_id = ANY($2::int[]))
         OR EXISTS (SELECT 1 FROM colaboradores c JOIN colaborador_empresas ce ON ce.colaborador_id = c.id
                     WHERE c.user_id = $1 AND ce.issuer_id = ANY($2::int[]))`,
    [userId, ambito],
  );
  return rows.length > 0;
}

// ── Ajustes ────────────────────────────────────────────────────────────────
/** La fila general (userId null) o la de una persona. */
export async function ajustesDe(userId) {
  const { rows: [r] } = await query(
    `SELECT ${COLUMNAS_AJUSTES.join(', ')} FROM horas_ajustes WHERE user_id IS NOT DISTINCT FROM $1`, [userId],
  );
  return r || null;
}

/** Cambia solo lo que viene en `cambios`. */
export async function guardarAjustes(userId, cambios, autor) {
  const columnas = COLUMNAS_AJUSTES.filter((c) => cambios[c] !== undefined);
  const valores = columnas.map((c) => cambios[c]);
  await query('INSERT INTO horas_ajustes (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
  await query(
    `UPDATE horas_ajustes SET ${columnas.map((c, i) => `${c} = $${i + 3}, `).join('')}updated_by = $2, updated_at = NOW()
      WHERE user_id IS NOT DISTINCT FROM $1`,
    [userId, autor, ...valores],
  );
}
