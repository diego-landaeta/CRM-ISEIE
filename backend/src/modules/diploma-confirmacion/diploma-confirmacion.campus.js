import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { proyectosDeCentro } from '../certifex/certifex.programa.js';

/**
 * EL BLOQUE «DIPLOMAS» DE CADA CAMPUS (CRM#1206), en Integraciones.
 *
 * Por campus del CRM: la confirmación previa (sí o no), los días y los intentos
 * del enlace, si el correo al alumno sale de verdad y si se pide sola cuando
 * Moodle avisa de que terminó. Una fila por campus en `diploma_ajustes_campus`;
 * NULL en una columna = lo del servidor (`.env`) o, si tampoco, el de siempre.
 *
 * Vive en memoria (se lee al arrancar, cada minuto y al guardar), como los
 * módulos de la pantalla: quien pregunta (`activaEn`, `diasDePlazo`…) lo hace
 * sin `await`, en cada petición.
 *
 * Certifex habla de CAMPUS DE CERTIFEX («ISEIH», «PSIKO»); la pantalla, de
 * campus del CRM. Se casan con la misma regla que la campana y los permisos
 * (`proyectosDeCentro`). Si un campus de Certifex no casa con UN solo campus
 * del CRM, no se adivina: vale lo del servidor.
 */

export const COLUMNAS = Object.freeze(['confirmacion', 'dias', 'intentos', 'enviar_correo', 'automatica']);

/** project_id → fila; y los campus (sin los de prueba) para casar con Certifex. */
let porCampus = new Map();
let campus = [];

/** Para las pruebas y para `refrescarAjustesCampus`. */
export function ponerAjustesCampus(filas, proyectos = campus) {
  porCampus = new Map((filas || []).map((f) => [Number(f.project_id), f]));
  campus = proyectos || [];
}

/** Lee las filas y los campus y los deja en memoria. Sin la migración 381, nada: manda el `.env`. */
export async function refrescarAjustesCampus() {
  try {
    const [{ rows: filas }, { rows: proyectos }] = await Promise.all([
      query(`SELECT project_id, ${COLUMNAS.join(', ')} FROM diploma_ajustes_campus`),
      query('SELECT id, nombre, slug FROM projects WHERE NOT COALESCE(es_prueba, false)'),
    ]);
    ponerAjustesCampus(filas, proyectos);
    return filas.length;
  } catch (err) {
    if (err?.code !== '42P01') logger.warn({ err: err.message }, 'Diplomas: no se pudieron leer los ajustes de los campus');
    return 0;
  }
}

let reloj = null;

/** Al arrancar: se leen ya y luego cada minuto (por si hay más de un proceso). */
export async function iniciarAjustesCampus({ cadaMs = 60_000 } = {}) {
  await refrescarAjustesCampus();
  if (reloj) clearInterval(reloj);
  reloj = setInterval(refrescarAjustesCampus, cadaMs);
  reloj.unref?.();
}

/** La fila de un campus del CRM, o null. */
export function deCampus(projectId) {
  return porCampus.get(Number(projectId)) || null;
}

/** La fila del campus del CRM que casa con ese campus de Certifex, o null. */
export function deCentro(centro) {
  if (!centro || !porCampus.size) return null;
  const casados = proyectosDeCentro(centro, campus);
  return casados.length === 1 ? deCampus(casados[0].id) : null;
}

/** El valor puesto en la pantalla (no null) para ese campus de Certifex, o undefined. */
export function enPantallaDeCentro(centro, columna) {
  const v = deCentro(centro)?.[columna];
  return v === null || v === undefined ? undefined : v;
}

/** El valor puesto en la pantalla para ese campus del CRM, o undefined. */
export function enPantallaDeCampus(projectId, columna) {
  const v = deCampus(projectId)?.[columna];
  return v === null || v === undefined ? undefined : v;
}

/** Los campus de Certifex de la lista del `.env` que casan con este campus del CRM. */
export function casaConLaLista(proyecto, lista) {
  return lista.some((c) => proyectosDeCentro(c, campus).some((p) => Number(p.id) === Number(proyecto.id))
    || proyectosDeCentro(c, [proyecto]).length > 0);
}

/** Guarda la fila de un campus (solo las columnas que vienen; null = de serie). → { antes, despues } */
export async function guardarAjustesCampus(projectId, cambios, userId) {
  const antes = deCampus(projectId) || null;
  const fila = Object.fromEntries(COLUMNAS.map((k) => [k, k in cambios ? cambios[k] : (antes?.[k] ?? null)]));
  if (COLUMNAS.every((k) => fila[k] === null)) {
    await query('DELETE FROM diploma_ajustes_campus WHERE project_id = $1', [projectId]);
  } else {
    await query(
      `INSERT INTO diploma_ajustes_campus (project_id, ${COLUMNAS.join(', ')}, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
       ON CONFLICT (project_id) DO UPDATE SET
         confirmacion = $2, dias = $3, intentos = $4, enviar_correo = $5, automatica = $6,
         updated_by = $7, updated_at = NOW()`,
      [projectId, ...COLUMNAS.map((k) => fila[k]), userId || null]
    );
  }
  await refrescarAjustesCampus();
  return { antes: antes ? Object.fromEntries(COLUMNAS.map((k) => [k, antes[k] ?? null])) : null, despues: fila };
}

/** Quién y cuándo cambió el bloque de un campus. */
export async function quienCambioCampus(projectId) {
  try {
    const { rows } = await query(
      `SELECT d.updated_at, u.nombre AS cambiado_por
         FROM diploma_ajustes_campus d LEFT JOIN users u ON u.id = d.updated_by
        WHERE d.project_id = $1`,
      [projectId]
    );
    return rows[0] ? { cambiadoPor: rows[0].cambiado_por || null, cambiadoAt: rows[0].updated_at } : null;
  } catch {
    return null;
  }
}
