import * as userService from './user.service.js';
import * as userModel from './user.model.js';
import { createUserSchema, updateUserSchema, listUsersSchema, adminSetPasswordSchema, activityLogSchema, buscarUsersSchema, equipoComercialSchema } from './user.validation.js';
import { equipoComercial, ponerEquipoComercial } from './user.equipo.js';
import { campusParaRecortar } from '../../shared/utils/ambito.js';
import { AppError } from '../../shared/utils/AppError.js';
import { veTodoElCrm, campusDeLaPersona } from '../../shared/utils/ambito.js';
import { saveLocal, getLocal, deleteLocal } from '../../shared/services/localStorage.service.js';
import { mimeToExt, extToMime } from '../../shared/utils/mime.js';
import crypto from 'crypto';
import { tienePermiso, cargarPermisos } from '../../shared/middleware/permissions.js';
import { alcanceDeLider, tieneRol, ROLES_DE_TUTOR } from '../../shared/utils/roles.js';

/**
 * GET /api/users/buscar?q=&projectIds= — el buscador (Ctrl K, gemela de CRM#591).
 *
 * Una ruta aparte para no cambiar la lista de Configuración. Superadmin y
 * soporte encuentran a cualquiera; el resto, solo a quien comparte alguno de
 * sus campus (y, si la cabecera acota, dentro de esos).
 */
export async function buscar(req, res, next) {
  try {
    const parsed = buscarUsersSchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    const { q, projectIds, limit } = parsed.data;
    let campus = veTodoElCrm(req.user) ? null : await campusDeLaPersona(req.user?.userId);
    if (projectIds?.length) campus = campus ? projectIds.filter((id) => campus.includes(id)) : projectIds;
    if (campus && !campus.length) campus = [-1];
    res.json({ success: true, data: await userModel.buscar({ q, campus, limit }) });
  } catch (err) { next(err); }
}

/**
 * A quién ve en Usuarios quien pregunta (Diego, 04/11: «el project manager ve
 * todo», de sus campus). Quien solo VE la lista —sin «Editar usuarios»— la ve de
 * la gente de sus campus; quien la administra, como hasta hoy. `null` = sin recorte.
 */
export async function campusDeLaLista(req) {
  if (veTodoElCrm(req.user) || await tienePermiso(req, 'users.edit')) return null;
  return campusParaRecortar(req);
}

/** La ficha de otra persona, si la lista se le recorta: solo si comparten campus. */
export async function exigirPersonaDeSusCampus(req, id) {
  if (Number(id) === Number(req.user?.userId)) return;
  const campus = await campusDeLaLista(req);
  if (!campus) return;
  const suyos = await campusDeLaPersona(id);
  if (!suyos.some((c) => campus.includes(c))) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
}

export async function list(req, res, next) {
  try {
    const parsed = listUsersSchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    const { alcance, ...filtros } = parsed.data;
    let soloIds = alcance === 'comercial' ? await alcanceDeLider(req.user) : null;
    // Sin «Ver usuarios», solo por «Ver a su equipo» (CRM#1105 / ISEIE#761): ella
    // y su equipo, pida lo que pida. Nunca la lista entera de sus campus.
    if (!(await tienePermiso(req, 'users.view'))) {
      soloIds = (await alcanceDeLider(req.user)) || [Number(req.user.userId)];
    }
    const result = await userService.list({ ...filtros, campus: await campusDeLaLista(req), soloIds });
    res.json({
      success: true,
      data: result.users,
      pagination: { total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages },
    });
  } catch (err) { next(err); }
}

// «Actividad» (`/activity`). Super admin y soporte ven todo el registro; un
// admin, lo suyo y lo de quien comparte con él algún campus (#245, el mismo
// criterio que `proyectosDelAmbito`). Se decide por el token, no por la pantalla.
export async function activityLog(req, res, next) {
  try {
    const parsed = activityLogSchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    const { userId, action, search, limit, offset } = parsed.data;
    const ambito = veTodoElCrm(req.user)
      ? null
      : { userId: req.user.userId, projectIds: await campusDeLaPersona(req.user.userId),
          // Quien lleva un equipo comercial (QA del 09/11/2026): lo suyo y lo
          // de su equipo, no lo de todo el campus.
          soloIds: await alcanceDeLider(req.user) };
    const result = await userModel.listActivityLog({
      userId: userId ?? null,
      action: action || null,
      search: search || null,
      limit,
      offset,
      ambito,
    });
    // Lo mismo que el registro (#197): que la dirección de un cambio de correo
    // ya era de otra persona, solo lo ven superadmin y soporte.
    const { detalleQueSePuedeVer } = await import('../registro/registro.model.js');
    const items = result.items.map((a) => ({ ...a, details: detalleQueSePuedeVer(a.action, a.details, !ambito) }));
    res.json({ success: true, data: items, pagination: { total: result.total, limit, offset } });
  } catch (err) { next(err); }
}

export async function getById(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirPersonaDeSusCampus(req, id);
    const user = await userService.getById(id);
    res.json({ success: true, data: user });
  } catch (err) { next(err); }
}

/** Los roles que quien pregunta puede dar en un alta, y si no, qué le falta (Tony, 03/11). */
export async function rolesAsignables(req, res, next) {
  try {
    const { rolesAsignables: calcular } = await import('../permissions/permissions.editar.js');
    res.json({ success: true, data: await calcular(req.user) });
  } catch (err) { next(err); }
}

export async function create(req, res, next) {
  try {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    // La empresa entera (#220), solo el super admin. Crear y editar usuarios
    // sigue como estaba —esto no lo amplia ni lo recorta—, pero dar una empresa
    // es dar los campus que se creen mañana, y eso no lo decide un admin, ni
    // para otro ni para si mismo. Se mira el rol del token, no la pantalla.
    if (parsed.data.empresaIds?.length && !(await tienePermiso(req, 'users.empresas'))) {
      throw new AppError('Solo un superadmin puede dar una empresa entera', 403, 'FORBIDDEN');
    }
    // Dar de alta con un rol es darle ese rol: nadie da lo que no tiene (QA de Diego, punto 7).
    const { exigirQueNoDeMasDeLoQueTiene } = await import('../permissions/permissions.editar.js');
    await exigirQueNoDeMasDeLoQueTiene(req.user, null, { role: parsed.data.role, roles_extra: parsed.data.roles_extra || [] });
    // #694: sus excepciones, ya en el alta. Se comprueban antes de crear nada
    // (mismas reglas que en su ficha) y se guardan en la misma operación.
    const { excepciones = {}, ...datos } = parsed.data;
    const hayExcepciones = Object.keys(excepciones).length > 0;
    const editar = hayExcepciones ? await import('../permissions/permissions.editar.js') : null;
    if (hayExcepciones) {
      if (!(await tienePermiso(req, 'users.excepciones'))) {
        throw new AppError('Poner excepciones de permisos es «Permisos de cada persona»', 403, 'FORBIDDEN');
      }
      await editar.exigirExcepcionesDeAlta(req.user,
        { role: datos.role, roles_extra: datos.roles_extra || [], projectIds: editar.campusDelAlta(datos) }, excepciones);
    }
    const user = await userService.create(datos, {
      porUserId: req.user?.userId ?? null,
      alCrear: hayExcepciones ? (u) => editar.guardarExcepciones(u.id, excepciones, req.user, { origen: 'alta_usuario' }) : null,
    });
    res.status(201).json({ success: true, data: user });
  } catch (err) { next(err); }
}

export async function update(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    // El correo de otro, solo el super admin (#248). Un admin que lo mande se
    // lleva un 403 aunque la pantalla no se lo ofrezca: no basta con ocultarlo.
    const { email, reenviarEnlace, ...resto } = parsed.data;
    if (email !== undefined && !(await tienePermiso(req, 'users.empresas'))) {
      throw new AppError('Solo un superadmin puede cambiar el correo de otro usuario', 403, 'FORBIDDEN');
    }
    // Las empresas enteras (#220), lo mismo: solo el super admin, y también
    // para quitarlas (una lista vacía).
    if (resto.empresaIds !== undefined && !(await tienePermiso(req, 'users.empresas'))) {
      throw new AppError('Solo un superadmin puede dar o quitar una empresa entera', 403, 'FORBIDDEN');
    }

    // Como estaba ANTES, para saber si pierde el acceso a WhatsApp.
    const antes = await userService.getById(id).catch(() => null);
    // El rol, los roles de más y «se dedica a colaboraciones» deciden lo que
    // puede hacer: si CAMBIAN, con las mismas reglas que sus permisos en la
    // ficha (#423). Antes, admin y soporte se los cambiaban a cualquiera, sin
    // mirar campus. La pantalla manda el rol siempre: lo que cuenta es que cambie.
    const mismaLista = (a, b) => [...(a || [])].sort().join() === [...(b || [])].sort().join();
    const cambiaQuienEs = antes && (
      (resto.role !== undefined && resto.role !== antes.role)
      || (resto.roles_extra !== undefined && !mismaLista(resto.roles_extra, antes.roles_extra))
      || (resto.gestor_colaboraciones !== undefined && resto.gestor_colaboraciones !== !!antes.gestor_colaboraciones));
    if (cambiaQuienEs) {
      if (!(await tienePermiso(req, 'users.excepciones'))) {
        throw new AppError('Cambiar el rol de alguien es «Permisos de cada persona»', 403, 'FORBIDDEN');
      }
      const { exigirQuePuedaTocarA, exigirQueNoDeMasDeLoQueTiene } = await import('../permissions/permissions.editar.js');
      await exigirQuePuedaTocarA(req.user, id);
      // Y nada de lo que gane puede faltarle a quien lo cambia (QA, punto 7).
      await exigirQueNoDeMasDeLoQueTiene(req.user, id, { role: resto.role, roles_extra: resto.roles_extra });
    }
    // El correo se COMPRUEBA primero y se CAMBIA al final (#262). Si choca con el
    // de otro (409), no se guarda nada; y si lo que falla es el resto, el correo
    // tampoco ha cambiado. Antes iba primero entero: con un fallo después, la
    // pantalla decía «error» y la persona ya entraba con otro correo, sin sus
    // refresh tokens y con el aviso mandado a la dirección vieja.
    if (email !== undefined) {
      await userService.comprobarCambioDeCorreo(id, email, { porUserId: req.user.userId });
    }
    let user = Object.keys(resto).length
      ? await userService.update(id, resto, { porUserId: req.user?.userId ?? null })
      : await userService.getById(id);
    const correo = email !== undefined
      ? await userService.cambiarCorreo(id, email, {
        reenviarEnlace: reenviarEnlace === true, porUserId: req.user.userId, ip: req.ip,
        // El freno de tutores mira el rol de antes y el de después (#262): aquí
        // el rol nuevo ya está guardado.
        rolFinal: resto.role ?? null, rolAntes: antes?.role ?? null,
      })
      : null;
    if (correo?.cambiado) user = { ...user, email: correo.email };

    // Si el cambio de rol le quita WhatsApp, se le desvincula el numero — pero
    // sus conversaciones se quedan. El numero es suyo y no puede seguir
    // enlazado a un CRM que ya no usa; las conversaciones con prospectos son de
    // la empresa. Es el punto 3 de la tarea #68.
    //
    // No se espera al resultado ni se deja que rompa nada: cambiar un rol no
    // puede fallar porque WhatsApp no conteste.
    const wa = await import('../whatsapp/roles.js');
    if (antes && wa.puedeTenerWhatsapp(antes) && !wa.puedeTenerWhatsapp(user)) {
      wa.alPerderAcceso(id, `cambio de rol: ${antes.role} -> ${user.role}`).catch(() => {});
    }

    // Sus permisos se recuerdan medio minuto (también «Usar su WhatsApp», que el
    // chat pregunta cada tres segundos). Se olvidan aquí para que el cambio se
    // note al momento. OJO: quitarle WhatsApp NO desvincula el número; eso solo
    // pasa cuando deja de PODER tenerlo, que es el bloque de arriba.
    (await import('../permissions/permissions.service.js')).olvidarPermisos(id);

    res.json({ success: true, data: correo ? { ...user, correo } : user });
  } catch (err) { next(err); }
}

export async function deactivate(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const result = await userService.deactivate(id);

    // Una baja tambien quita el acceso, y por el mismo motivo: quien ya no
    // trabaja aqui no debe seguir con su numero enlazado.
    const wa = await import('../whatsapp/roles.js');
    wa.alPerderAcceso(id, 'baja del usuario').catch(() => {});

    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function reactivate(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const result = await userService.reactivate(id);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// Reset de contraseña de otro usuario (solo superadmin).
export async function setPassword(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    // El super admin, a cualquiera. El admin, solo a un TUTOR de sus campus (Diego,
    // 09/10, #246: «sí, y admin»). A nadie más: ni a una gestora ni a otro admin.
    // Quién puede: la ruta pide «Contraseña de otros» (#423). A quién: el
    // superadmin, a cualquiera; el resto, solo a tutores de sus campus.
    if (req.user?.role !== 'superadmin') {
      const destino = await userModel.findById(id);
      // Cualquier tutor: también la redactora y quien lo es por un rol extra (Diego,
      // 09/12: «los admin no pueden cambiar la contraseña»). Nunca a quien además dirige.
      const suyos = destino ? [destino.role, ...(destino.roles_extra || [])] : [];
      const esTutor = suyos.some((r) => ROLES_DE_TUTOR.includes(r));
      const dirige = suyos.some((r) => ['superadmin', 'admin', 'soporte'].includes(r));
      if (!esTutor || dirige) {
        throw new AppError('Un admin solo puede cambiar la contraseña de un tutor', 403, 'FORBIDDEN');
      }
      const { campusDeLaPersona } = await import('../../shared/utils/ambito.js');
      const { tieneAlgunCampus } = await import('../tutores/tutor.model.js');
      if (!(await tieneAlgunCampus(id, await campusDeLaPersona(req.user.userId)))) {
        throw new AppError('Tutor no encontrado', 404, 'NOT_FOUND');
      }
    }
    const parsed = adminSetPasswordSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    await userService.setPassword(id, parsed.data.password, { porUserId: req.user.userId, ip: req.ip });
    res.json({ success: true });
  } catch (err) { next(err); }
}

// GET /api/users/:id/aviso-correo — antes de cambiar el correo de alguien, si
// recibe prospectos por Make (#248). Solo super admin, como el cambio.
export async function avisoCorreo(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    res.json({ success: true, data: await userService.avisoCambioCorreo(id) });
  } catch (err) { next(err); }
}

// ===== AVATAR =====

export async function uploadAvatar(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    if (!req.file) throw new AppError('Imagen requerida (campo file)', 400, 'FILE_REQUIRED');

    // Permiso: solo el propio usuario o superadmin
    if (req.user.userId !== id && req.user.role !== 'superadmin') {
      throw new AppError('Solo puedes editar tu propio avatar', 403, 'FORBIDDEN');
    }

    const user = await userModel.findById(id);
    if (!user) throw new AppError('Usuario no encontrado', 404, 'NOT_FOUND');

    if (user.avatar_key) {
      try { await deleteLocal(user.avatar_key); } catch {}
    }

    const ext = mimeToExt(req.file.mimetype);
    const key = `avatars/user-${id}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
    await saveLocal(key, req.file.buffer);

    const avatarUrl = `/api/users/${id}/avatar?v=${Date.now()}`;
    const updated = await userModel.update(id, { avatar_url: avatarUrl, avatar_key: key });
    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
}

export async function getAvatar(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const user = await userModel.findById(id);
    if (!user?.avatar_key) return res.status(404).end();

    const ext = user.avatar_key.split('.').pop();
    const { buffer, size } = await getLocal(user.avatar_key);
    res.setHeader('Content-Type', extToMime(ext));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Content-Length', size);
    res.end(buffer);
  } catch (err) { next(err); }
}

export async function deleteAvatar(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    if (req.user.userId !== id && req.user.role !== 'superadmin') {
      throw new AppError('Solo puedes editar tu propio avatar', 403, 'FORBIDDEN');
    }
    const user = await userModel.findById(id);
    if (!user) throw new AppError('Usuario no encontrado', 404, 'NOT_FOUND');
    if (user.avatar_key) {
      try { await deleteLocal(user.avatar_key); } catch {}
    }
    const updated = await userModel.update(id, { avatar_url: null, avatar_key: null });
    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
}

/**
 * GET /api/users/mis-avisos — que avisos por correo tengo encendidos.
 * PATCH /api/users/mis-avisos — encender o apagar uno.
 *
 * Cuarta subfase de la tarea #28. Cada persona gestiona LOS SUYOS: no hace falta
 * ser admin, y nadie puede tocar los de otro — el usuario sale del testigo de
 * sesion, no del cuerpo de la peticion.
 *
 * En la base se guarda solo lo APAGADO. Aqui se devuelve al reves —encendido si
 * o no— porque es como se pregunta y como se pinta la casilla.
 */
const AVISOS = [
  { aviso: 'lead_sin_tocar', titulo: 'Prospecto sin contactar',
    detalle: 'Cuando te asignan uno y pasa media hora sin que lo toques.' },
  { aviso: 'resumen_del_dia', titulo: 'Resumen del día (dirección)',
    detalle: 'Cada tarde, por empresa: prospectos, ventas, cobrado y cada gestora. Solo administración.' },
  { aviso: 'prioridades_de_hoy', titulo: 'Prioridades de hoy',
    detalle: 'Cada mañana, a quién atender primero según la IA. A administración, el resumen por gestora.' },
  { aviso: 'plan_de_manana', titulo: 'Tu día y lo de mañana',
    detalle: 'Cada noche: lo que hiciste hoy, tu cola de mañana, tus recordatorios y cómo va tu mes.' },
  { aviso: 'semana_gestora', titulo: 'Tu semana',
    detalle: 'Los lunes: tus números de la semana, contra la anterior y la media del equipo, y tu puesto.' },
  { aviso: 'reporte_semanal', titulo: 'Reporte semanal (dirección)',
    detalle: 'Los lunes, por empresa: la semana contra la anterior y el ranking. Solo administración.' },
  // Tablero de tareas (#210, fase 3). Los nombres, en tasks.emails.js.
  { aviso: 'tarea_asignada', titulo: 'Tarea asignada',
    detalle: 'Cuando alguien te asigna una tarea del tablero.' },
  { aviso: 'tareas_del_dia', titulo: 'Tus tareas de hoy',
    detalle: 'Cada mañana, si tienes tareas que vencen hoy o ya vencidas.' },
  { aviso: 'tarea_devuelta', titulo: 'Tarea devuelta',
    detalle: 'Cuando revisan una tarea tuya y la devuelven, con lo que falta.' },
  { aviso: 'tarea_cerrada', titulo: 'Tarea aprobada',
    detalle: 'Cuando aprueban una tarea tuya y pasa a «Hecha».' },
  { aviso: 'tarea_comentario', titulo: 'Comentario en tu tarea',
    detalle: 'Cuando alguien comenta en una tarea que tienes asignada.' },
  // Cursos pendientes (#336), en cursos-pendientes.correos.js.
  { aviso: 'cursos_pendientes', titulo: 'Cursos pendientes',
    detalle: 'Cuando te asignan un curso, se acerca o pasa su fecha, o hay alumnas sin habilitar; y el resumen de los lunes (super admin).' },
  { aviso: 'tarea_supervisor', titulo: 'Tarea que supervisas',
    detalle: 'Cuando te ponen de supervisor de una tarea y cuando está lista para revisar.' },
  { aviso: 'tarea_estado', titulo: 'Cambio de estado de una tarea',
    detalle: 'Cuando cambia de estado una tarea que llevas, supervisas o creaste (si se mueve varias veces seguidas, un solo correo).' },
  { aviso: 'tareas_resumen', titulo: 'Tu resumen de tareas',
    detalle: 'De lunes a viernes por la tarde: lo que hiciste hoy en el tablero y lo que te falta.' },
  // Supervisión de tutores (#877), en tutores/tutor.supervisionResumen.js. Solo a quien le
  // llega: «Supervisar tutores» por su rol o por excepción; al superadmin, no por serlo.
  { aviso: 'resumen_supervision', titulo: 'Resumen semanal de tutores (supervisión)',
    soloSi: async (req) => (await import('../tutores/tutor.supervisionResumen.js')).loRecibeDeSerie(await cargarPermisos(req)),
    detalle: 'Los lunes por la mañana: lo atrasado de cada tutor de tus campus. Te llega porque tienes «Supervisar tutores». Apágalo si no quieres el resumen.' },
  // Consultas de alumnos (#769), en consultas.plazos.js. Solo administración.
  { aviso: 'consulta_fuera_de_plazo', titulo: 'Consulta fuera de plazo',
    detalle: 'Cuando la consulta de un alumno de tus campus pasa el plazo sin respuesta del tutor. Solo administración.' },
  // Entregas sin corregir (#457), en tutores/tutor.entregasAdministracion.js. Solo administración.
  { aviso: 'entregas_fuera_de_plazo', titulo: 'Entregas sin corregir fuera de plazo',
    detalle: 'Cuando una entrega de un alumno de tus campus sigue sin corregir pasado el plazo, o es de un curso sin tutora en el CRM. Solo administración.' },
  // Tutor inactivo (#1019), en consultas/consultas.tutorInactivo.js. Administración y supervisores.
  { aviso: 'tutor_inactivo', titulo: 'Tutor inactivo',
    detalle: 'Cuando un tutor de tus campus lleva días sin entrar en Moodle o tiene consultas fuera de plazo (el correo, solo si está encendido en Consultas › Tutores). Administración y quien supervisa tutores.' },
];

export async function misAvisos(req, res, next) {
  try {
    const { query } = await import('../../shared/config/db.js');
    const { rows } = await query(
      'SELECT aviso FROM avisos_apagados WHERE user_id = $1', [req.user.userId]);
    const apagados = new Set(rows.map((r) => r.aviso));
    // Los que no son de todos (el resumen de supervisión), solo a quien le llegan.
    const visibles = [];
    for (const { permiso, soloSi, ...a } of AVISOS) {
      if (permiso && !(await tienePermiso(req, permiso))) continue;
      if (soloSi && !(await soloSi(req))) continue;
      visibles.push({ ...a, encendido: !apagados.has(a.aviso) });
    }
    res.json({ success: true, data: visibles });
  } catch (err) { next(err); }
}

export async function cambiarMiAviso(req, res, next) {
  try {
    const { aviso, encendido } = req.body || {};
    if (!AVISOS.some((a) => a.aviso === aviso)) {
      throw new AppError('Ese aviso no existe', 400, 'AVISO_DESCONOCIDO');
    }
    const { query } = await import('../../shared/config/db.js');
    if (encendido) {
      await query('DELETE FROM avisos_apagados WHERE user_id = $1 AND aviso = $2',
        [req.user.userId, aviso]);
    } else {
      await query(
        `INSERT INTO avisos_apagados (user_id, aviso) VALUES ($1, $2)
         ON CONFLICT (user_id, aviso) DO NOTHING`,
        [req.user.userId, aviso]);
    }
    res.json({ success: true, data: { aviso, encendido: Boolean(encendido) } });
  } catch (err) { next(err); }
}

/**
 * GET /api/users/:id/equipo-comercial — las gestoras que lleva esa persona y
 * quién más podría entrar (09/11/2026). Quien puede ver usuarios, dentro de
 * sus campus.
 */
export async function getEquipoComercial(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirPersonaDeSusCampus(req, id);
    res.json({ success: true, data: await equipoComercial(id) });
  } catch (err) { next(err); }
}

/**
 * PUT /api/users/:id/equipo-comercial { gestoraIds } — cambia el equipo entero
 * (`equipos.gestionar`, de serie solo super admin). Surte efecto en la
 * siguiente petición de esa persona.
 */
export async function setEquipoComercial(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const parsed = equipoComercialSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    await exigirPersonaDeSusCampus(req, id);
    res.json({ success: true, data: await ponerEquipoComercial(id, parsed.data.gestoraIds, req.user.userId) });
  } catch (err) { next(err); }
}

/**
 * GET /api/users/brevo-bloqueos — quién del equipo tiene el correo bloqueado en
 * Brevo (migración 290), para la marca de la lista y de la ficha. Con el mismo
 * recorte que la lista. `activo` dice si la vigilancia está encendida: apagada,
 * el botón de desbloquear no tiene sentido. Gemela de MultiCRM.
 */
export async function brevoBloqueos(req, res, next) {
  try {
    const { abiertos } = await import('./brevo-bloqueos.js');
    const { bloqueadosActivo } = await import('../../shared/services/brevo-bloqueados.service.js');
    const activo = bloqueadosActivo();
    const bloqueos = activo ? await abiertos({ campus: await campusDeLaLista(req) }) : [];
    res.json({ success: true, data: { activo, bloqueos } });
  } catch (err) { next(err); }
}

/** DELETE /api/users/:id/brevo-bloqueo — «Desbloquear en Brevo» (permiso users.brevo_desbloquear). */
export async function desbloquearBrevo(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirPersonaDeSusCampus(req, id);
    const { desbloquear } = await import('./brevo-bloqueos.js');
    res.json({ success: true, data: await desbloquear({ userId: id, porQuien: req.user?.userId }) });
  } catch (err) { next(err); }
}

// ===== CAMBIO DE CORREO EN LA FICHA (#833, gemela de CRM#1199) =====

/**
 * La persona tiene que ser de alguno de los campus de quien mira (o ser él
 * mismo). Superadmin y soporte, cualquiera. A diferencia de la ficha, aquí no
 * se abre a quien tenga «Editar usuarios»: el permiso es de soporte y un admin
 * que lo reciba como excepción actúa en lo suyo (`exigirCampusSuyo`). Fuera de
 * sus campus, o si no existe, 404: no se confirma que haya alguien con ese id.
 * La de un superadmin, solo otro superadmin (o él mismo).
 */
async function exigirPersonaSuyaParaCorreo(req, id) {
  const user = await userModel.findById(id);
  if (!user) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
  if (Number(id) === Number(req.user?.userId)) return;
  // La cuenta de un superadmin (también como rol añadido) solo la mira otro
  // superadmin: ni soporte, que ve el CRM entero, ni un admin con la
  // excepción. Para los demás, no existe.
  if (tieneRol(user, 'superadmin') && !tieneRol(req.user, 'superadmin')) {
    throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
  }
  const campus = await campusParaRecortar(req);
  if (!campus) return;
  const suyos = await campusDeLaPersona(id);
  if (!suyos.some((c) => campus.includes(c))) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
}

/** GET /api/users/:id/cambios-de-correo — el pendiente y el historial (permiso users.cambios_correo). */
export async function cambiosDeCorreo(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirPersonaSuyaParaCorreo(req, id);
    const { cambiosDeLaPersona } = await import('./cambio-de-correo.js');
    res.json({ success: true, data: await cambiosDeLaPersona(id) });
  } catch (err) { next(err); }
}

/** POST /api/users/:id/cambios-de-correo/anular — deja sin efecto el pendiente. */
export async function anularCambioDeCorreo(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirPersonaSuyaParaCorreo(req, id);
    const { anularPendiente } = await import('./cambio-de-correo.js');
    res.json({ success: true, data: await anularPendiente({ userId: id, porUserId: req.user?.userId, ip: req.ip }) });
  } catch (err) { next(err); }
}
