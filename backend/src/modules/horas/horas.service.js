import crypto from 'node:crypto';
import { AppError } from '../../shared/utils/AppError.js';
import { uploadToR2, getFromR2 } from '../../shared/services/r2.service.js';
import { diaDeMadrid } from '../../shared/utils/diaDeMadrid.js';
import { comprobarCredenciales } from '../auth/auth.service.js';
import { logActivity } from '../auth/auth.model.js';
import { buildPermissionsMap } from '../permissions/permissions.service.js';
import { ambitoDe } from '../facturas-colaborador/facturas-colaborador.service.js';
import * as model from './horas.model.js';
import { ensayo } from './horas.borrado.js';
import { borradoActivo } from './interruptor.js';
import { repartirPorDias, segundosDelDia } from './horas.reparto.js';
import { excelDelEquipo } from './horas.excel.js';

export const VERSION_AVISO = 1;
export const PREFIJO_CLAVE = 'hor_';
export const MAX_IMAGEN = 500 * 1024; // una captura reducida en WebP ronda los 50 KB
const DIAS_DE_CLAVE = 180;
const MARGEN_RELOJ_MS = 2 * 60 * 1000;
const MAX_ATRASO_MS = 14 * 86400 * 1000; // lo guardado sin conexión
const MAX_TRAMO_MS = 24 * 3600 * 1000;
const SIN_SENAL_MS = 5 * 60 * 1000; // el contador avisa cada minuto
const DE_SERIE = { capturas: 'completas', cada_min: 1, pausa_min: 5, guardar_dias: 90, dias_tras_pago: 10 };

export const huella = (clave) => crypto.createHash('sha256').update(clave).digest('hex');
export const pareceClave = (clave) => typeof clave === 'string' && /^hor_[A-Za-z0-9_-]{43}$/.test(clave);

export async function puedeFichar(userId) {
  return (await buildPermissionsMap(userId))['horas.fichar'] === true;
}

const SIN_PERMISO = () => new AppError('No tiene permiso para usar el contador de horas.', 403, 'SIN_PERMISO');
const NO_ENCONTRADO = () => new AppError('No encontrado', 404, 'NOT_FOUND');
/** 422: el contador aparta ese envío con su motivo y sigue con los demás. */
const apartar = (mensaje, code = 'NO_VALIDO') => new AppError(mensaje, 422, code);

/** Lo de la persona manda; lo que no tenga, lo general; y si no, lo de serie. */
export async function ajustesEfectivos(userId) {
  const capas = [DE_SERIE, await model.ajustesDe(null), await model.ajustesDe(userId)];
  const r = {};
  for (const capa of capas) {
    for (const [k, v] of Object.entries(capa || {})) if (v !== null && v !== undefined) r[k] = v;
  }
  return r;
}

/**
 * La tarifa por hora sale de facturas de colaboradores. Con varias sociedades y
 * tarifas distintas manda la del proyecto del tramo; si ni así, se queda sin ella.
 */
export async function tarifaDe(userId, projectId) {
  const filas = await model.tarifasDe(userId);
  let elegida = filas[0];
  if (new Set(filas.map((f) => `${Number(f.tarifa_hora)} ${f.moneda}`)).size > 1) {
    const sociedad = projectId ? await model.sociedadDelProyecto(projectId) : null;
    elegida = filas.find((f) => f.issuer_id === sociedad);
  }
  return elegida ? { tarifa: Number(elegida.tarifa_hora), moneda: elegida.moneda } : { tarifa: null, moneda: null };
}

/** Sin recorte de empresas (el alcance, no quién entra): ve todos los proyectos. */
const sinRecorte = async (quien) => (await ambitoDe(quien)) === null;

// ── Tareas propias ─────────────────────────────────────────────────────────
const SIN_TAREA = () => new AppError('Esa tarea no existe.', 404, 'NOT_FOUND');

async function exigirProyectoPropio(userId, role, projectId) {
  if (!projectId) return;
  const suyos = await model.proyectosDe(userId, await sinRecorte({ userId, role }));
  if (!suyos.some((p) => p.id === projectId)) throw apartar('No tiene ese proyecto.', 'PROYECTO_AJENO');
}

export const misTareas = (quien) => model.tareasDe(quien.userId);

export async function crearTarea(quien, { nombre, project_id: projectId }) {
  await exigirProyectoPropio(quien.userId, quien.role, projectId);
  return model.crearTarea({ userId: quien.userId, projectId: projectId || null, nombre });
}

export async function cambiarTarea(quien, id, cambios) {
  return model.conBloqueoDePersona(quien.userId, async (db) => {
    const t = await db.tarea(id);
    // La de otra persona se contesta igual que la que no existe.
    if (!t || t.user_id !== quien.userId || t.archivada_at) throw SIN_TAREA();
    if (cambios.project_id !== undefined && cambios.project_id !== t.project_id) {
      await exigirProyectoPropio(quien.userId, quien.role, cambios.project_id);
    }
    return model.cambiarTarea(id, {
      nombre: cambios.nombre ?? t.nombre,
      projectId: cambios.project_id === undefined ? t.project_id : cambios.project_id,
    });
  });
}

/**
 * Se archiva, nunca se borra: las horas conservan su nombre, y un rato contado sin
 * conexión antes de quitarla sigue entrando cuando el equipo lo envíe.
 */
export async function quitarTarea(quien, id) {
  return model.conBloqueoDePersona(quien.userId, async (db) => {
    const t = await db.tarea(id);
    if (!t || t.user_id !== quien.userId || t.archivada_at) throw SIN_TAREA();
    await db.archivarTarea(id);
    return { archivada: true };
  });
}

// ── El contador ────────────────────────────────────────────────────────────
export async function entrar({ email, password, equipo, ip }) {
  const u = await comprobarCredenciales(email, password);
  if (!(await puedeFichar(u.id))) throw SIN_PERMISO();
  const token = `${PREFIJO_CLAVE}${crypto.randomBytes(32).toString('base64url')}`;
  await model.crearEquipo({ userId: u.id, nombre: equipo || 'equipo', tokenHash: huella(token), dias: DIAS_DE_CLAVE });
  await logActivity(u.id, 'login_contador_horas', null, ip || null);
  return { token, nombre: u.nombre };
}

export async function salir(sesion) {
  await model.revocarEquipo(sesion.equipoId);
}

async function segundosHoy(userId, ahora) {
  // Dos días atrás de margen: el reparto deja solo lo de hoy.
  const tramos = await model.tramosEntre(userId, new Date(ahora.getTime() - 2 * MAX_TRAMO_MS), new Date(ahora.getTime() + MAX_TRAMO_MS));
  return segundosDelDia(tramos, diaDeMadrid(ahora));
}

export async function estado(sesion, ahora = new Date()) {
  const a = await ajustesEfectivos(sesion.userId);
  return {
    nombre: sesion.nombre,
    proyectos: await model.proyectosDe(sesion.userId, await sinRecorte(sesion)),
    tareas: await model.tareasDe(sesion.userId),
    hoy: await segundosHoy(sesion.userId, ahora),
    aviso_version: VERSION_AVISO,
    aviso_aceptado: await model.avisoAceptado(sesion.userId, VERSION_AVISO),
    capturas: a.capturas,
    cada_min: a.cada_min,
    pausa_min: a.pausa_min,
    guardar_dias: a.guardar_dias,
    dias_tras_pago: a.dias_tras_pago,
  };
}

export async function aceptar(sesion, { version, ip }) {
  if (version && version !== VERSION_AVISO) {
    throw new AppError('El aviso ha cambiado: vuelve a leerlo.', 409, 'AVISO_ANTIGUO');
  }
  await model.aceptarAviso({ userId: sesion.userId, version: VERSION_AVISO, equipoId: sesion.equipoId, ip: ip || null });
}

async function exigirAviso(userId) {
  if (!(await model.avisoAceptado(userId, VERSION_AVISO))) {
    throw new AppError('Falta aceptar el aviso de registro.', 403, 'FALTA_AVISO');
  }
}

/** Crea o alarga un tramo. Repetirlo no duplica; una vez cerrado ya no cambia. */
export async function guardarTramo(sesion, d, ahora = new Date()) {
  const { userId } = sesion;
  await exigirAviso(userId);
  if (d.fin < d.inicio || d.fin.getTime() > ahora.getTime() + MARGEN_RELOJ_MS) {
    throw apartar('La hora del ordenador no es correcta.', 'HORA_INCORRECTA');
  }
  try {
    await model.conBloqueoDePersona(userId, async (tramos) => {
      const previo = await tramos.porId(d.id);
      if (previo && previo.user_id !== userId) throw apartar('Identificador no válido.', 'ID_NO_VALIDO');
      if (previo && !previo.abierto) return;
      const inicio = previo ? new Date(previo.inicio) : d.inicio;
      // La base exige que dure algo: un tramo recién empezado cuenta un segundo.
      const fin = new Date(Math.max(d.fin.getTime(), inicio.getTime() + 1000));
      if (d.fin < inicio) throw apartar('La hora del ordenador no es correcta.', 'HORA_INCORRECTA');
      if (fin - inicio > MAX_TRAMO_MS) throw apartar('Un tramo no puede pasar de 24 horas.', 'TRAMO_LARGO');
      if (previo) {
        await tramos.actualizar(d.id, { fin, abierto: d.abierto, nota: d.nota });
        return;
      }
      if (inicio.getTime() < ahora.getTime() - MAX_ATRASO_MS) throw apartar('El registro es demasiado antiguo.', 'DEMASIADO_ANTIGUO');
      let projectId = d.project_id || null;
      if (d.tarea_id) {
        const tarea = await tramos.tarea(d.tarea_id);
        // Archivada también vale: un contador sin conexión aún no sabe que se quitó,
        // y esas horas no se pueden perder.
        if (!tarea || tarea.user_id !== userId) throw apartar('Esa tarea no existe.', 'SIN_TAREA');
        projectId = tarea.project_id;
      } else {
        await exigirProyectoPropio(userId, sesion.role, projectId);
      }
      await tramos.insertar({
        id: d.id, userId, equipoId: sesion.equipoId, projectId, tareaId: d.tarea_id || null, nota: d.nota,
        inicio, fin, abierto: d.abierto, ...(await tarifaDe(userId, projectId)),
      });
    });
  } catch (err) {
    // 23P01: la restricción de la base; 23505: ese identificador ya lo usó otra persona a la vez.
    if (err.code === '23P01') throw new AppError('Ese rato ya está contado (¿otro equipo abierto?).', 409, 'SOLAPADO');
    if (err.code === '23505') throw apartar('Identificador no válido.', 'ID_NO_VALIDO');
    throw err;
  }
  return { hoy: await segundosHoy(userId, ahora) };
}

export const esWebp = (b) => b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP';

/** La imagen es WebP; vacía si solo se mide la actividad. */
export async function guardarCaptura(sesion, d, imagen, ahora = new Date()) {
  const { userId } = sesion;
  await exigirAviso(userId);
  const tramo = await model.tramoPorId(d.tramo_id);
  // El de otra persona se contesta igual que el que no existe.
  if (!tramo || tramo.user_id !== userId) throw apartar('Ese tramo no existe.', 'SIN_TRAMO');
  const momento = d.momento.getTime();
  const inicio = new Date(tramo.inicio).getTime();
  const tope = tramo.abierto
    ? Math.min(ahora.getTime() + MARGEN_RELOJ_MS, inicio + MAX_TRAMO_MS)
    : new Date(tramo.fin).getTime() + 60_000;
  if (momento < inicio - 5000 || momento > tope) throw apartar('Hora de captura no válida.', 'HORA_INCORRECTA');

  const previa = await model.capturaPorId(d.id);
  if (previa) {
    if (previa.user_id !== userId) throw apartar('Identificador no válido.', 'ID_NO_VALIDO');
    return;
  }

  const { capturas } = await ajustesEfectivos(userId);
  let r2Key = null;
  if (imagen.length && capturas !== 'sin') {
    if (imagen.length > MAX_IMAGEN) throw apartar('Imagen demasiado grande.', 'IMAGEN_GRANDE');
    if (!esWebp(imagen)) throw apartar('La imagen tiene que ser WebP.', 'NO_ES_WEBP');
    r2Key = `horas/${userId}/${diaDeMadrid(d.momento).slice(0, 7)}/${d.id}.webp`;
    await uploadToR2(r2Key, imagen, 'image/webp');
  }
  await model.insertarCaptura({
    id: d.id, tramoId: d.tramo_id, userId, momento: d.momento, segundos: Math.min(d.segundos, 600),
    actividad: d.actividad, programa: d.programa, r2Key, bytes: r2Key ? imagen.length : null,
  });
}

// ── Consultas con sesión del CRM ───────────────────────────────────────────
/** De una lista con `user_id`, lo propio y lo de las personas de sus sociedades. */
async function soloDelAmbito(user, filas) {
  const ambito = await ambitoDe(user);
  if (!ambito) return filas;
  const dentro = await Promise.all(filas.map((f) => f.user_id === user.userId || model.personaEnAmbito(f.user_id, ambito)));
  return filas.filter((_, i) => dentro[i]);
}

/** Lo propio siempre; lo de otra persona, solo si es de sus sociedades. */
async function exigirEnAmbito(user, userId) {
  if (userId === user.userId) return;
  const ambito = await ambitoDe(user);
  if (ambito && !(await model.personaEnAmbito(userId, ambito))) throw NO_ENCONTRADO();
}

// Un día de margen por cada lado y luego se filtra por el día de Madrid.
const intervalo = (desde, hasta) => [
  new Date(Date.parse(`${desde}T00:00:00Z`) - 86400000), new Date(Date.parse(`${hasta}T00:00:00Z`) + 2 * 86400000),
];
const partesDelPeriodo = (t, desde, hasta) => repartirPorDias(t.inicio, t.fin).filter((p) => p.dia >= desde && p.dia <= hasta);

/** Quién tiene el contador en marcha. Sin señal reciente (apagado de golpe, sin red) no cuenta. */
export async function verAhora(user, ahora = new Date()) {
  return soloDelAmbito(user, await model.tramosAbiertosHasta(new Date(ahora.getTime() - SIN_SENAL_MS)));
}

/** Horas por persona, tarea y día en el periodo, solo de quien se puede ver. */
export async function verEquipo(user, { desde, hasta }) {
  const personas = new Map();
  for (const t of await model.tramosDeTodos(...intervalo(desde, hasta))) {
    const partes = partesDelPeriodo(t, desde, hasta);
    const segundos = partes.reduce((s, p) => s + p.segundos, 0);
    if (!segundos) continue;
    const persona = personas.get(t.user_id) || { user_id: t.user_id, nombre: t.persona, segundos: 0, tareas: new Map(), dias: new Map() };
    const clave = t.tarea_id ?? `sin:${t.proyecto ?? ''}`;
    const tarea = persona.tareas.get(clave) || { tarea_id: t.tarea_id ?? null, tarea: t.tarea ?? null, proyecto: t.proyecto ?? null, segundos: 0 };
    tarea.segundos += segundos;
    persona.segundos += segundos;
    persona.tareas.set(clave, tarea);
    for (const p of partes) persona.dias.set(p.dia, (persona.dias.get(p.dia) || 0) + p.segundos);
    personas.set(t.user_id, persona);
  }
  const visibles = await soloDelAmbito(user, [...personas.values()]);
  return visibles
    .map((p) => ({
      ...p,
      tareas: [...p.tareas.values()].sort((a, b) => b.segundos - a.segundos),
      dias: [...p.dias].sort().map(([dia, segundos]) => ({ dia, segundos })),
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

/** Lo mismo que «Equipo», en un libro de Excel. */
export const excelEquipo = async (user, periodo) => excelDelEquipo(await verEquipo(user, periodo), periodo);

export const misProyectos = async (quien) => model.proyectosDe(quien.userId, await sinRecorte(quien));

export async function verTramos(user, { desde, hasta, user_id: pedido }, verAjenos) {
  const userId = pedido || user.userId;
  await exigirVerDe(user, userId, verAjenos);
  // Un día de margen por cada lado y luego se filtra por el día de Madrid.
  const filas = await model.tramosEntre(userId, ...intervalo(desde, hasta));
  const dias = new Map();
  // `partes`: lo que de cada tramo cae en cada día de Madrid, para que la pantalla no calcule husos.
  const tramos = filas.map((t) => ({ ...t, partes: partesDelPeriodo(t, desde, hasta) })).filter((t) => t.partes.length);
  for (const p of tramos.flatMap((t) => t.partes)) dias.set(p.dia, (dias.get(p.dia) || 0) + p.segundos);
  return {
    user_id: userId,
    tramos,
    dias: [...dias].sort().map(([dia, segundos]) => ({ dia, segundos })),
  };
}

/** Las propias siempre; las de otra persona piden permiso y que sea de su ámbito. */
async function exigirVerDe(user, userId, verAjenos) {
  if (userId !== user.userId && !verAjenos) throw NO_ENCONTRADO();
  await exigirEnAmbito(user, userId);
}

export async function verCapturas(user, { dia, user_id: pedido }, verAjenas) {
  const userId = pedido || user.userId;
  await exigirVerDe(user, userId, verAjenas);
  return model.capturasDelDia(userId, dia);
}

export async function verTareas(user, { user_id: pedido }, verAjenas) {
  const userId = pedido || user.userId;
  await exigirVerDe(user, userId, verAjenas);
  return model.tareasDe(userId);
}

/** El archivo, para servirlo con sesión: nunca se da un enlace a R2. */
export async function imagenDeCaptura(user, id, verAjenas) {
  const c = await model.capturaPorId(id);
  if (!c || !c.r2_key || c.imagen_borrada_at) throw NO_ENCONTRADO();
  await exigirVerDe(user, c.user_id, verAjenas);
  try {
    return await getFromR2(c.r2_key);
  } catch (err) {
    // El archivo ya no está en el almacenamiento: no es un fallo del servidor.
    if (err?.name === 'NoSuchKey') throw NO_ENCONTRADO();
    throw err;
  }
}

/** Qué capturas se borrarían hoy, sin borrar nada. De todas las empresas: solo sin recorte. */
export async function ensayoDeBorrado(user) {
  if ((await ambitoDe(user)) !== null) {
    throw new AppError('El borrado es de todas las empresas: lo ve un superadmin.', 403, 'FORBIDDEN');
  }
  return { activo: borradoActivo(), ...(await ensayo()) };
}

/** Lo general vale para todas las sociedades: solo quien no tiene recorte. */
export async function guardarAjustesGenerales(user, cambios) {
  if ((await ambitoDe(user)) !== null) {
    throw new AppError('Los ajustes generales valen para todas las empresas: los cambia un superadmin.', 403, 'FORBIDDEN');
  }
  await model.guardarAjustes(null, cambios, user.userId);
  return model.ajustesDe(null);
}

export async function verAjustes(user) {
  return { general: await model.ajustesDe(null), puede_generales: (await ambitoDe(user)) === null };
}

export const verPersonas = async (user) => soloDelAmbito(user, await model.personasDelContador());

export async function verAjustesDePersona(user, userId) {
  await exigirEnAmbito(user, userId);
  return model.ajustesDe(userId);
}

export async function guardarAjustesDePersona(user, userId, cambios) {
  await exigirEnAmbito(user, userId);
  await model.guardarAjustes(userId, cambios, user.userId);
  return model.ajustesDe(userId);
}
