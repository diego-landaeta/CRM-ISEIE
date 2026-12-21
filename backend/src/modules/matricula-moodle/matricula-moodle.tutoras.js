import { query, getClient } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { ZONA } from './matricula-moodle.config.js';

/**
 * Matrícula automática (#455) · el aviso a la tutora (#1020, gemela de CRM#1429).
 *
 * Cuando el CRM matricula solo a un alumno en Moodle, la tutora de ese curso se entera en
 * la campana (y en «Mi campus», que lo lee de `matriculas_moodle`): quién, en qué curso y
 * cuándo empieza.
 *
 *   · UN AVISO POR TUTORA Y DÍA (de Madrid), no uno por alumno: si ya tiene el de hoy, se
 *     le suma el alumno, vuelve a quedar sin leer y sube arriba. Con un candado por tutora
 *     y día, dos vueltas a la vez no abren dos avisos.
 *   · Solo los cursos en los que se le acaba de matricular (`matriculado`): un `ya_estaba`
 *     no es nuevo, y una matrícula que falla no llega aquí (solo se llama al quedar hecha).
 *   · La tutora del curso, con lo que ya hay: las profesoras del curso en Moodle con su
 *     cuenta vinculada en el CRM (`tutorasDelCurso`, el mismo filtro que el reparto de
 *     consultas, con su copia de dos minutos). Si el campus no contesta o el curso no
 *     tiene ninguna vinculada, las de la formación (`tutor_collaborations` vigentes).
 *   · Nunca lanza: la matrícula ya está hecha y el aviso es accesorio.
 *
 * Sin migración: el aviso vive en `admin_notifications` (el día y los alumnos, en su
 * `metadata`) y se apaga desde Preferencias como cualquier otro tipo (`tipos.js`).
 */

export const TIPO_ALUMNO_NUEVO = 'matricula_alumno_nuevo';

/** Tope de alumnos guardados en un aviso (un día raro con muchísimas matrículas). */
const MAX_EN_EL_AVISO = 200;
/** Cuántos se nombran en el texto; el resto, «y N más» (están todos en «Mi campus»). */
const NOMBRADOS = 5;

/** El día de una fecha en la zona de la oficina, `AAAA-MM-DD`. */
export function diaDe(fecha, zona = ZONA) {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(fecha));
  const v = (t) => partes.find((p) => p.type === t)?.value;
  return `${v('year')}-${v('month')}-${v('day')}`;
}

/** `2026-12-08` → `08/12`. */
const corta = (dia) => (/^\d{4}-\d{2}-\d{2}/.test(String(dia || '')) ? `${String(dia).slice(8, 10)}/${String(dia).slice(5, 7)}` : null);

const clave = (a) => `${a.matricula_id}:${a.campus_id}:${a.curso_moodle_id}`;

/**
 * El título y el texto del aviso del día, con todos los alumnos que lleva.
 *   «Nueva matrícula en tu curso: Lucía Pérez (07/12)»
 *   «3 matrículas nuevas en tus cursos (07/12)»
 * Sin género («alumno nuevo» se lo diría en masculino a todas, QA del 25/11).
 */
export function textoDelAviso(alumnos, dia) {
  const n = alumnos.length;
  const fecha = corta(dia);
  const uno = (a) => {
    const inicio = corta(a.inicio);
    return `${a.alumno || 'Sin nombre'} en «${a.curso || `curso ${a.curso_moodle_id}`}» (${a.campus})`
      + (inicio ? `, empieza el ${inicio}` : '');
  };
  const title = n === 1
    ? `Nueva matrícula en tu curso: ${alumnos[0].alumno || 'sin nombre'} (${fecha})`
    : `${n} matrículas nuevas en tus cursos (${fecha})`;
  const nombrados = alumnos.slice(0, NOMBRADOS).map(uno);
  const resto = n - nombrados.length;
  const message = `El CRM ha matriculado en Moodle a ${nombrados.join('; ')}${resto > 0 ? `; y ${resto} más` : ''}. `
    + 'Los tienes en «Mi campus».';
  return { title: title.slice(0, 255), message };
}

/**
 * Las tutoras (ids de usuario del CRM, activas) de un curso de Moodle de ese campus.
 * `curso`: { curso_moodle_id, product_id? }.
 */
export async function tutorasDelCursoMatriculado(projectId, curso) {
  let ids = null;
  try {
    const { tutorasDelCurso } = await import('../consultas/consultas.service.js');
    const deMoodle = await tutorasDelCurso(projectId, { cursoId: Number(curso.curso_moodle_id) });
    if (deMoodle && deMoodle.size) ids = [...deMoodle];
  } catch (err) {
    logger.warn({ projectId, cursoId: curso.curso_moodle_id, err: err.message }, 'matrícula Moodle: no se han podido leer las tutoras del curso');
  }
  if (!ids && curso.product_id) {
    const { rows } = await query(
      `SELECT DISTINCT tutor_id FROM tutor_collaborations
        WHERE product_id = $1 AND activa AND vigente_desde <= CURRENT_DATE
          AND (vigente_hasta IS NULL OR vigente_hasta >= CURRENT_DATE)`, [curso.product_id]);
    ids = rows.map((r) => Number(r.tutor_id));
  }
  if (!ids || !ids.length) return [];
  const { rows } = await query('SELECT id FROM users WHERE id = ANY($1::int[]) AND active ORDER BY id', [ids]);
  return rows.map((r) => Number(r.id));
}

/**
 * Suma los alumnos al aviso del día de esa tutora, o lo abre. Devuelve el id del aviso
 * (null si no había nada nuevo que sumar).
 */
export async function sumarAlAvisoDelDia(tutorId, dia, alumnos) {
  const db = await getClient();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${TIPO_ALUMNO_NUEVO}:${tutorId}:${dia}`]);
    const { rows } = await db.query(
      `SELECT id, metadata FROM admin_notifications
        WHERE type = $1 AND target_user_ids @> ARRAY[$2::int] AND metadata->>'dia' = $3
          AND NOT (metadata ? 'resuelta_at')
        ORDER BY id DESC LIMIT 1`, [TIPO_ALUMNO_NUEVO, tutorId, dia]);
    const aviso = rows[0] || null;
    const antes = Array.isArray(aviso?.metadata?.alumnos) ? aviso.metadata.alumnos : [];
    const vistos = new Set(antes.map(clave));
    const sumados = [];
    for (const a of alumnos) {
      if (vistos.has(clave(a))) continue;
      vistos.add(clave(a));
      sumados.push(a);
    }
    if (!sumados.length) {
      await db.query('COMMIT');
      return null;
    }
    const todos = [...antes, ...sumados].slice(0, MAX_EN_EL_AVISO);
    const { title, message } = textoDelAviso(todos, dia);
    const metadata = { dia, alumnos: todos, campus_ids: [...new Set(todos.map((a) => a.campus_id))] };
    let id;
    if (aviso) {
      // Vuelve a estar sin leer para ella y sube arriba: hay alguien más desde que lo vio.
      await db.query(
        `UPDATE admin_notifications
            SET title = $2, message = $3, metadata = metadata || $4::jsonb,
                read_by_user_ids = array_remove(read_by_user_ids, $5::int), created_at = NOW()
          WHERE id = $1`, [aviso.id, title, message, JSON.stringify(metadata), tutorId]);
      id = Number(aviso.id);
    } else {
      const ins = await db.query(
        `INSERT INTO admin_notifications (type, title, message, link_path, metadata, target_user_ids)
         VALUES ($1, $2, $3, '/mis-cursos/campus', $4::jsonb, ARRAY[$5::int]) RETURNING id`,
        [TIPO_ALUMNO_NUEVO, title, message, JSON.stringify(metadata), tutorId]);
      id = Number(ins.rows[0].id);
    }
    await db.query('COMMIT');
    return id;
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    db.release();
  }
}

/**
 * La matrícula `fila` ya está hecha en Moodle con estos `cursos` (cada uno con su
 * `resultado`), con su cuenta de Moodle `moodleUserId`: avisa a la tutora de cada curso
 * nuevo. `tutorasDe` y `ahora` solo los usan las pruebas. Devuelve `{ avisos: [{ tutorId, avisoId }] }`. Nunca lanza.
 */
export async function avisarALasTutoras(fila, cursos, {
  moodleUserId = null, tutorasDe = tutorasDelCursoMatriculado, ahora = new Date(),
} = {}) {
  try {
    const nuevos = (cursos || []).filter((c) => c.resultado === 'matriculado'
      && Number(c.project_id ?? fila.project_id) === Number(fila.project_id));
    if (!nuevos.length) return { avisos: [] };
    const dia = diaDe(ahora);
    const porTutora = new Map();
    for (const c of nuevos) {
      for (const tutorId of await tutorasDe(fila.project_id, c)) {
        if (!porTutora.has(tutorId)) porTutora.set(tutorId, []);
        porTutora.get(tutorId).push({
          matricula_id: Number(fila.id),
          lead_id: fila.lead_id == null ? null : Number(fila.lead_id),
          alumno: String(fila.alumno_nombre || '').trim() || null,
          moodle_user_id: moodleUserId == null ? null : Number(moodleUserId),
          campus_id: Number(fila.project_id),
          campus: fila.campus_nombre || null,
          curso_moodle_id: Number(c.curso_moodle_id),
          curso: c.curso_nombre || null,
          inicio: fila.fecha_inicio ? String(fila.fecha_inicio).slice(0, 10) : null,
          matriculado_at: new Date(ahora).toISOString(),
        });
      }
    }
    const avisos = [];
    for (const [tutorId, alumnos] of porTutora) {
      try {
        const avisoId = await sumarAlAvisoDelDia(tutorId, dia, alumnos);
        if (avisoId) avisos.push({ tutorId, avisoId });
      } catch (err) {
        logger.warn({ err: err.message, tutorId, matriculaId: fila.id }, 'matrícula Moodle: no se pudo avisar a la tutora');
      }
    }
    return { avisos };
  } catch (err) {
    logger.warn({ err: err.message, matriculaId: fila.id }, 'matrícula Moodle: fallo al avisar a las tutoras');
    return { avisos: [] };
  }
}
