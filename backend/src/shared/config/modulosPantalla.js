import { query } from './db.js';
import { logger } from '../utils/logger.js';

/**
 * EL ENCENDIDO DE CADA MÓDULO PUESTO EN LA PANTALLA (CRM#1276, segunda parte).
 *
 * Configuración › Módulos y tareas programadas. Por módulo (la clave es su
 * variable del `.env`: `TAREAS_EN_PRODUCCION`, `MONITASK_ACTIVO`…): encendido
 * o apagado. Sin fila = lo que diga el servidor (`.env`) o lo de siempre.
 *
 * Vive en memoria (se lee de `modulos_ajustes` al arrancar, cada minuto y al
 * guardar) porque quien pregunta (`tareasActivas()`, `monitaskActivo()`…) lo
 * hace sin `await`, en cada petición y en cada vuelta de una tarea. Así un
 * cambio vale sin reiniciar.
 */

/** clave → true/false, solo lo puesto en la pantalla. */
let enPantalla = new Map();

/** Lo puesto en la pantalla para ese módulo (true/false), o undefined si nada. */
export function valorEnPantalla(clave) {
  return enPantalla.has(clave) ? enPantalla.get(clave) : undefined;
}

/**
 * Lo de la pantalla si hay; si no, `delServidor()` (lo que ya se miraba del
 * `.env`). Así se pone delante de cada interruptor sin cambiar su lógica.
 */
export function conPantalla(clave, delServidor) {
  const p = valorEnPantalla(clave);
  return p !== undefined ? p : delServidor();
}

/** Para las pruebas y para `refrescarModulos`. */
export function ponerModulos(filas) {
  enPantalla = new Map((filas || [])
    .filter((f) => f && typeof f.encendido === 'boolean')
    .map((f) => [f.clave, f.encendido]));
}

/** Lee `modulos_ajustes` y lo deja en memoria. Sin la migración 368 (351 en el 360), nada: manda el `.env`. */
export async function refrescarModulos() {
  try {
    const { rows } = await query('SELECT clave, encendido FROM modulos_ajustes');
    ponerModulos(rows);
    return rows.length;
  } catch (err) {
    if (err?.code !== '42P01') logger.warn({ err: err.message }, 'Módulos: no se pudo leer lo de la pantalla');
    return 0;
  }
}

let reloj = null;

/** Al arrancar: se leen ya y luego cada minuto (por si hay más de un proceso). */
export function iniciarModulos({ cadaMs = 60_000 } = {}) {
  if (reloj) clearInterval(reloj);
  reloj = setInterval(refrescarModulos, cadaMs);
  reloj.unref?.();
}

/** Quién y cuándo cambió cada módulo, para la pantalla. */
export async function quienCambioModulos() {
  try {
    const { rows } = await query(
      `SELECT m.clave, m.updated_at, u.nombre AS cambiado_por
         FROM modulos_ajustes m LEFT JOIN users u ON u.id = m.updated_by`
    );
    return new Map(rows.map((r) => [r.clave, { cambiadoPor: r.cambiado_por, cambiadoAt: r.updated_at }]));
  } catch {
    return new Map();
  }
}

/**
 * Pone un módulo encendido (true), apagado (false) o lo devuelve al servidor
 * (null). Devuelve lo que había antes en la pantalla (true/false/null).
 */
export async function guardarModulo(clave, encendido, userId) {
  await refrescarModulos();
  const antes = valorEnPantalla(clave) ?? null;
  if (encendido === null) {
    await query('DELETE FROM modulos_ajustes WHERE clave = $1', [clave]);
  } else {
    await query(
      `INSERT INTO modulos_ajustes (clave, encendido, updated_by, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (clave) DO UPDATE SET encendido = $2, updated_by = $3, updated_at = NOW()`,
      [clave, encendido, userId || null]
    );
  }
  await refrescarModulos();
  return antes;
}
