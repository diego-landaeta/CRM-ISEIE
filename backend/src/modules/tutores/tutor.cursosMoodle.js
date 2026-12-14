/*
  LOS CURSOS DE MOODLE DEL TUTOR, CON SU ROL (CRM#1426 / CRM-ISEIE#1018).

  Para saber de un vistazo si un tutor está bien dado de alta: en su ficha (Tutores y
  Usuarios), campus a campus, los cursos en los que está matriculado, con su rol en cada
  uno (Profesor, Profesor sin permiso de edición, Gestor…) y si ese rol cuenta como
  tutora EN ESE CAMPUS (CRM#1393: «Profesor» y «Profesor sin edición» siempre; los
  añadidos en Integraciones › Moodle o, de serie, `MOODLE_ROLES_TUTORA`). Se decide
  siempre con la conexión del campus (`conexionDelCampus`, que trae `rolesTutora`).

  Solo LEE de Moodle, con el token del campus y su cuenta vinculada (`tutor_campus`):

    · la lista de sus cursos, una llamada (`core_enrol_get_users_courses`);
    · su rol en cada curso, una llamada por curso (`core_enrol_get_enrolled_users`,
      solo `id,roles` de los matriculados activos). Moodle no da el rol en la lista.

  Para no castigar al campus (el hosting de CEDIA corta a 20 conexiones por segundo):
    · todas las llamadas pasan por el freno común (`moodle.limitador.js`) y aquí van de
      `paralelo()` en `paralelo()` (2), como «Mi campus»;
    · se pide el rol POR PÁGINAS de `porPagina()` cursos (20): un tutor con 96 cursos no
      dispara 96 llamadas al abrir su ficha, sino 20 y «Ver más»;
    · lo leído se guarda `cacheMs()` (10 min) por campus y cuenta; «Actualizar» lo vuelve
      a pedir. Un curso que falla no se guarda: se vuelve a intentar la próxima vez.

  Una respuesta que no es de un Moodle (un proxy, un hosting caído) es un error, no «0
  cursos»: si no, saldría sin cursos quien da clase.

  Matricularle en más cursos es la #1395: aquí no se escribe nada.
*/
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import {
  llamar, MoodleError, textoDeMoodle, urlDelCampus, esRolDeTutora, esRolExtraDeTutora, esRolDeRedactora,
} from '../../shared/services/moodle.client.js';
import { peticionCerrada } from '../../shared/services/moodle.limitador.js';
import { NOMBRES_DE_ROL } from '../integrations/moodle-roles-tutora.controller.js';
import { conexionDelCampus, campusDelTutor } from './tutor.campus.js';
import { paralelo, enTandas } from './tutor.micampus.js';

/** Cursos por página al leer el rol de cada uno (`TUTORES_CURSOS_MOODLE_POR_PAGINA`, 20; entre 1 y 50). */
export const porPagina = (env = process.env) => {
  const n = parseInt(env.TUTORES_CURSOS_MOODLE_POR_PAGINA || '20', 10);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 50) : 20;
};

/** Cuánto vale lo leído antes de volver a pedirlo (`TUTORES_CURSOS_MOODLE_CACHE_MS`, 10 min). */
export const cacheMs = (env = process.env) => {
  const n = parseInt(env.TUTORES_CURSOS_MOODLE_CACHE_MS || String(10 * 60 * 1000), 10);
  return Number.isInteger(n) && n >= 0 ? n : 10 * 60 * 1000;
};

/** Lo leído, por campus y cuenta: `${projectId}:${moodleUserId}` → { at, cursos, roles: Map(cursoId → { at, ... }) }. */
const cache = new Map();

/** Para las pruebas. */
export const olvidarLoLeido = () => cache.clear();

/**
 * Los roles de serie de Moodle, como se leen en su traducción al español. Los que deciden si
 * cuenta como tutora vienen de Integraciones (`NOMBRES_DE_ROL`); aquí, además, los que salen
 * en la ficha y no cuentan: que diga «Estudiante» y no «student».
 */
const NOMBRES_EN_LA_FICHA = {
  student: 'Estudiante',
  guest: 'Invitado',
  user: 'Usuario identificado',
  frontpage: 'Usuario identificado en la página principal',
  ...NOMBRES_DE_ROL,
};

const NO_CONTESTA_COMO_MOODLE = 'El campus no ha contestado como un Moodle: vuelve a intentarlo en un rato.';

/**
 * Un rol de Moodle tal como se enseña: su nombre en español (los de serie), el que le dio
 * el campus o, si no hay, su nombre corto; y si cuenta como tutora en ESE campus.
 */
export function rolParaMostrar(r, conexion) {
  const rol = String(r?.shortname || r?.rol || '').trim();
  const propio = textoDeMoodle(r?.name || '').trim();
  return {
    rol,
    nombre: NOMBRES_EN_LA_FICHA[rol] || propio || rol,
    cuenta: esRolDeTutora(rol, conexion),
    // Cuenta porque el campus lo añadió (Integraciones › Moodle), no por ser «Profesor».
    anadido: esRolExtraDeTutora(rol, conexion),
    // «Tutor redactor» (CRM-ISEIE#962): de serie vale para redactar el curso, no como tutora.
    redacta: esRolDeRedactora(rol),
  };
}

/** Sus cursos en el campus, con la matrícula activa. Estricto: lo que no es una lista, error. */
async function cursosDelUsuario(conexion, moodleUserId, opciones) {
  const r = await llamar(conexion, 'core_enrol_get_users_courses', { userid: Number(moodleUserId) }, opciones);
  if (!Array.isArray(r)) throw new MoodleError(NO_CONTESTA_COMO_MOODLE, 'NO_ES_MOODLE');
  return r
    .filter((c) => c && Number(c.id) > 1)
    .map((c) => ({
      id: Number(c.id),
      nombre: textoDeMoodle(c.fullname || c.displayname || c.shortname) || null,
      nombre_corto: c.shortname ? textoDeMoodle(c.shortname) : null,
      // Un curso oculto a los alumnos también es algo que mirar al darle de alta.
      visible: c.visible === undefined ? true : Number(c.visible) === 1 || c.visible === true,
    }))
    .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es', { sensitivity: 'base' }) || a.id - b.id);
}

/**
 * Su rol en UN curso: `{ activa, roles }`. `activa` es false si no sale entre los matriculados
 * activos (matrícula suspendida o vencida): entonces no tiene rol que valga.
 */
export async function rolesEnElCurso(conexion, cursoId, moodleUserId, opciones) {
  const gente = await llamar(conexion, 'core_enrol_get_enrolled_users', {
    courseid: Number(cursoId),
    'options[0][name]': 'onlyactive', 'options[0][value]': 1,
    // Solo lo que hace falta: el curso puede tener cientos de alumnos.
    'options[1][name]': 'userfields', 'options[1][value]': 'id,roles',
  }, opciones);
  if (!Array.isArray(gente)) throw new MoodleError(NO_CONTESTA_COMO_MOODLE, 'NO_ES_MOODLE');
  const yo = gente.find((u) => Number(u?.id) === Number(moodleUserId));
  if (!yo) return { activa: false, roles: [] };
  return { activa: true, roles: (yo.roles || []).filter((r) => r?.shortname) };
}

/**
 * Lo que se le dice a quien mira la ficha cuando el campus falla: qué pasa y qué hacer
 * (QA de #1426: «error HTTP 503» a secas no le dice nada a una gestora).
 */
export function explicarError(err) {
  if (!(err instanceof MoodleError)) return null;
  const que = String(err.message || '').replace(/[.\s]+$/, '');
  if (['HTTP', 'TIEMPO', 'SIN_RED'].includes(err.codigo)) {
    return `${que}. Puede estar caído o saturado un momento: pulsa «Reintentar» en unos minutos.`;
  }
  if (['TOKEN', 'SIN_URL', 'SIN_TOKEN'].includes(err.codigo)) return `${que}. Se arregla en Integraciones › Moodle de este campus.`;
  return err.message;
}

const fresco = (at, ahora) => at && ahora - at <= cacheMs();

/**
 * Ese campus, si es suyo (puesto a mano o por su empresa, como `campusDelTutor`), con su
 * cuenta vinculada; null si no lo tiene. Una fila vieja de `tutor_campus` de un campus que
 * ya no tiene no cuenta.
 */
async function filaDelCampus(tutorId, projectId) {
  const suyo = (await campusDelTutor(tutorId)).find((c) => Number(c.project_id) === Number(projectId));
  if (!suyo) return null;
  const { rows: [tc] } = await query(
    'SELECT moodle_user_id FROM tutor_campus WHERE tutor_id = $1 AND project_id = $2', [tutorId, projectId]);
  return { campus: suyo.campus, estado: suyo.estado, moodle_user_id: tc?.moodle_user_id ?? null };
}

/**
 * Los campus del tutor que se pueden mirar, sin llamar a Moodle: los que tiene (a mano o por
 * su empresa) y ve quien pide (`visibles`: sus campus; null = todos). Con su estado y si tiene
 * cuenta vinculada: los cursos de cada uno se piden aparte (`cursosEnElCampus`).
 */
export async function campusParaVerCursos(tutorId, visibles = null) {
  const campus = (await campusDelTutor(tutorId))
    .filter((c) => visibles === null || visibles.includes(Number(c.project_id)));
  if (!campus.length) return [];
  const { rows } = await query(
    'SELECT project_id, moodle_user_id FROM tutor_campus WHERE tutor_id = $1', [tutorId]);
  const cuenta = new Map(rows.map((r) => [Number(r.project_id), r.moodle_user_id != null ? Number(r.moodle_user_id) : null]));
  return campus.map((c) => ({
    project_id: Number(c.project_id),
    campus: c.campus,
    estado: c.estado || null,
    campus_conectado: Boolean(c.campus_conectado),
    con_cuenta: cuenta.get(Number(c.project_id)) != null,
  }));
}

/**
 * Sus cursos en un campus, una página, con su rol en cada uno.
 *
 * Devuelve `{ project_id, campus, estado, total, pagina, paginas, por_pagina, cursos, leido_at }`
 * o, sin poder leer, lo mismo con `aviso` (sin cuenta, sin Moodle conectado) o `error` (el
 * campus no contesta) y sin cursos. Cada curso: `{ id, nombre, visible, enlace, activa,
 * roles: [{ rol, nombre, cuenta, anadido, redacta }], cuenta_como_tutora, solo_redacta, error }`; con `error`, su
 * rol no se ha podido leer (`roles` null) y no se dice nada de él.
 */
export async function cursosEnElCampus(tutorId, projectId, { pagina = 1, actualizar = false, ...opciones } = {}) {
  const fila = await filaDelCampus(tutorId, projectId);
  if (!fila) throw new AppError('Este tutor no tiene ese campus.', 409, 'SIN_CAMPUS');
  const base = {
    project_id: Number(projectId), campus: fila.campus, estado: fila.estado || null,
    total: 0, pagina: 1, paginas: 0, por_pagina: porPagina(), cursos: [], leido_at: null,
  };
  const moodleUserId = fila.moodle_user_id != null ? Number(fila.moodle_user_id) : null;
  if (!moodleUserId) {
    return { ...base, aviso: 'Sin cuenta de Moodle vinculada en este campus: pulsa «Comprobar en los campus» o vincúlala a mano.' };
  }
  const conexion = await conexionDelCampus(projectId);
  if (!conexion) return { ...base, aviso: 'Este campus no tiene su Moodle conectado en Integraciones.' };
  if (conexion.error) return { ...base, error: conexion.error };

  const clave = `${Number(projectId)}:${moodleUserId}`;
  if (actualizar) cache.delete(clave);
  const ahora = Date.now();
  let guardado = cache.get(clave);
  try {
    if (!guardado || !fresco(guardado.at, ahora)) {
      guardado = { at: ahora, cursos: await cursosDelUsuario(conexion, moodleUserId, opciones), roles: new Map() };
      // Lo leído para una petición ya cerrada no se guarda (como «Mi campus»).
      if (!peticionCerrada()) cache.set(clave, guardado);
    }
  } catch (err) {
    if (!(err instanceof MoodleError)) logger.warn({ tutorId, projectId: Number(projectId), err: err.message }, 'tutores/cursos-moodle: fallo al leer sus cursos');
    return { ...base, error: explicarError(err) || 'No se han podido leer sus cursos en el campus.' };
  }

  const pp = porPagina();
  const total = guardado.cursos.length;
  const paginas = Math.max(1, Math.ceil(total / pp));
  const p = Math.min(Math.max(1, Number(pagina) || 1), paginas);
  const trozo = guardado.cursos.slice((p - 1) * pp, p * pp);
  const web = urlDelCampus(conexion.url);

  const cursos = await enTandas(trozo, paralelo(), async (c) => {
    let leido = guardado.roles.get(c.id);
    if (!leido || !fresco(leido.at, ahora)) {
      try {
        leido = { at: Date.now(), ...(await rolesEnElCurso(conexion, c.id, moodleUserId, opciones)) };
        if (!peticionCerrada()) guardado.roles.set(c.id, leido);
      } catch (err) {
        if (!(err instanceof MoodleError)) logger.warn({ tutorId, projectId: Number(projectId), curso: c.id, err: err.message }, 'tutores/cursos-moodle: fallo al leer su rol');
        leido = { error: explicarError(err) || 'No se ha podido leer su rol en este curso.' };
      }
    }
    const roles = leido.error ? null : leido.roles.map((r) => rolParaMostrar(r, conexion));
    return {
      ...c,
      // La página de participantes del curso: ahí se le cambia el rol o se le matricula.
      enlace: web ? `${web}/user/index.php?id=${c.id}` : null,
      activa: leido.error ? null : leido.activa,
      roles,
      cuenta_como_tutora: roles ? roles.some((r) => r.cuenta) : null,
      // Solo redacta: «Tutor redactor» sin un rol que cuente como tutora (no corrige ni atiende consultas).
      solo_redacta: roles ? !roles.some((r) => r.cuenta) && roles.some((r) => r.redacta) : null,
      error: leido.error || null,
    };
  });

  return {
    ...base, total, pagina: p, paginas, por_pagina: pp, cursos,
    leido_at: new Date(guardado.at).toISOString(),
  };
}
