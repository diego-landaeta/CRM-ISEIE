import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { guardarMenuFijado } from './menu-fijado.js';

const DEFAULT_VIEW = {
  hidden_sidebar_items: [],
  lead_columns_override: null,
  client_columns_override: null,
  dashboard_widgets: [],
  saved_filters: [],
  table_density: 'comfortable',
  theme_preference: null,
  language: 'es',
};

/**
 * Uno mismo, o el superadmin. Nadie mas.
 *
 * Miraba `actor.id`, y en el testigo no viene con ese nombre: el payload lleva
 * `userId`. Asi que la comparacion nunca se cumplia y todo el que no fuera
 * superadmin recibia un 403 al guardar SUS PROPIAS preferencias. La pantalla
 * ademas se tragaba el fallo, con lo cual el cambio se veia en pantalla y
 * desaparecia al recargar.
 */
function canEdit(actor, targetUserId) {
  return actor.role === 'superadmin' || Number(actor.userId) === Number(targetUserId);
}

export async function getViews(req, res, next) {
  try {
    const userId = parseInt(req.params.id);
    const projectId = req.query.projectId ? parseInt(req.query.projectId) : null;
    if (!canEdit(req.user, userId)) throw new AppError('Solo superadmin o el propio user', 403, 'FORBIDDEN');

    const { rows: globalRows } = await query(
      `SELECT * FROM user_views WHERE user_id = $1 AND project_id IS NULL`, [userId]);
    let projectRow = null;
    if (projectId) {
      const { rows } = await query(
        `SELECT * FROM user_views WHERE user_id = $1 AND project_id = $2`, [userId, projectId]);
      projectRow = rows[0] || null;
    }
    // Merge: project override > global > defaults
    const merged = { ...DEFAULT_VIEW, ...(globalRows[0] || {}), ...(projectRow || {}) };
    res.json({ success: true, data: merged });
  } catch (err) { next(err); }
}

export async function setViews(req, res, next) {
  try {
    const userId = parseInt(req.params.id);
    const projectId = req.body?.projectId ? parseInt(req.body.projectId) : null;
    if (!canEdit(req.user, userId)) throw new AppError('Solo superadmin o el propio user', 403, 'FORBIDDEN');

    const fields = req.body || {};
    // Lo fijado arriba del menú va siempre a la fila global, sin tocar lo demás.
    if (fields.menu_fijado !== undefined) {
      const menu_fijado = await guardarMenuFijado(userId, fields.menu_fijado);
      if (Object.keys(fields).every((k) => k === 'menu_fijado' || k === 'projectId')) {
        return res.json({ success: true, data: { menu_fijado } });
      }
    }
    const allowed = [
      'hidden_sidebar_items', 'lead_columns_override', 'client_columns_override',
      'dashboard_widgets', 'saved_filters', 'table_density', 'theme_preference', 'language',
    ];
    const cols = ['user_id', 'project_id'];
    const values = [userId, projectId];
    let placeholders = ['$1', '$2'];
    let i = 3;
    const updates = [];
    for (const k of allowed) {
      if (fields[k] !== undefined) {
        cols.push(k);
        const isJson = ['hidden_sidebar_items', 'lead_columns_override', 'client_columns_override', 'dashboard_widgets', 'saved_filters'].includes(k);
        if (k === 'hidden_sidebar_items' && Array.isArray(fields[k])) {
          values.push(fields[k]);  // text[]
        } else if (isJson) {
          values.push(JSON.stringify(fields[k]));
        } else {
          values.push(fields[k]);
        }
        placeholders.push(`$${i}`);
        updates.push(`${k} = EXCLUDED.${k}`);
        i++;
      }
    }
    cols.push('updated_at');
    values.push(new Date());
    placeholders.push(`$${i}`);
    updates.push(`updated_at = NOW()`);

    const sql = `INSERT INTO user_views (${cols.join(', ')}) VALUES (${placeholders.join(', ')})
                 ON CONFLICT (user_id, COALESCE(project_id, 0)) DO UPDATE SET ${updates.join(', ')}
                 RETURNING *`;
    const { rows } = await query(sql, values);
    res.json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
}
