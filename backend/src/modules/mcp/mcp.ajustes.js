import { query, getClient } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';
import { ponerAjustesDePantalla, enLaPantalla } from './mcp.config.js';

/**
 * LA SEGURIDAD DEL MCP, DESDE LA PANTALLA (#891, gemela de CRM#1277).
 *
 * Conexión → MCP → «Seguridad», solo super admin (`mcp.seguridad`). Cada
 * ajuste es una variable que antes solo se ponía en el `.env`, con el MISMO
 * nombre, y se lee con `enteroEnv` / `siNoEnv` / `textoEnv` (mcp.config.js):
 * si hay valor en la pantalla, ese; si no, el del servidor; y si tampoco, el
 * de siempre. La pantalla dice de dónde sale cada uno.
 *
 * Lo de la pantalla se guarda en `mcp_ajustes` (migración 400) y se copia en
 * memoria al arrancar, cada minuto (así lo ven todos los procesos) y en el
 * momento en que se guarda (el proceso que lo guarda, al instante).
 *
 * Fuera de aquí, en el `.env`, se quedan los ajustes de afinado que no son de
 * seguridad (los `MCP_MOODLE_REVISION_*`, los `*_TICK_MS` de las tareas) y
 * `MCP_DISABLED`, que es justo el que no debe poder quitarse desde el CRM.
 */

/**
 * Los ajustes, en el orden de la pantalla.
 *   tipo     'entero' | 'siNo' | 'franja' | 'correos'
 *   cero     el 0 vale y apaga eso (como enteroEnv con { cero: true })
 *   min/max  para los enteros (sin contar el 0 cuando apaga)
 */
export const GRUPOS = [
  {
    clave: 'codigo', titulo: 'Código al conectar',
    ayuda: 'Con el código obligatorio, cada Claude nuevo que se conecta a una URL queda parado hasta que su dueño lo desbloquea con un código de un solo uso, que saca en esta pantalla.',
    ajustes: [
      { clave: 'MCP_CODIGO_OBLIGATORIO', tipo: 'siNo', defecto: false, etiqueta: 'Pedir un código al conectar un Claude nuevo' },
      { clave: 'MCP_CODIGO_MINUTOS', tipo: 'entero', defecto: 10, min: 1, max: 1440, etiqueta: 'Minutos que vale cada código' },
      { clave: 'MCP_CODIGO_MAX_FALLOS', tipo: 'entero', defecto: 5, min: 1, max: 50, etiqueta: 'Fallos seguidos antes de bloquear la URL' },
      { clave: 'MCP_CODIGO_BLOQUEO_MIN', tipo: 'entero', defecto: 15, min: 1, max: 1440, etiqueta: 'Minutos que queda bloqueada' },
    ],
  },
  {
    clave: 'urls', titulo: 'Caducidad de las URLs',
    ayuda: 'Cada URL personal del MCP caduca a los días que digas aquí, avisa a su dueño antes y se revoca sola si no se usa. Los días de vida valen para las URLs que se creen a partir de ahora: las que ya existen guardan su fecha.',
    ajustes: [
      { clave: 'MCP_TOKEN_DIAS', tipo: 'entero', defecto: 90, cero: true, min: 1, max: 730, etiqueta: 'Días que dura una URL (0 = no caduca)' },
      { clave: 'MCP_TOKEN_AVISO_DIAS', tipo: 'entero', defecto: 7, cero: true, min: 1, max: 60, etiqueta: 'Días antes de caducar en que se avisa (0 = sin aviso)' },
      { clave: 'MCP_TOKEN_SIN_USO_DIAS', tipo: 'entero', defecto: 30, cero: true, min: 1, max: 365, etiqueta: 'Días sin usarse antes de revocarla (0 = nunca)' },
    ],
  },
  {
    clave: 'alertas', titulo: 'Alertas',
    ayuda: 'Cada pocos minutos el CRM mira lo consultado con Claude y manda un correo si ve algo raro: una ráfaga de consultas, un programa nuevo, consultas de madrugada o códigos fallados.',
    ajustes: [
      { clave: 'MCP_ALERTAS', tipo: 'siNo', defecto: true, etiqueta: 'Mandar alertas' },
      { clave: 'MCP_AVISO_EMAIL', tipo: 'correos', defecto: '', etiqueta: 'A quién llegan (correos separados por comas; vacío = a los super admin)' },
      { clave: 'MCP_ALERTA_RAFAGA_CONSULTAS', tipo: 'entero', defecto: 100, cero: true, min: 1, max: 100000, etiqueta: 'Consultas que cuentan como ráfaga (0 = sin esta alerta)' },
      { clave: 'MCP_ALERTA_RAFAGA_MINUTOS', tipo: 'entero', defecto: 10, min: 1, max: 1440, etiqueta: '…en cuántos minutos' },
      { clave: 'MCP_ALERTA_ORIGEN_NUEVO', tipo: 'siNo', defecto: true, etiqueta: 'Avisar cuando una URL se usa desde un programa nuevo' },
      { clave: 'MCP_ALERTA_FALLOS_DESBLOQUEO', tipo: 'entero', defecto: 3, cero: true, min: 1, max: 50, etiqueta: 'Códigos fallados que avisan (0 = sin esta alerta)' },
      { clave: 'MCP_ALERTA_MADRUGADA', tipo: 'franja', defecto: '0-6', etiqueta: 'Horas de madrugada que avisan (por ejemplo 0-6; vacío = sin esta alerta)' },
      { clave: 'MCP_AUDITORIA_MESES', tipo: 'entero', defecto: 12, cero: true, min: 1, max: 120, etiqueta: 'Meses que se guarda la actividad (0 = siempre)' },
    ],
  },
  {
    clave: 'respuestas', titulo: 'Respuestas',
    ayuda: 'Lo más que Claude se lleva en una sola consulta. Si hay más, se le dice que hay más y que afine la pregunta.',
    ajustes: [
      { clave: 'MCP_MAX_FILAS', tipo: 'entero', defecto: 100, min: 1, max: 500, etiqueta: 'Filas como mucho por respuesta' },
    ],
  },
  {
    clave: 'moodle', titulo: 'Moodle',
    ayuda: 'Cuando Claude pregunta por el Moodle de un campus, el CRM pide los datos a ese Moodle. Estos límites evitan que una consulta grande lo sature.',
    ajustes: [
      { clave: 'MCP_MOODLE_TIMEOUT_MS', tipo: 'entero', defecto: 8000, min: 1000, max: 60000, etiqueta: 'Milisegundos que se espera a Moodle' },
      { clave: 'MCP_MOODLE_MAX_ALUMNOS', tipo: 'entero', defecto: 5000, min: 1, max: 50000, etiqueta: 'Alumnos como mucho por consulta' },
      { clave: 'MCP_MOODLE_MAX_TERMINADOS', tipo: 'entero', defecto: 150, min: 1, max: 5000, etiqueta: 'Cursos terminados como mucho por consulta' },
      { clave: 'MCP_MOODLE_MAX_ENLACES', tipo: 'entero', defecto: 30, min: 1, max: 100, etiqueta: 'Enlaces que se comprueban como mucho' },
      { clave: 'MCP_MOODLE_CACHE_MIN', tipo: 'entero', defecto: 5, cero: true, min: 1, max: 1440, etiqueta: 'Minutos que se guarda una respuesta de Moodle (0 = no se guarda)' },
    ],
  },
];

export const AJUSTES = GRUPOS.flatMap((g) => g.ajustes.map((a) => ({ ...a, grupo: g.clave })));
const POR_CLAVE = new Map(AJUSTES.map((a) => [a.clave, a]));

const CORREO = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;
const SI = ['1', 'true', 'si', 'sí', 'yes', 'on'];
const NO = ['0', 'false', 'no', 'off'];

/** Texto (de la base o del `.env`) → valor de verdad, o undefined si no se entiende. */
export function interpretar(ajuste, texto) {
  if (texto === undefined || texto === null) return undefined;
  const t = String(texto).trim();
  switch (ajuste.tipo) {
    case 'siNo':
      if (SI.includes(t.toLowerCase())) return true;
      if (NO.includes(t.toLowerCase())) return false;
      return undefined;
    case 'entero': {
      if (t === '') return undefined;
      const n = parseInt(t, 10);
      if (!Number.isInteger(n) || n < 0) return undefined;
      if (n === 0 && !ajuste.cero) return undefined;
      return n;
    }
    case 'franja':
      return t;
    case 'correos':
      return t.split(',').map((s) => s.trim()).filter(Boolean).join(', ');
    default:
      return undefined;
  }
}

/**
 * Lo que manda la pantalla → el texto a guardar. Lanza un 400 en castellano si
 * no vale. `null` = quitarlo de la pantalla (vuelve a mandar el servidor).
 */
export function validar(clave, valor) {
  const a = POR_CLAVE.get(clave);
  if (!a) throw new AppError(`«${clave}» no es un ajuste de seguridad del MCP.`, 400, 'MCP_AJUSTE_DESCONOCIDO');
  if (valor === null) return null;
  switch (a.tipo) {
    case 'siNo':
      if (typeof valor !== 'boolean') throw new AppError(`«${a.etiqueta}»: tiene que ser sí o no.`, 400, 'VALIDATION_ERROR');
      return valor ? '1' : '0';
    case 'entero': {
      const n = typeof valor === 'string' && valor.trim() === '' ? NaN : Number(valor);
      if (!Number.isInteger(n)) throw new AppError(`«${a.etiqueta}»: tiene que ser un número entero.`, 400, 'VALIDATION_ERROR');
      if (n === 0 && a.cero) return '0';
      if (n < a.min || n > a.max) {
        throw new AppError(`«${a.etiqueta}»: entre ${a.min} y ${a.max}${a.cero ? ', o 0 para apagarlo' : ''}.`, 400, 'VALIDATION_ERROR');
      }
      return String(n);
    }
    case 'franja': {
      const t = String(valor ?? '').trim();
      if (t === '') return '';
      const m = t.match(/^(\d{1,2})-(\d{1,2})$/);
      if (!m || Number(m[1]) > 23 || Number(m[2]) > 24) {
        throw new AppError(`«${a.etiqueta}»: dos horas con un guion, por ejemplo 0-6.`, 400, 'VALIDATION_ERROR');
      }
      return `${Number(m[1])}-${Number(m[2])}`;
    }
    case 'correos': {
      const lista = String(valor ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      const malo = lista.find((c) => !CORREO.test(c));
      if (malo) throw new AppError(`«${malo}» no es un correo.`, 400, 'VALIDATION_ERROR');
      if (lista.length > 20) throw new AppError('Como mucho 20 correos.', 400, 'VALIDATION_ERROR');
      return lista.join(', ');
    }
    default:
      throw new AppError(`«${clave}»: tipo desconocido.`, 400, 'MCP_AJUSTE_DESCONOCIDO');
  }
}

/** Lee `mcp_ajustes` y lo deja en memoria. Sin la migración, nada (manda el `.env`). */
export async function refrescar() {
  try {
    const { rows } = await query('SELECT clave, valor FROM mcp_ajustes');
    ponerAjustesDePantalla(Object.fromEntries(rows.map((r) => [r.clave, r.valor])));
    return rows.length;
  } catch (err) {
    // 42P01: la migración 400 aún no está. Se sigue con el servidor, como antes.
    if (err?.code !== '42P01') logger.warn({ err: err.message }, 'MCP: no se pudieron leer los ajustes de seguridad');
    return 0;
  }
}

let reloj = null;

/**
 * Al arrancar: los lee ya y luego cada minuto, para que los vean todos los
 * procesos. Devuelve la primera lectura para que `app.js` la ESPERE antes de
 * escuchar (como CRM#1286): sin eso, tras un reinicio había un momento en que
 * mandaba el `.env`, por ejemplo sin el «código obligatorio» puesto en la
 * pantalla.
 */
export async function iniciarAjustes({ cadaMs = 60_000 } = {}) {
  if (reloj) clearInterval(reloj);
  reloj = setInterval(refrescar, cadaMs);
  reloj.unref?.();
  return refrescar();
}

/**
 * Cada ajuste con su valor y de dónde sale: 'pantalla' | 'servidor' | 'defecto'.
 * `env` solo lo cambian las pruebas.
 */
export async function leer({ env = process.env } = {}) {
  await refrescar();
  const { rows } = await query(
    `SELECT a.clave, a.updated_at, u.nombre AS cambiado_por
       FROM mcp_ajustes a LEFT JOIN users u ON u.id = a.updated_by`
  ).catch(() => ({ rows: [] }));
  const quien = new Map(rows.map((r) => [r.clave, r]));
  const grupos = GRUPOS.map((g) => ({
    clave: g.clave, titulo: g.titulo, ayuda: g.ayuda,
    ajustes: g.ajustes.map((a) => {
      const enPantalla = interpretar(a, enLaPantalla(a.clave));
      const enServidor = interpretar(a, env[a.clave]);
      const base = { clave: a.clave, tipo: a.tipo, etiqueta: a.etiqueta, defecto: a.defecto, min: a.min ?? null, max: a.max ?? null, cero: !!a.cero };
      if (enPantalla !== undefined) {
        const f = quien.get(a.clave);
        return { ...base, valor: enPantalla, origen: 'pantalla', servidor: enServidor ?? null,
          cambiadoPor: f?.cambiado_por || null, cambiadoAt: f?.updated_at || null };
      }
      if (enServidor !== undefined) return { ...base, valor: enServidor, origen: 'servidor', servidor: enServidor };
      return { ...base, valor: a.defecto, origen: 'defecto', servidor: null };
    }),
  }));
  return { grupos };
}

/**
 * Guarda los cambios: `{ CLAVE: valor | null }`. null = quitarlo de la
 * pantalla. Devuelve las claves que de verdad cambiaron.
 */
export async function guardar(cambios, userId) {
  const textos = Object.entries(cambios || {}).map(([clave, valor]) => [clave, validar(clave, valor)]);
  if (!textos.length) throw new AppError('No hay nada que guardar.', 400, 'VALIDATION_ERROR');
  await refrescar();
  const cambiadas = [];
  // Todo o nada (como CRM#1286): un fallo a mitad no deja la seguridad del MCP
  // con unas claves cambiadas y otras no. Cliente DEDICADO: con `query` cada
  // llamada puede ir por otra conexión y no hay transacción.
  const c = await getClient();
  try {
    await c.query('BEGIN');
    for (const [clave, texto] of textos) {
      const antes = enLaPantalla(clave);
      if (texto === null) {
        if (antes === undefined) continue;
        await c.query('DELETE FROM mcp_ajustes WHERE clave = $1', [clave]);
      } else {
        if (antes === texto) continue;
        await c.query(
          `INSERT INTO mcp_ajustes (clave, valor, updated_by, updated_at) VALUES ($1, $2, $3, NOW())
           ON CONFLICT (clave) DO UPDATE SET valor = $2, updated_by = $3, updated_at = NOW()`,
          [clave, texto, userId]
        );
      }
      cambiadas.push(clave);
    }
    await c.query('COMMIT');
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    c.release();
  }
  await refrescar();
  return cambiadas;
}

