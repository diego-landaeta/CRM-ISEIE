import crypto from 'crypto';
import * as mcpModel from '../mcp/mcp.model.js';
import bcrypt from 'bcrypt';
import { AppError } from '../../shared/utils/AppError.js';
import * as userModel from './user.model.js';
import * as empresas from './user.empresas.js';
import { puedeTenerEmpresa } from './user.validation.js';
import { comoLista } from '../../shared/utils/roles.js';
import { revokeAllUserTokens, logActivity } from '../auth/auth.model.js';
import { sendWelcomeUserEmail, sendCorreoCambiadoEmail, sendEmail } from '../../shared/services/brevo.service.js';
import { notifyUsers } from '../notifications/notifications.service.js';
import { marcaDeLaPersona, remitenteDe } from '../../shared/services/marca.service.js';

// A LOS TUTORES NO SE LES MANDA NADA. TODAVIA NO.
//
// Diego, 15/09/2026: «quita esa opcion, que nadie reciba nada aun. NO SE PUEDEN
// ENVIAR LOS CORREOS A TUTORES NI NADA DE ESO».
//
// Paso esto: Vanessa dio de alta a Cristina Garcia Torres como tutora del Master
// en Medicina Nuclear, el CRM le mando el correo de Brevo con el enlace para
// poner contraseña, y a ella le salia «required» y no podia entrar. O sea que el
// correo sale solo, llega a una persona de fuera, y encima el enlace no funciona.
//
// El aviso se corta AQUI y no en la pantalla del alta a proposito: hay dos
// caminos que llegan a este envio --crear el tutor y cambiarle el correo con la
// casilla de reenviar-- y taparlos de uno en uno es como se escapa el tercero.
//
// Para que un tutor entre mientras tanto: darle contraseña al crearlo, o desde
// «Cambiar contraseña» en su ficha. Eso no manda ningun correo.
// La constante vive en shared/config/frenoTutores.js desde el 01/10.
import { NO_ESCRIBIR_A_TUTORES } from '../../shared/config/frenoTutores.js';
import { logger } from '../../shared/utils/logger.js';
import { query } from '../../shared/config/db.js';
import * as P from '../../shared/services/email-plantilla.service.js';

const BCRYPT_ROUNDS = 12;
const SET_PASSWORD_EXPIRY_HOURS = 24;

/**
 * Cambiar el correo de un usuario.
 *
 * Es la CREDENCIAL, no un dato de contacto: en cuanto se cambia, con el viejo ya
 * no se entra. Por eso existe `reenviarEnlace`, que emite un token nuevo y manda
 * el correo de siempre a la direccion nueva.
 *
 * Nace por los tutores: 39 de 45 tenian una direccion construida a partir de su
 * nombre —«Albertoj@iseie.com»— que no existe, asi que el enlace de bienvenida
 * no llego a nadie y ninguno de ellos habia entrado jamas.
 */
export async function cambiarCorreo(id, email, { reenviarEnlace = false, porUserId = null, ip = null, rolFinal = null, rolAntes = null } = {}) {
  const { user, nuevo, mismo } = await comprobarCambioDeCorreo(id, email, { porUserId });
  if (mismo) return { cambiado: false, email: user.email };

  // Si se va a reenviar el enlace, el token se emite en la MISMA operacion que
  // el cambio: si se hicieran por separado y fallara el segundo, el usuario se
  // quedaria con un correo nuevo y sin forma de entrar.
  let rawToken = null;
  if (reenviarEnlace) {
    rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expires = new Date();
    expires.setHours(expires.getHours() + SET_PASSWORD_EXPIRY_HOURS);
    await query(
      `UPDATE users SET email = $1, set_password_token = $2, set_password_expires = $3,
              updated_at = NOW() WHERE id = $4`,
      [nuevo, tokenHash, expires, id]
    );
  } else {
    // El enlace de «poner contraseña» que hubiera pendiente se anula (#262): se
    // mando a la direccion vieja, y el aviso de abajo le dice a ese buzon cual es
    // la nueva. Con las dos cosas, quien tenga el buzon viejo entraria.
    await query(
      `UPDATE users SET email = $1, set_password_token = NULL, set_password_expires = NULL,
              updated_at = NOW() WHERE id = $2`,
      [nuevo, id]
    );
  }

  // LA FICHA DE COLABORADOR SIGUE AL CORREO DE ACCESO (30/11). Ángel José (ISEIE)
  // y Paola (360) cambiaron el correo con el que entran y su ficha de
  // colaborador se quedó con el viejo: el enlace mensual «Tu factura de
  // noviembre» se fue a un buzón que ya no miran. Solo se cambia si la ficha
  // tenía el MISMO correo que el acceso viejo: si alguien puso a propósito otro
  // para facturar, se respeta.
  try {
    await query(
      `UPDATE colaboradores SET email = $1, updated_at = NOW()
        WHERE user_id = $2 AND LOWER(COALESCE(email, '')) = LOWER($3)`,
      [nuevo, id, user.email]);
  } catch (err) {
    logger.error({ err: err.message, userId: id }, 'No se pudo poner el correo nuevo en la ficha de colaborador');
  }

  // Un código pendiente para otra dirección ya no vale (#197, revisión de Diego
  // en CRM#688): si no, al meterlo después desharía este cambio (el superadmin le
  // pone Y y luego su código de X le devuelve a X). Si el cambio viene de un
  // código, su petición ya está confirmada y esto no la toca.
  // Sin la tabla (backend desplegado antes que la migración 348) no hay nada que
  // anular: el cambio del superadmin no se puede romper por eso.
  await query(`UPDATE cambios_de_correo SET anulado_at = NOW()
                WHERE user_id = $1 AND confirmado_at IS NULL AND anulado_at IS NULL`, [id])
    .catch((err) => {
      if (err?.code !== '42P01') throw err;
      logger.warn({ userId: id }, 'cambios_de_correo no existe: falta la migración 348');
    });

  // La credencial ha cambiado: se revocan sus refresh tokens. OJO, no cierra
  // nada al momento (#262): el JWT de acceso vale hasta que caduca (8 h) y sus
  // URL del MCP siguen vivas. Los textos de las pantallas dicen eso, no más.
  try { await revokeAllUserTokens(id); } catch { /* no bloqueante */ }

  logger.info({ userId: id, de: user.email, a: nuevo, reenviarEnlace }, 'Correo de usuario cambiado');
  await anotarCambio(porUserId, 'usuario.cambiar_correo', { usuario_id: id, nombre: user.nombre, de: user.email, a: nuevo }, ip);

  // Aviso a la dirección VIEJA (#246): si no lo esperaba, así se entera. No se
  // espera a que salga: un fallo del correo no puede deshacer el cambio. A un
  // tutor, nada mientras siga el freno (Diego, #246: «el correo a la dirección
  // vieja tiene que pasar por NO_ESCRIBIR_A_TUTORES»).
  // Tutor ANTES o DESPUES de este guardado (#262): si en la misma edicion se le
  // pasa a tutor, el freno tiene que valer igual. `rolAntes` hace falta porque
  // desde Usuarios el correo va al final, con el rol nuevo ya guardado.
  const esTutor = [user.role, rolFinal, rolAntes].includes('tutor');
  if (NO_ESCRIBIR_A_TUTORES && esTutor) {
    logger.warn({ userId: id }, 'correo de tutor cambiado SIN avisar a la dirección vieja: los avisos a tutores estan cortados (15/09)');
  } else {
    sendCorreoCambiadoEmail({ nombre: user.nombre, de: user.email, a: nuevo })
      .then((r) => logger.info({ userId: id, enviado: r.sent, motivo: r.reason }, 'Aviso de correo cambiado a la direccion vieja'))
      .catch((err) => logger.error({ err: err.message, userId: id }, 'Fallo avisando a la direccion vieja'));
  }

  if (rawToken && NO_ESCRIBIR_A_TUTORES && esTutor) {
    logger.warn({ userId: id, email: nuevo },
      'correo de tutor cambiado SIN reenviar el enlace: los avisos a tutores estan cortados (15/09)');
  } else if (rawToken) {
    const baseUrl = process.env.CRM_BASE_URL || 'http://localhost:5173/crm';
    sendWelcomeUserEmail({ nombre: user.nombre, email: nuevo, setPasswordToken: rawToken, baseUrl })
      .then((r) => logger.info({ userId: id, enviado: r.sent, motivo: r.reason }, 'Enlace reenviado'))
      .catch((err) => logger.error({ err: err.message, userId: id }, 'Fallo reenviando el enlace'));
  }

  return { cambiado: true, email: nuevo, enlaceReenviado: Boolean(rawToken) };
}

/**
 * Lo que puede hacer que un cambio de correo no se haga (404, 403, 409), SIN
 * cambiar nada. Desde Usuarios se llama antes de guardar el resto (#262): así,
 * si el correo no vale, no se guarda nada, y si lo que falla es el resto, el
 * correo tampoco ha cambiado.
 */
export async function comprobarCambioDeCorreo(id, email, { porUserId = null } = {}) {
  const nuevo = String(email).trim().toLowerCase();
  const user = await userModel.findById(id);
  if (!user) throw new AppError('Usuario no encontrado', 404, 'NOT_FOUND');
  // El de un super admin, solo otro super admin (Diego, 09/10, #246: «sí»). Hasta
  // entonces no se podía nunca (#248). Se mira quién lo pide en la base, no en el
  // token: así vale igual desde Usuarios, desde Tutores o desde «Mi perfil».
  if (user.role === 'superadmin') {
    const quien = porUserId ? await userModel.findById(porUserId) : null;
    if (quien?.role !== 'superadmin') {
      throw new AppError('Solo otro superadmin puede cambiar el correo de un superadmin', 403, 'CANNOT_EDIT_SUPERADMIN');
    }
  }
  if (String(user.email).toLowerCase() === nuevo) return { user, nuevo, mismo: true };

  const otro = await userModel.findByEmail(nuevo);
  if (otro && otro.id !== id) {
    throw new AppError('Ese correo ya lo usa otro usuario', 409, 'EMAIL_EXISTS');
  }
  return { user, nuevo, mismo: false };
}

/**
 * Un tutor ha cambiado su correo desde «Mi perfil» (#246, Diego 09/10: «sí, y debe
 * mandar notificación»). Es el correo al que va la factura de su comisión, así que
 * se avisa a administración: los superadmin y los admin de algún campus del tutor,
 * en la campanita y por correo. Al tutor no se le escribe mientras siga el freno
 * (NO_ESCRIBIR_A_TUTORES); a administración, sí.
 */
export async function avisarCorreoDeTutorCambiado({ tutorId, nombre, de, a }) {
  const { rows: gente } = await query(
    `SELECT u.id, u.email, u.nombre FROM users u
      WHERE u.active AND u.email IS NOT NULL
        AND (u.role = 'superadmin'
          OR (u.role = 'admin' AND EXISTS (
                SELECT 1 FROM user_projects mio JOIN user_projects suyo ON suyo.project_id = mio.project_id
                 WHERE mio.user_id = u.id AND suyo.user_id = $1)))`,
    [tutorId]
  );
  if (!gente.length) return { avisados: 0 };
  const titulo = `El tutor ${nombre} cambió su correo`;
  const texto = `De ${de} a ${a}. Es el correo de la factura de su comisión.`;
  await notifyUsers({
    targetUserIds: gente.map((g) => g.id), type: 'tutor_correo_cambiado', title: titulo, message: texto,
    link_path: '/tutores', metadata: { tutor_id: tutorId, de, a }, triggered_by_user_id: tutorId,
  });
  // Con la plantilla común y la marca del tutor (Diego, 10/10: «cada correo
  // con un formato completo y lindo, y con el branding»). La de su campus si es
  // uno; si son varios de una empresa, la de la EMPRESA (11/11), y no la del
  // primero con remitente, que en CEDIA era Fono Aprende.
  const marca = await marcaDeLaPersona({ userId: tutorId }).catch(() => null);
  for (const g of gente) {
    const { htmlContent, textContent } = P.correo({
      proyecto: marca || {},
      titulo: titulo,
      saludo: g.nombre,
      resumen: `De ${de} a ${a}`,
      bloques: [
        P.parrafo(`El tutor <strong>${P.esc(nombre)}</strong> ha cambiado su correo desde «Mi perfil».`),
        P.nota(`Antes: <strong>${P.esc(de)}</strong><br>Ahora: <strong>${P.esc(a)}</strong>`),
        P.parrafo('Es el correo al que va la factura de su comisión. Si no os cuadra, revisadlo en Tutores.'),
        P.boton({ texto: 'Abrir Tutores', url: P.enlace('/tutores') }),
      ],
    });
    sendEmail({
      to: g.email, subject: titulo, htmlContent, textContent, ...remitenteDe(marca),
      tags: ['tutor-correo-cambiado'],
      clave: `tutor-correo-${tutorId}-${g.id}-${a}`,
    }).catch((err) => logger.error({ err: err.message, a: g.id }, 'Fallo avisando del correo de tutor cambiado'));
  }
  logger.info({ tutorId, avisados: gente.length }, 'Correo de tutor cambiado: avisada administración');
  return { avisados: gente.length };
}

export async function list(filters) {
  return await userModel.findAll(filters);
}

export async function getById(id) {
  const user = await userModel.findById(id);
  if (!user) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');

  const projects = await userModel.getUserProjects(id);
  const empresa_ids = await empresas.empresasDelUsuario(id);
  return { ...user, projects, empresa_ids };
}

export async function create({ nombre, email, role, roles_extra, projectIds, projects, empresaIds }, { porUserId = null, alCrear = null } = {}) {
  const existing = await userModel.findByEmail(email);
  if (existing) throw new AppError('Ya existe un usuario con ese email', 409, 'EMAIL_EXISTS');
  // La empresa entera (#220): que exista y que la migracion este, ANTES de
  // crear nada. El esquema ya ha comprobado que solo la lleva un admin.
  const empresaIdsOk = empresaIds?.length ? empresaIds : [];
  await empresas.comprobarEmpresas(empresaIdsOk);

  // Password temporal (el usuario lo cambiara via set-password)
  const tempPassword = crypto.randomBytes(16).toString('hex');
  const passwordHash = await bcrypt.hash(tempPassword, BCRYPT_ROUNDS);

  // Token para set-password
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

  const expires = new Date();
  expires.setHours(expires.getHours() + SET_PASSWORD_EXPIRY_HOURS);

  const user = await userModel.create({
    nombre,
    email,
    passwordHash,
    role,
    roles_extra,
    projectIds,
    projects,
    empresaIds: empresaIdsOk,
    porUserId,
    setPasswordToken: tokenHash,
    setPasswordExpires: expires,
  });

  // #694: lo que va con el alta (sus excepciones), ANTES del correo de
  // bienvenida. Si falla, la persona recién creada se borra: ni queda a medias
  // ni le llega un correo de una cuenta que no existe.
  if (alCrear) {
    try {
      await alCrear(user);
    } catch (err) {
      await query('DELETE FROM user_projects WHERE user_id = $1', [user.id]).catch(() => {});
      await query('DELETE FROM users WHERE id = $1', [user.id])
        .catch((e) => logger.error({ err: e.message, userId: user.id }, 'No se pudo deshacer un alta a medias'));
      throw err;
    }
  }

  const userProjects = await userModel.getUserProjects(user.id);
  const empresa_ids = await empresas.empresasDelUsuario(user.id);

  // Envio de email Brevo (async - no bloquea la respuesta)
  const baseUrl = process.env.CRM_BASE_URL || 'http://localhost:5173/crm';
  if (NO_ESCRIBIR_A_TUTORES && role === 'tutor') {
    logger.warn({ userId: user.id, email: user.email },
      'tutor dado de alta SIN correo de bienvenida: los avisos a tutores estan cortados (15/09)');
  } else {
  sendWelcomeUserEmail({ nombre: user.nombre, email: user.email, setPasswordToken: rawToken, baseUrl })
    .then((r) => {
      if (r.sent) logger.info({ userId: user.id, messageId: r.messageId }, 'Welcome email enviado');
      else logger.warn({ userId: user.id, reason: r.reason }, 'Welcome email NO enviado');
    })
    .catch((err) => logger.error({ err: err.message, userId: user.id }, 'Welcome email error'));
  }

  // Retorna el token raw en respuesta para test/desarrollo
  return { ...user, projects: userProjects, empresa_ids, setPasswordToken: rawToken };
}

export async function update(id, data, { porUserId = null } = {}) {
  const user = await userModel.findById(id);
  if (!user) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');

  if (user.role === 'superadmin') {
    throw new AppError('No se puede editar al superadmin', 403, 'CANNOT_EDIT_SUPERADMIN');
  }

  // Las empresas enteras (#220). Solo para un admin —contra el rol con el que
  // se va a quedar, no el que tenia—. Quitarlas todas sin la migracion
  // aplicada no es un error: no habia nada que quitar.
  const cambios = { ...data };
  if (cambios.empresaIds?.length) {
    // El admin (con sus campus) y el colaborador (solo la empresa, para Tareas).
    const rolFinal = cambios.role ?? user.role;
    const extra = comoLista(cambios.roles_extra ?? user.roles_extra ?? []);
    if (rolFinal !== 'admin' && !puedeTenerEmpresa(rolFinal, extra)) {
      throw new AppError('Solo un admin o un colaborador pueden tener una empresa entera', 400, 'VALIDATION_ERROR');
    }
    await empresas.comprobarEmpresas(cambios.empresaIds);
  } else if (cambios.empresaIds !== undefined && !(await empresas.existeTablaEmpresas())) {
    delete cambios.empresaIds;
  }

  const updated = await userModel.update(id, { ...cambios, porUserId });
  const projects = await userModel.getUserProjects(id);
  const empresa_ids = await empresas.empresasDelUsuario(id);
  return { ...updated, projects, empresa_ids };
}

export async function setPassword(id, password, { porUserId = null, ip = null } = {}) {
  const user = await userModel.findById(id);
  if (!user) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
  // La de un superadmin, solo otro superadmin: la misma regla que su correo
  // (#246). Hasta el 26/10 no se podía nunca; desde que Diego es superadmin con
  // soporte (#423), sin esto nadie podría ponerle contraseña como hasta ahora.
  if (user.role === 'superadmin') {
    const quien = porUserId ? await userModel.findById(porUserId) : null;
    if (quien?.role !== 'superadmin' || Number(quien.id) === Number(id)) {
      throw new AppError('La contraseña de un superadmin solo la cambia otro superadmin', 403, 'CANNOT_EDIT_SUPERADMIN');
    }
  }
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  await userModel.setPasswordHash(id, passwordHash);
  // Cierra sesiones activas: obliga a entrar con la nueva contraseña.
  await revokeAllUserTokens(id);
  // Quién y a quién; la contraseña, nunca.
  await anotarCambio(porUserId, 'usuario.cambiar_contrasena', { usuario_id: id, nombre: user.nombre }, ip);
  return { id };
}

/**
 * Deja escrito en el registro de actividad quién cambió el correo o la
 * contraseña de otro, cuándo, y el correo anterior y el nuevo (#248). Va a
 * `user_activity_log`, el mismo registro que el resto («Registro» → usuario),
 * con quien lo hizo en `user_id` y a quién en `details.usuario_id`.
 *
 * El cambio ya está hecho cuando se llega aquí: si el registro falla, se avisa
 * en el log del servidor pero no se deshace — volver al correo viejo sería peor.
 */
async function anotarCambio(porUserId, action, details, ip) {
  if (!porUserId) return;
  try {
    await logActivity(porUserId, action, details, ip || null);
  } catch (err) {
    logger.error({ err: err.message, porUserId, action, details }, 'No se pudo anotar el cambio en el registro');
  }
}

/** Antes de cambiar un correo: si la persona recibe prospectos, avisar de Make (#248). */
export async function avisoCambioCorreo(id) {
  const aviso = await userModel.avisoCambioCorreo(id);
  if (!aviso) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
  return aviso;
}

/** Un prospecto que sigue abierto: ni venta cerrada ni descartado (como «Sin gestora» de Prospectos). */
const ABIERTO = `status NOT IN ('convertido', 'no_interesado')`;

export async function deactivate(id) {
  const user = await userModel.findById(id);
  if (!user) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');

  if (user.role === 'superadmin') {
    throw new AppError('No se puede desactivar al superadmin', 403, 'CANNOT_DEACTIVATE_SUPERADMIN');
  }

  await userModel.deactivate(id);
  // PDF spec: al desactivar, la sesion activa se cierra inmediatamente
  await revokeAllUserTokens(id);
  // Y sus URLs del MCP de Claude, revocadas, no pausadas (#194): si un día se
  // reactiva, tendrá que crear URLs nuevas. Quitar solo la casilla de acceso
  // al MCP sigue pausando; esto es para quien deja de estar en el CRM.
  await mcpModel.revocarTodasDeLaPersona(id, 'usuario_desactivado');

  // Huerfanizar los leads de los que era responsable y re-asignar via
  // round-robin a los gestores restantes de cada proyecto afectado.
  // Si no quedan gestores → los leads quedan con responsable_id = NULL.
  let reassigned = 0, orphaned = 0;
  try {
    const { rows: affectedProjects } = await query(
      `SELECT DISTINCT project_id FROM leads WHERE responsable_id = $1 AND ${ABIERTO}`,
      [id]
    );
    if (affectedProjects.length > 0) {
      // Quitarle los prospectos ABIERTOS que dejó atrás (14/12/2026). Sus ventas
      // y sus descartados siguen siendo suyos: son historia, no trabajo. Antes se
      // le quitaban TODOS y el reparto de pendientes se los daba a otra (en
      // ICTESS, 9 ventas de una gestora que se fue pasaron a su compañera).
      const upd = await query(
        `UPDATE leads SET responsable_id = NULL, updated_at = NOW()
          WHERE responsable_id = $1 AND ${ABIERTO} RETURNING project_id`,
        [id]
      );
      orphaned = upd.rowCount;
      // Re-aplicar round-robin proyecto a proyecto
      const { reassignPendingRoundRobin } = await import('../leads/lead.model.js');
      for (const p of affectedProjects) {
        try {
          const r = await reassignPendingRoundRobin(p.project_id);
          reassigned += r.reassigned || 0;
        } catch (_) {}
      }
    }
  } catch (err) {
    logger.warn({ err: err.message, userId: id }, 'Re-asignación tras desactivar usuario falló (no bloqueante)');
  }

  return { message: 'Usuario desactivado', leads_huerfanizados: orphaned, leads_reasignados: reassigned };
}

export async function reactivate(id) {
  const user = await userModel.findById(id);
  if (!user) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');

  await userModel.reactivate(id);
  return { message: 'Usuario reactivado' };
}
