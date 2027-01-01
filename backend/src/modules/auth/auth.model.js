import { query } from '../../shared/config/db.js';

export async function findUserByEmail(email) {
  const { rows } = await query(
    `SELECT u.id, u.nombre, u.email, u.password_hash, u.role, u.active, u.avatar_url,
            u.roles_extra::text[] AS roles_extra,
            u.custom_role_id, u.factura_manager, u.editar_fechas_factura, u.gestor_colaboraciones, u.set_password_token, u.set_password_expires,
            -- Via to_jsonb y no u.usa_mcp: si el codigo llega antes que la migracion 174,
            -- leer la columna directamente romperia el login de todos. Asi vale false.
            COALESCE((to_jsonb(u)->>'usa_mcp')::boolean, false) AS usa_mcp,
            -- La casilla de WhatsApp, igual: null si falta la columna (no se le niega a nadie).
            -- «Mi factura» (CRM#710): si tiene una ficha viva en Facturas de colaboradores
            -- (colaborador o vendedora de la lista). Quien no, no ve la entrada del menú.
            EXISTS (SELECT 1 FROM colaboradores c WHERE c.user_id = u.id
                     AND (c.baja_desde IS NULL OR c.baja_desde > date_trunc('month', NOW() AT TIME ZONE 'Europe/Madrid')::date)) AS factura_propia,
            (to_jsonb(u)->>'usa_whatsapp')::boolean AS usa_whatsapp
     FROM users u
     -- Sin distinguir mayusculas: el formulario de entrada pasa el correo a
     -- minusculas, asi que comparar exacto dejaba FUERA a cualquiera dado de
     -- alta con una mayuscula en su direccion. No podia entrar nunca, y el
     -- mensaje decia «credenciales incorrectas», que no ayuda a descubrirlo.
     WHERE LOWER(u.email) = LOWER($1)`,
    [email]
  );
  return rows[0] || null;
}

export async function findUserById(id) {
  const { rows } = await query(
    `SELECT u.id, u.nombre, u.email, u.role, u.roles_extra::text[] AS roles_extra, u.active, u.avatar_url, u.custom_role_id,
            u.factura_manager, u.editar_fechas_factura, u.gestor_colaboraciones,
            COALESCE((to_jsonb(u)->>'usa_mcp')::boolean, false) AS usa_mcp,
            -- «Mi factura» (CRM#710): si tiene una ficha viva en Facturas de colaboradores
            -- (colaborador o vendedora de la lista). Quien no, no ve la entrada del menú.
            EXISTS (SELECT 1 FROM colaboradores c WHERE c.user_id = u.id
                     AND (c.baja_desde IS NULL OR c.baja_desde > date_trunc('month', NOW() AT TIME ZONE 'Europe/Madrid')::date)) AS factura_propia,
            (to_jsonb(u)->>'usa_whatsapp')::boolean AS usa_whatsapp,
            cr.label AS custom_role_label
     FROM users u
     LEFT JOIN custom_roles cr ON cr.id = u.custom_role_id
     WHERE u.id = $1`,
    [id]
  );
  return rows[0] || null;
}

export async function getUserProjects(userId, role) {
  // SOLO superadmin ve todos los proyectos sin asignación manual (rol global).
  // Para admin/gestor respetamos `user_projects` — un admin lo es de un
  // proyecto concreto, no del CRM entero. (Antes admin caía en la rama de
  // "todos" — bug histórico que rompía el aislamiento de proyectos.)
  if (role === 'superadmin') {
    const { rows } = await query(
      `SELECT p.id, p.nombre, p.slug, p.emoji, p.type, p.webhook_api_key,
              p.modules, p.shortcuts, p.sidebar_labels, p.theme_color,
              p.sociedad_emisora_id, s.razon_social AS sociedad_nombre,
              -- La marca de la EMPRESA, para el menú con una empresa elegida (11/11).
              s.alias AS sociedad_alias, s.logo_url AS sociedad_logo_url,
              (s.logo_key IS NOT NULL) AS sociedad_logo_subido,
              -- Los de pruebas no entran en «Todos» (148); el frontal lo necesita (#346).
              COALESCE(p.es_prueba, false) AS es_prueba
       FROM projects p
       LEFT JOIN invoice_issuers s ON s.id = p.sociedad_emisora_id
       WHERE p.active = true
       ORDER BY s.razon_social NULLS LAST, p.nombre`
    );
    return rows;
  }
  const { rows } = await query(
    `SELECT p.id, p.nombre, p.slug, p.emoji, p.type, p.webhook_api_key,
            p.modules, p.shortcuts, p.sidebar_labels, p.theme_color,
            p.sociedad_emisora_id, s.razon_social AS sociedad_nombre,
              -- La marca de la EMPRESA, para el menú con una empresa elegida (11/11).
              s.alias AS sociedad_alias, s.logo_url AS sociedad_logo_url,
              (s.logo_key IS NOT NULL) AS sociedad_logo_subido,
            COALESCE(p.es_prueba, false) AS es_prueba
     FROM user_projects up
     JOIN projects p ON p.id = up.project_id
     LEFT JOIN invoice_issuers s ON s.id = p.sociedad_emisora_id
     WHERE up.user_id = $1 AND up.active = true AND p.active = true
     ORDER BY s.razon_social NULLS LAST, p.nombre`,
    [userId]
  );
  return rows;
}

export async function updateLastLogin(userId) {
  await query(
    `UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [userId]
  );
}

export async function saveRefreshToken(userId, tokenHash, expiresAt) {
  await query(
    `INSERT INTO user_refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [userId, tokenHash, expiresAt]
  );
}

export async function findRefreshToken(tokenHash) {
  const { rows } = await query(
    `SELECT id, user_id, expires_at, revoked
     FROM user_refresh_tokens
     WHERE token_hash = $1`,
    [tokenHash]
  );
  return rows[0] || null;
}

export async function revokeRefreshToken(tokenHash) {
  await query(
    `UPDATE user_refresh_tokens SET revoked = true WHERE token_hash = $1`,
    [tokenHash]
  );
}

// Al renovar, el token viejo no se corta en el acto: le quedan 30 segundos.
// Sin ese margen, dos pestañas que renuevan a la vez, una recarga doble o un
// corte de red cerraban la sesión (#1216). LEAST: usarlo otra vez dentro del
// margen no lo alarga.
export const MARGEN_ROTACION_SEGUNDOS = 30;

export async function caducarTrasRotacion(tokenHash) {
  await query(
    `UPDATE user_refresh_tokens
        SET expires_at = LEAST(expires_at, NOW() + make_interval(secs => $2))
      WHERE token_hash = $1 AND revoked = false`,
    [tokenHash, MARGEN_ROTACION_SEGUNDOS]
  );
}

// Cerrar sesión corta el token de la cookie y los de esa persona que estén en
// su margen de rotación: el que se acaba de cambiar no puede reabrirla.
export async function revocarAlCerrarSesion(tokenHash) {
  await query(
    `UPDATE user_refresh_tokens t
        SET revoked = true
       FROM user_refresh_tokens actual
      WHERE actual.token_hash = $1
        AND t.user_id = actual.user_id
        AND t.revoked = false
        AND (t.id = actual.id OR t.expires_at <= NOW() + make_interval(secs => $2))`,
    [tokenHash, MARGEN_ROTACION_SEGUNDOS]
  );
}

export async function revokeAllUserTokens(userId) {
  await query(
    `UPDATE user_refresh_tokens SET revoked = true WHERE user_id = $1 AND revoked = false`,
    [userId]
  );
}

export async function findUserBySetPasswordToken(tokenHash) {
  const { rows } = await query(
    `SELECT id, email, nombre, set_password_expires
     FROM users
     WHERE set_password_token = $1 AND active = true`,
    [tokenHash]
  );
  return rows[0] || null;
}

export async function updatePassword(userId, passwordHash) {
  await query(
    `UPDATE users
     SET password_hash = $2,
         set_password_token = NULL,
         set_password_expires = NULL,
         updated_at = NOW()
     WHERE id = $1`,
    [userId, passwordHash]
  );
}

export async function logActivity(userId, action, details, ipAddress) {
  await query(
    `INSERT INTO user_activity_log (user_id, action, details, ip_address)
     VALUES ($1, $2, $3, $4)`,
    [userId, action, details ? JSON.stringify(details) : null, ipAddress]
  );
}

/**
 * El usuario de ese correo, si lo hay y sigue de alta (#37).
 *
 * Solo lo que hace falta para mandarle el enlace. Una baja no recupera
 * contraseña: se le cerro la puerta a proposito y esto seria una rendija.
 * Los roles, para el freno de los tutores (noEscribirATutores()): a un tutor
 * no se le manda el enlace mientras siga puesto.
 */
export async function findActiveUserByEmail(email) {
  const { rows } = await query(
    `SELECT id, email, nombre, role, roles_extra::text[] AS roles_extra
     FROM users
     WHERE LOWER(email) = LOWER($1) AND active = true`,
    [email]
  );
  return rows[0] || null;
}

/**
 * Deja puesto el token del enlace de recuperacion (#37).
 *
 * Es la MISMA pareja de columnas que usa la invitacion del alta, y eso es
 * deliberado: son el mismo camino —un enlace de un solo uso que lleva a
 * `/set-password`— y tener dos juegos de columnas para lo mismo acaba con dos
 * caducidades distintas y una de las dos sin revisar.
 *
 * Al usarse, `updatePassword` las pone a NULL, asi que el enlace muere solo.
 *
 * NO PISA un enlace vigente emitido hace poco: `recienteDesde` es la caducidad
 * a partir de la cual un enlace se considera recien emitido (la caducidad es
 * «emision + 24 h», asi que no hace falta columna nueva). Sin esto, quien conozca
 * el correo de otro podria inundarle el buzon e invalidarle el enlace que tiene
 * pendiente. Va en el propio UPDATE para que dos peticiones a la vez no se cuelen.
 * Devuelve true si lo dejo puesto, false si habia uno reciente y no toco nada.
 */
export async function setRecoveryToken(userId, tokenHash, expires, recienteDesde = null) {
  const { rowCount } = await query(
    `UPDATE users
     SET set_password_token = $2, set_password_expires = $3, updated_at = NOW()
     WHERE id = $1
       AND ($4::timestamptz IS NULL
            OR set_password_token IS NULL
            OR set_password_expires IS NULL
            OR set_password_expires <= $4::timestamptz)`,
    [userId, tokenHash, expires, recienteDesde]
  );
  return rowCount > 0;
}
