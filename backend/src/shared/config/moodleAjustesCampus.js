import { query } from './db.js';
import { logger } from '../utils/logger.js';

/**
 * LOS AJUSTES DE MOODLE DE CADA CAMPUS, DESDE LA PANTALLA (CRM-ISEIE#840, gemela de CRM#1207).
 *
 * Norma del 27/11: nada de `.env` para lo que se puede poner en la pantalla. La
 * matrícula automática, los plazos de consultas, de cursos pendientes y de las
 * subidas, y el «sin acceso» del avance en Moodle se ponían en el `.env`, iguales
 * para todos los campus del servidor. Ahora se ponen en Integraciones › Moodle ›
 * «Ajustes del campus», campus a campus.
 *
 * El orden, el de los demás moldes (`modulosPantalla.js`, `frenoTutores.js`):
 *   1. lo puesto en la pantalla para ESE campus (tabla `moodle_ajustes_campus`, 387);
 *   2. si no, el `.env` del servidor (como hasta ahora: queda de reserva);
 *   3. si tampoco, el valor de siempre.
 *
 * Vive en memoria (se lee de la tabla al arrancar, cada minuto y al guardar)
 * porque quien pregunta lo hace sin `await` (dentro de un SQL, en cada cobro, en
 * cada vuelta de una tarea). Así un cambio vale en la siguiente vuelta, sin
 * reiniciar. Sin la migración 387, la tabla no existe y manda el `.env`, como antes.
 *
 * La clave de cada ajuste es su variable del `.env`: así se ve de un vistazo qué
 * variable sustituye.
 */

const SI = ['1', 'true', 'si', 'sí', 'yes', 'on'];
const NO = ['0', 'false', 'no', 'off'];
const vacio = (v) => v === undefined || v === null || String(v).trim() === '';

/** «1/true/sí» → true; «0/false/no» → false; otra cosa → undefined. */
export function siNo(v) {
  if (typeof v === 'boolean') return v;
  const s = String(v ?? '').trim().toLowerCase();
  if (SI.includes(s)) return true;
  if (NO.includes(s)) return false;
  return undefined;
}

/** Un entero dentro de [min, max], o undefined. */
const enteroEntre = (v, min, max) => {
  if (vacio(v)) return undefined;
  const s = String(v).trim();
  if (!/^-?\d+$/.test(s)) return undefined;
  const n = Number(s);
  return n >= min && n <= max ? n : undefined;
};

/** Un número positivo (admite decimales, como `CONSULTAS_PLAZO_HORAS` en el `.env`), o undefined. */
const positivo = (v, max) => {
  if (vacio(v)) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= max ? n : undefined;
};

/** Los días de serie de cada tipo de curso pendiente. */
export const PLAZOS_PENDIENTES_DE_SERIE = Object.freeze({ curso: 30, diplomado: 45, master: 60 });
const TIPOS_PENDIENTES = Object.keys(PLAZOS_PENDIENTES_DE_SERIE);

/**
 * «30» (todos) o «curso=30,diplomado=45,master=60» → { curso, diplomado, master }.
 * Lo que no se entiende se queda con el de serie. Vacío → undefined.
 */
export function plazosPendientes(v) {
  if (vacio(v)) return undefined;
  if (typeof v === 'object') {
    const p = { ...PLAZOS_PENDIENTES_DE_SERIE };
    for (const t of TIPOS_PENDIENTES) { const n = enteroEntre(v[t], 1, 365); if (n !== undefined) p[t] = n; }
    return p;
  }
  const s = String(v).trim().toLowerCase();
  const todos = enteroEntre(s, 1, 365);
  if (todos !== undefined) return { curso: todos, diplomado: todos, master: todos };
  const p = { ...PLAZOS_PENDIENTES_DE_SERIE };
  for (const trozo of s.split(',')) {
    const [tipo, dias] = trozo.split('=').map((x) => String(x ?? '').trim());
    const n = enteroEntre(dias, 1, 365);
    if (TIPOS_PENDIENTES.includes(tipo) && n !== undefined) p[tipo] = n;
  }
  return p;
}

/** Al revés: lo que se guarda en la tabla (texto, con el formato del `.env`). */
export const textoDePlazosPendientes = (p) => TIPOS_PENDIENTES.map((t) => `${t}=${p[t]}`).join(',');

/** La lista `MATRICULA_MOODLE_CAMPUS` del `.env`, en minúsculas. Vacía = todos. */
export const listaDeCampusDelServidor = (env = process.env) => String(env.MATRICULA_MOODLE_CAMPUS || '')
  .split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

/** ¿El `.env` enciende la matrícula automática en ese campus (`{ id, slug }` o un id)? */
export function matriculaEnElServidor(campus, env = process.env) {
  if (!siNo(env.MATRICULA_MOODLE_ACTIVA)) return false;
  const lista = listaDeCampusDelServidor(env);
  if (!lista.length) return true;
  const id = typeof campus === 'object' && campus ? campus.id : campus;
  const slug = typeof campus === 'object' && campus ? String(campus.slug || '').toLowerCase() : '';
  return lista.includes(String(id)) || (slug !== '' && lista.includes(slug));
}

/**
 * EL CATÁLOGO. Cada ajuste:
 *   · clave: su variable del `.env`; tipo: 'si_no' | 'entero' | 'horas' | 'plazos_tipo';
 *   · min/max (validación, aquí y en el navegador); `deSerie`: el de siempre (null = se calcula);
 *   · delServidor(env, campus): lo que dice el `.env` para ese campus, o undefined;
 *   · leer(valor guardado): de texto de la tabla a su valor;
 *   · titulo y frase: lo que sale en la pantalla.
 */
export const GRUPOS_AJUSTES = {
  matricula: 'Matrícula automática',
  consultas: 'Consultas de los alumnos',
  cursos: 'Cursos pendientes y subidas',
  avance: 'Avance de los alumnos',
};

const entero = (min, max) => (v) => enteroEntre(v, min, max);
const delEnv = (clave, leer) => (env) => leer(env[clave]);

export const AJUSTES = [
  // ── Matrícula automática ────────────────────────────────────────────────────
  {
    clave: 'MATRICULA_MOODLE_ACTIVA', grupo: 'matricula', tipo: 'si_no', deSerie: false,
    titulo: 'Matrícula automática',
    frase: 'Con el primer pago de una venta de este campus se programa su matrícula en Moodle, para el día anterior al inicio. Con el plugin del CRM conectado se hace sola; sin él, queda «lista» y se avisa a administración para hacerla a mano.',
    // En el `.env`, MATRICULA_MOODLE_ACTIVA con la lista MATRICULA_MOODLE_CAMPUS (vacía = todos).
    delServidor: (env, campus) => (vacio(env.MATRICULA_MOODLE_ACTIVA) ? undefined : matriculaEnElServidor(campus, env)),
    leer: siNo,
  },
  {
    clave: 'MATRICULA_MOODLE_HORA', grupo: 'matricula', tipo: 'entero', min: 0, max: 23, unidad: 'h', deSerie: 8,
    titulo: 'Hora de la matrícula',
    frase: 'Hora de Madrid del día anterior al inicio del curso a la que se matricula (8 = a las 08:00). Si el curso ya empezó, se matricula al pagar.',
    delServidor: delEnv('MATRICULA_MOODLE_HORA', entero(0, 23)),
    leer: entero(0, 23),
  },
  {
    clave: 'MATRICULA_MOODLE_CORREO_EXISTENTES', grupo: 'matricula', tipo: 'si_no', deSerie: false,
    titulo: 'Correo a quien ya tenía cuenta',
    frase: 'Al alumno nuevo se le manda siempre el correo de bienvenida (sin él no puede entrar). Encendido, también a quien ya tenía cuenta en el campus: sus cursos nuevos y cómo recuperar la contraseña.',
    delServidor: delEnv('MATRICULA_MOODLE_CORREO_EXISTENTES', (v) => (vacio(v) ? undefined : siNo(v) === true)),
    leer: siNo,
  },

  // ── Consultas ───────────────────────────────────────────────────────────────
  {
    clave: 'CONSULTAS_PLAZO_HORAS', grupo: 'consultas', tipo: 'horas', min: 1, max: 720, unidad: 'h', deSerie: 24,
    titulo: 'Plazo para responder una consulta',
    frase: 'Horas que tiene la tutora para responder a un alumno. Marca el semáforo de Consultas (ámbar a las tres cuartas partes) y el aviso de «fuera de plazo».',
    delServidor: delEnv('CONSULTAS_PLAZO_HORAS', (v) => positivo(v, 720)),
    leer: (v) => positivo(v, 720),
  },
  {
    clave: 'CONSULTAS_RECORDATORIO_HORAS', grupo: 'consultas', tipo: 'horas', min: 1, max: 720, unidad: 'h', deSerie: null,
    titulo: 'Recordatorio a la tutora',
    frase: 'A las cuántas horas de espera se le recuerda a la tutora, por la campana y por correo. Vacío: a las tres cuartas partes del plazo.',
    delServidor: delEnv('CONSULTAS_RECORDATORIO_HORAS', (v) => positivo(v, 720)),
    leer: (v) => positivo(v, 720),
  },
  {
    clave: 'CONSULTAS_AVISO_ADMIN_HORAS', grupo: 'consultas', tipo: 'horas', min: 1, max: 720, unidad: 'h', deSerie: null,
    titulo: 'Aviso a administración',
    frase: 'A las cuántas horas de espera se avisa a administración del campus («fuera de plazo»). Vacío: al acabar el plazo. Nunca antes que el recordatorio.',
    delServidor: delEnv('CONSULTAS_AVISO_ADMIN_HORAS', (v) => positivo(v, 720)),
    leer: (v) => positivo(v, 720),
  },
  {
    clave: 'CONSULTAS_AVISO_ADMIN_CORREO', grupo: 'consultas', tipo: 'si_no', deSerie: false,
    titulo: 'Aviso a administración también por correo',
    frase: 'El aviso de consultas y de entregas fuera de plazo sale siempre en la campana. Encendido, también por correo (cada persona lo puede apagar en «Mis preferencias»).',
    // Como hasta ahora: solo «1» lo enciende.
    delServidor: delEnv('CONSULTAS_AVISO_ADMIN_CORREO', (v) => (vacio(v) ? undefined : String(v).trim() === '1')),
    leer: siNo,
  },

  // ── Cursos pendientes y subidas ─────────────────────────────────────────────
  {
    clave: 'CURSOS_PENDIENTES_PLAZO_DIAS', grupo: 'cursos', tipo: 'plazos_tipo', min: 1, max: 365, unidad: 'días',
    deSerie: PLAZOS_PENDIENTES_DE_SERIE,
    titulo: 'Plazo para desarrollar un curso vendido',
    frase: 'Días desde la venta para tener listo un curso que aún no está desarrollado, por tipo. Si el producto tiene su propio plazo, manda el del producto.',
    delServidor: delEnv('CURSOS_PENDIENTES_PLAZO_DIAS', plazosPendientes),
    leer: plazosPendientes,
  },
  {
    clave: 'CURSOS_PENDIENTES_CORREOS_ACTIVOS', grupo: 'cursos', tipo: 'si_no', deSerie: false,
    titulo: 'Avisos de cursos pendientes por correo',
    frase: 'Los avisos de Cursos pendientes salen siempre en la campana. Encendido, también por correo (a las tutoras, solo si está levantado el freno de correos a tutores).',
    delServidor: delEnv('CURSOS_PENDIENTES_CORREOS_ACTIVOS', (v) => (vacio(v) ? undefined : ['1', 'true'].includes(String(v).trim().toLowerCase()))),
    leer: siNo,
  },
  {
    clave: 'CONTROL_SUBIDAS_PLAZO_DIAS', grupo: 'cursos', tipo: 'entero', min: 1, max: 365, unidad: 'días', deSerie: 7,
    titulo: 'Plazo del control de subidas',
    frase: 'Días que hay, desde que se entrega un curso, para subir al campus cada parte (vídeos, temario, evaluaciones…). Vale para los controles que se abran a partir de ahora.',
    delServidor: delEnv('CONTROL_SUBIDAS_PLAZO_DIAS', entero(1, 365)),
    leer: entero(1, 365),
  },

  // ── Avance ──────────────────────────────────────────────────────────────────
  {
    clave: 'AVANCE_MOODLE_DIAS_SIN_ACCESO', grupo: 'avance', tipo: 'entero', min: 1, max: 365, unidad: 'días', deSerie: 14,
    titulo: 'Días sin entrar para «sin acceso»',
    frase: 'En la ficha del alumno, un curso sale como «sin acceso» si lleva más de estos días sin entrar en el campus.',
    delServidor: delEnv('AVANCE_MOODLE_DIAS_SIN_ACCESO', entero(1, 365)),
    leer: entero(1, 365),
  },
];

const PORCLAVE = new Map(AJUSTES.map((a) => [a.clave, a]));
export const CLAVES_AJUSTES = AJUSTES.map((a) => a.clave);

/** El ajuste de esa clave, o undefined. */
export const ajusteDe = (clave) => PORCLAVE.get(clave);

// ─── La memoria ──────────────────────────────────────────────────────────────

/** projectId → Map(clave → { valor (ya leído), updatedBy, updatedAt }). Solo lo de la pantalla. */
let enPantalla = new Map();

const idDe = (campus) => {
  const id = typeof campus === 'object' && campus ? campus.id : campus;
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** Para las pruebas y para `refrescarAjustesCampus`: filas { project_id, clave, valor, updated_by?, updated_at? }. */
export function ponerAjustesCampus(filas) {
  const m = new Map();
  for (const f of filas || []) {
    const a = PORCLAVE.get(f?.clave);
    const pid = idDe(f?.project_id);
    if (!a || !pid) continue;
    const valor = a.leer(f.valor);
    if (valor === undefined) continue; // una fila que ya no se entiende no manda
    if (!m.has(pid)) m.set(pid, new Map());
    m.get(pid).set(a.clave, { valor, updatedBy: f.updated_by ?? null, updatedAt: f.updated_at ?? null });
  }
  enPantalla = m;
}

/** Lee `moodle_ajustes_campus` y lo deja en memoria. Sin la migración 387, nada: manda el `.env`. */
export async function refrescarAjustesCampus() {
  try {
    const { rows } = await query('SELECT project_id, clave, valor, updated_by, updated_at FROM moodle_ajustes_campus');
    ponerAjustesCampus(rows);
    return rows.length;
  } catch (err) {
    if (err?.code !== '42P01') logger.warn({ err: err.message }, 'Ajustes de Moodle por campus: no se pudieron leer');
    return 0;
  }
}

let reloj = null;

/** Al arrancar: se leen ya (quien llama) y luego cada minuto (por si hay más de un proceso). */
export function iniciarAjustesCampus({ cadaMs = 60_000 } = {}) {
  if (reloj) clearInterval(reloj);
  reloj = setInterval(refrescarAjustesCampus, cadaMs);
  reloj.unref?.();
}

/** Lo puesto en la pantalla para ese campus y ajuste (ya leído), o undefined. */
export function valorEnPantallaCampus(campus, clave) {
  const pid = idDe(campus);
  const fila = pid ? enPantalla.get(pid)?.get(clave) : undefined;
  return fila ? fila.valor : undefined;
}

/** Quién y cuándo lo puso en la pantalla, o null. */
export function cambioEnPantallaCampus(campus, clave) {
  const pid = idDe(campus);
  const fila = pid ? enPantalla.get(pid)?.get(clave) : undefined;
  return fila ? { updatedBy: fila.updatedBy, updatedAt: fila.updatedAt } : null;
}

/** Los campus con ese ajuste puesto en la pantalla: [[projectId, valor], …]. */
export function campusConAjuste(clave) {
  const out = [];
  for (const [pid, m] of enPantalla) if (m.has(clave)) out.push([pid, m.get(clave).valor]);
  return out;
}

/** ¿Algún campus tiene en la pantalla alguno de estos ajustes? */
export const hayEnPantalla = (claves) => claves.some((c) => campusConAjuste(c).length > 0);

/**
 * EL VALOR QUE MANDA para ese campus (`{ id, slug }` o un id; null = sin campus,
 * el del servidor): pantalla → `.env` → el de siempre.
 */
export function ajusteDelCampus(clave, campus = null, env = process.env) {
  const a = PORCLAVE.get(clave);
  if (!a) throw new Error(`Ajuste de Moodle desconocido: ${clave}`);
  const p = campus != null ? valorEnPantallaCampus(campus, clave) : undefined;
  if (p !== undefined) return p;
  const s = a.delServidor(env, campus);
  if (s !== undefined) return s;
  return a.tipo === 'plazos_tipo' ? { ...a.deSerie } : a.deSerie;
}

/** De dónde sale lo que manda: 'pantalla', 'servidor' o 'serie'. */
export function origenDelAjuste(clave, campus = null, env = process.env) {
  const a = PORCLAVE.get(clave);
  if (campus != null && valorEnPantallaCampus(campus, clave) !== undefined) return 'pantalla';
  return a && a.delServidor(env, campus) !== undefined ? 'servidor' : 'serie';
}

/**
 * Guarda los cambios de un campus: { CLAVE: valor | null } (null = volver al de
 * serie, borrar la fila). Los valores llegan ya validados (Zod en el controlador).
 * Devuelve [{ clave, antes, despues }] solo de lo que cambia.
 */
export async function guardarAjustesCampus(projectId, cambios, userId = null) {
  await refrescarAjustesCampus();
  const hechos = [];
  for (const [clave, valor] of Object.entries(cambios)) {
    const a = PORCLAVE.get(clave);
    if (!a) continue;
    const antes = valorEnPantallaCampus(projectId, clave) ?? null;
    if (valor === null) {
      if (antes === null) continue;
      await query('DELETE FROM moodle_ajustes_campus WHERE project_id = $1 AND clave = $2', [projectId, clave]);
    } else {
      const texto = a.tipo === 'plazos_tipo' ? textoDePlazosPendientes(a.leer(valor)) : String(valor);
      if (antes !== null && JSON.stringify(a.leer(texto)) === JSON.stringify(antes)) continue;
      await query(
        `INSERT INTO moodle_ajustes_campus (project_id, clave, valor, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (project_id, clave) DO UPDATE SET valor = $3, updated_by = $4, updated_at = NOW()`,
        [projectId, clave, texto, userId]
      );
    }
    hechos.push({ clave, antes, despues: valor === null ? null : a.leer(a.tipo === 'plazos_tipo' ? valor : String(valor)) });
  }
  await refrescarAjustesCampus();
  return hechos;
}
