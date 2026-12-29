import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { campusDeLaLista, exigirPersonaDeSusCampus } from './user.controller.js';
import { logActivity } from '../auth/auth.model.js';

const toggleSchema = z.object({
  is_available: z.boolean(),
  motivo: z.string().max(500).optional().nullable(),
});

const blockSchema = z.object({
  fecha_inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato fecha: YYYY-MM-DD'),
  fecha_fin: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato fecha: YYYY-MM-DD'),
  motivo: z.string().max(500).optional().nullable(),
}).refine((d) => d.fecha_fin >= d.fecha_inicio, { message: 'fecha_fin debe ser igual o posterior a fecha_inicio' });

const departureSchema = z.object({
  ya_no_trabaja_aqui: z.boolean(),
});

// GET /users/availability
export async function listAvailability(req, res, next) {
  try {
    // La de la gente de sus campus, si la lista de Usuarios se le recorta (Diego, 04/11).
    const campus = await campusDeLaLista(req);
    const { rows } = await query(
      `SELECT u.id, u.nombre, u.email, u.role, u.active, u.is_available,
              u.unavailable_reason, u.unavailable_since,
              u.ya_no_trabaja_aqui, u.ya_no_trabaja_aqui_desde,
              (
                SELECT row_to_json(b) FROM (
                  SELECT id, fecha_inicio, fecha_fin, motivo
                  FROM user_availability_blocks
                  WHERE user_id = u.id AND CURRENT_DATE BETWEEN fecha_inicio AND fecha_fin
                  ORDER BY fecha_inicio ASC LIMIT 1
                ) b
              ) AS bloque_activo,
              (
                SELECT COUNT(*) FROM user_availability_blocks
                WHERE user_id = u.id AND fecha_fin >= CURRENT_DATE
              )::int AS bloques_futuros
       FROM users u
       WHERE u.role IN ('admin', 'gestor', 'lider_equipo', 'superadmin', 'soporte')
         AND ($1::int[] IS NULL OR EXISTS (
               SELECT 1 FROM user_projects up
                WHERE up.user_id = u.id AND up.active AND up.project_id = ANY($1::int[])))
       ORDER BY u.active DESC, u.nombre ASC`,
      [campus]
    );
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

// PATCH /users/:id/availability
export async function setAvailability(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const parsed = toggleSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const { is_available, motivo } = parsed.data;

    // No puede quedar disponible y de baja a la vez (CRM#1401/CRM-ISEIE#1008):
    // reactivar pasa primero por "Deshacer baja".
    if (is_available) {
      const actual = await query('SELECT ya_no_trabaja_aqui FROM users WHERE id = $1', [id]);
      if (actual.rows[0]?.ya_no_trabaja_aqui) {
        throw new AppError('No se puede activar disponibilidad: la cuenta está marcada como que ya no trabaja aquí. Deshaz la baja primero.', 409, 'YA_NO_TRABAJA_AQUI');
      }
    }

    const { rows } = await query(
      `UPDATE users
          SET is_available = $1,
              unavailable_reason = CASE WHEN $1 = false THEN $2 ELSE NULL END,
              unavailable_since  = CASE WHEN $1 = false THEN NOW() ELSE NULL END,
              updated_at = NOW()
        WHERE id = $3
        RETURNING id, nombre, is_available, unavailable_reason, unavailable_since`,
      [is_available, motivo || null, id]
    );
    if (rows.length === 0) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
    res.json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
}

// PATCH /users/:id/ya-no-trabaja
// CRM-ISEIE#1008/CRM#1401: estado propio, independiente de is_available.
// No toca active (el login sigue funcionando) ni unavailable_reason (sigue
// siendo el texto libre de "no recibe prospectos ahora"). Al marcarlo,
// fuerza is_available=false (no puede recibir prospectos y estar de baja a
// la vez); al desmarcarlo, is_available se queda como estaba — que alguien
// decida aparte si ya puede volver al reparto.
export async function setYaNoTrabaja(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const parsed = departureSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');

    const { ya_no_trabaja_aqui } = parsed.data;
    const { rows } = await query(
      `UPDATE users
          SET ya_no_trabaja_aqui = $1,
              ya_no_trabaja_aqui_desde = CASE WHEN $1 = true THEN NOW() ELSE NULL END,
              is_available = CASE WHEN $1 = true THEN false ELSE is_available END,
              updated_at = NOW()
        WHERE id = $2
        RETURNING id, nombre, ya_no_trabaja_aqui, ya_no_trabaja_aqui_desde,
                  is_available, unavailable_reason, unavailable_since`,
      [ya_no_trabaja_aqui, id]
    );
    if (rows.length === 0) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
    try {
      await logActivity(
        req.user.userId,
        'usuario.ya_no_trabaja_aqui',
        { usuario_id: id, nombre: rows[0].nombre, marcado: ya_no_trabaja_aqui },
        req.ip || null
      );
    } catch (err) {
      // El cambio ya está hecho: que falle el registro no debe deshacerlo.
    }
    res.json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
}

// GET /users/ya-no-trabajan
// Sin permiso especial a propósito (como /mis-avisos): cualquier listado la usa
// para pintar el nombre en gris, sin depender de quién tenga users.view.
export async function listYaNoTrabajan(req, res, next) {
  try {
    const { rows } = await query(`SELECT id FROM users WHERE ya_no_trabaja_aqui = true`);
    res.json({ success: true, data: rows.map((r) => r.id) });
  } catch (err) { next(err); }
}

// GET /users/:id/availability-blocks
export async function listBlocks(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirPersonaDeSusCampus(req, id);
    const { rows } = await query(
      `SELECT id, user_id, fecha_inicio, fecha_fin, motivo, created_at,
              (CURRENT_DATE BETWEEN fecha_inicio AND fecha_fin) AS activo
         FROM user_availability_blocks
        WHERE user_id = $1 AND fecha_fin >= CURRENT_DATE - INTERVAL '30 days'
        ORDER BY fecha_inicio DESC`,
      [id]
    );
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

// POST /users/:id/availability-blocks
export async function createBlock(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const parsed = blockSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const { fecha_inicio, fecha_fin, motivo } = parsed.data;

    const { rows } = await query(
      `INSERT INTO user_availability_blocks (user_id, fecha_inicio, fecha_fin, motivo, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, user_id, fecha_inicio, fecha_fin, motivo, created_at`,
      [id, fecha_inicio, fecha_fin, motivo || null, req.user.userId]
    );
    res.status(201).json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
}

// DELETE /users/availability-blocks/:blockId
export async function deleteBlock(req, res, next) {
  try {
    const blockId = parseInt(req.params.blockId);
    if (isNaN(blockId)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const { rowCount } = await query(`DELETE FROM user_availability_blocks WHERE id = $1`, [blockId]);
    if (rowCount === 0) throw new AppError('Bloque no encontrado', 404, 'BLOCK_NOT_FOUND');
    res.json({ success: true });
  } catch (err) { next(err); }
}
