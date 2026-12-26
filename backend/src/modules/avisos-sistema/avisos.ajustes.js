import { query, getClient } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';
import { ponerAjustesDePantalla, enLaPantalla } from './avisos.config.js';
import { enLaPantalla as mcpEnLaPantalla } from '../mcp/mcp.config.js';

/**
 * A QUIÉN LLEGAN LOS AVISOS DEL SISTEMA, DESDE LA PANTALLA (gemela de CRM#1275).
 *
 * Configuración → «Avisos del sistema» (solo super admin,
 * `avisos_sistema.view`/`.edit`). Cada ajuste es una variable que antes solo
 * se ponía en el `.env`, con el MISMO nombre, y se lee con `textoAviso`
 * (avisos.config.js): si hay valor en la pantalla, ese; si no, el del
 * servidor; y si tampoco, no sale nada. La pantalla dice de dónde sale cada
 * uno.
 *
 * Lo de la pantalla se guarda en `avisos_sistema` (migración 383) y se copia
 * en memoria al arrancar, cada minuto (así lo ven todos los procesos) y en el
 * momento en que se guarda.
 *
 * Dos tipos de ajuste: 'correos'/'correosODominios' (listas separadas por
 * coma, como siempre) y 'booleano' (texto 'true'/'false'; `avisoActivo` lo
 * lee como sí/no). El primer booleano: el interruptor del resumen semanal de
 * tutores, migrado aquí desde Módulos y tareas programadas (CRM#1576).
 */

export const GRUPOS = [
  {
    clave: 'avisos', titulo: 'A quién llegan',
    ayuda: 'Cada aviso del sistema, y a qué direcciones llega. Admite varios correos separados por coma.',
    ajustes: [
      { clave: 'SOPORTE_EMAIL', tipo: 'correos', defecto: '', etiqueta: 'Soporte', descripcion: 'Cada ticket nuevo de Soporte, además del aviso en la campana. Vacío: no sale ningún correo de soporte.' },
      { clave: 'SUSCRIPCION_AVISO_PARA', tipo: 'correos', defecto: '', etiqueta: 'Suscripciones', descripcion: 'El aviso de admisión del campus cuando el webhook de Stripe no trae a quién avisar. Vacío: no sale ningún correo de suscripciones.' },
    ],
  },
  {
    clave: 'pruebas', titulo: 'Lista blanca de pruebas',
    ayuda: 'Fuera de producción, el CRM NO manda correo a nadie que no esté en esta lista: es lo que evita que una prueba le llegue a un cliente real. Admite dominios enteros con «@» (@empresa.com deja pasar a cualquiera de la casa). Solo la ve y la cambia el super admin.',
    ajustes: [
      { clave: 'EMAIL_LISTA_BLANCA', tipo: 'correosODominios', defecto: '', etiqueta: 'Lista blanca', descripcion: 'En producción no hace nada: ahí sale todo el correo, con lista blanca o sin ella.' },
    ],
  },
  {
    clave: 'tareas', titulo: 'Tareas programadas',
    ayuda: 'Interruptores de correos de tareas programadas. Antes vivían en Módulos y tareas programadas (CRM#1576).',
    ajustes: [
      { clave: 'SUPERVISION_RESUMEN_CORREOS_ACTIVOS', tipo: 'booleano', defecto: 'false', etiqueta: 'Resumen semanal de tutores (supervisión)', descripcion: 'Los lunes por la mañana, a quien tiene «Supervisar tutores» por su rol o por excepción, un correo con lo atrasado de cada tutor de sus campus. Apagado, el correo se arma y queda en el registro, pero no sale. Cada persona lo apaga en Mis preferencias, y a un supervisor que también es tutor lo para además el freno de correos a tutores. La hora y el encendido de la tarea en sí, en Módulos y tareas programadas › Tareas.' },
    ],
  },
];

export const AJUSTES = GRUPOS.flatMap((g) => g.ajustes.map((a) => ({ ...a, grupo: g.clave })));
const POR_CLAVE = new Map(AJUSTES.map((a) => [a.clave, a]));

const CORREO = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;
const DOMINIO = /^@[^\s@,]+\.[^\s@,]+$/;

/** Texto (de la base o del `.env`) → valor de verdad, o undefined si no se entiende. */
export function interpretar(ajuste, texto) {
  if (texto === undefined || texto === null) return undefined;
  const t = String(texto).trim();
  if (ajuste.tipo === 'correos' || ajuste.tipo === 'correosODominios') {
    return t.split(',').map((s) => s.trim()).filter(Boolean).join(', ');
  }
  if (ajuste.tipo === 'booleano') {
    return t === 'true' ? 'true' : t === 'false' ? 'false' : undefined;
  }
  return undefined;
}

/**
 * Lo que manda la pantalla → el texto a guardar. Lanza un 400 en castellano si
 * no vale. `null` = quitarlo de la pantalla (vuelve a mandar el servidor).
 */
export function validar(clave, valor) {
  const a = POR_CLAVE.get(clave);
  if (!a) throw new AppError(`«${clave}» no es un aviso del sistema.`, 400, 'AVISO_DESCONOCIDO');
  if (valor === null) return null;
  if (a.tipo === 'booleano') {
    if (valor !== true && valor !== false && valor !== 'true' && valor !== 'false') {
      throw new AppError(`«${clave}» tiene que ser sí o no.`, 400, 'VALIDATION_ERROR');
    }
    return valor === true || valor === 'true' ? 'true' : 'false';
  }
  const lista = String(valor ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (a.tipo === 'correos') {
    const malo = lista.find((c) => !CORREO.test(c));
    if (malo) throw new AppError(`«${malo}» no es un correo.`, 400, 'VALIDATION_ERROR');
  } else if (a.tipo === 'correosODominios') {
    const malo = lista.find((c) => !CORREO.test(c) && !DOMINIO.test(c));
    if (malo) throw new AppError(`«${malo}» no es un correo ni un dominio (@empresa.com).`, 400, 'VALIDATION_ERROR');
  } else {
    throw new AppError(`«${clave}»: tipo desconocido.`, 400, 'AVISO_DESCONOCIDO');
  }
  if (lista.length > 20) throw new AppError('Como mucho 20 direcciones.', 400, 'VALIDATION_ERROR');
  return lista.join(', ');
}

/** Lee `avisos_sistema` y lo deja en memoria. Sin la migración, nada (manda el `.env`). */
export async function refrescar() {
  try {
    const { rows } = await query('SELECT clave, valor FROM avisos_sistema');
    ponerAjustesDePantalla(Object.fromEntries(rows.map((r) => [r.clave, r.valor])));
    return rows.length;
  } catch (err) {
    // 42P01: la migración 383 aún no está. Se sigue con el servidor, como antes.
    if (err?.code !== '42P01') logger.warn({ err: err.message }, 'Avisos del sistema: no se pudieron leer');
    return 0;
  }
}

let reloj = null;

/**
 * Al arrancar: los lee ya y luego cada minuto. Devuelve la primera lectura
 * para que `app.js` la ESPERE antes de escuchar: sin eso, tras un reinicio
 * había un momento en que mandaba el `.env`.
 */
export async function iniciarAjustes({ cadaMs = 60_000 } = {}) {
  if (reloj) clearInterval(reloj);
  reloj = setInterval(refrescar, cadaMs);
  reloj.unref?.();
  return refrescar();
}

/** MCP_AVISO_EMAIL, SOLO para enseñarlo: de dónde sale, sin tocar su tabla. */
function mcpAvisoSoloLectura(env) {
  const base = { clave: 'MCP_AVISO_EMAIL', etiqueta: 'MCP (alertas de Claude)', tipo: 'correos', soloLectura: true, enlace: '/conexion/mcp' };
  const enPantalla = mcpEnLaPantalla('MCP_AVISO_EMAIL');
  if (enPantalla !== undefined && enPantalla !== '') return { ...base, valor: enPantalla, origen: 'pantalla' };
  const enServidor = env.MCP_AVISO_EMAIL;
  if (enServidor) return { ...base, valor: enServidor, origen: 'servidor' };
  return { ...base, valor: '', origen: 'defecto', nota: 'Sin configurar: avisa a los super admin.' };
}

/**
 * Cada aviso con su valor y de dónde sale: 'pantalla' | 'servidor' | 'defecto'.
 * `env` solo lo cambian las pruebas.
 */
export async function leer({ env = process.env } = {}) {
  await refrescar();
  const { rows } = await query(
    `SELECT a.clave, a.updated_at, u.nombre AS cambiado_por
       FROM avisos_sistema a LEFT JOIN users u ON u.id = a.updated_by`
  ).catch(() => ({ rows: [] }));
  const quien = new Map(rows.map((r) => [r.clave, r]));
  const grupos = GRUPOS.map((g) => ({
    clave: g.clave, titulo: g.titulo, ayuda: g.ayuda,
    ajustes: g.ajustes.map((a) => {
      const enPantalla = interpretar(a, enLaPantalla(a.clave));
      const enServidor = interpretar(a, env[a.clave]);
      const base = { clave: a.clave, tipo: a.tipo, etiqueta: a.etiqueta, descripcion: a.descripcion, defecto: a.defecto };
      if (enPantalla !== undefined && enPantalla !== '') {
        const f = quien.get(a.clave);
        return { ...base, valor: enPantalla, origen: 'pantalla', servidor: enServidor || null,
          cambiadoPor: f?.cambiado_por || null, cambiadoAt: f?.updated_at || null };
      }
      if (enServidor !== undefined && enServidor !== '') return { ...base, valor: enServidor, origen: 'servidor', servidor: enServidor };
      return { ...base, valor: a.defecto, origen: 'defecto', servidor: null };
    }),
  }));
  return { grupos, mcpAvisoEmail: mcpAvisoSoloLectura(env) };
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
  // Todo o nada: un fallo a mitad no deja unos avisos cambiados y otros no.
  const c = await getClient();
  try {
    await c.query('BEGIN');
    for (const [clave, texto] of textos) {
      const antes = enLaPantalla(clave);
      if (texto === null) {
        if (antes === undefined) continue;
        await c.query('DELETE FROM avisos_sistema WHERE clave = $1', [clave]);
      } else {
        if (antes === texto) continue;
        await c.query(
          `INSERT INTO avisos_sistema (clave, valor, updated_by, updated_at) VALUES ($1, $2, $3, NOW())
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