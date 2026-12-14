import { query } from '../shared/config/db.js';
import { logger } from '../shared/utils/logger.js';

/**
 * LO QUE SE PONE EN LA PANTALLA PARA CADA TAREA PROGRAMADA (CRM#1276).
 *
 * Configuración › Módulos y tareas programadas. Por tarea (su `nombre`, el de
 * `vigilar()`): si está apagada, cada cuánto da la vuelta y la hora de sus
 * avisos. NULL = lo del servidor (`*_DISABLED`, `*_TICK_MS`, `*_HORA`) o, si
 * tampoco, el valor de siempre.
 *
 * Vive en memoria (se lee de `tareas_ajustes` al arrancar, cada minuto y al
 * guardar) para que `latido.js` lo mire en cada vuelta sin ir a la base. Este
 * fichero no importa `latido.js`: es al revés, y así no hay círculo.
 */

/** nombre → { apagada, cada_minutos, horas } tal como está en la base. */
let enPantalla = new Map();
const oyentes = new Set();

/** Lo puesto en la pantalla para una tarea, o undefined. */
export const ajusteDe = (nombre) => enPantalla.get(nombre);

/** Para las pruebas y para `refrescar`: pone lo de la pantalla y avisa. */
export function ponerAjustes(filas) {
  enPantalla = new Map((filas || []).map((f) => [f.nombre, {
    apagada: f.apagada ?? null,
    cada_minutos: f.cada_minutos ?? null,
    horas: f.horas && typeof f.horas === 'object' ? f.horas : null,
  }]));
  for (const cb of oyentes) {
    try { cb(); } catch (err) { logger.warn({ err: err.message }, 'Tareas: un oyente de los ajustes falló'); }
  }
}

/** `latido.js` se apunta aquí para reprogramar el ritmo cuando cambia. */
export function alCambiar(cb) {
  oyentes.add(cb);
  return () => oyentes.delete(cb);
}

/** Lee `tareas_ajustes` y lo deja en memoria. Sin la migración, nada: manda el `.env`. */
export async function refrescar() {
  try {
    const { rows } = await query('SELECT nombre, apagada, cada_minutos, horas FROM tareas_ajustes');
    ponerAjustes(rows);
    return rows.length;
  } catch (err) {
    // 42P01: la migración 367 aún no está (347 en el 360). Se sigue con el servidor, como antes.
    if (err?.code !== '42P01') logger.warn({ err: err.message }, 'Tareas: no se pudieron leer los ajustes de la pantalla');
    return 0;
  }
}

let reloj = null;

/** Al arrancar: los lee ya y luego cada minuto. */
export function iniciarAjustes({ cadaMs = 60_000 } = {}) {
  refrescar();
  if (reloj) clearInterval(reloj);
  reloj = setInterval(refrescar, cadaMs);
  reloj.unref?.();
}

/** Quién y cuándo cambió cada tarea, para la pantalla. */
export async function quienCambio() {
  try {
    const { rows } = await query(
      `SELECT a.nombre, a.updated_at, u.nombre AS cambiado_por
         FROM tareas_ajustes a LEFT JOIN users u ON u.id = a.updated_by`
    );
    return new Map(rows.map((r) => [r.nombre, { cambiadoPor: r.cambiado_por, cambiadoAt: r.updated_at }]));
  } catch {
    return new Map();
  }
}

/**
 * Guarda lo de una tarea. `cambios`: { apagada?, cada_minutos?, horas? } con
 * null para devolverlo al servidor. Devuelve qué campos cambiaron de verdad.
 */
export async function guardar(nombre, cambios, userId) {
  await refrescar();
  const antes = enPantalla.get(nombre) || { apagada: null, cada_minutos: null, horas: null };
  const despues = { ...antes };
  const cambiados = [];
  for (const campo of ['apagada', 'cada_minutos', 'horas']) {
    if (!(campo in cambios)) continue;
    const nuevo = cambios[campo];
    if (JSON.stringify(nuevo ?? null) === JSON.stringify(antes[campo] ?? null)) continue;
    despues[campo] = nuevo ?? null;
    cambiados.push(campo);
  }
  if (!cambiados.length) return [];
  const vacia = despues.apagada === null && despues.cada_minutos === null && !despues.horas;
  if (vacia) {
    await query('DELETE FROM tareas_ajustes WHERE nombre = $1', [nombre]);
  } else {
    await query(
      `INSERT INTO tareas_ajustes (nombre, apagada, cada_minutos, horas, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (nombre) DO UPDATE SET apagada = $2, cada_minutos = $3, horas = $4, updated_by = $5, updated_at = NOW()`,
      [nombre, despues.apagada, despues.cada_minutos, despues.horas ? JSON.stringify(despues.horas) : null, userId]
    );
  }
  await refrescar();
  return cambiados;
}
