import { query, getClient } from '../../shared/config/db.js';
import { MAX_DIAS_DESBLOQUEO } from './formacion.validation.js';
import { AppError } from '../../shared/utils/AppError.js';
import { formacionesMoodleActivas, pluginMoodleActivo } from '../../shared/config/soloEnPruebas.js';
import { guardarCursoEnMoodle, categoriasDelCampus, desbloqueoDelCurso, urlDelCampus, MoodleError } from '../../shared/services/moodle.client.js';
import { conexionDelCampus } from '../tutores/tutor.campus.js';
import { textoParaElCampus } from '../consultas/consultas.service.js';
import { tipoPorNombre } from '../cursos-pendientes/cursos-pendientes.venta.js';
import * as cursosProducto from '../moodle/moodle.cursosProducto.model.js';
import { vaciarCacheCursosProducto } from '../moodle/moodle.cursosProducto.controller.js';

/**
 * Formaciones desde el CRM · fase 2 (CRM#1113 / CRM-ISEIE#767): «Crear en Moodle» /
 * «Actualizar en Moodle» desde la ficha de la formación.
 *
 * El curso se crea (o se actualiza) en el Moodle del campus con el plugin local_crm
 * 1.12.0 (`local_crm_curso_guardar`): nombre, fechas y una sección por módulo, con su
 * título y su temario. Después queda unido al producto en `moodle_cursos_producto`, lo
 * mismo que se hace a mano en «Cursos de Moodle» y lo que lee la matrícula automática.
 *
 * Reglas:
 *   · Apagado en producción hasta que se apruebe (FORMACIONES_MOODLE_EN_PRODUCCION=1).
 *   · Con un curso ya unido, se actualiza ESE; sin él, el plugin busca por el idnumber
 *     del CRM («crm-<campus>-<producto>») antes de crear: dos clics no crean dos cursos.
 *   · Con más de un curso unido no se adivina cuál: se dice y no se hace nada.
 *   · El curso nuevo nace oculto a los alumnos; las secciones de más no se borran.
 *
 * Las dos decisiones de Diego (24/11, «hazlo, acomoda eso»), configurables:
 *   · CATEGORÍA por tipo, por campus: `config_public.categorias_formacion` de su
 *     integración de Moodle ({ curso, diplomado, master }: id de la categoría; 0 = la de
 *     por defecto del Moodle). Sin guardar, se propone la que se llame como el tipo
 *     («Cursos», «Diplomados», «Másteres» / «Maestrías»); si ninguna, la de por defecto.
 *     Se edita en Integraciones › Moodle y, para una formación concreta, en su ficha.
 *   · NOMBRE CORTO (único en Moodle): el SKU del producto si lo tiene; si no, las
 *     iniciales del tipo (CUR / DIP / MAS) + un trozo del nombre + el año de inicio
 *     («DIP-PSICOLOGIA-CLINICA-INFANTIL-2027»). Si ya existe, -2, -3… Se puede cambiar en
 *     la ficha antes de crear. Al actualizar, el nombre corto y la categoría no se tocan.
 */

export const TIPOS = Object.freeze(['curso', 'diplomado', 'master']);
const INICIALES = Object.freeze({ curso: 'CUR', diplomado: 'DIP', master: 'MAS' });

/** Cuántas veces se prueba otro sufijo si Moodle dice que el nombre corto ya existe. */
const MAX_SUFIJOS = 10;

/** ¿Se puede usar en este servidor? (el interruptor y el plugin). */
export const moodleDisponible = (env = process.env) => formacionesMoodleActivas(env) && pluginMoodleActivo(env);

/** El idnumber que el CRM pone a sus cursos, para encontrarlos otra vez. */
export const idnumberDe = (projectId, productId) => `crm-${projectId}-${productId}`;

/** Un día «AAAA-MM-DD» como marca de tiempo de Moodle, a mediodía UTC: el mismo día en España y en América. */
export function marcaDeDia(dia) {
  if (!dia) return 0;
  const t = Date.parse(`${String(dia).slice(0, 10)}T12:00:00Z`);
  return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
}

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '');

// ─── Nombre corto ─────────────────────────────────────────────────────────

/** Palabras que no dicen nada en un nombre corto. */
const VACIAS = new Set(['DE', 'DEL', 'LA', 'LAS', 'EL', 'LOS', 'EN', 'Y', 'E', 'O', 'U', 'A', 'AL', 'PARA', 'CON', 'POR', 'SU', 'SUS', 'UN', 'UNA']);
/** Lo que ya dicen las iniciales del tipo. */
const DEL_TIPO = new Set(['CURSO', 'DIPLOMADO', 'MASTER', 'MAESTRIA', 'MBA']);
const LARGO_DEL_TROZO = 30;

/** El trozo del nombre: sin el tipo, sin tildes ni palabras vacías, en mayúsculas, hasta 30 letras. */
export function trozoDelNombre(nombre) {
  const utiles = sinTildes(nombre).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim().split(' ')
    .filter((p) => p && !VACIAS.has(p) && !DEL_TIPO.has(p));
  let trozo = '';
  for (const p of utiles) {
    const siguiente = trozo ? `${trozo}-${p}` : p;
    if (siguiente.length > LARGO_DEL_TROZO) break;
    trozo = siguiente;
  }
  return trozo || (utiles[0] || 'FORMACION').slice(0, LARGO_DEL_TROZO);
}

/** El tipo de la formación: el guardado o, si no hay, el que dice su nombre. */
export const tipoDe = (formacion) => (TIPOS.includes(formacion.tipo_formacion) ? formacion.tipo_formacion : tipoPorNombre(formacion.nombre));

/**
 * El nombre corto que se propone: el SKU si lo tiene; si no, CUR/DIP/MAS + trozo del
 * nombre + año de inicio (o el de hoy si no tiene fecha). `origen`: 'sku' | 'regla'.
 */
export function nombreCortoPropuesto(formacion, { hoy = new Date() } = {}) {
  const sku = String(formacion.sku ?? '').trim().replace(/\s+/g, ' ');
  if (sku) return { valor: sku.slice(0, 100), origen: 'sku' };
  const inicio = String(formacion.fecha_inicio || '');
  const anio = /^\d{4}/.test(inicio) ? inicio.slice(0, 4) : String(hoy.getUTCFullYear());
  return { valor: `${INICIALES[tipoDe(formacion)]}-${trozoDelNombre(formacion.nombre)}-${anio}`, origen: 'regla' };
}

/** «BASE», «BASE-2», «BASE-3»… */
export const conSufijo = (base, n) => (n <= 1 ? base : `${base}-${n}`);

/** El primer nombre libre de esa base, mirando los que ya tiene el campus (sin distinguir mayúsculas). */
export function primeroLibre(base, ocupados = []) {
  const cogidos = new Set([...ocupados].map((c) => String(c).trim().toLowerCase()));
  for (let n = 1; n <= 99; n += 1) {
    const candidato = conSufijo(base, n);
    if (!cogidos.has(candidato.toLowerCase())) return candidato;
  }
  return conSufijo(base, 100);
}

// ─── Categoría ────────────────────────────────────────────────────────────

/** Cómo se llama la categoría de cada tipo, de más a menos exacto. */
const NOMBRES_DE_CATEGORIA = Object.freeze({
  curso: [/^cursos?$/, /^cursos?\b/, /\bcursos?\b/],
  diplomado: [/^diplomados?$/, /^diplomados?\b/, /\bdiplomad/],
  master: [/^(master|masters|masteres|maestria|maestrias)$/, /^(master|maestria)/, /\b(master|maestria)/],
});

/**
 * La categoría que encaja con cada tipo por su nombre: { curso: { id, nombre } | null, … }.
 * Entre varias, la más exacta; a igualdad, la de más arriba en el árbol y con más cursos.
 */
export function proponerCategorias(categorias = []) {
  const propuesta = {};
  for (const tipo of TIPOS) {
    propuesta[tipo] = null;
    for (const patron of NOMBRES_DE_CATEGORIA[tipo]) {
      const encajan = categorias.filter((c) => patron.test(sinTildes(c.nombre).toLowerCase().trim()));
      if (!encajan.length) continue;
      encajan.sort((a, b) => (a.profundidad ?? 9) - (b.profundidad ?? 9) || (b.cursos || 0) - (a.cursos || 0) || a.id - b.id);
      propuesta[tipo] = { id: encajan[0].id, nombre: encajan[0].ruta || encajan[0].nombre };
      break;
    }
  }
  return propuesta;
}

/** Lo guardado en Integraciones, limpio: solo los tres tipos, con un id entero ≥ 0. */
export function categoriasGuardadas(config) {
  const g = config?.categorias_formacion;
  const limpio = {};
  if (!g || typeof g !== 'object') return limpio;
  for (const tipo of TIPOS) {
    const v = g[tipo];
    if (v === null || v === undefined || v === '') continue;
    const n = Number(v);
    if (Number.isInteger(n) && n >= 0) limpio[tipo] = n;
  }
  return limpio;
}

/**
 * La categoría de un tipo en un campus: la guardada (`origen: 'campus'`), si no la
 * propuesta por nombre (`'propuesta'`), y si no la de por defecto del Moodle (id 0).
 */
export function categoriaParaTipo(tipo, { guardadas = {}, categorias = [] } = {}) {
  if (Number.isInteger(guardadas[tipo])) {
    const id = guardadas[tipo];
    const c = categorias.find((x) => x.id === id);
    return { id, nombre: c ? (c.ruta || c.nombre) : null, origen: id ? 'campus' : 'por_defecto' };
  }
  const p = proponerCategorias(categorias)[tipo];
  if (p) return { id: p.id, nombre: p.nombre, origen: 'propuesta' };
  return { id: 0, nombre: null, origen: 'por_defecto' };
}

// ─── El campus ────────────────────────────────────────────────────────────

/** Lo leído de cada campus dura 2 minutos: abrir la ficha y crear no son dos lecturas enteras. */
const CACHE_MS = 2 * 60 * 1000;
const cache = new Map();
export function vaciarCacheDelCampus() { cache.clear(); }

/** Las categorías y los nombres cortos del Moodle del campus (solo lectura, con caché). */
export async function lecturaDelCampus(projectId, conexion, opciones) {
  const clave = Number(projectId);
  const guardada = cache.get(clave);
  if (guardada && Date.now() - guardada.at < CACHE_MS) return guardada.datos;
  const datos = await categoriasDelCampus(conexion, opciones);
  cache.set(clave, { at: Date.now(), datos });
  return datos;
}

/** La configuración pública de su integración de Moodle (dirección, categorías…). */
export async function configDelCampus(projectId) {
  const { rows: [r] } = await query(
    `SELECT config_public FROM project_integrations WHERE project_id = $1 AND provider = 'moodle'`, [projectId]);
  return r?.config_public || {};
}

/** ¿Tiene el campus su Moodle conectado con el plugin? Y su dirección, para el enlace al curso (sin descifrar nada). */
export async function campusConectado(projectId) {
  const { rows } = await query(
    `SELECT config_public->>'url' AS url FROM project_integrations
      WHERE project_id = $1 AND provider = 'moodle' AND active = true AND encrypted_value IS NOT NULL`,
    [projectId]
  );
  return rows.length ? { conectado: true, url: urlDelCampus(rows[0].url) || null } : { conectado: false, url: null };
}

/** El enlace a un curso del campus. */
export const enlaceAlCurso = (urlCampus, cursoId) => (urlCampus && cursoId ? `${urlDelCampus(urlCampus)}/course/view.php?id=${cursoId}` : null);

// ─── Lo que se manda ──────────────────────────────────────────────────────

/** Lo que se manda al plugin, a partir de la formación y sus módulos. */
export function datosDelCurso(formacion, modulos, { cursoId = 0, categoria = 0, nombreCorto = '', enMoodle = [] } = {}) {
  // Un curso nuevo no tiene restricciones que quitar: lo de antes solo cuenta al actualizar.
  const dias = diasQueSeMandan(modulos, cursoId ? enMoodle : []);
  return {
    cursoId,
    idnumber: idnumberDe(formacion.project_id, formacion.id),
    nombre: formacion.nombre,
    nombreCorto: (nombreCorto || formacion.nombre).slice(0, 255),
    categoria,
    inicio: marcaDeDia(formacion.fecha_inicio),
    fin: marcaDeDia(formacion.fecha_fin),
    secciones: modulos.map((m, i) => ({
      nombre: m.titulo.slice(0, 255),
      resumen: m.descripcion ? textoParaElCampus(m.descripcion) : '',
      // «Se desbloquea a los … días» (CRM#1124): los días, -1 para quitarlos o nada (el
      // plugin deja la restricción de la sección como esté).
      ...(dias[i] != null ? { dias: dias[i] } : {}),
    })),
  };
}

/** Los días de «se desbloquea a los … días» de un módulo, o null (desde el principio). */
export function diasDeDesbloqueo(m) {
  const n = Number(m?.dias_desbloqueo);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** `dias = -1`: quitar la restricción de la sección (plugin con molinangel/Campus-Moodle#25). */
export const QUITAR_DIAS = -1;

/**
 * Los días que el CRM dejó en cada sección del curso unido la última vez que lo llevó a
 * Moodle, por posición (`moodle_cursos_producto.dias_secciones`). Vacío si nunca.
 */
export const diasEnMoodle = (unido) => (Array.isArray(unido?.dias_secciones) ? unido.dias_secciones : []);

/**
 * Qué va en `dias` de cada sección: los días del módulo si los tiene; -1 si se ha quedado sin
 * ellos y en Moodle esa sección sí los tenía (si no, la restricción se quedaría puesta); y
 * nada (null) en otro caso, para que un plugin sin «quitar» no reciba la clave.
 */
export function diasQueSeMandan(modulos, enMoodle = []) {
  return modulos.map((m, i) => diasDeDesbloqueo(m) ?? (Number(enMoodle[i]) > 0 ? QUITAR_DIAS : null));
}

/**
 * Lo que queda en Moodle tras guardar, para la próxima vez. Si el plugin avisa de que no ha
 * tocado las restricciones (sin «Fecha relativa», o un curso que no creó el CRM), lo de
 * antes. Las secciones de más, que no se tocan, conservan lo que tuvieran.
 */
export function diasTrasGuardar(modulos, enMoodle = [], avisos = []) {
  if (avisos.some((a) => a === 'sin_relativedate' || a === 'curso_no_del_crm')) return enMoodle;
  const sobrantes = enMoodle.slice(modulos.length).map((d) => (Number(d) > 0 ? Number(d) : null));
  return [...modulos.map(diasDeDesbloqueo), ...sobrantes];
}

/** Para la vista previa: en cada sección, los días que se le quitan en Moodle, o null. */
export const quitarDesbloqueo = (modulos, enMoodle = []) =>
  diasQueSeMandan(modulos, enMoodle).map((d, i) => (d === QUITAR_DIAS ? Number(enMoodle[i]) : null));

// ─── Lo que hay de verdad en Moodle (CRM#1198) ───────────────────────────

/** Desde cuándo cuentan los días en Moodle (`s` de la «Fecha relativa»): el CRM siempre manda el inicio del curso. */
export const DESDE_INICIO = 1;

/**
 * Los días de «se desbloquea» que tiene AHORA cada sección del curso unido: Map(número de
 * sección → { dias, desde }), o null si no se puede saber —plugin anterior a la 1.16.0, campus
 * sin «Fecha relativa», curso que no es del CRM o el campus no contesta—. Solo lee, y nunca
 * falla por Moodle: sin la lectura, todo sigue como antes de CRM#1198.
 */
export async function diasLeidosDeMoodle(conexion, cursoId, opciones) {
  return (await lecturaDeMoodle(conexion, cursoId, opciones)).leidas;
}

/**
 * Lo mismo, diciendo además si el campus contestó (CRM#873): `{ leidas, contesto, error }`.
 * Un campus que no contesta no es lo mismo que uno que contesta «no se puede saber»: lo primero
 * no borra lo que se leyó la última vez.
 */
async function lecturaDeMoodle(conexion, cursoId, opciones) {
  let r;
  try {
    r = await desbloqueoDelCurso(conexion, cursoId, opciones);
  } catch (err) {
    if (err instanceof MoodleError) return { leidas: null, contesto: false, error: err };
    throw err;
  }
  if (!r || !r.delcrm || !r.relativedate || r.avisos.length) return { leidas: null, contesto: true, error: null };
  return { leidas: r.secciones, contesto: true, error: null };
}

/**
 * Los módulos cuyo «se desbloquea» en Moodle no es el del CRM (alguien lo cambió o lo quitó a
 * mano allí): [{ posicion, modulo, en_moodle, desde_moodle, aqui }], con null = sin restricción.
 * Los días que cuentan desde la matrícula (`desde` = 3) tampoco son los del CRM, que cuenta
 * desde el inicio. Las secciones que aún no existen en Moodle no se comparan: se crean al llevarlo.
 */
export function diferenciasDeDesbloqueo(modulos, leidas) {
  if (!leidas) return [];
  const distintas = [];
  modulos.forEach((m, i) => {
    const s = leidas.get(i + 1);
    if (!s) return;
    const enMoodle = s.dias > 0 ? s.dias : null;
    const desde = enMoodle ? s.desde : null;
    const aqui = diasDeDesbloqueo(m);
    if (enMoodle === aqui && (enMoodle === null || desde === DESDE_INICIO)) return;
    distintas.push({ posicion: i, modulo: m.titulo, en_moodle: enMoodle, desde_moodle: desde, aqui });
  });
  return distintas;
}

/**
 * Lo que hay en cada sección para decidir qué se quita (-1): lo leído de Moodle donde se ha
 * podido leer y, si no, lo que el CRM apuntó la última vez (`dias_secciones`). Así, vaciar los
 * días en el CRM quita también los que alguien puso a mano en Moodle.
 */
export function diasEnMoodleAhora(apuntados = [], leidas = null, cuantos = 0) {
  if (!leidas) return apuntados;
  return Array.from({ length: Math.max(cuantos, apuntados.length) }, (_, i) => {
    const s = leidas.get(i + 1);
    if (s) return s.dias > 0 ? s.dias : null;
    return apuntados[i] ?? null;
  });
}

// ─── Lo leído, guardado con su hora (CRM#873) ───────────────────────────
//
// Para avisar también en cada módulo de la ficha y marcar el listado sin preguntar a Moodle en
// cada carga, lo leído se guarda en el curso unido (`desbloqueo_leido`, `desbloqueo_leido_at`,
// migración 371). Se lee de nuevo al abrir la vista previa (como ya hacía CRM#1198), con
// «Comprobar ahora» y antes de «Traer lo de Moodle». La comparación con los días del CRM se hace
// al enseñarlo: cambiar los días aquí quita el aviso sin volver a preguntar.

/** Lo leído (Map) como se guarda: [{ numero, dias, desde }] por sección, o null (no se puede saber). */
export const leidasParaGuardar = (leidas) => (leidas
  ? [...leidas.entries()].sort((a, b) => a[0] - b[0]).map(([numero, s]) => ({ numero, dias: s.dias, desde: s.desde }))
  : null);

/** Lo guardado otra vez como Map(número de sección → { dias, desde }), o null. */
export function leidasGuardadas(guardado) {
  if (!Array.isArray(guardado)) return null;
  const leidas = new Map();
  for (const s of guardado) {
    const numero = Number(s?.numero);
    if (!(numero > 0)) continue;
    const dias = Number(s.dias);
    leidas.set(numero, { dias: Number.isInteger(dias) && dias > 0 ? dias : 0, desde: Number(s.desde) || 0 });
  }
  return leidas;
}

/**
 * Lo que se enseña en la ficha: { comprobado_at, se_sabe, distintos }, con `distintos` como
 * `desbloqueo_distinto` (CRM#1198) más el id del módulo, para encontrarlo aunque se reordene.
 * `se_sabe` = false: nunca se ha leído o el campus no lo deja saber (plugin anterior a la
 * 1.16.0…): no se enseña nada.
 */
export function desbloqueoParaLaFicha(modulos, guardado, comprobadoAt) {
  const leidas = comprobadoAt ? leidasGuardadas(guardado) : null;
  return {
    comprobado_at: comprobadoAt ? new Date(comprobadoAt).toISOString() : null,
    se_sabe: Boolean(leidas),
    distintos: diferenciasDeDesbloqueo(modulos, leidas).map((d) => ({
      ...d, modulo_id: modulos[d.posicion]?.id != null ? Number(modulos[d.posicion].id) : null,
    })),
  };
}

/** Apunta en el curso unido lo leído y la hora. Devuelve la hora. */
async function guardarLectura(productId, projectId, cursoId, leidas) {
  const guardado = leidasParaGuardar(leidas);
  const { rows: [r] } = await query(
    `UPDATE moodle_cursos_producto SET desbloqueo_leido = $4::jsonb, desbloqueo_leido_at = NOW()
      WHERE product_id = $1 AND project_id = $2 AND curso_moodle_id = $3
      RETURNING desbloqueo_leido_at`,
    [productId, projectId, cursoId, guardado ? JSON.stringify(guardado) : null]);
  return r?.desbloqueo_leido_at ?? new Date();
}

/**
 * Lee el curso unido en Moodle y lo apunta. Si el campus no contesta, se queda lo de la última
 * vez (y `error` dice por qué). Devuelve lo que se enseña en la ficha.
 */
async function leerYGuardar(productId, projectId, modulos, unido, conexion, opciones) {
  const cursoId = Number(unido.curso_moodle_id);
  const { leidas, contesto, error } = await lecturaDeMoodle(conexion, cursoId, opciones);
  if (!contesto) {
    return { leidas: leidasGuardadas(unido.desbloqueo_leido), error, ficha: desbloqueoParaLaFicha(modulos, unido.desbloqueo_leido, unido.desbloqueo_leido_at) };
  }
  const at = await guardarLectura(productId, projectId, cursoId, leidas);
  return { leidas, error: null, ficha: desbloqueoParaLaFicha(modulos, leidasParaGuardar(leidas), at) };
}

/** Para la ficha, sin preguntar a Moodle: lo guardado del único curso unido, o null (ninguno o varios). */
export async function desbloqueoGuardado(productId, projectId, modulos) {
  const { rows } = await query(
    `SELECT desbloqueo_leido, desbloqueo_leido_at FROM moodle_cursos_producto
      WHERE product_id = $1 AND project_id = $2`, [productId, projectId]);
  if (rows.length !== 1) return null;
  return desbloqueoParaLaFicha(modulos, rows[0].desbloqueo_leido, rows[0].desbloqueo_leido_at);
}

/**
 * El listado de formaciones (CRM#873): cuántos módulos tienen otros días en Moodle, por
 * formación del campus, según lo último leído. No pregunta a Moodle. Solo las que tienen un
 * único curso unido y algo distinto: { [product_id]: n }.
 */
export async function diferenciasDelCampus(projectId) {
  if (!moodleDisponible()) return {};
  const { rows: unidos } = await query(
    `SELECT m.product_id, m.desbloqueo_leido
       FROM moodle_cursos_producto m
       JOIN products p ON p.id = m.product_id AND p.project_id = m.project_id
      WHERE m.project_id = $1 AND m.desbloqueo_leido IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM moodle_cursos_producto o
                         WHERE o.product_id = m.product_id AND o.project_id = m.project_id
                           AND o.curso_moodle_id <> m.curso_moodle_id)`,
    [projectId]);
  if (!unidos.length) return {};
  const { rows: modulos } = await query(
    `SELECT product_id, titulo, dias_desbloqueo FROM product_modules
      WHERE product_id = ANY($1::int[]) ORDER BY product_id, orden, id`,
    [unidos.map((u) => Number(u.product_id))]);
  const porProducto = new Map();
  for (const m of modulos) {
    const id = Number(m.product_id);
    if (!porProducto.has(id)) porProducto.set(id, []);
    porProducto.get(id).push(m);
  }
  const cuantas = {};
  for (const u of unidos) {
    const n = diferenciasDeDesbloqueo(porProducto.get(Number(u.product_id)) || [], leidasGuardadas(u.desbloqueo_leido)).length;
    if (n) cuantas[Number(u.product_id)] = n;
  }
  return cuantas;
}

/**
 * Lo que el plugin dice que no ha podido hacer, sin fallar, dicho para quien lo lee
 * (CRM#1124). Los códigos que no se conocen se enseñan tal cual.
 */
const AVISOS_DEL_PLUGIN = Object.freeze({
  sin_relativedate: 'El campus no tiene activo el plugin «Fecha relativa» (availability_relativedate): las secciones se han dejado sin «se desbloquea a los … días».',
  curso_no_del_crm: 'El curso no lo creó el CRM: sus restricciones de acceso no se han tocado.',
});
export const textoDelAviso = (codigo) => AVISOS_DEL_PLUGIN[codigo] || codigo;

/** La formación, sus módulos y sus cursos unidos (comprobando que sea de ese campus). */
async function prepararFormacion(productId, projectId) {
  const { rows: [p] } = await query(
    'SELECT id, project_id, nombre, sku, tipo_formacion, fecha_inicio, fecha_fin FROM products WHERE id = $1', [productId]);
  if (!p) throw new AppError('Formación no encontrada', 404, 'PRODUCT_NOT_FOUND');
  if (Number(p.project_id) !== Number(projectId)) throw new AppError('No tienes acceso a esta formación', 403, 'FORBIDDEN');
  const fecha = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d);
  const formacion = { ...p, id: Number(p.id), project_id: Number(p.project_id), fecha_inicio: fecha(p.fecha_inicio), fecha_fin: fecha(p.fecha_fin) };

  const [{ rows: modulos }, { rows: unidos }] = await Promise.all([
    query('SELECT id, titulo, descripcion, dias_desbloqueo FROM product_modules WHERE product_id = $1 ORDER BY orden, id', [productId]),
    query(`SELECT curso_moodle_id, curso_nombre, dias_secciones, desbloqueo_leido, desbloqueo_leido_at FROM moodle_cursos_producto
            WHERE product_id = $1 AND project_id = $2 ORDER BY curso_moodle_id`,
      [productId, projectId]),
  ]);
  return { formacion, modulos, unidos };
}

async function conexionOError(projectId) {
  const conexion = await conexionDelCampus(projectId);
  if (!conexion) throw new AppError('Este campus no tiene su Moodle conectado (se conecta en Alumnos y campus › Cursos de Moodle › Conexión del campus).', 409, 'SIN_MOODLE');
  if (conexion.error) throw new AppError(conexion.error, 409, 'SIN_MOODLE');
  return conexion;
}

const comoAppError = (err, delante = '') => {
  if (!(err instanceof MoodleError)) return err;
  const mensaje = err.codigo === 'SIN_FUNCION' || err.codigo === 'PERMISO'
    ? `${err.message} Hace falta el plugin del CRM 1.12.0 en el campus.`
    : err.message;
  return new AppError(`${delante}${mensaje}`, 502, 'MOODLE');
};

const APAGADO = () => new AppError('Crear cursos en Moodle desde el CRM aún no está aprobado en este servidor.', 409, 'APAGADO');

/**
 * Qué se va a hacer en Moodle, antes de pulsar: crear o actualizar, en qué categoría,
 * con qué nombre corto, oculto o visible y una sección por módulo. Solo lee (el campus,
 * con caché). Si el campus no contesta, se dice y se enseña lo que se sabe sin él.
 */
export async function vistaPrevia(productId, projectId, { fetchImpl } = {}) {
  if (!moodleDisponible()) throw APAGADO();
  const { formacion, modulos, unidos } = await prepararFormacion(productId, projectId);
  const conexion = await conexionOError(projectId);
  const tipo = tipoDe(formacion);
  const base = {
    nombre: formacion.nombre,
    tipo,
    inicio: formacion.fecha_inicio || null,
    fin: formacion.fecha_fin || null,
    secciones: modulos.map((m) => m.titulo),
    // A los cuántos días se desbloquea cada sección (null = desde el principio), CRM#1124.
    desbloqueo: modulos.map(diasDeDesbloqueo),
    // Las secciones a las que se les quita la restricción que tenían en Moodle: los días que
    // tenían, o null. Solo al actualizar el único curso unido.
    quitar_desbloqueo: quitarDesbloqueo(modulos, unidos.length === 1 ? diasEnMoodle(unidos[0]) : []),
    cursos_unidos: unidos.map((u) => ({
      id: Number(u.curso_moodle_id), nombre: u.curso_nombre || null, url: enlaceAlCurso(conexion.url, Number(u.curso_moodle_id)),
    })),
  };
  if (unidos.length > 1) return { ...base, accion: 'varios' };
  if (unidos.length === 1) {
    // Lo que tiene de verdad cada sección en Moodle (CRM#1198): si alguien cambió o quitó los
    // días a mano, se avisa; y lo que se quita al llevarlo sale de ahí. Sin poder leerlo
    // (plugin anterior, sin «Fecha relativa»…), lo de siempre y sin aviso.
    // Lo leído se apunta con su hora (CRM#873) para la ficha y el listado; si el campus no
    // contesta, aquí no se avisa (como en CRM#1198) y la ficha se queda con lo de la última vez.
    const lectura = await leerYGuardar(productId, projectId, modulos, unidos[0], conexion, fetchImpl ? { fetchImpl } : undefined);
    const leidas = lectura.error ? null : lectura.leidas;
    // Al actualizar, el plugin deja el nombre corto, la categoría y la visibilidad como estén.
    return {
      ...base,
      accion: 'actualizar', categoria: null, nombre_corto: null, visible: null,
      quitar_desbloqueo: quitarDesbloqueo(modulos, diasEnMoodleAhora(diasEnMoodle(unidos[0]), leidas, modulos.length)),
      desbloqueo_distinto: diferenciasDeDesbloqueo(modulos, leidas),
      desbloqueo_moodle: lectura.ficha,
    };
  }

  const guardadas = categoriasGuardadas(await configDelCampus(projectId));
  const propuesto = nombreCortoPropuesto(formacion);
  let lectura = null; let aviso = null;
  try {
    lectura = await lecturaDelCampus(projectId, conexion, fetchImpl ? { fetchImpl } : undefined);
  } catch (err) {
    if (!(err instanceof MoodleError)) throw err;
    aviso = `No se ha podido leer el campus (${err.message}). Se usará la categoría guardada en Integraciones y, si el nombre corto ya existe, se le añade -2, -3…`;
  }
  const valor = lectura ? primeroLibre(propuesto.valor, lectura.cortos) : propuesto.valor;
  return {
    ...base,
    accion: 'crear',
    categoria: categoriaParaTipo(tipo, { guardadas, categorias: lectura?.categorias || [] }),
    categorias: lectura?.categorias || [],
    fuente_categorias: lectura?.fuente || null,
    nombre_corto: { valor, propuesto: propuesto.valor, origen: propuesto.origen, ajustado: valor !== propuesto.valor },
    // El curso nuevo nace oculto a los alumnos: lo publica una persona en Moodle.
    visible: false,
    aviso,
  };
}

export async function llevarAMoodle(productId, projectId, {
  categoria = null, nombreCorto = null, userId = null, ip = null, fetchImpl,
} = {}) {
  if (!moodleDisponible()) throw APAGADO();
  const { formacion, modulos, unidos } = await prepararFormacion(productId, projectId);
  if (!modulos.length) throw new AppError('La formación no tiene módulos: añádelos antes de llevarla a Moodle.', 409, 'SIN_MODULOS');
  if (unidos.length > 1) {
    throw new AppError('Esta formación está unida a varios cursos de Moodle: deja uno en «Cursos de Moodle» antes de actualizar.', 409, 'VARIOS_CURSOS');
  }
  const conexion = await conexionOError(projectId);
  const opciones = fetchImpl ? { fetchImpl } : undefined;
  const cursoId = unidos[0] ? Number(unidos[0].curso_moodle_id) : 0;
  // Lo que hay en Moodle ahora (CRM#1198), para quitar también lo que se puso allí a mano; si no
  // se puede leer, lo que apuntó el CRM la última vez.
  const enMoodle = cursoId
    ? diasEnMoodleAhora(diasEnMoodle(unidos[0]), await diasLeidosDeMoodle(conexion, cursoId, opciones), modulos.length)
    : [];

  // Al crear: la categoría y el nombre corto. Al actualizar, el plugin no los cambia.
  let cat = 0; let corto = ''; let base = ''; const ocupados = [];
  if (!cursoId) {
    const elegida = Number.isInteger(categoria) && categoria >= 0 ? categoria : null;
    const guardadas = categoriasGuardadas(await configDelCampus(projectId));
    const tipo = tipoDe(formacion);
    let lectura = null;
    try {
      lectura = await lecturaDelCampus(projectId, conexion, opciones);
    } catch (err) {
      // Sin leer el campus se crea igual si ya se sabe la categoría (elegida o guardada).
      if (!(err instanceof MoodleError) || (elegida === null && !Number.isInteger(guardadas[tipo]))) {
        throw comoAppError(err, 'No se han podido leer las categorías del campus: ');
      }
    }
    cat = elegida ?? categoriaParaTipo(tipo, { guardadas, categorias: lectura?.categorias || [] }).id;
    ocupados.push(...(lectura?.cortos || []));
    base = String(nombreCorto ?? '').trim().replace(/\s+/g, ' ').slice(0, 250) || nombreCortoPropuesto(formacion).valor;
    corto = primeroLibre(base, ocupados);
  }

  let r;
  for (let intento = 0; ; intento += 1) {
    try {
      r = await guardarCursoEnMoodle(conexion, datosDelCurso(formacion, modulos, { cursoId, categoria: cat, nombreCorto: corto, enMoodle }), opciones);
      break;
    } catch (err) {
      // Moodle dice que el nombre corto ya está cogido (uno creado entretanto, o un campus
      // que no dejó leer sus cursos): el siguiente sufijo, unas pocas veces y no más.
      if (err instanceof MoodleError && err.errorcode === 'cursonombrecortorepetido' && !cursoId && intento < MAX_SUFIJOS) {
        ocupados.push(corto);
        corto = primeroLibre(base, ocupados);
        continue;
      }
      throw comoAppError(err);
    }
  }

  await cursosProducto.unir({ productId, projectId, curso: { id: r.cursoId, nombre: r.nombre }, userId, ip });
  // Lo que se ha dejado en cada sección, para saber la próxima vez si hay que quitarlo (-1).
  // Si Moodle devuelve otro curso, lo de antes no vale: se empieza de cero.
  const quedan = diasTrasGuardar(modulos, r.cursoId === cursoId ? enMoodle : [], r.avisos || []);
  // Lo leído antes de guardar ya no vale (CRM#873): la próxima vista previa lo vuelve a leer.
  await query(
    `UPDATE moodle_cursos_producto SET dias_secciones = $4::jsonb, desbloqueo_leido = NULL, desbloqueo_leido_at = NULL
      WHERE product_id = $1 AND project_id = $2 AND curso_moodle_id = $3`,
    [productId, projectId, r.cursoId, JSON.stringify(quedan)]);
  vaciarCacheCursosProducto();
  // El curso nuevo ya tiene su nombre corto: la próxima lectura tiene que verlo.
  cache.delete(Number(projectId));
  return { ...r, avisos: (r.avisos || []).map(textoDelAviso), url: enlaceAlCurso(conexion.url, r.cursoId) };
}

// ─── «Comprobar ahora» y «Traer lo de Moodle» (CRM#873) ──────────────────

/** La formación con su único curso unido y la conexión del campus, o el error que se enseña. */
async function conUnCursoUnido(productId, projectId) {
  if (!moodleDisponible()) throw APAGADO();
  const preparada = await prepararFormacion(productId, projectId);
  if (preparada.unidos.length !== 1) {
    throw new AppError(preparada.unidos.length
      ? 'Esta formación está unida a varios cursos de Moodle: deja uno en «Cursos de Moodle».'
      : 'Esta formación no tiene curso de Moodle unido.', 409, preparada.unidos.length ? 'VARIOS_CURSOS' : 'SIN_CURSO');
  }
  return { ...preparada, unido: preparada.unidos[0], conexion: await conexionOError(projectId) };
}

/** «Comprobar ahora»: vuelve a leer en Moodle los días de cada sección y lo apunta. Solo lee Moodle. */
export async function comprobarDesbloqueo(productId, projectId, { fetchImpl } = {}) {
  const { modulos, unido, conexion } = await conUnCursoUnido(productId, projectId);
  const lectura = await leerYGuardar(productId, projectId, modulos, unido, conexion, fetchImpl ? { fetchImpl } : undefined);
  if (lectura.error) throw comoAppError(lectura.error, 'No se ha podido comprobar en Moodle: ');
  return lectura.ficha;
}

/** ¿Se puede copiar al CRM? Lo que cuenta desde la matrícula no: aquí siempre cuenta desde el inicio. */
export const sePuedeTraer = (d) => d.desde_moodle !== 3 && (d.en_moodle == null || d.en_moodle <= MAX_DIAS_DESBLOQUEO);

/**
 * «Traer lo de Moodle»: copia al CRM los días que tienen en Moodle los módulos distintos (todos o
 * los de `moduloIds`). Lee Moodle en ese momento, no lo guardado, para no copiar algo viejo. No
 * escribe en Moodle. Lo que cuenta desde la matrícula no se trae (el CRM no sabe contarlo así).
 */
export async function traerDesbloqueoDeMoodle(productId, projectId, { moduloIds = null, userId = null, ip = null, fetchImpl } = {}) {
  const { modulos, unido, conexion } = await conUnCursoUnido(productId, projectId);
  const lectura = await leerYGuardar(productId, projectId, modulos, unido, conexion, fetchImpl ? { fetchImpl } : undefined);
  if (lectura.error) throw comoAppError(lectura.error, 'No se ha podido leer Moodle: ');
  if (!lectura.leidas) {
    throw new AppError('No se pueden leer los días de este curso en Moodle: hace falta el plugin del CRM 1.16.0 y «Fecha relativa».', 409, 'SIN_LECTURA');
  }
  const pedidos = moduloIds ? new Set(moduloIds.map(Number)) : null;
  const traer = lectura.ficha.distintos.filter((d) => d.modulo_id && sePuedeTraer(d) && (!pedidos || pedidos.has(d.modulo_id)));
  if (!traer.length) return [];

  const db = await getClient();
  try {
    await db.query('BEGIN');
    for (const d of traer) {
      await db.query('UPDATE product_modules SET dias_desbloqueo = $3, updated_at = NOW() WHERE id = $1 AND product_id = $2',
        [d.modulo_id, productId, d.en_moodle]);
    }
    if (userId) {
      await db.query(
        'INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3::jsonb, $4)',
        [userId, 'products.formacion_traer_desbloqueo', JSON.stringify({
          product_id: productId, project_id: projectId, curso_moodle_id: Number(unido.curso_moodle_id),
          modulos: traer.map((d) => ({ id: d.modulo_id, antes: d.aqui, ahora: d.en_moodle })),
        }), ip || null]);
    }
    await db.query('COMMIT');
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    db.release();
  }
  return traer.map((d) => ({ modulo_id: d.modulo_id, modulo: d.modulo, dias: d.en_moodle }));
}
