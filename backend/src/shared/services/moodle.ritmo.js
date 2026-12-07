/*
  EL RITMO DE LAS LLAMADAS A LOS MOODLE, DESDE LA PANTALLA (CRM-ISEIE#868, gemela de CRM#1244).

  Integraciones › Moodle › «Ritmo de llamadas». Cada ajuste es una variable que antes solo
  se ponía en el `.env`, con el MISMO nombre y en sus unidades (ms):

    · si está puesto en la pantalla (tabla `moodle_ajustes`, migración 376), ese;
    · si no, el del `.env` del servidor, que queda como valor de serie;
    · y si tampoco, el de siempre.

  Lo de la pantalla vive aquí en memoria: se lee al arrancar, cada minuto (así lo ven los
  dos procesos de cada CRM que comparten base, si los hay) y en el momento de guardar (el
  proceso que lo guarda, al instante). `valorDe` es síncrono: el freno (moodle.limitador.js)
  lo pide en CADA llamada, así un cambio vale en la siguiente llamada, sin reiniciar.

  Es de TODO el proceso, no de un campus: el hosting compartido de los campus pone el tope
  a la cuenta entera (nueve Moodle y sesenta webs), así que lo que cuenta es el total.
*/
import { query, getClient } from '../config/db.js';
import { logger } from '../utils/logger.js';
import { AppError } from '../utils/AppError.js';

/**
 * Los ajustes, en el orden de la pantalla.
 *   defecto  el de siempre, en las unidades del `.env`
 *   escala   cuántas unidades del `.env` hay en una de la pantalla (1000: ms → s)
 *   unidad   lo que se lee junto al número en la pantalla
 *   min/max  en las unidades de la pantalla; el 0 vale siempre y apaga eso (`cero`)
 *   corto    como lo cuenta el Registro
 */
export const GRUPOS = [
  {
    clave: 'ritmo', titulo: 'Ritmo',
    ajustes: [
      {
        clave: 'MOODLE_LLAMADAS_POR_SEGUNDO', defecto: 4, escala: 1, unidad: 'por segundo', min: 1, max: 20,
        etiqueta: 'Llamadas que empiezan cada segundo',
        corto: 'llamadas por segundo',
        cero: 'sin tope',
        ayuda: 'Cuántas llamadas a los Moodle pueden empezar en un segundo, sumando todos los campus y todas las tareas. '
          + 'Más bajo, el hosting de los campus respira; más alto, Mi campus y las tareas van más rápido.',
      },
      {
        clave: 'MOODLE_LLAMADAS_A_LA_VEZ', defecto: 2, escala: 1, unidad: 'a la vez', min: 1, max: 10,
        etiqueta: 'Llamadas en curso a la vez',
        corto: 'llamadas a la vez',
        cero: 'sin tope',
        ayuda: 'Cuántas llamadas pueden estar esperando respuesta de un Moodle al mismo tiempo. '
          + 'Cada una tiene abierta una conexión a la base del campus mientras dura.',
      },
    ],
  },
  {
    clave: 'esperas', titulo: 'Esperas en la cola',
    ajustes: [
      {
        clave: 'MOODLE_ESPERA_TURNO_MS', defecto: 30_000, escala: 1000, unidad: 's', min: 1, max: 300,
        etiqueta: 'Lo más que espera una persona',
        corto: 'espera de una persona',
        cero: 'sin tope',
        ayuda: 'Lo que pide una persona (Mi campus, el MCP, «Probar conexión») pasa delante de las tareas. '
          + 'Si aun así no le llega el turno en este tiempo, ve «el campus está ocupado, inténtalo en un momento».',
      },
      {
        clave: 'MOODLE_ESPERA_TURNO_FONDO_MS', defecto: 300_000, escala: 1000, unidad: 's', min: 10, max: 3600,
        etiqueta: 'Lo más que espera una tarea programada',
        corto: 'espera de una tarea',
        cero: 'sin tope',
        ayuda: 'Las tareas (consultas, avisos, el repaso de los campus) esperan detrás de las personas. '
          + 'Pasado este tiempo, esa llamada se deja para la siguiente vuelta.',
      },
    ],
  },
  {
    clave: 'reintentos', titulo: 'Si el campus rechaza la conexión',
    ajustes: [
      {
        clave: 'MOODLE_REINTENTOS_BD', defecto: 3, escala: 1, unidad: 'veces', min: 1, max: 5,
        etiqueta: 'Veces que se repite la llamada',
        corto: 'repeticiones',
        cero: 'no se repite',
        ayuda: 'Cuando el Moodle contesta «Database connection failed» no ha llegado a hacer nada, así que repetir es seguro. '
          + 'Un error 5xx o la red caída solo se repiten en lo que lee.',
      },
      {
        clave: 'MOODLE_REINTENTO_MS', defecto: 1500, escala: 1, unidad: 'ms', min: 100, max: 30_000,
        etiqueta: 'Pausa antes de repetir',
        corto: 'pausa antes de repetir',
        cero: 'sin pausa',
        ayuda: 'Se espera esto por el número de intento, más hasta un tercio al azar (con 1500: 1,5-2 s; 3-4 s; 4,5-6 s), '
          + 'para que las repeticiones de varios campus no caigan en el mismo segundo.',
      },
    ],
  },
  {
    clave: 'tareas', titulo: 'Tareas programadas',
    ajustes: [
      {
        clave: 'TAREAS_DESFASE_MAX_MS', defecto: 600_000, escala: 1000, unidad: 's', min: 1, max: 3600,
        etiqueta: 'Desfase máximo entre tareas',
        corto: 'desfase máximo de las tareas',
        cero: 'sin desfase',
        ayuda: 'Cada tarea sale con un retraso fijo propio (como mucho este, y nunca más de medio intervalo), '
          + 'para que las de 5, 15, 60 y 120 minutos no llamen a los campus en el mismo segundo. Vale desde la siguiente vuelta de cada tarea.',
      },
    ],
  },
];

export const AJUSTES = GRUPOS.flatMap((g) => g.ajustes.map((a) => ({ ...a, grupo: g.clave })));
const POR_CLAVE = new Map(AJUSTES.map((a) => [a.clave, a]));
export const CLAVES = AJUSTES.map((a) => a.clave);

/** Lo puesto en la pantalla: clave → texto (en unidades del `.env`). */
let deLaPantalla = new Map();
const oyentes = new Set();

/** Quien quiera enterarse de un cambio (latido.js, para reprogramar el desfase). */
export function alCambiarRitmo(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

function ponerDeLaPantalla(filas) {
  const antes = deLaPantalla;
  deLaPantalla = new Map(Object.entries(filas || {}).filter(([k]) => POR_CLAVE.has(k)).map(([k, v]) => [k, String(v)]));
  const cambio = antes.size !== deLaPantalla.size || [...deLaPantalla].some(([k, v]) => antes.get(k) !== v);
  if (!cambio) return;
  for (const fn of oyentes) {
    try { fn(); } catch (err) { logger.warn({ err: err.message }, 'Moodle: un oyente del ritmo falló'); }
  }
}

/** Solo para las pruebas: lo de la pantalla, sin base. */
export const ponerAjustesDePantallaParaPruebas = ponerDeLaPantalla;

/** Texto (de la base o del `.env`) → entero ≥ 0 en unidades del `.env`, o undefined si no se entiende. */
export function interpretar(texto) {
  if (texto === undefined || texto === null) return undefined;
  const t = String(texto).trim();
  if (!/^\d+$/.test(t)) return undefined;
  const n = Number.parseInt(t, 10);
  return Number.isSafeInteger(n) ? n : undefined;
}

/** El valor que vale ahora, en unidades del `.env`: la pantalla, el `.env` o el de siempre. */
export function valorDe(clave, env = process.env) {
  const a = POR_CLAVE.get(clave);
  if (!a) throw new Error(`«${clave}» no es un ajuste del ritmo de Moodle`);
  const p = interpretar(deLaPantalla.get(clave));
  if (p !== undefined) return p;
  const s = interpretar(env[clave]);
  if (s !== undefined) return s;
  return a.defecto;
}

/** De dónde sale: 'pantalla' | 'servidor' | 'defecto'. */
export function origenDe(clave, env = process.env) {
  if (interpretar(deLaPantalla.get(clave)) !== undefined) return 'pantalla';
  if (interpretar(env[clave]) !== undefined) return 'servidor';
  return 'defecto';
}

/** Unidades del `.env` → las de la pantalla (ms → s), sin perder decimales si no es exacto. */
const aPantalla = (a, n) => (n === null || n === undefined ? null : n / a.escala);

/** «4 por segundo», «30 s», «sin tope»: como lo cuenta el Registro. */
export function texto(a, n) {
  if (n === null || n === undefined) return '—';
  if (n === 0) return a.cero;
  return `${aPantalla(a, n).toLocaleString('es-ES')} ${a.unidad}`;
}

/**
 * Lo que manda la pantalla (en sus unidades) → el texto a guardar (en las del `.env`).
 * Lanza un 400 en castellano si no vale. `null` = quitarlo (vuelve el valor de serie).
 */
export function validar(clave, valor) {
  const a = POR_CLAVE.get(clave);
  if (!a) throw new AppError(`«${clave}» no es un ajuste del ritmo de llamadas a Moodle.`, 400, 'MOODLE_AJUSTE_DESCONOCIDO');
  if (valor === null) return null;
  const n = typeof valor === 'number' ? valor : Number.NaN;
  if (!Number.isInteger(n)) throw new AppError(`«${a.etiqueta}»: tiene que ser un número entero.`, 400, 'VALIDATION_ERROR');
  if (n === 0) return '0';
  if (n < a.min || n > a.max) {
    throw new AppError(`«${a.etiqueta}»: entre ${a.min} y ${a.max} (${a.unidad}), o 0 para «${a.cero}».`, 400, 'VALIDATION_ERROR');
  }
  return String(n * a.escala);
}

/** Lee `moodle_ajustes` y lo deja en memoria. Sin la migración, nada (manda el `.env`). */
export async function refrescar() {
  try {
    const { rows } = await query('SELECT clave, valor FROM moodle_ajustes');
    ponerDeLaPantalla(Object.fromEntries(rows.map((r) => [r.clave, r.valor])));
    return rows.length;
  } catch (err) {
    // 42P01: la migración 376 aún no está. Se sigue con el servidor, como antes.
    if (err?.code !== '42P01') logger.warn({ err: err.message }, 'Moodle: no se pudo leer el ritmo de llamadas');
    return 0;
  }
}

let reloj = null;

/** Al arrancar: lo lee ya y luego cada minuto. Devuelve la primera lectura, para esperarla. */
export async function iniciarAjustes({ cadaMs = 60_000 } = {}) {
  if (reloj) clearInterval(reloj);
  reloj = setInterval(refrescar, cadaMs);
  reloj.unref?.();
  return refrescar();
}

/** Cómo está cada ajuste ahora: `{ CLAVE: { valor, origen, texto } }`, para el Registro. */
export function fotografia(env = process.env) {
  return Object.fromEntries(AJUSTES.map((a) => {
    const n = valorDe(a.clave, env);
    return [a.clave, { valor: aPantalla(a, n), origen: origenDe(a.clave, env), texto: texto(a, n) }];
  }));
}

/**
 * Cada ajuste con su valor y de dónde sale, en las unidades de la pantalla.
 * `servidor` es el valor de serie del `.env` (o null); `defecto`, el de siempre.
 */
export async function leer({ env = process.env } = {}) {
  await refrescar();
  const { rows } = await query(
    `SELECT a.clave, a.updated_at, u.nombre AS cambiado_por
       FROM moodle_ajustes a LEFT JOIN users u ON u.id = a.updated_by`
  ).catch(() => ({ rows: [] }));
  const quien = new Map(rows.map((r) => [r.clave, r]));
  return {
    grupos: GRUPOS.map((g) => ({
      clave: g.clave,
      titulo: g.titulo,
      ajustes: g.ajustes.map((a) => {
        const origen = origenDe(a.clave, env);
        const f = origen === 'pantalla' ? quien.get(a.clave) : null;
        return {
          clave: a.clave,
          etiqueta: a.etiqueta,
          ayuda: a.ayuda,
          unidad: a.unidad,
          min: a.min,
          max: a.max,
          cero: a.cero,
          valor: aPantalla(a, valorDe(a.clave, env)),
          origen,
          servidor: aPantalla(a, interpretar(env[a.clave]) ?? null),
          defecto: aPantalla(a, a.defecto),
          cambiadoPor: f?.cambiado_por || null,
          cambiadoAt: f?.updated_at || null,
        };
      }),
    })),
  };
}

/**
 * Guarda los cambios: `{ CLAVE: valor | null }`, en las unidades de la pantalla. null =
 * quitarlo (vuelve el valor de serie). Todo o nada. Devuelve lo que de verdad cambió, con
 * el antes y el después de cada uno (para el Registro).
 */
export async function guardar(cambios, userId, { env = process.env } = {}) {
  const textos = Object.entries(cambios || {}).map(([clave, valor]) => [clave, validar(clave, valor)]);
  if (!textos.length) throw new AppError('No hay nada que guardar.', 400, 'VALIDATION_ERROR');
  await refrescar();
  const antes = fotografia(env);
  const tocadas = [];
  // Cliente DEDICADO: con `query` cada llamada puede ir por otra conexión y no hay transacción.
  const c = await getClient();
  try {
    await c.query('BEGIN');
    for (const [clave, t] of textos) {
      const ahora = deLaPantalla.get(clave);
      if (t === null) {
        if (ahora === undefined) continue;
        await c.query('DELETE FROM moodle_ajustes WHERE clave = $1', [clave]);
      } else {
        if (ahora === t) continue;
        await c.query(
          `INSERT INTO moodle_ajustes (clave, valor, updated_by, updated_at) VALUES ($1, $2, $3, NOW())
           ON CONFLICT (clave) DO UPDATE SET valor = $2, updated_by = $3, updated_at = NOW()`,
          [clave, t, userId || null]
        );
      }
      tocadas.push(clave);
    }
    await c.query('COMMIT');
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
  await refrescar();
  const despues = fotografia(env);
  return tocadas.map((clave) => ({
    clave,
    nombre: POR_CLAVE.get(clave).corto,
    antes: antes[clave],
    despues: despues[clave],
  }));
}
