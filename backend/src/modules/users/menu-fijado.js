import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';

/*
  Lo que cada persona fija arriba del menú (Diego, 30/12/2026): las direcciones de
  sus pantallas, en orden. Va en `notes`, el campo libre de `user_views`, en su fila
  global (el menú es uno, no uno por campus).
  Es orden, no permiso: el menú solo enseña lo fijado que esa persona ya ve.
*/
const MAXIMO = 40;

const esRuta = (x) => typeof x === 'string' && x.length <= 200 && /^\/(?!\/)[\w\-/]*$/.test(x);

/** La lista tal como se guarda, o un 400 si no son direcciones del CRM. */
export function menuFijadoValido(lista) {
  if (!Array.isArray(lista) || lista.length > MAXIMO || !lista.every(esRuta)) {
    throw new AppError('menu_fijado tiene que ser una lista de direcciones del CRM', 400, 'VALIDATION_ERROR');
  }
  return [...new Set(lista)];
}

/** Nunca tumba la entrada al CRM: sin la tabla o sin fila, nada fijado. */
export async function leerMenuFijado(userId) {
  try {
    const { rows } = await query(
      `SELECT notes->'menu_fijado' AS menu_fijado FROM user_views WHERE user_id = $1 AND project_id IS NULL LIMIT 1`, [userId]);
    const lista = rows?.[0]?.menu_fijado;
    return Array.isArray(lista) ? lista.filter(esRuta) : [];
  } catch {
    return [];
  }
}

export async function guardarMenuFijado(userId, lista) {
  const valida = menuFijadoValido(lista);
  await query(
    `INSERT INTO user_views (user_id, project_id, notes) VALUES ($1, NULL, jsonb_build_object('menu_fijado', $2::jsonb))
     ON CONFLICT (user_id, COALESCE(project_id, 0)) DO UPDATE
       SET notes = (CASE WHEN jsonb_typeof(user_views.notes) = 'object' THEN user_views.notes ELSE '{}'::jsonb END) || EXCLUDED.notes,
           updated_at = NOW()`,
    [userId, JSON.stringify(valida)]);
  return valida;
}
