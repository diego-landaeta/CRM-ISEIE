/*
  MATRICULAR A UN TUTOR COMO PROFESOR EN MOODLE, Y QUITÁRSELO AL RETIRARLO
  (CRM-ISEIE#1003 y #1017, gemelas de CRM#1395 y #1425).

  Hasta ahora, para que un tutor diera clase había que entrar como administrador en cada
  Moodle; y al retirarlo en el CRM seguía de profesor y veía a los alumnos. Desde su ficha
  (sección «Cursos en Moodle», la de la #1018), con el permiso `tutores.matricular_moodle`
  y solo en los campus de quien lo hace:

    · MATRICULAR: se elige el rol (Profesor, Profesor sin permiso de edición o uno de los
      que cuentan como tutora en ese campus) y los cursos del campus; la vista previa dice
      en cuáles ya está. Va por `enrol_manual_enrol_users`, de uno en uno (Moodle hace todos
      los de una llamada en una sola transacción: uno malo tumbaría los demás sin decir cuál).
    · QUITAR (solo a un tutor retirado): `enrol_manual_unenrol_users`, SOLO en los cursos
      donde lo matriculó el CRM (`tutor_moodle_matriculas`, migración 384) o que son de sus
      formaciones (`moodle_cursos_producto` de sus colaboraciones, cursos pendientes o
      «Responsable de desarrollarlo»), y solo si TODOS sus roles en ese curso son de tutora.
      Moodle quita la matrícula manual entera, con todos sus roles: si además es alumna en
      ese curso, no se toca y se dice que se le quite el rol de profesor a mano.
      Nunca se borra ni se suspende la cuenta de Moodle.

  Cada curso se COMPRUEBA después (se vuelven a leer sus participantes): «hecho» es lo que
  Moodle enseña, no lo que contestó. Un curso que falla no tumba los demás; lo que no se
  pudo hacer vuelve con su motivo y se puede reintentar. Todo queda en el Registro.

  El id del rol: Moodle lo pide por número. Se toma el de alguien que ya tenga ese rol en
  el curso y, si nadie lo tiene, el de serie de Moodle (Profesor 3, Profesor sin edición 4,
  Gestor 1). Los roles propios de un campus (sin número de serie) no se ofrecen.

  Para no castigar al campus, todo va por el freno común (`moodle.limitador.js`), de
  `paralelo()` en `paralelo()` y con un máximo de cursos por vez (`maxCursos()`, 30).
  Las escrituras no se repiten tras un 5xx (`seRepite` solo repite las que leen).

  Necesita que el servicio del CRM en el campus tenga las dos funciones (plugin
  `local_crm`, repo Campus-Moodle) y que su cuenta pueda dar esos roles. Si faltan, la
  vista previa lo dice antes de intentar nada.
*/
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import {
  llamar, MoodleError, textoDeMoodle, urlDelCampus, esRolDeTutora, cursosDelCampus,
} from '../../shared/services/moodle.client.js';
import { conexionDelCampus } from './tutor.campus.js';
import { paralelo, enTandas } from './tutor.micampus.js';
import { filaDelCampus, explicarError, rolParaMostrar, olvidarCampus } from './tutor.cursosMoodle.js';

export const FUNCION_MATRICULAR = 'enrol_manual_enrol_users';
export const FUNCION_QUITAR = 'enrol_manual_unenrol_users';

/** Los ids de los roles de serie de Moodle (se crean así al instalarlo). */
export const ID_DE_ROL_DE_SERIE = Object.freeze({ manager: 1, coursecreator: 2, editingteacher: 3, teacher: 4 });

/** El rol que se propone: «Profesor», el de las tutoras de hoy (CRM#1059). */
export const ROL_DE_SERIE = 'editingteacher';

/** Cursos por vez (`TUTORES_MATRICULA_MOODLE_MAX`, 30; entre 1 y 100). */
export const maxCursos = (env = process.env) => {
  const n = parseInt(env.TUTORES_MATRICULA_MOODLE_MAX || '30', 10);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 100) : 30;
};

const NO_CONTESTA_COMO_MOODLE = 'El campus no ha contestado como un Moodle: vuelve a intentarlo en un rato.';

/** Los roles que se pueden dar en ese campus: los de tutora con número de serie. */
export function rolesQueSePuedenDar(conexion) {
  const extra = Array.isArray(conexion?.rolesTutora) ? conexion.rolesTutora : [];
  return ['editingteacher', 'teacher', ...extra]
    .filter((rol, i, xs) => xs.indexOf(rol) === i && ID_DE_ROL_DE_SERIE[rol] && esRolDeTutora(rol, conexion))
    .map((rol) => ({ rol, nombre: rolParaMostrar({ shortname: rol }, conexion).nombre }));
}

/** Los participantes ACTIVOS de un curso, con sus roles (con su id). Estricto: lo que no es una lista, error. */
async function participantes(conexion, cursoId, opciones) {
  const gente = await llamar(conexion, 'core_enrol_get_enrolled_users', {
    courseid: Number(cursoId),
    'options[0][name]': 'onlyactive', 'options[0][value]': 1,
    'options[1][name]': 'userfields', 'options[1][value]': 'id,roles',
  }, opciones);
  if (!Array.isArray(gente)) throw new MoodleError(NO_CONTESTA_COMO_MOODLE, 'NO_ES_MOODLE');
  return gente;
}

const rolesDe = (gente, moodleUserId) => {
  const yo = gente.find((u) => Number(u?.id) === Number(moodleUserId));
  return yo ? (yo.roles || []).filter((r) => r?.shortname) : null;
};

/** El id del rol en ESE campus: el de quien ya lo tiene en el curso o, si nadie, el de serie. */
export function idDelRol(gente, rol) {
  for (const u of gente || []) {
    const r = (u?.roles || []).find((x) => x?.shortname === rol && Number(x.roleid) > 0);
    if (r) return Number(r.roleid);
  }
  return ID_DE_ROL_DE_SERIE[rol] || null;
}

/**
 * Lo que dice Moodle al escribir, en palabras de quien lo tiene que arreglar. `que`:
 * 'matricular' o 'quitar'.
 */
export function explicarEscritura(err, que) {
  if (!(err instanceof MoodleError)) return null;
  const funcion = que === 'matricular' ? FUNCION_MATRICULAR : FUNCION_QUITAR;
  const accion = que === 'matricular' ? 'matricular' : 'quitar la matrícula a';
  if (['PERMISO', 'SIN_FUNCION'].includes(err.codigo)) {
    return `El plugin del CRM de este campus aún no deja ${accion} tutores (falta «${funcion}» en su servicio): hay que actualizar el plugin local_crm del campus.`;
  }
  const codigo = String(err.errorcode || '');
  if (codigo === 'wsusercannotassign' || codigo === 'nopermissions' || codigo === 'required_capability_exception') {
    return `La cuenta del CRM en este campus no tiene permiso para ${accion} con ese rol: hay que dárselo en el plugin del campus.`;
  }
  if (codigo === 'wsnoinstance') {
    return que === 'matricular'
      ? 'Este curso no tiene la matrícula manual: matricúlalo a mano en Moodle.'
      : 'Este curso no tiene la matrícula manual: quítasela a mano en Moodle.';
  }
  if (codigo === 'wscannotenrol' || codigo === 'wscannotunenrol') {
    return `La matrícula manual de este curso está desactivada: hazlo a mano en Moodle.`;
  }
  return explicarError(err);
}

/**
 * ¿Tiene el servicio del CRM en el campus esa función? Lo dice Moodle en la información del
 * sitio. null = no se sabe (un Moodle que no da la lista, o no contesta): se intentará y,
 * si falta, lo dirá el error.
 */
async function funcionesDelServicio(conexion, opciones) {
  try {
    const info = await llamar(conexion, 'core_webservice_get_site_info', {}, opciones);
    return Array.isArray(info?.functions) ? new Set(info.functions.map((f) => f?.name)) : null;
  } catch {
    return null;
  }
}

/** El tutor, activo o no, y su nombre: lo que hace falta para decidir y para el Registro. */
async function elTutor(tutorId) {
  const { rows: [t] } = await query('SELECT id, nombre, active FROM users WHERE id = $1', [tutorId]);
  if (!t) throw new AppError('Tutor no encontrado', 404, 'NOT_FOUND');
  return { id: Number(t.id), nombre: t.nombre, activo: t.active !== false };
}

/**
 * Lo común a las cuatro operaciones: el campus es suyo, tiene su cuenta vinculada y el campus
 * tiene su Moodle conectado. Si no se puede, `{ aviso }` o `{ error }` (sin llamar a Moodle).
 */
async function prepararCampus(tutorId, projectId) {
  const fila = await filaDelCampus(tutorId, projectId);
  if (!fila) throw new AppError('Este tutor no tiene ese campus.', 409, 'SIN_CAMPUS');
  const base = { project_id: Number(projectId), campus: fila.campus };
  const moodleUserId = fila.moodle_user_id != null ? Number(fila.moodle_user_id) : null;
  if (!moodleUserId) {
    return { base, aviso: 'Sin cuenta de Moodle vinculada en este campus: pulsa «Comprobar en los campus» o vincúlala a mano.' };
  }
  const conexion = await conexionDelCampus(projectId);
  if (!conexion) return { base, aviso: 'Este campus no tiene su Moodle conectado en Integraciones.' };
  if (conexion.error) return { base, error: conexion.error };
  return { base, conexion, moodleUserId, web: urlDelCampus(conexion.url) };
}

const enlaceDe = (web, id) => (web ? `${web}/user/index.php?id=${id}` : null);

/** Anota en el Registro (`user_activity_log`). Nunca rompe lo ya hecho en Moodle. */
async function anotar(porQuien, ip, accion, detalle) {
  try {
    await query(
      'INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [porQuien || null, accion, JSON.stringify(detalle), ip || null]);
  } catch (err) {
    logger.error({ err: err.message, accion }, 'tutores/matricula-moodle: no se pudo anotar en el Registro');
  }
}

// ─── MATRICULAR (#1003) ──────────────────────────────────────────────────────────

/**
 * La vista previa de «Matricular en cursos»: los cursos del campus (los ocultos, también),
 * en cuáles ya está, los roles que se pueden dar y si al servicio le falta la función.
 * Tres llamadas: la información del sitio, la lista de cursos y los suyos.
 */
export async function vistaPreviaMatricula(tutorId, projectId, opciones = {}) {
  const tutor = await elTutor(tutorId);
  const p = await prepararCampus(tutorId, projectId);
  const vacio = { ...p.base, activo: tutor.activo, roles: [], rol_de_serie: ROL_DE_SERIE, cursos: [], falta: null, max_cursos: maxCursos() };
  if (!p.conexion) return { ...vacio, aviso: p.aviso, error: p.error };
  const { conexion, moodleUserId, web } = p;
  const funciones = await funcionesDelServicio(conexion, opciones);
  try {
    const [todos, suyos] = await Promise.all([
      cursosDelCampus(conexion, opciones),
      llamar(conexion, 'core_enrol_get_users_courses', { userid: moodleUserId }, opciones),
    ]);
    if (!Array.isArray(suyos)) throw new MoodleError(NO_CONTESTA_COMO_MOODLE, 'NO_ES_MOODLE');
    const ya = new Set(suyos.map((c) => Number(c?.id)));
    const cursos = todos
      .map((c) => ({ id: c.id, nombre: textoDeMoodle(c.nombre) || `Curso ${c.id}`, visible: c.visible, ya_esta: ya.has(c.id), enlace: enlaceDe(web, c.id) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }) || a.id - b.id);
    return {
      ...vacio,
      roles: rolesQueSePuedenDar(conexion),
      cursos,
      falta: funciones && !funciones.has(FUNCION_MATRICULAR) ? explicarEscritura(new MoodleError('', 'SIN_FUNCION'), 'matricular') : null,
    };
  } catch (err) {
    if (!(err instanceof MoodleError)) logger.warn({ tutorId, projectId: Number(projectId), err: err.message }, 'tutores/matricula-moodle: fallo al leer los cursos del campus');
    return { ...vacio, error: explicarError(err) || 'No se han podido leer los cursos del campus.' };
  }
}

/**
 * Matricula al tutor con `rol` en `cursoIds` del campus. Devuelve, curso a curso,
 * `{ id, nombre, resultado: 'matriculado'|'ya_estaba'|'error', motivo, comprobado, enlace }`.
 */
export async function matricular(tutorId, projectId, { rol, cursoIds }, { porQuien = null, ip = null, ...opciones } = {}) {
  const tutor = await elTutor(tutorId);
  if (!tutor.activo) throw new AppError('Este tutor está retirado: reactívalo antes de matricularlo en cursos.', 409, 'TUTOR_RETIRADO');
  const p = await prepararCampus(tutorId, projectId);
  if (!p.conexion) throw new AppError(p.aviso || p.error, 409, p.aviso ? 'SIN_CUENTA' : 'CAMPUS_NO_CONTESTA');
  const { conexion, moodleUserId, web } = p;
  const rolDado = rolesQueSePuedenDar(conexion).find((r) => r.rol === rol);
  if (!rolDado) throw new AppError('Ese rol no cuenta como tutora en este campus: elige Profesor, Profesor sin permiso de edición o uno de los añadidos en Integraciones › Moodle.', 400, 'VALIDATION_ERROR');

  // Los cursos tienen que ser de ESTE campus: un id suelto no se manda a Moodle.
  let todos;
  try {
    todos = await cursosDelCampus(conexion, opciones);
  } catch (err) {
    throw new AppError(explicarError(err) || 'No se han podido leer los cursos del campus.', 502, 'CAMPUS_NO_CONTESTA');
  }
  const delCampus = new Map(todos.map((c) => [c.id, textoDeMoodle(c.nombre) || `Curso ${c.id}`]));
  const ajeno = cursoIds.find((id) => !delCampus.has(Number(id)));
  if (ajeno) throw new AppError(`El curso ${ajeno} no está en este campus.`, 400, 'VALIDATION_ERROR');

  const resultados = await enTandas(cursoIds, paralelo(), async (cursoId) => {
    const salida = { id: Number(cursoId), nombre: delCampus.get(Number(cursoId)), enlace: enlaceDe(web, cursoId), motivo: null, comprobado: false };
    let gente;
    try {
      gente = await participantes(conexion, cursoId, opciones);
    } catch (err) {
      return { ...salida, resultado: 'error', motivo: explicarError(err) || 'No se ha podido leer el curso.' };
    }
    if ((rolesDe(gente, moodleUserId) || []).some((r) => r.shortname === rol)) {
      return { ...salida, resultado: 'ya_estaba', comprobado: true };
    }
    try {
      await llamar(conexion, FUNCION_MATRICULAR, {
        'enrolments[0][roleid]': idDelRol(gente, rol),
        'enrolments[0][userid]': moodleUserId,
        'enrolments[0][courseid]': Number(cursoId),
        // Si tenía una matrícula manual suspendida, vuelve a estar activa.
        'enrolments[0][suspend]': 0,
      }, opciones);
    } catch (err) {
      if (!(err instanceof MoodleError)) logger.warn({ tutorId, projectId: Number(projectId), curso: cursoId, err: err.message }, 'tutores/matricula-moodle: fallo al matricular');
      return { ...salida, resultado: 'error', motivo: explicarEscritura(err, 'matricular') || 'No se ha podido matricular en este curso.' };
    }
    // Lo hizo el CRM: se apunta antes de comprobar, para poder quitarlo al retirarlo.
    await query(
      `INSERT INTO tutor_moodle_matriculas (tutor_id, project_id, curso_moodle_id, curso_nombre, moodle_user_id, rol, matriculado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (tutor_id, project_id, curso_moodle_id) DO UPDATE
         SET curso_nombre = EXCLUDED.curso_nombre, moodle_user_id = EXCLUDED.moodle_user_id, rol = EXCLUDED.rol,
             matriculado_por = EXCLUDED.matriculado_por, matriculado_at = NOW(), quitada_por = NULL, quitada_at = NULL`,
      [tutorId, Number(projectId), Number(cursoId), salida.nombre, moodleUserId, rol, porQuien]);
    try {
      const roles = rolesDe(await participantes(conexion, cursoId, opciones), moodleUserId) || [];
      if (roles.some((r) => r.shortname === rol)) return { ...salida, resultado: 'matriculado', comprobado: true };
      return {
        ...salida, resultado: 'error',
        motivo: `Moodle no ha dado error, pero no sale como «${rolDado.nombre}» en el curso: revísalo en Moodle.`,
      };
    } catch {
      return { ...salida, resultado: 'matriculado', motivo: 'Hecho, pero no se ha podido comprobar en Moodle.' };
    }
  });

  olvidarCampus(projectId, moodleUserId);
  const cuenta = (r) => resultados.filter((x) => x.resultado === r).length;
  await anotar(porQuien, ip, 'moodle.matricular_tutor', {
    usuario_id: tutorId, nombre: tutor.nombre, project_id: Number(projectId), campus: p.base.campus,
    rol, rol_nombre: rolDado.nombre,
    cursos: resultados.map((r) => ({ id: r.id, nombre: r.nombre, resultado: r.resultado, motivo: r.motivo })),
  });
  return {
    ...p.base, rol, rol_nombre: rolDado.nombre, resultados,
    matriculados: cuenta('matriculado'), ya_estaban: cuenta('ya_estaba'), fallidos: cuenta('error'),
  };
}

// ─── QUITAR AL RETIRARLO (#1017) ─────────────────────────────────────────────────

/** Los cursos de ESE campus que son de sus formaciones (aunque la colaboración ya esté cerrada). */
async function cursosDeSusFormaciones(tutorId, projectId) {
  const { rows } = await query(
    `WITH suyos AS (
       SELECT product_id FROM tutor_collaborations WHERE tutor_id = $1
       UNION
       SELECT product_id FROM cursos_pendientes WHERE tutor_id = $1 AND product_id IS NOT NULL AND estado <> 'cancelado'
       UNION
       SELECT id FROM products WHERE responsable_desarrollo_id = $1
     )
     SELECT mc.curso_moodle_id, string_agg(DISTINCT pr.nombre, ', ') AS formaciones, MAX(mc.curso_nombre) AS curso_nombre
       FROM suyos s
       JOIN moodle_cursos_producto mc ON mc.product_id = s.product_id AND mc.project_id = $2
       JOIN products pr ON pr.id = s.product_id
      GROUP BY mc.curso_moodle_id`,
    [tutorId, projectId]);
  return new Map(rows.map((r) => [Number(r.curso_moodle_id), { formaciones: r.formaciones, curso_nombre: r.curso_nombre }]));
}

/** Los cursos de ESE campus donde lo matriculó el CRM y aún no se le han quitado. */
async function puestosPorElCrm(tutorId, projectId) {
  const { rows } = await query(
    `SELECT curso_moodle_id, curso_nombre, rol FROM tutor_moodle_matriculas
      WHERE tutor_id = $1 AND project_id = $2 AND quitada_at IS NULL`,
    [tutorId, projectId]);
  return new Map(rows.map((r) => [Number(r.curso_moodle_id), r]));
}

/** Por qué se le puede quitar ese curso: el CRM lo puso, es de sus formaciones, o las dos. */
function porQueSeQuita(id, puestos, formaciones) {
  const por = [];
  if (puestos.has(id)) por.push('crm');
  if (formaciones.has(id)) por.push('formacion');
  return por;
}

/**
 * Lo que se haría con UN curso, según sus roles en él (leídos ahora): `se_quita` si todos son de
 * tutora; `no_se_toca` si además tiene otro (alumna) o no tiene la matrícula activa.
 */
function decidir(roles, conexion) {
  if (!roles || roles.length === 0) {
    return { estado: 'no_se_toca', motivo: 'No tiene la matrícula activa en este curso: no lo ve.' };
  }
  const otros = roles.filter((r) => !esRolDeTutora(r.shortname, conexion));
  if (otros.length) {
    const nombres = otros.map((r) => rolParaMostrar(r, conexion).nombre).join(', ');
    return {
      estado: 'no_se_toca',
      motivo: `También es ${nombres} en este curso y Moodle quitaría su matrícula entera: quítale el rol de profesor a mano en Moodle.`,
    };
  }
  return { estado: 'se_quita', motivo: null };
}

/**
 * La vista previa de «Quitarle los cursos en Moodle» en un campus: cada curso donde está
 * matriculado, con lo que se haría. Solo se lee el rol de los que se podrían quitar (los
 * demás no se tocan y no hace falta llamar por ellos).
 */
export async function vistaPreviaQuitar(tutorId, projectId, opciones = {}) {
  const tutor = await elTutor(tutorId);
  const p = await prepararCampus(tutorId, projectId);
  const vacio = { ...p.base, activo: tutor.activo, cursos: [], falta: null };
  if (!p.conexion) return { ...vacio, aviso: p.aviso, error: p.error };
  const { conexion, moodleUserId, web } = p;
  const [puestos, formaciones, funciones] = await Promise.all([
    puestosPorElCrm(tutorId, projectId), cursosDeSusFormaciones(tutorId, projectId), funcionesDelServicio(conexion, opciones),
  ]);
  let suyos;
  try {
    suyos = await llamar(conexion, 'core_enrol_get_users_courses', { userid: moodleUserId }, opciones);
    if (!Array.isArray(suyos)) throw new MoodleError(NO_CONTESTA_COMO_MOODLE, 'NO_ES_MOODLE');
  } catch (err) {
    if (!(err instanceof MoodleError)) logger.warn({ tutorId, projectId: Number(projectId), err: err.message }, 'tutores/quitar-moodle: fallo al leer sus cursos');
    return { ...vacio, error: explicarError(err) || 'No se han podido leer sus cursos en el campus.' };
  }
  const lista = suyos
    .filter((c) => c && Number(c.id) > 1)
    .map((c) => ({ id: Number(c.id), nombre: textoDeMoodle(c.fullname || c.displayname || c.shortname) || `Curso ${c.id}` }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }) || a.id - b.id);

  const cursos = await enTandas(lista, paralelo(), async (c) => {
    const por = porQueSeQuita(c.id, puestos, formaciones);
    const salida = { ...c, enlace: enlaceDe(web, c.id), por, formaciones: formaciones.get(c.id)?.formaciones || null, roles: null };
    if (!por.length) {
      return { ...salida, estado: 'no_se_toca', motivo: 'No lo matriculó el CRM ni es de sus formaciones: no se toca.' };
    }
    try {
      const roles = rolesDe(await participantes(conexion, c.id, opciones), moodleUserId);
      return { ...salida, roles: (roles || []).map((r) => rolParaMostrar(r, conexion).nombre), ...decidir(roles, conexion) };
    } catch (err) {
      return { ...salida, estado: 'sin_leer', motivo: explicarError(err) || 'No se ha podido leer su rol en este curso.' };
    }
  });

  return {
    ...vacio,
    cursos,
    falta: funciones && !funciones.has(FUNCION_QUITAR) ? explicarEscritura(new MoodleError('', 'SIN_FUNCION'), 'quitar') : null,
  };
}

/**
 * Le quita la matrícula de profesor en `cursoIds` (solo a un tutor retirado). Lo que se puede
 * quitar se decide AQUÍ otra vez, con lo que hay ahora en Moodle: la vista previa no manda.
 * Curso a curso: `{ id, nombre, resultado: 'quitado'|'no_se_toca'|'no_estaba'|'error', motivo, enlace }`.
 */
export async function quitar(tutorId, projectId, { cursoIds }, { porQuien = null, ip = null, ...opciones } = {}) {
  const tutor = await elTutor(tutorId);
  if (tutor.activo) throw new AppError('Solo se le quitan los cursos a un tutor retirado: retíralo primero.', 409, 'TUTOR_ACTIVO');
  const p = await prepararCampus(tutorId, projectId);
  if (!p.conexion) throw new AppError(p.aviso || p.error, 409, p.aviso ? 'SIN_CUENTA' : 'CAMPUS_NO_CONTESTA');
  const { conexion, moodleUserId, web } = p;
  const [puestos, formaciones] = await Promise.all([puestosPorElCrm(tutorId, projectId), cursosDeSusFormaciones(tutorId, projectId)]);

  const resultados = await enTandas(cursoIds.map(Number), paralelo(), async (cursoId) => {
    const salida = {
      id: cursoId, nombre: puestos.get(cursoId)?.curso_nombre || formaciones.get(cursoId)?.curso_nombre || `Curso ${cursoId}`,
      enlace: enlaceDe(web, cursoId), motivo: null,
    };
    if (!porQueSeQuita(cursoId, puestos, formaciones).length) {
      return { ...salida, resultado: 'no_se_toca', motivo: 'No lo matriculó el CRM ni es de sus formaciones: no se toca.' };
    }
    let roles;
    try {
      roles = rolesDe(await participantes(conexion, cursoId, opciones), moodleUserId);
    } catch (err) {
      return { ...salida, resultado: 'error', motivo: explicarError(err) || 'No se ha podido leer el curso.' };
    }
    if (!roles) return { ...salida, resultado: 'no_estaba', motivo: 'Ya no tenía la matrícula activa en este curso.' };
    const d = decidir(roles, conexion);
    if (d.estado !== 'se_quita') return { ...salida, resultado: 'no_se_toca', motivo: d.motivo };
    try {
      await llamar(conexion, FUNCION_QUITAR, {
        'enrolments[0][userid]': moodleUserId,
        'enrolments[0][courseid]': cursoId,
      }, opciones);
    } catch (err) {
      if (!(err instanceof MoodleError)) logger.warn({ tutorId, projectId: Number(projectId), curso: cursoId, err: err.message }, 'tutores/quitar-moodle: fallo al quitar');
      return { ...salida, resultado: 'error', motivo: explicarEscritura(err, 'quitar') || 'No se ha podido quitar la matrícula en este curso.' };
    }
    let sigue = null;
    try {
      sigue = rolesDe(await participantes(conexion, cursoId, opciones), moodleUserId);
    } catch { /* no se ha podido comprobar: se da por hecho lo que Moodle aceptó */ }
    if (sigue && sigue.length) {
      // Moodle solo quita la matrícula MANUAL: si le llega por otra (cohorte, meta…), sigue.
      return { ...salida, resultado: 'error', motivo: 'Moodle no le ha quitado el curso: su matrícula no es manual (cohorte u otra). Quítasela a mano en Moodle.' };
    }
    await query(
      `UPDATE tutor_moodle_matriculas SET quitada_at = NOW(), quitada_por = $4
        WHERE tutor_id = $1 AND project_id = $2 AND curso_moodle_id = $3 AND quitada_at IS NULL`,
      [tutorId, Number(projectId), cursoId, porQuien]);
    return { ...salida, resultado: 'quitado', motivo: sigue === null ? 'Hecho, pero no se ha podido comprobar en Moodle.' : null };
  });

  olvidarCampus(projectId, moodleUserId);
  const cuenta = (r) => resultados.filter((x) => x.resultado === r).length;
  await anotar(porQuien, ip, 'moodle.quitar_cursos_tutor', {
    usuario_id: tutorId, nombre: tutor.nombre, project_id: Number(projectId), campus: p.base.campus,
    cursos: resultados.map((r) => ({ id: r.id, nombre: r.nombre, resultado: r.resultado, motivo: r.motivo })),
  });
  return {
    ...p.base, resultados,
    quitados: cuenta('quitado'), no_se_tocan: cuenta('no_se_toca') + cuenta('no_estaba'), fallidos: cuenta('error'),
  };
}
