import { leerMenuFijado } from '../users/menu-fijado.js';
import * as authService from './auth.service.js';
import { alcanceDeLider } from '../../shared/utils/roles.js';
import { sanitizeProjects } from './auth.service.js';
import * as authModel from './auth.model.js';
import * as userService from '../users/user.service.js';
import { AppError } from '../../shared/utils/AppError.js';
import bcrypt from 'bcrypt';
import { query } from '../../shared/config/db.js';
import { loginSchema, setPasswordSchema, changePasswordSchema, updateMyProfileSchema, updateMyEmailSchema, pedirCodigoCorreoSchema, olvidoSchema } from './auth.validation.js';
import { pedirCodigo, confirmarCodigo, codigoFrenadoPara, MENSAJE_FRENADO, MINUTOS as MINUTOS_CODIGO } from '../users/cambio-de-correo.js';
import { sendPasswordResetEmail } from '../../shared/services/brevo.service.js';
import { logger } from '../../shared/utils/logger.js';
import { buildPermissionsMap } from '../permissions/permissions.service.js';
import {
  pluginMoodleActivo, linksPagoActivos, suspensionesMoodleActivas, seguimientoLinksActivo,
  contenidoMoodleActivo, zadarmaActiva, certifexPanelActivo,
} from '../../shared/config/soloEnPruebas.js';
import { monitaskActivo } from '../monitask/interruptor.js';
import { paypalActivo, santanderActivo } from '../cobros-externos/interruptores.js';
import { horasActivas } from '../horas/interruptor.js';

// /api/auth/me devuelve el mapa de `permissions` calculado (rol, rol a medida
// y lo dado a una persona suelta), igual que MultiCRM. `view` sigue vacío: la
// vista por rol del menú no está portada y el frontend cae a la de siempre.

function getClientIp(req) {
  return req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip;
}

// El flag 'secure' obliga a HTTPS — pero estamos sirviendo por HTTP en beta.
// Si NODE_ENV=production fuerza secure=true, el navegador descarta la cookie
// al recargar (no la envía de vuelta sobre HTTP) y el usuario queda deslogueado.
// Solución: COOKIE_SECURE opcional en .env (default false hasta tener HTTPS).
const COOKIE_SECURE = String(process.env.COOKIE_SECURE || '').toLowerCase() === 'true';

function setRefreshCookie(res, refreshToken, expiryDays) {
  res.cookie('refreshToken', refreshToken, {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: 'lax',  // 'lax' funciona sobre HTTP; 'strict' a veces lo bloquea al refrescar
    maxAge: expiryDays * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

function clearRefreshCookie(res) {
  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: 'lax',
    path: '/',
  });
}

export async function login(req, res, next) {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }

    const { email, password } = parsed.data;
    const ip = getClientIp(req);

    const result = await authService.login(email, password, ip);

    setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiryDays);

    res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        user: result.user,
        projects: result.projects,
        activeProjectId: result.activeProjectId,
        permissions: result.permissions,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function refresh(req, res, next) {
  try {
    const refreshToken = req.cookies?.refreshToken;
    if (!refreshToken) {
      throw new AppError('Refresh token no encontrado', 401, 'REFRESH_REQUIRED');
    }

    const result = await authService.refresh(refreshToken);

    setRefreshCookie(res, result.refreshToken, result.refreshTokenExpiryDays);

    res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        user: result.user,
        projects: result.projects,
        activeProjectId: result.activeProjectId,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function logout(req, res, next) {
  try {
    const refreshToken = req.cookies?.refreshToken;
    const userId = req.user?.userId;
    const ip = getClientIp(req);

    await authService.logout(refreshToken, userId, ip);
    clearRefreshCookie(res);

    res.json({ success: true, data: { message: 'Sesión cerrada' } });
  } catch (err) {
    next(err);
  }
}

export async function setPassword(req, res, next) {
  try {
    const parsed = setPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }

    const { token, password } = parsed.data;
    const result = await authService.setPassword(token, password);

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function changePassword(req, res, next) {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const { currentPassword, newPassword } = parsed.data;
    const userId = req.user.userId;

    const { rows } = await query('SELECT password_hash FROM users WHERE id = $1', [userId]);
    if (!rows[0]) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
    // Sin contraseña puesta (alta sin clave), bcrypt reventaba con un 500 (MultiCRM 86c5be82).
    const ok = rows[0].password_hash ? await bcrypt.compare(currentPassword, rows[0].password_hash) : false;
    // 400 y no 401: un 401 hace que la pantalla intente renovar la sesion,
    // cuando lo unico que ha pasado es que la contraseña actual no es esa.
    if (!ok) throw new AppError('La contraseña actual no es correcta', 400, 'INVALID_CURRENT_PASSWORD');

    const newHash = await bcrypt.hash(newPassword, 12);
    await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [newHash, userId]);
    // Queda anotado en el registro, como cuando lo cambia otra persona
    // (`usuario.cambiar_contrasena`). Nunca la contraseña: solo que la cambió
    // ella misma. Si apuntarlo falla, la contraseña ya está cambiada: no se
    // contesta un 500 por eso (se avisa en el log).
    try {
      await authModel.logActivity(userId, 'password_changed', { propia: true }, req.ip);
    } catch (err) {
      logger.warn({ err: err.message, userId }, 'change-password: no se pudo anotar en user_activity_log');
    }

    res.json({ success: true, data: { message: 'Contraseña actualizada' } });
  } catch (err) { next(err); }
}

export async function updateMyProfile(req, res, next) {
  try {
    const parsed = updateMyProfileSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const userId = req.user.userId;

    await query('UPDATE users SET nombre = $1, updated_at = NOW() WHERE id = $2', [parsed.data.nombre, userId]);
    const { rows } = await query(
      'SELECT id, nombre, email, role, active, avatar_url FROM users WHERE id = $1',
      [userId]
    );
    await authModel.logActivity(userId, 'update_profile', null, req.ip);
    res.json({ success: true, data: { user: rows[0] } });
  } catch (err) { next(err); }
}

export async function me(req, res, next) {
  try {
    const user = await authModel.findUserById(req.user.userId);

    if (!user) {
      throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
    }

    // Los permisos NO pueden tumbar /me: si fallan, la pantalla se queda con
    // la tabla del rol, que es lo que tenia hasta ahora.
    const [projects, permissions, equipo, menu_fijado] = await Promise.all([
      authModel.getUserProjects(user.id, user.role),
      buildPermissionsMap(user.id, user.role, user.custom_role_id, user.roles_extra)
        .catch(() => ({})),
      // El equipo comercial que lleva (QA del 09/11/2026): con él, la pantalla
      // le ofrece en los desplegables solo a su gestoras y esconde lo que el
      // servidor le niega (corregir, abonar, borrar facturas…). Tampoco puede
      // tumbar /me: sin él, la pantalla se queda como estaba.
      alcanceDeLider(req.user).catch(() => null),
      leerMenuFijado(user.id),
    ]);

    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          nombre: user.nombre,
          email: user.email,
          role: user.role,
          // Los roles de mas, para que la pantalla sepa que puede.
          roles_extra: user.roles_extra || [],
          avatar_url: user.avatar_url,
          custom_role_id: user.custom_role_id,
          custom_role_label: user.custom_role_label,
          factura_manager: !!user.factura_manager,
          gestor_colaboraciones: !!user.gestor_colaboraciones,
          editar_fechas_factura: !!user.editar_fechas_factura,
          usa_mcp: !!user.usa_mcp,
          // Para que la pantalla no pregunte por WhatsApp a quien lo tiene
          // apagado (QA de Diego, 22/10, punto 8). null = sin la columna.
          usa_whatsapp: user.usa_whatsapp ?? null,
          // «Mi factura» (CRM-ISEIE#422): con ficha viva en Facturas de colaboradores.
          factura_propia: !!user.factura_propia,
          lleva_equipo: Boolean(equipo),
          // Mientras siga el freno de tutores, a un tutor no le sale el código
          // para cambiar su correo (#197; Diego, 06/11, en CRM#688): la pantalla
          // lo explica de entrada en vez de pedirle la contraseña para nada.
          correo_propio_frenado: codigoFrenadoPara(user) ? MENSAJE_FRENADO : null,
          // Lo que el SERVIDOR tiene encendido, no la persona (como `funciones.links_pago`
          // en MultiCRM). Va aquí porque es lo que el frontal ya guarda al entrar.
          funciones: {
            // El plugin del CRM en Moodle (#517, gemela de MultiCRM #850): lo mismo que
            // decide qué rutas se montan (PLUGIN_MOODLE_EN_PRODUCCION). El frontal lo lee de
            // aquí y no de la compilación: para encenderlo en producción basta con el `.env`.
            plugin_moodle: pluginMoodleActivo(),
            // Subir contenido a los módulos de Moodle (tutoras redactoras, plugin 1.19.0, gemela
            // de CRM#1514): CONTENIDO_MOODLE_EN_PRODUCCION y, como todo lo que escribe en Moodle,
            // el plugin.
            contenido_moodle: contenidoMoodleActivo() && pluginMoodleActivo(),
            // Los links de pago (#407, gemela de CRM#680): la pantalla los enseña solo si
            // aquí dice que sí: en producción, con LINKS_PAGO_EN_PRODUCCION=1; en /staging y
            // en local, siempre. Quién los usa lo dicen después los permisos `links_pago.*`.
            links_pago: linksPagoActivos(),
            // Las suspensiones de Moodle en la ficha (gemela de CRM#531), con
            // SUSPENSIONES_MOODLE_EN_PRODUCCION.
            suspensiones_moodle: suspensionesMoodleActivas(),
            // Los recordatorios al alumno de un link sin pagar (LINKS_PAGO_SEGUIMIENTO_EN_PRODUCCION,
            // gemela de MultiCRM): «Crear link» y la venta dicen si al alumno se le recordará
            // cada cuota o hay que mandársela (24/11).
            recordatorios_links: seguimientoLinksActivo(),
            // Monitask (gemela de CRM#236): MONITASK_ACTIVO. Con él apagado, el menú no
            // enseña «Actividad» y la pantalla y la tarjeta no piden /monitask/estado
            // (contestaría 404 y llenaba el registro de «Peticion rechazada»).
            monitask: monitaskActivo(),
            // «PayPal y banco» (#838, gemela de CRM#1205): sale en el menú con cualquiera de los dos encendido.
            cobros_externos: paypalActivo() || santanderActivo(),
            // Control de horas propio (#1329): HORAS_ACTIVO. Apagado, ni la entrada «Horas».
            horas: horasActivas(),
            // Zadarma (gemela de CRM#137): ZADARMA_EN_PRODUCCION. Apagado, ni la tarjeta de
            // Integraciones ni el bloque de Reportes; los botones de llamar tampoco salen,
            // porque /zadarma/estado contesta 404.
            zadarma: zadarmaActiva(),
            // El panel de Certifex (#892, gemela de CRM#1278): el frontal lo lee de
            // aquí y no de VITE_CERTIFEX_PANEL (al compilar).
            certifex_panel: certifexPanelActivo(),
          },
        },
        permissions,
        // null = sin recorte por equipo; si lleva uno, [ella, ...sus gestoras].
        alcance_comercial: equipo,
        // Lo que esta persona ha fijado arriba del menú.
        view: { menu_fijado },
        projects: sanitizeProjects(projects, user.role),
      },
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/auth/me/email/codigo — paso 1 del correo propio (#197, gemela de
 * CRM#211): con la contraseña actual, manda un código de 6 cifras a la
 * dirección NUEVA. Todavía no cambia nada. A un tutor, mientras siga el freno,
 * no le sale: 200 con `frenado` y el motivo, sin error (Diego, 06/11).
 */
export async function pedirCodigoMiCorreo(req, res, next) {
  try {
    const parsed = pedirCodigoCorreoSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400, 'VALIDATION_ERROR');
    const userId = req.user.userId;
    const { rows: [yo] } = await query('SELECT password_hash FROM users WHERE id = $1', [userId]);
    if (!yo) throw new AppError('Usuario no encontrado', 404, 'NOT_FOUND');
    const ok = yo.password_hash ? await bcrypt.compare(parsed.data.password, yo.password_hash) : false;
    // 400 y no 401, como en el cambio de contraseña: un 401 haría renovar la sesión.
    if (!ok) throw new AppError('La contraseña actual no es correcta', 400, 'INVALID_CURRENT_PASSWORD');
    const r = await pedirCodigo({ userId, emailNuevo: parsed.data.email, porUserId: userId, ip: getClientIp(req) });
    res.json({ success: true, data: {
      email: r.email, expira_at: r.expira_at, enviado: r.enviado, minutos: MINUTOS_CODIGO,
      ...(r.frenado ? { frenado: true, motivo: r.motivo } : {}),
    } });
  } catch (err) { next(err); }
}

/**
 * PATCH /api/auth/me/email — paso 2 (#197): con el código que llegó a la
 * dirección nueva, el correo cambia. Antes cambiaba sin comprobar nada (#246).
 * Es la credencial: al cambiarlo se revocan sus sesiones y tiene que volver a
 * entrar con el nuevo. Si tiene ficha de tutor se avisa a administración,
 * porque es el correo de la factura de su comisión.
 */
export async function updateMyEmail(req, res, next) {
  try {
    // Quién puede: la ruta pide «Cambiar su correo» (#423; #197: todos los roles).
    const parsed = updateMyEmailSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.issues[0].message, 400, 'VALIDATION_ERROR');
    const userId = req.user.userId;
    // `es_tutor`: por la ficha de tutor y no por el rol (#423).
    const { rows: [yo] } = await query(
      `SELECT nombre, email, EXISTS (SELECT 1 FROM tutor_profiles tp WHERE tp.user_id = users.id) AS es_tutor
         FROM users WHERE id = $1`, [userId]);
    if (!yo) throw new AppError('Usuario no encontrado', 404, 'NOT_FOUND');
    const r = await confirmarCodigo({ userId, codigo: parsed.data.codigo, porUserId: userId, ip: getClientIp(req) });
    if (r.cambiado && yo.es_tutor) {
      await userService.avisarCorreoDeTutorCambiado({ tutorId: userId, nombre: yo.nombre, de: yo.email, a: r.email })
        .catch(() => {});
    }
    res.json({ success: true, data: { email: r.email, cambiado: r.cambiado, hayQueVolverAEntrar: r.cambiado } });
  } catch (err) { next(err); }
}

/**
 * POST /api/auth/forgot-password — «he olvidado la contraseña» (#37).
 *
 * LA RESPUESTA ES SIEMPRE LA MISMA, exista el correo o no. Es el punto del
 * ticket que no se puede negociar: «que no diga si el correo existe o no — si
 * lo dice, sirve para averiguar quien trabaja aqui».
 *
 * Eso obliga a mas de lo que parece:
 *
 *   - mismo cuerpo y mismo 200 en los dos casos;
 *   - el envio del correo va SIN esperar y su fallo no toca la respuesta, que
 *     si no, tardar mas o dar error ya distingue un correo real de uno que no
 *     lo es. Un cronometro es tan buen delator como un 404.
 */
export async function forgotPassword(req, res, next) {
  try {
    const parsed = olvidoSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }

    const baseUrl = process.env.CRM_BASE_URL || 'http://localhost:5173/crm';

    // TODO EL TRABAJO VA SIN ESPERAR, no solo el correo. Con un correo que
    // existe hay que buscar, guardar el token y apuntar el registro; con uno
    // que no, nada de eso. Si se esperara aqui, la diferencia de tiempo
    // delataria la cuenta igual que lo haria un 404: un cronometro basta.
    // La respuesta sale a la vez en los dos casos y lo demas pasa detras.
    authService.pedirRecuperacion(parsed.data.email, baseUrl)
      .then((pedido) => {
        if (!pedido) return null;
        return sendPasswordResetEmail({
          nombre: pedido.user.nombre,
          email: pedido.user.email,
          setPasswordToken: pedido.rawToken,
          baseUrl: pedido.baseUrl,
        }).then((r) => {
          if (r.sent) logger.info({ userId: pedido.user.id }, 'Correo de recuperacion enviado');
          else logger.warn({ userId: pedido.user.id, reason: r.reason }, 'Correo de recuperacion NO enviado');
        });
      })
      .catch((err) => logger.error({ err: err.message }, 'Recuperacion de contraseña: error'));

    res.json({
      success: true,
      data: {
        message: 'Si ese correo tiene una cuenta activa, le llegará un enlace para poner una contraseña nueva.',
      },
    });
  } catch (err) {
    next(err);
  }
}
