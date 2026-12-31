import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { veTodoElCrm, campusDeLaPersona } from '../../shared/utils/ambito.js';
import { cuentaPorId } from '../../shared/services/moodle.client.js';
import * as campusTutor from '../tutores/tutor.campus.js';
import { exigirPersonaDeSusCampus } from './user.controller.js';

/*
  CUENTA DE MOODLE POR CAMPUS, en la ficha de Usuarios (CRM-ISEIE#882).

  Enlazar la cuenta de Moodle de alguien cuyo correo del CRM no es el de Moodle (por
  ejemplo una cuenta de administración del sitio) solo se podía por consola. Esto lo
  saca a la ficha, para CUALQUIER rol que use «Mi campus» (tutores, redactoras y quien
  tenga «Mi campus de administración»), no solo para tutores.

  No hay lógica nueva de enlace: se reutiliza la de Tutores (`tutor.campus.js`), que ya
  sabe buscar por correo, comprobar que da clase, exigir la excepción de la cuenta de
  administración del sitio y guardar quién y cuándo la confirmó (`tutor_campus.
  admin_sitio_excepcion_*`). Lo que añade esto:

    · el permiso: `users.edit`, el de la ficha (no `tutores.gestionar`, que es de tutores);
    · que valga para quien usa «Mi campus» aunque no sea tutor;
    · el Registro (`user_activity_log`): quién enlazó o desenlazó qué cuenta, y cuándo.

  Con el correo completo vale cualquier plugin. Buscar por nombre o por usuario, y el
  interruptor «Que pueda responder y corregir desde el CRM», piden el plugin 1.21.0: con uno
  anterior se dice (PLUGIN_ANTIGUO) y lo demás sigue igual.
*/

/** El id de la ruta, o un 404. */
function idDeLaRuta(req) {
  const id = parseInt(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
  return id;
}

/** El `:projectId` de la ruta, o un 400. */
function campusDeLaRuta(req) {
  const projectId = parseInt(req.params.projectId);
  if (!Number.isInteger(projectId) || projectId <= 0) throw new AppError('Campus no válido', 400, 'VALIDATION_ERROR');
  return projectId;
}

/** Que el campus sea de quien pide (como en Tutores): super admin y soporte, en cualquiera. */
async function exigirCampusMio(req, projectId) {
  if (veTodoElCrm(req.user)) return true;
  return (await campusDeLaPersona(req.user.userId)).includes(Number(projectId));
}

async function personaDeLaFicha(req) {
  const id = idDeLaRuta(req);
  await exigirPersonaDeSusCampus(req, id);
  const { rows } = await query('SELECT id, nombre, email FROM users WHERE id = $1', [id]);
  if (!rows[0]) throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
  return rows[0];
}

/**
 * ¿Esta persona usa «Mi campus»? Sí si es tutora, o si su rol, su rol a medida o una
 * excepción suya le dan `tutores.mis_cursos` o `tutores.campus_administracion`.
 */
export async function usaMiCampus(userId) {
  if (await campusTutor.esTutor(userId)) return true;
  const { explicarPermisos } = await import('../permissions/permissions.service.js');
  const e = await explicarPermisos(userId);
  return Boolean(e) && (e.mapa['tutores.mis_cursos'] === true || e.mapa['tutores.campus_administracion'] === true);
}

async function exigirQueUseMiCampus(id) {
  if (!(await usaMiCampus(id))) {
    throw new AppError('Esta persona no usa «Mi campus»: no tiene cuenta de Moodle que enlazar.', 409, 'NO_USA_MI_CAMPUS');
  }
}

/** Lo que se apunta en el Registro (`user_activity_log`). Si falla, no tumba lo ya hecho: se avisa en el log. */
async function apuntar(req, accion, detalle) {
  try {
    await query(
      'INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3::jsonb, $4)',
      [req.user?.userId || null, accion, JSON.stringify(detalle), req.ip || null]);
  } catch (err) {
    logger.error({ err: err.message, accion, userId: req.user?.userId }, 'users/moodle: no se pudo apuntar en el Registro');
  }
}

/**
 * La cuenta enlazada en cada campus conectado, con su estado:
 *   enlazada · pendiente (su correo no es usuario del campus) · sin_cuenta (aún sin comprobar).
 * Y en cuántos cursos da clase en él (#1394), con `sin_cursos` si es tutora y no da en ninguno.
 */
async function panel(req, persona) {
  const { rows: filas } = await query(
    `SELECT tc.project_id, tc.moodle_user_id, tc.admin_sitio_excepcion_at, tc.admin_sitio_permitida, u.nombre AS excepcion_por
       FROM tutor_campus tc
       LEFT JOIN users u ON u.id = tc.admin_sitio_excepcion_por
      WHERE tc.tutor_id = $1`, [persona.id]);
  const deCampus = new Map(filas.map((f) => [Number(f.project_id), f]));
  // «Sin cursos» (#1394) es de quien da clase: a quien solo tiene «Mi campus de administración»
  // no le hace falta ningún curso como profesora.
  const esTutora = await campusTutor.esTutor(persona.id);
  const campus = [];
  for (const c of (await campusTutor.campusDelTutor(persona.id)).filter((x) => x.campus_conectado)) {
    const f = deCampus.get(c.project_id);
    const gestionable = await exigirCampusMio(req, c.project_id);
    const moodleUserId = f?.moodle_user_id != null ? Number(f.moodle_user_id) : null;
    let cuenta = null;
    let avisoCuenta = null;
    if (moodleUserId && gestionable) {
      try {
        const conexion = await campusTutor.conexionDelCampus(c.project_id);
        if (conexion && !conexion.error) {
          const x = await cuentaPorId(conexion, moodleUserId);
          if (x) cuenta = { id: x.id, nombre: x.nombre, usuario: x.usuario, email: x.email, suspendido: x.suspendido };
        }
      } catch {
        avisoCuenta = 'El campus no contesta: no se puede leer el nombre de la cuenta ahora.';
      }
    }
    campus.push({
      project_id: c.project_id,
      campus: c.campus,
      gestionable,
      estado: moodleUserId ? 'enlazada' : (c.estado === 'pendiente' ? 'pendiente' : 'sin_cuenta'),
      moodle_user_id: gestionable ? moodleUserId : null,
      cuenta,
      aviso: avisoCuenta,
      error: gestionable ? c.error : null,
      admin_sitio_excepcion: Boolean(f?.admin_sitio_excepcion_at),
      admin_sitio_excepcion_at: f?.admin_sitio_excepcion_at || null,
      admin_sitio_excepcion_por: f?.excepcion_por || null,
      // Si el campus la deja responder y corregir desde el CRM («Administradoras que dan clase»).
      admin_sitio_permitida: Boolean(f?.admin_sitio_excepcion_at && f.admin_sitio_permitida),
      // #1394: en cuántos cursos da clase y si la cuenta está, pero sin ninguno. Solo de los
      // campus que puede gestionar quien mira, como la cuenta y el error: de los demás, «solo
      // se ve el estado» (QA ronda 1: la gestora de Norte veía los cursos de Sur).
      cursos_tutora: gestionable && moodleUserId ? c.cursos_tutora : null,
      cursos_matriculada: gestionable && moodleUserId ? c.cursos_matriculada : null,
      sin_cursos: gestionable && esTutora && Boolean(moodleUserId) && c.sin_cursos,
    });
  }
  return { aplica: true, campus };
}

// GET /api/users/:id/moodle-campus
export async function ver(req, res, next) {
  try {
    const persona = await personaDeLaFicha(req);
    if (!(await usaMiCampus(persona.id))) return res.json({ success: true, data: { aplica: false, campus: [] } });
    // Como la ficha del tutor: lo de ahora, sin pulsar nada. Si el campus no contesta, se enseña lo guardado.
    await campusTutor.comprobarSiHaceFalta(persona.id).catch(() => null);
    res.json({ success: true, data: await panel(req, persona) });
  } catch (err) { next(err); }
}

async function prepararCampus(req) {
  const persona = await personaDeLaFicha(req);
  const projectId = campusDeLaRuta(req);
  await exigirQueUseMiCampus(persona.id);
  if (!(await exigirCampusMio(req, projectId))) throw new AppError('No tienes acceso a ese campus', 403, 'FORBIDDEN');
  return { persona, projectId };
}

// GET /api/users/:id/moodle-campus/:projectId/buscar-cuenta?q= — por su correo de Moodle
export async function buscarCuenta(req, res, next) {
  try {
    const { persona, projectId } = await prepararCampus(req);
    const cuenta = await campusTutor.buscarCuentaMoodle(persona.id, projectId, req.query.q);
    res.json({ success: true, data: cuenta ? { id: cuenta.id, nombre: cuenta.nombre, email: cuenta.email, suspendido: cuenta.suspendido } : null });
  } catch (err) { next(err); }
}

// GET /api/users/:id/moodle-campus/:projectId/buscar-cuentas?q= — por nombre, usuario o parte del correo
export async function buscarCuentas(req, res, next) {
  try {
    const { persona, projectId } = await prepararCampus(req);
    const { cuentas, hayMas } = await campusTutor.buscarCuentasMoodle(persona.id, projectId, req.query.q);
    res.json({
      success: true,
      data: {
        hay_mas: hayMas,
        cuentas: cuentas.map((c) => ({
          id: c.id, nombre: c.nombre, usuario: c.usuario, email: c.email, suspendido: c.suspendido, admin_del_sitio: c.adminDelSitio,
        })),
      },
    });
  } catch (err) { next(err); }
}

// POST /api/users/:id/moodle-campus/:projectId/responder  { permitir } — «Que pueda responder y corregir desde el CRM»
export async function responder(req, res, next) {
  try {
    const { persona, projectId } = await prepararCampus(req);
    if (typeof req.body?.permitir !== 'boolean') throw new AppError('Falta decir si puede o no', 400, 'VALIDATION_ERROR');
    const r = await campusTutor.permitirResponder(persona.id, projectId, req.body.permitir);
    await apuntar(req, r.permitida ? 'moodle.permitir_responder' : 'moodle.quitar_responder', {
      usuario_id: persona.id, nombre: persona.nombre, project_id: projectId, moodle_user_id: r.moodleUserId,
    });
    res.json({ success: true, data: await panel(req, persona) });
  } catch (err) { next(err); }
}

// POST /api/users/:id/moodle-campus/:projectId/vincular  { moodleUserId, excepcionAdminDelSitio? }
// Solo `true` de verdad confirma la excepción de la cuenta de administración del sitio.
export async function vincular(req, res, next) {
  try {
    const { persona, projectId } = await prepararCampus(req);
    const moodleUserId = parseInt(req.body?.moodleUserId);
    if (!Number.isInteger(moodleUserId) || moodleUserId <= 0) throw new AppError('Cuenta de Moodle no válida', 400, 'VALIDATION_ERROR');
    const opciones = {
      excepcionAdminDelSitio: req.body?.excepcionAdminDelSitio === true,
      porQuien: Number.isInteger(req.user?.userId) && req.user.userId > 0 ? req.user.userId : null,
    };
    let cuenta;
    try {
      cuenta = await campusTutor.vincularAMano(persona.id, projectId, moodleUserId, opciones);
    } catch (err) {
      if (err?.code !== 'SIN_COMPROBAR') throw err;
      // Aún no se había mirado ese campus (quien no es tutora no pasa por la comprobación de cada hora):
      // primero se mira, que es lo que crea la fila, y se vuelve a intentar.
      await campusTutor.comprobarTutor(persona.id, { soloProyectos: [projectId] });
      cuenta = await campusTutor.vincularAMano(persona.id, projectId, moodleUserId, opciones);
    }
    const excepcion = Boolean(cuenta?.adminDelSitio);
    await apuntar(req, excepcion ? 'moodle.enlazar_cuenta_admin' : 'moodle.enlazar_cuenta', {
      usuario_id: persona.id, nombre: persona.nombre, project_id: projectId,
      moodle_user_id: cuenta.id, moodle_nombre: cuenta.nombre ?? null, excepcion_admin_del_sitio: excepcion,
    });
    res.json({ success: true, data: { ...(await panel(req, persona)), admin_del_sitio: excepcion } });
  } catch (err) { next(err); }
}

// POST /api/users/:id/moodle-campus/:projectId/desvincular — olvida la cuenta y vuelve a buscarla por su correo
export async function desvincular(req, res, next) {
  try {
    const { persona, projectId } = await prepararCampus(req);
    const { rows } = await query('SELECT moodle_user_id, admin_sitio_excepcion_at FROM tutor_campus WHERE tutor_id = $1 AND project_id = $2', [persona.id, projectId]);
    const antes = rows[0];
    await campusTutor.desvincularCuenta(persona.id, projectId);
    await apuntar(req, 'moodle.desenlazar_cuenta', {
      usuario_id: persona.id, nombre: persona.nombre, project_id: projectId,
      moodle_user_id: antes?.moodle_user_id != null ? Number(antes.moodle_user_id) : null,
      tenia_excepcion_admin_del_sitio: Boolean(antes?.admin_sitio_excepcion_at),
    });
    res.json({ success: true, data: await panel(req, persona) });
  } catch (err) { next(err); }
}
