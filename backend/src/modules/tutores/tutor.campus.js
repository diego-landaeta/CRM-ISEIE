/*
  CONSULTAS DE ALUMNOS · FASE 1 (#187): en qué campus atiende cada tutor y si
  está matriculado en ellos.

  De dónde salen los campus de un tutor, sin copiar nada:

    · sus `user_projects` activos: los campus que se le marcan al darlo de alta
      (son los mismos que mira Tutores para sus formaciones);
    · y los de sus EMPRESAS (`tutor_empresas`), leídos de
      `projects.sociedad_emisora_id` en el momento. «Asignar una empresa cubre
      todos sus proyectos, también los que se añadan después: se resuelve al
      consultar, no copiando filas» (#187).

  La matrícula (`tutor_campus`) es lo que dice el Moodle del campus, conectado en
  Integraciones (provider «moodle»): activa, pendiente o baja. Un campus sin
  Moodle conectado no se puede comprobar y se dice así, sin inventar un estado.
  Con la cuenta activa se cuentan también sus cursos (#1394): si no da clase en
  ninguno, sale «Sin cursos» en vez de «activa», con lo que hay que hacer.

  Quién recibe consultas de un campus (`tutoresQueRecibenConsultas`): tutores
  activos, disponibles («No disponible» = vacaciones o baja, decisión 6) y con la
  matrícula ACTIVA en ese campus. Lo usará el reparto de la fase 2 (#188).
*/
import { query } from '../../shared/config/db.js';
import { decrypt } from '../../shared/utils/crypto.js';
import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';
import {
  usuarioPorCorreo, usuarioPor, estadoDeLaMatricula, MoodleError, cuentaDelToken, cuentaDelCampus, cursosDe, matriculadosDe, esRolDeTutora,
  cursosComoTutora, buscarCuentasDelCampus, permitirAdminTutora,
} from '../../shared/services/moodle.client.js';
import { enEspera, mensajeDeEspera } from '../moodle/moodle.tokenRechazado.js';
import { rolesDeTutoraDelCampus } from '../../shared/services/moodle.client.js';

// Tutor = rol principal o añadido; el tutor redactor (CRM#708) también. `roles_extra` es un array de ENUM: se pide
// como texto para poder compararlo.
const ES_TUTOR = `(u.role IN ('tutor', 'tutor_redactor') OR COALESCE(u.roles_extra, '{}')::text[] && ARRAY['tutor', 'tutor_redactor'])`;

/** ¿Este usuario es tutor (como rol principal o añadido)? */
export async function esTutor(userId) {
  const { rows } = await query(`SELECT 1 FROM users u WHERE u.id = $1 AND ${ES_TUTOR}`, [userId]);
  return rows.length > 0;
}

/**
 * Los campus del tutor, con cómo le llegan y su matrícula.
 *
 * Un campus que le llega por los dos lados sale una vez, marcado como «campus»
 * (es lo que se le puso a mano) y con la empresa al lado.
 */
export async function campusDelTutor(tutorId) {
  const { rows } = await query(
    `WITH suyos AS (
       SELECT up.project_id, 'campus'::text AS via
         FROM user_projects up
        WHERE up.user_id = $1 AND up.active = true
       UNION
       SELECT p.id, 'empresa'::text
         FROM tutor_empresas te
         JOIN projects p ON p.sociedad_emisora_id = te.issuer_id AND p.active = true
        WHERE te.tutor_id = $1
     ),
     uno AS (
       SELECT project_id, MIN(via) AS via FROM suyos GROUP BY project_id
     )
     SELECT p.id AS project_id, p.nombre AS campus, uno.via,
            ii.id AS issuer_id, COALESCE(ii.alias, ii.razon_social) AS empresa,
            tc.estado, tc.comprobado_at, tc.error, tc.admin_sitio_excepcion_at, tc.admin_sitio_permitida,
            tc.cursos_tutora, tc.cursos_matriculada, tc.cursos_contados_at,
            (pi.id IS NOT NULL AND pi.active AND pi.encrypted_value IS NOT NULL) AS campus_conectado
       FROM uno
       JOIN projects p ON p.id = uno.project_id
       LEFT JOIN invoice_issuers ii ON ii.id = p.sociedad_emisora_id
       LEFT JOIN tutor_campus tc ON tc.tutor_id = $1 AND tc.project_id = p.id
       LEFT JOIN project_integrations pi ON pi.project_id = p.id AND pi.provider = 'moodle'
      ORDER BY p.nombre`,
    [tutorId]
  );
  return rows.map((r) => ({
    project_id: Number(r.project_id),
    campus: r.campus,
    via: r.via,                       // 'campus' (puesto a mano) | 'empresa'
    issuer_id: r.issuer_id ? Number(r.issuer_id) : null,
    empresa: r.empresa || null,
    campus_conectado: Boolean(r.campus_conectado),
    estado: r.estado || null,         // null = sin comprobar
    comprobado_at: r.comprobado_at || null,
    error: r.error || null,
    // Enlazada con la cuenta de administración del sitio, como excepción confirmada:
    // en ese campus responde y corrige desde Moodle, salvo que el campus la permita.
    admin_sitio_excepcion: r.admin_sitio_excepcion_at != null,
    admin_sitio_excepcion_at: r.admin_sitio_excepcion_at || null,
    // El plugin del campus (1.11.7, CRM#1118) la tiene en «Administradoras que dan clase»: responde
    // y corrige desde el CRM, en los cursos donde es tutora. Lo de la última comprobación.
    admin_sitio_permitida: r.admin_sitio_excepcion_at != null && Boolean(r.admin_sitio_permitida),
    // En cuántos cursos da clase (#1394), de la última vez que se contaron. null = no se sabe.
    cursos_tutora: numeroONull(r.cursos_tutora),
    cursos_matriculada: numeroONull(r.cursos_matriculada),
    cursos_contados_at: r.cursos_contados_at || null,
    // La cuenta existe y no está suspendida, pero no da clase en ningún curso: no es «activa».
    sin_cursos: sinCursos(r.estado, r.cursos_tutora),
  }));
}

const numeroONull = (v) => (v === null || v === undefined ? null : Number(v));

/**
 * «Sin cursos» (#1394): la cuenta existe y no está suspendida (`activa`), y al contar sus
 * cursos no tiene ninguno con un rol de tutora. Si no se han podido contar (null), no se dice.
 */
export const sinCursos = (estado, cursosTutora) => estado === 'activa' && numeroONull(cursosTutora) === 0;

/** Lo que se le dice a quien gestiona tutores cuando sale «Sin cursos» (#1394). */
export const AVISO_SIN_CURSOS = 'Tiene cuenta en el campus, pero no da clase en ningún curso: no verá alumnos, dudas ni entregas de ese campus. Matricúlala como profesora en sus cursos de Moodle y pulsa «Comprobar en los campus».';

/** Las empresas enteras del tutor. */
export async function empresasDelTutor(tutorId) {
  const { rows } = await query(
    `SELECT ii.id AS issuer_id, COALESCE(ii.alias, ii.razon_social) AS empresa, te.created_at,
            (SELECT COUNT(*) FROM projects p WHERE p.sociedad_emisora_id = ii.id AND p.active)::int AS campus
       FROM tutor_empresas te
       JOIN invoice_issuers ii ON ii.id = te.issuer_id
      WHERE te.tutor_id = $1
      ORDER BY 2`,
    [tutorId]
  );
  return rows.map((r) => ({ ...r, issuer_id: Number(r.issuer_id) }));
}

/** Los campus activos de una empresa. */
export async function campusDeLaEmpresa(issuerId) {
  const { rows } = await query(
    'SELECT id FROM projects WHERE sociedad_emisora_id = $1 AND active = true ORDER BY id', [issuerId]);
  return rows.map((r) => Number(r.id));
}

export async function existeEmpresa(issuerId) {
  const { rows } = await query('SELECT 1 FROM invoice_issuers WHERE id = $1', [issuerId]);
  return rows.length > 0;
}

export async function asignarEmpresa(tutorId, issuerId, porQuien) {
  await query(
    `INSERT INTO tutor_empresas (tutor_id, issuer_id, creado_por) VALUES ($1, $2, $3)
     ON CONFLICT (tutor_id, issuer_id) DO NOTHING`,
    [tutorId, issuerId, porQuien || null]
  );
}

/** Quita la empresa. Sus campus puestos a mano se quedan. */
export async function quitarEmpresa(tutorId, issuerId) {
  await query('DELETE FROM tutor_empresas WHERE tutor_id = $1 AND issuer_id = $2', [tutorId, issuerId]);
}

/** Le pone un campus (o se lo devuelve si lo tenía apagado). */
export async function asignarCampus(tutorId, projectId) {
  await query(
    `INSERT INTO user_projects (user_id, project_id, active) VALUES ($1, $2, true)
     ON CONFLICT (user_id, project_id) DO UPDATE SET active = true`,
    [tutorId, projectId]
  );
}

/** La conexión con el Moodle de un campus, o null si no está conectado. */
export async function conexionDelCampus(projectId) {
  const { rows } = await query(
    `SELECT encrypted_value, iv, auth_tag, config_public
       FROM project_integrations
      WHERE project_id = $1 AND provider = 'moodle' AND active = true AND encrypted_value IS NOT NULL`,
    [projectId]
  );
  const r = rows[0];
  if (!r || !r.config_public?.url) return null;
  // El campus rechazó el token (CRM#1253): hasta que toque reintentar, ni se descifra ni se llama.
  // Quien recibe esto lo trata como cualquier otro `error` de la conexión.
  const espera = enEspera(r.config_public);
  if (espera) return { error: mensajeDeEspera(espera), enEspera: true, projectId: Number(projectId) };
  try {
    // `projectId` y `rechazo` no son secretos: dejan que `llamar` apunte el rechazo del token y,
    // al volver a ir bien, retire el aviso (moodle.tokenRechazado.js).
    // `rolesTutora`: los roles que AÑADE este campus como de tutora (CRM-ISEIE#1001), ya resueltos
    // (Integraciones › Moodle o, si no hay nada guardado, el `.env`). Los lee `esRolDeTutora`.
    return {
      url: r.config_public.url, token: decrypt(r.encrypted_value, r.iv, r.auth_tag),
      projectId: Number(projectId), rechazo: r.config_public.token_rechazado || null,
      rolesTutora: rolesDeTutoraDelCampus(r.config_public).roles,
    };
  } catch (err) {
    logger.warn({ projectId, err: err.message }, 'tutores/campus: el token del Moodle no se puede descifrar');
    return { error: 'El token del campus no se puede descifrar: vuelve a guardarlo en Integraciones.' };
  }
}

/** Cuánto vale el recuento de sus cursos antes de repetirlo (#1394): cuesta una llamada por curso. */
export const CURSOS_FRESCOS_MS = Number(process.env.TUTORES_CAMPUS_CURSOS_FRESCA_MS || 10 * 60 * 1000);

/** ¿Toca volver a contar sus cursos? Al pulsar «Comprobar», sin contar aún o si el recuento es viejo. */
function tocaContar(vinculada, recontar) {
  if (recontar || !vinculada?.cursos_contados_at) return true;
  return Date.now() - new Date(vinculada.cursos_contados_at).getTime() > CURSOS_FRESCOS_MS;
}

/**
 * Sus cursos en el campus (#1394). Si el servicio del token no tiene las funciones de
 * matrículas, no se sabe (null) y no es un error de la comprobación; cualquier otro fallo
 * sube, y quien llama deja todo como estaba.
 */
async function contarCursos(conexion, moodleUserId, opciones) {
  try {
    return await cursosComoTutora(conexion, moodleUserId, opciones);
  } catch (err) {
    if (err instanceof MoodleError && (err.codigo === 'PERMISO' || err.codigo === 'SIN_FUNCION')) {
      return { matriculada: null, comoTutora: null };
    }
    throw err;
  }
}

/**
 * Antes de quitarle «activa» porque el campus dice que su cuenta no está: que el campus
 * conteste de verdad como un Moodle con este token (#1394). Si no, sube el error y el
 * estado se queda como estaba.
 */
async function confirmarQueContesta(conexion, opciones) {
  const delToken = await cuentaDelToken(conexion, opciones);
  if (!delToken.id) {
    throw new MoodleError('El campus no ha contestado como un Moodle: se deja todo como estaba y se vuelve a mirar en la próxima comprobación.', 'NO_ES_MOODLE');
  }
}

/**
 * Pregunta al campus por el tutor y guarda lo que diga.
 *
 * Si el campus no contesta (caído, lento, contesta con un error o con algo que no es de
 * un Moodle), el estado y sus cursos se quedan como estaban y se apunta el error: un
 * campus caído no puede dar de baja a nadie ni dejarla «Sin cursos» (#1394). Para quitar
 * «activa» porque su cuenta ya no aparece, primero se confirma que el campus contesta.
 *
 * Con la cuenta activa se cuentan además sus cursos (`cursos_*`): cada rato, no cada vez
 * que se abre su ficha, salvo con `recontar` (el botón «Comprobar en los campus»).
 */
async function comprobarUno(tutor, projectId, anterior, { recontar = false, ...opciones } = {}) {
  const conexion = await conexionDelCampus(projectId);
  if (!conexion) return { project_id: projectId, estado: anterior, sin_conectar: true };
  if (conexion.error) {
    await guardarError(tutor.id, projectId, anterior, conexion.error);
    return { project_id: projectId, estado: anterior, error: conexion.error };
  }
  try {
    const usuario = await usuarioPorCorreo(conexion, tutor.email, opciones);
    // La tutora puede cambiar su correo del CRM. Si con el correo nuevo sale OTRA cuenta del
    // campus, no se cambia la vinculada: con eso podría escribir y calificar como otro profesor.
    const { rows: [vinculada] } = await query(
      `SELECT moodle_user_id, admin_sitio_excepcion_at, cursos_tutora, cursos_contados_at
         FROM tutor_campus WHERE tutor_id = $1 AND project_id = $2`,
      [tutor.id, projectId]);
    const yaVinculada = vinculada?.moodle_user_id != null ? Number(vinculada.moodle_user_id) : null;
    if (yaVinculada && usuario?.id && Number(usuario.id) !== yaVinculada) {
      const mensaje = OTRA_CUENTA;
      logger.warn({ tutorId: tutor.id, projectId, vinculada: yaVinculada, nueva: usuario.id }, 'tutores/campus: el correo apunta a otra cuenta');
      await guardarError(tutor.id, projectId, anterior, mensaje);
      return { project_id: projectId, estado: anterior, error: mensaje };
    }
    // Una cuenta NUEVA por su correo que es la de administración del sitio no se enlaza
    // sola: solo como excepción confirmada en su ficha (`vincularAMano`). Ya enlazada, la
    // comprobación de cada hora no la toca ni la deshace.
    if (!yaVinculada && usuario?.id && await esAdminDelSitio(conexion, usuario.id, opciones)) {
      const mensaje = ADMIN_SIN_EXCEPCION;
      await query(
        `INSERT INTO tutor_campus (tutor_id, project_id, estado, moodle_user_id, comprobado_at, error)
         VALUES ($1, $2, 'pendiente', NULL, NOW(), $3)
         ON CONFLICT (tutor_id, project_id) DO UPDATE SET estado = 'pendiente', comprobado_at = NOW(), error = EXCLUDED.error`,
        [tutor.id, projectId, mensaje]);
      return { project_id: projectId, estado: 'pendiente', antes: anterior, error: mensaje };
    }
    // Vinculada a mano (su correo del CRM no es el de Moodle): se mira esa cuenta por su id.
    const cuenta = usuario || (yaVinculada ? await usuarioPor(conexion, 'id', yaVinculada, opciones) : null);
    const estado = estadoDeLaMatricula(cuenta, anterior);
    // Su cuenta ya no aparece y estaba activa: antes de darla de baja, que el campus conteste.
    if (!cuenta && anterior === 'activa') await confirmarQueContesta(conexion, opciones);
    // Sus cursos: solo con la cuenta activa. Si no, se olvidan (no se sabe hasta volver a contar).
    let cursos = null;
    if (estado === 'activa' && tocaContar(vinculada, recontar)) cursos = await contarCursos(conexion, cuenta.id, opciones);
    else if (estado !== 'activa') cursos = { matriculada: null, comoTutora: null, olvidar: true };
    await query(
      `INSERT INTO tutor_campus (tutor_id, project_id, estado, moodle_user_id, comprobado_at, error,
                                 cursos_tutora, cursos_matriculada, cursos_contados_at)
       VALUES ($1, $2, $3, $4, NOW(), NULL, $6, $7, CASE WHEN $8::boolean THEN NOW() END)
       ON CONFLICT (tutor_id, project_id) DO UPDATE
         SET estado = EXCLUDED.estado, moodle_user_id = COALESCE(tutor_campus.moodle_user_id, EXCLUDED.moodle_user_id),
             comprobado_at = NOW(), error = NULL,
             cursos_tutora = CASE WHEN $5::boolean THEN EXCLUDED.cursos_tutora ELSE tutor_campus.cursos_tutora END,
             cursos_matriculada = CASE WHEN $5::boolean THEN EXCLUDED.cursos_matriculada ELSE tutor_campus.cursos_matriculada END,
             cursos_contados_at = CASE WHEN $5::boolean THEN EXCLUDED.cursos_contados_at ELSE tutor_campus.cursos_contados_at END`,
      [tutor.id, projectId, estado, cuenta?.id || null,
        cursos !== null, cursos?.comoTutora ?? null, cursos?.matriculada ?? null, cursos !== null && !cursos.olvidar]
    );
    const cursosTutora = cursos !== null ? (cursos.comoTutora ?? null) : numeroONull(vinculada?.cursos_tutora);
    // Con la excepción de la cuenta de administración del sitio: lo que dice hoy el campus de
    // ella (1.11.7). Si cambia su lista «Administradoras que dan clase», aquí se entera.
    if (yaVinculada && vinculada?.admin_sitio_excepcion_at) {
      const permitida = await adminPermitida(conexion, yaVinculada, opciones);
      if (permitida !== null) {
        await query('UPDATE tutor_campus SET admin_sitio_permitida = $3 WHERE tutor_id = $1 AND project_id = $2',
          [tutor.id, projectId, permitida]);
      }
    }
    return {
      project_id: projectId, estado, antes: anterior,
      cursos_tutora: cursosTutora, sin_cursos: sinCursos(estado, cursosTutora),
    };
  } catch (err) {
    const mensaje = err instanceof MoodleError ? err.message : 'No se ha podido comprobar en el campus.';
    if (!(err instanceof MoodleError)) logger.warn({ projectId, err: err.message }, 'tutores/campus: fallo al comprobar');
    await guardarError(tutor.id, projectId, anterior, mensaje);
    return { project_id: projectId, estado: anterior, error: mensaje };
  }
}

async function guardarError(tutorId, projectId, anterior, mensaje) {
  // Sin estado anterior no hay fila que conservar: el error se enseña en la
  // respuesta y la próxima comprobación lo vuelve a intentar.
  if (!anterior) return;
  await query(
    'UPDATE tutor_campus SET error = $3, comprobado_at = NOW() WHERE tutor_id = $1 AND project_id = $2',
    [tutorId, projectId, mensaje]
  );
}

// ─── Vincular a mano su cuenta de Moodle (punto 2 de la revisión de la #689) ──
//
// Va por empresa (Diego, 06/11 y 10/11): una tutora que da clase en CEDIA y en
// ISEIE tiene una cuenta vinculada en CADA campus (`tutor_campus`, una fila por
// campus), y cada vínculo lo pone quien gestiona tutores en ESA empresa. Que quien
// pide lleve el campus lo mira el controlador; aquí, que la tutora lo tenga y que
// la cuenta sea de verdad la de una profesora de ese campus.

/** El error cuando su correo lleva a otra cuenta del campus (el panel ofrece «Vincular de nuevo»). */
export const OTRA_CUENTA = 'El correo apunta a otra cuenta del campus distinta de la vinculada. Si es correcto, pulsa «Vincular de nuevo».';

/**
 * La cuenta de administración del sitio, como excepción (Diego, 24/11: una tutora que solo
 * tiene esa cuenta y da clase con ella «es necesario que entre»). Lo que ve quien la enlaza
 * antes de confirmar, y lo que ve la tutora en ese campus: el plugin del CRM no envía ni
 * califica como el administrador del sitio (1.10.1), así que responde y corrige en Moodle.
 */
export const AVISO_EXCEPCION_ADMIN = 'Es la cuenta de administración del sitio; se enlaza igual porque ella da clase con ella.';
export const SOLO_DESDE_MOODLE = 'Es la cuenta de administración del sitio: responde y corrige desde Moodle.';
/** Su correo lleva a la cuenta de administración del sitio: no se enlaza sola. */
export const ADMIN_SIN_EXCEPCION = 'Su cuenta de este campus es la de administración del sitio y no se enlaza sola. Si da clase con ella, pulsa «Vincular a mano», búscala por su correo y confirma la excepción.';

/**
 * ¿Esa cuenta del campus es la de administración del sitio? Para la comprobación de cada
 * hora: si el plugin no lo puede decir (anterior a la 1.10.2) o el campus no contesta, se
 * sigue como siempre (false) y la comprobación no falla por esto.
 */
async function esAdminDelSitio(conexion, moodleUserId, opciones) {
  try {
    return Boolean((await cuentaDelCampus(conexion, moodleUserId, opciones))?.esAdministrador);
  } catch {
    return false;
  }
}

/**
 * ¿El plugin del campus deja al CRM enviar y calificar como esa administradora del sitio?
 * (1.11.7, «Administradoras que dan clase», CRM#1118.) true / false, o null si no se puede
 * saber (el campus no contesta, o su plugin no tiene `local_crm_cuenta`): entonces quien
 * llama deja lo que había.
 */
async function adminPermitida(conexion, moodleUserId, opciones) {
  try {
    const datos = await cuentaDelCampus(conexion, moodleUserId, opciones);
    return datos ? Boolean(datos.esAdministrador && datos.permitida) : null;
  } catch {
    return null;
  }
}

/**
 * ¿En ese campus está enlazada con la cuenta de administración del sitio (excepción) y el
 * campus no la deja responder ni calificar desde el CRM? Entonces responder y corregir van en
 * Moodle: el CRM lo dice en vez de intentarlo. Si el campus la tiene en «Administradoras que
 * dan clase» (plugin 1.11.7, `admin_sitio_permitida`), no: va como cualquier tutora.
 */
export async function soloDesdeMoodle(tutorId, projectId) {
  if (!tutorId || !projectId) return false;
  const { rows } = await query(
    `SELECT 1 FROM tutor_campus
      WHERE tutor_id = $1 AND project_id = $2 AND admin_sitio_excepcion_at IS NOT NULL AND NOT admin_sitio_permitida`,
    [tutorId, projectId]);
  return rows.length > 0;
}


/**
 * Que la tutora tenga ese campus (puesto a mano o por su empresa), como lo pone
 * «Asignar campus». Sin esto, vincular creaba la fila de `tutor_campus` de un
 * campus que nadie le había dado y se saltaba esa comprobación (Diego, 10/11).
 */
export async function exigirCampusDeLaTutora(tutorId, projectId) {
  const suyos = await campusDelTutor(tutorId);
  if (!suyos.some((c) => c.project_id === Number(projectId))) {
    throw new AppError('Esta tutora no tiene ese campus: asígnale primero el campus.', 409, 'CAMPUS_NO_ASIGNADO');
  }
}

/** La conexión del campus, o un error que se entiende si no está conectado. */
async function conexionUsable(projectId) {
  const conexion = await conexionDelCampus(projectId);
  if (!conexion) throw new AppError('Este campus no está conectado en Integraciones', 409, 'SIN_CONEXION');
  if (conexion.error) throw new AppError(conexion.error, 409, 'SIN_CONEXION');
  return conexion;
}

const errorDelCampus = (err, porDefecto) => (err instanceof AppError ? err
  : new AppError(err instanceof MoodleError ? err.message : porDefecto, 502, 'MOODLE'));

/**
 * Que esa cuenta se pueda vincular a una tutora en ese campus: que sea profesora
 * (`editingteacher` o `teacher`) de al menos un curso del campus, que no sea la
 * cuenta del token, con la que el propio CRM habla con el campus, y que no sea
 * administradora del sitio aunque dé clase (Diego: «nunca el administrador del sitio»),
 * salvo con `excepcionAdmin` (Diego, 24/11): quien gestiona tutores lo confirma en la
 * ficha. Sin confirmar, el 409 ADMIN_DEL_SITIO lleva la cuenta (`data.cuenta`) y el aviso
 * para poder confirmarlo; solo si de verdad da clase con ella.
 *
 * El administrador del sitio: la API de Moodle solo dice si lo es la cuenta del token,
 * así que se pregunta al plugin (`local_crm_cuenta`, 1.10.2). Con un plugin anterior no
 * se puede saber: se sigue como antes (si no da clase, se rechaza por no ser profesora;
 * si da clase, se vincula, y el plugin, desde la 1.10.1, no envía ni califica como él)
 * y queda dicho en el log.
 */
async function exigirCuentaDeProfesora(conexion, cuenta, opciones, { excepcionAdmin = false } = {}) {
  const delToken = await cuentaDelToken(conexion, opciones);
  if (delToken.id && delToken.id === Number(cuenta.id)) {
    throw new AppError('Esa es la cuenta con la que el CRM se conecta al campus, no la de una tutora.', 409, 'NO_ES_PROFESORA');
  }
  const datos = await cuentaDelCampus(conexion, cuenta.id, opciones);
  if (!datos) {
    logger.warn({ campus: conexion.url, moodleUserId: Number(cuenta.id) },
      'tutores/campus: el plugin del campus no tiene local_crm_cuenta (anterior a la 1.10.2): no se puede saber si es el administrador del sitio');
  }
  const adminDelSitio = Boolean(datos?.esAdministrador);
  // Plugin 1.11.7: el campus la tiene en «Administradoras que dan clase» (CRM#1118).
  const permitida = adminDelSitio && Boolean(datos?.permitida);
  // Primero, que dé clase con ella: la excepción solo se ofrece a quien da clase.
  if (!(await daClase(conexion, cuenta.id, opciones))) {
    throw new AppError('Esa cuenta no es profesora de ningún curso de este campus: solo se vincula la cuenta con la que da clase.', 409, 'NO_ES_PROFESORA');
  }
  if (adminDelSitio && !excepcionAdmin) {
    throw new AppError(
      'Esa cuenta es la del administrador del sitio: no se vincula a una tutora sin confirmar la excepción en su ficha.',
      409, 'ADMIN_DEL_SITIO',
      {
        cuenta: { id: Number(cuenta.id), nombre: cuenta.nombre ?? null, email: cuenta.email ?? null, suspendido: Boolean(cuenta.suspendido) },
        aviso: AVISO_EXCEPCION_ADMIN,
      });
  }
  return { adminDelSitio, permitida };
}

/** ¿Es profesora de algún curso del campus? De uno en uno y parando en el primero: lo normal es que lo sea del primero. */
async function daClase(conexion, moodleUserId, opciones) {
  for (const curso of await cursosDe(conexion, moodleUserId, opciones)) {
    const yo = (await matriculadosDe(conexion, curso.id, opciones)).find((u) => u.id === Number(moodleUserId));
    if (yo?.roles.some((r) => esRolDeTutora(r, conexion))) return true;
  }
  return false;
}

/**
 * Olvida la cuenta de Moodle vinculada en ese campus y vuelve a buscarla por su correo.
 * Para cuando su cuenta del campus cambia de verdad (se rehízo, cambió de correo): lo
 * decide quien gestiona tutores, no la propia tutora. Solo ese campus: el vínculo de
 * otra empresa no se toca.
 */
export async function desvincularCuenta(tutorId, projectId, opciones = {}) {
  await exigirCampusDeLaTutora(tutorId, projectId);
  await query(
    `UPDATE tutor_campus SET moodle_user_id = NULL, error = NULL, admin_sitio_excepcion_at = NULL, admin_sitio_excepcion_por = NULL,
            admin_sitio_permitida = false, cursos_tutora = NULL, cursos_matriculada = NULL, cursos_contados_at = NULL
      WHERE tutor_id = $1 AND project_id = $2`,
    [tutorId, projectId]);
  return comprobarTutor(tutorId, { soloProyectos: [Number(projectId)], ...opciones });
}

/**
 * Buscar la cuenta de Moodle de una tutora cuando su correo del CRM no es el de Moodle,
 * por su correo de Moodle. (Por nombre de usuario no: Moodle solo lo enseña a quien puede
 * editar usuarios, y el usuario del servicio no puede.) Devuelve lo justo para confirmar
 * que es ella (nombre y correo), o null si no hay ninguna. Una cuenta que no se podría
 * vincular (no es profesora del campus) se dice ya aquí, no al pulsar «vincular».
 */
export async function buscarCuentaMoodle(tutorId, projectId, texto, opciones = {}) {
  await exigirCampusDeLaTutora(tutorId, projectId);
  const conexion = await conexionUsable(projectId);
  const q = String(texto || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q)) throw new AppError('Escribe su correo de Moodle', 400, 'VALIDATION_ERROR');
  try {
    const cuenta = await usuarioPorCorreo(conexion, q, opciones);
    if (cuenta) await exigirCuentaDeProfesora(conexion, cuenta, opciones);
    return cuenta;
  } catch (err) {
    throw errorDelCampus(err, 'No se ha podido buscar en el campus.');
  }
}

/**
 * Buscar su cuenta por nombre, usuario o parte del correo (CRM-ISEIE#882, plugin 1.21.0). Salen solo
 * cuentas que dan clase en el campus; la del propio CRM no. Al enlazar se vuelve a comprobar todo
 * (`vincularAMano`), así que esto no abre nada nuevo.
 */
export async function buscarCuentasMoodle(tutorId, projectId, texto, opciones = {}) {
  await exigirCampusDeLaTutora(tutorId, projectId);
  const conexion = await conexionUsable(projectId);
  const q = String(texto || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (q.length < 3) throw new AppError('Escribe al menos 3 letras de su nombre, su usuario o su correo.', 400, 'VALIDATION_ERROR');
  let r;
  try {
    r = await buscarCuentasDelCampus(conexion, q, opciones);
  } catch (err) {
    throw errorDelCampus(err, 'No se ha podido buscar en el campus.');
  }
  if (!r) throw new AppError('Este campus aún no deja buscar por nombre: escribe su correo de Moodle completo.', 409, 'PLUGIN_ANTIGUO');
  return r;
}

/** Los rechazos del plugin al permitir (1.21.0), dichos para quien está en la ficha. */
const RECHAZO_AL_PERMITIR = {
  admintutoranoadmin: 'En el campus esa cuenta ya no es de administración del sitio: no hace falta permitirla.',
  admintutorasincursos: 'Esa cuenta no da clase en ningún curso del campus: primero tiene que ser profesora de alguno.',
  admintutoraocupado: 'El campus está guardando otro cambio. Vuelve a probar en unos segundos.',
};

/**
 * «Que pueda responder y corregir desde el CRM» (CRM-ISEIE#882): pone o quita la cuenta enlazada en
 * «Administradoras que dan clase» del campus (CRM#1118), sin entrar en Moodle. Solo para quien
 * está enlazada con la cuenta de administración del sitio como excepción confirmada: el resto ya
 * puede. Lo que queda es lo que dice el campus, no lo que se pidió.
 */
export async function permitirResponder(tutorId, projectId, permitir, opciones = {}) {
  await exigirCampusDeLaTutora(tutorId, projectId);
  const { rows: [f] } = await query(
    'SELECT moodle_user_id, admin_sitio_excepcion_at FROM tutor_campus WHERE tutor_id = $1 AND project_id = $2', [tutorId, projectId]);
  if (!f?.moodle_user_id || !f.admin_sitio_excepcion_at) {
    throw new AppError('Solo hace falta con una cuenta de administración del sitio enlazada en este campus.', 409, 'SIN_EXCEPCION');
  }
  const conexion = await conexionUsable(projectId);
  let r;
  try {
    r = await permitirAdminTutora(conexion, Number(f.moodle_user_id), permitir === true, opciones);
  } catch (err) {
    const rechazo = RECHAZO_AL_PERMITIR[err?.errorcode];
    throw rechazo ? new AppError(rechazo, 409, 'NO_SE_PUEDE_PERMITIR') : errorDelCampus(err, 'No se ha podido cambiar en el campus.');
  }
  if (!r) {
    throw new AppError('El plugin de este campus es anterior a la 1.21.0: hay que ponerlo al día para hacerlo desde aquí.', 409, 'PLUGIN_ANTIGUO');
  }
  // Solo si sigue enlazada con esa misma cuenta: si alguien la cambió mientras, no se toca la nueva.
  await query(
    'UPDATE tutor_campus SET admin_sitio_permitida = $3 WHERE tutor_id = $1 AND project_id = $2 AND moodle_user_id = $4 AND admin_sitio_excepcion_at IS NOT NULL',
    [tutorId, projectId, r.permitida, f.moodle_user_id]);
  return { moodleUserId: Number(f.moodle_user_id), permitida: r.permitida };
}

/**
 * Vincula a mano la tutora con esa cuenta de Moodle (la que ha confirmado quien gestiona
 * tutores). La comprobación de cada hora la respeta: busca esa cuenta por su id.
 *
 * Con `excepcionAdminDelSitio` (lo confirma quien gestiona tutores, viendo el aviso), la
 * cuenta de administración del sitio se enlaza igual si da clase con ella, y queda anotado
 * cuándo y quién (`admin_sitio_excepcion_*`) y en el registro. Vincular otra cuenta lo quita.
 *
 * Solo cambia la fila que ya hay: nunca crea la de un campus que la tutora no tiene.
 */
export async function vincularAMano(tutorId, projectId, moodleUserId, { excepcionAdminDelSitio = false, porQuien = null, ...opciones } = {}) {
  await exigirCampusDeLaTutora(tutorId, projectId);
  const conexion = await conexionUsable(projectId);
  let cuenta;
  let adminDelSitio = false;
  let permitida = false;
  try {
    cuenta = await usuarioPor(conexion, 'id', moodleUserId, opciones);
    if (!cuenta) throw new AppError('Esa cuenta no existe en el campus', 404, 'NOT_FOUND');
    ({ adminDelSitio, permitida } = await exigirCuentaDeProfesora(conexion, cuenta, opciones, { excepcionAdmin: excepcionAdminDelSitio === true }));
  } catch (err) {
    throw errorDelCampus(err, 'No se ha podido leer el campus.');
  }
  const { rowCount } = await query(
    `UPDATE tutor_campus SET estado = $3, moodle_user_id = $4, comprobado_at = NOW(), error = NULL,
            admin_sitio_excepcion_at = CASE WHEN $5::boolean THEN NOW() ELSE NULL END,
            admin_sitio_excepcion_por = CASE WHEN $5::boolean THEN $6::int ELSE NULL END,
            admin_sitio_permitida = $5::boolean AND $7::boolean,
            cursos_tutora = NULL, cursos_matriculada = NULL, cursos_contados_at = NULL
      WHERE tutor_id = $1 AND project_id = $2`,
    [tutorId, projectId, estadoDeLaMatricula(cuenta), cuenta.id, adminDelSitio, porQuien, permitida]);
  if (!rowCount) {
    // Tiene el campus, pero aún no se ha mirado en él (se le dio sin el Moodle conectado,
    // o el campus no contestó): primero esa comprobación, que es la que crea la fila.
    throw new AppError('Aún no se ha comprobado su matrícula en este campus: pulsa «Comprobar en los campus» y vuelve a vincular.', 409, 'SIN_COMPROBAR');
  }
  // Otra cuenta, otros cursos (#1394): se cuentan ya. Si el campus no contesta ahora, se
  // quedan sin contar y los cuenta la próxima comprobación; el vínculo ya está hecho.
  if (estadoDeLaMatricula(cuenta) === 'activa') {
    try {
      const cursos = await contarCursos(conexion, cuenta.id, opciones);
      await query(
        `UPDATE tutor_campus SET cursos_tutora = $3, cursos_matriculada = $4, cursos_contados_at = NOW()
          WHERE tutor_id = $1 AND project_id = $2`,
        [tutorId, projectId, cursos.comoTutora, cursos.matriculada]);
    } catch (err) {
      logger.warn({ tutorId, projectId: Number(projectId), err: err.message }, 'tutores/campus: no se han podido contar sus cursos al vincular');
    }
  }
  if (adminDelSitio) {
    logger.warn({ tutorId, projectId: Number(projectId), moodleUserId: Number(cuenta.id), porQuien, permitida },
      permitida
        ? 'tutores/campus: enlazada con la cuenta de administración del sitio, como excepción confirmada (el campus la permite: responde y corrige desde el CRM)'
        : 'tutores/campus: enlazada con la cuenta de administración del sitio, como excepción confirmada (responde y corrige desde Moodle)');
  }
  return { ...cuenta, adminDelSitio, adminPermitida: permitida };
}

/**
 * Comprueba el tutor en todos sus campus (o solo en `soloProyectos`).
 * Devuelve sus campus ya actualizados y la lista de lo que ha pasado.
 */
export async function comprobarTutor(tutorId, { soloProyectos = null, ...opciones } = {}) {
  const { rows } = await query('SELECT id, email FROM users WHERE id = $1', [tutorId]);
  const tutor = rows[0];
  if (!tutor) return { campus: [], resultados: [] };
  const antes = await campusDelTutor(tutorId);
  const resultados = [];
  for (const c of antes) {
    if (soloProyectos && !soloProyectos.includes(c.project_id)) continue;
    // De uno en uno: son pocos campus por tutor y así no se le cae un Moodle encima.
    resultados.push(await comprobarUno(tutor, c.project_id, c.estado, opciones));
  }
  return { campus: await campusDelTutor(tutorId), resultados };
}

/** Cuánto vale una comprobación antes de repetirla al abrir la ficha. */
export const COMPROBACION_FRESCA_MS = Number(process.env.TUTORES_CAMPUS_FRESCA_MS || 30 * 1000);

/**
 * Al abrir la ficha del tutor: vuelve a preguntar a los campus conectados cuya
 * comprobación tenga más de 30 segundos (para no preguntar dos veces seguidas). Así lo que se ve es lo de ahora, sin
 * pulsar «Comprobar en los campus» (Diana, prueba a mano del 19/10).
 */
export async function comprobarSiHaceFalta(tutorId, opciones = {}) {
  const ahora = Date.now();
  const viejos = (await campusDelTutor(tutorId))
    .filter((c) => c.campus_conectado
      && (!c.comprobado_at || ahora - new Date(c.comprobado_at).getTime() > COMPROBACION_FRESCA_MS))
    .map((c) => c.project_id);
  if (!viejos.length) return { campus: null, resultados: [] };
  return comprobarTutor(tutorId, { soloProyectos: viejos, ...opciones });
}

/**
 * Todos los tutores activos, en todos sus campus. Lo llama el trabajo
 * programado. Devuelve cuántos ha mirado y los que han cambiado de estado.
 */
export async function comprobarTodos(opciones) {
  const { rows } = await query(
    `SELECT u.id FROM users u WHERE u.active = true AND ${ES_TUTOR} ORDER BY u.id`);
  let mirados = 0;
  const cambios = [];
  for (const { id } of rows) {
    const { resultados } = await comprobarTutor(Number(id), opciones);
    for (const r of resultados) {
      if (r.sin_conectar) continue;
      mirados += 1;
      // Solo lo que cambia de verdad: la primera comprobación no es un cambio.
      if (r.antes && r.estado && r.estado !== r.antes) {
        cambios.push({ tutor_id: Number(id), project_id: r.project_id, de: r.antes, a: r.estado });
      }
    }
  }
  return { tutores: rows.length, mirados, cambios };
}

/**
 * Los tutores que pueden recibir consultas de un campus: activos, disponibles y
 * con la matrícula ACTIVA en ese campus (por campus o por empresa). Un tutor sin
 * matrícula, o de baja en el campus, no recibe consultas de ese proyecto.
 */
export async function tutoresQueRecibenConsultas(projectId) {
  const { rows } = await query(
    `SELECT u.id, u.nombre, u.email
       FROM users u
       JOIN tutor_campus tc ON tc.tutor_id = u.id AND tc.project_id = $1 AND tc.estado = 'activa'
      WHERE u.active = true
        AND u.consultas_disponible
        AND ${ES_TUTOR}
        AND (
          EXISTS (SELECT 1 FROM user_projects up
                   WHERE up.user_id = u.id AND up.project_id = $1 AND up.active = true)
          OR EXISTS (SELECT 1 FROM tutor_empresas te
                       JOIN projects p ON p.sociedad_emisora_id = te.issuer_id AND p.active = true
                      WHERE te.tutor_id = u.id AND p.id = $1)
        )
      ORDER BY u.nombre`,
    [projectId]
  );
  return rows.map((r) => ({ ...r, id: Number(r.id) }));
}

/**
 * «No disponible» de Consultas (vacaciones o baja), en sus columnas propias
 * (migración 223). No son las del reparto de prospectos (`is_available`): una
 * gestora que además es tutora no deja de recibir prospectos por esto, ni al
 * revés (QA de Diego, 22/10, punto 6).
 */
export async function ponerDisponible(tutorId, disponible, motivo) {
  const { rows } = await query(
    `UPDATE users
        SET consultas_disponible = $1,
            consultas_no_disponible_motivo = CASE WHEN $1 = false THEN $2 ELSE NULL END,
            consultas_no_disponible_desde  = CASE WHEN $1 = false THEN NOW() ELSE NULL END,
            updated_at = NOW()
      WHERE id = $3
      RETURNING consultas_disponible, consultas_no_disponible_motivo, consultas_no_disponible_desde`,
    [disponible, motivo || null, tutorId]
  );
  return rows[0] || null;
}

export async function disponibilidad(tutorId) {
  const { rows } = await query(
    `SELECT consultas_disponible, consultas_no_disponible_motivo, consultas_no_disponible_desde
       FROM users WHERE id = $1`, [tutorId]);
  return rows[0] || null;
}
