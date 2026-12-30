import crypto from 'node:crypto';
import { AppError } from '../../shared/utils/AppError.js';
import { uploadToR2, getFromR2 } from '../../shared/services/r2.service.js';
import { diaDeMadrid } from '../../shared/utils/diaDeMadrid.js';
import { comprobarCredenciales } from '../auth/auth.service.js';
import { logActivity } from '../auth/auth.model.js';
import { buildPermissionsMap } from '../permissions/permissions.service.js';
import { ambitoDe } from '../facturas-colaborador/facturas-colaborador.service.js';
import * as model from './horas.model.js';
import { repartirPorDias, segundosDelDia } from './horas.reparto.js';

export const VERSION_AVISO = 1;
export const PREFIJO_CLAVE = 'hor_';
export const MAX_IMAGEN = 500 * 1024; // una captura reducida en WebP ronda los 50 KB
const DIAS_DE_CLAVE = 180;
const MARGEN_RELOJ_MS = 2 * 60 * 1000;
const MAX_ATRASO_MS = 14 * 86400 * 1000; // lo guardado sin conexión
const MAX_TRAMO_MS = 24 * 3600 * 1000;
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
  const r = { tarifa: 0, moneda: 'EUR' };
  for (const capa of capas) {
    for (const [k, v] of Object.entries(capa || {})) if (v !== null && v !== undefined) r[k] = v;
  }
  r.tarifa = Number(r.tarifa);
  return r;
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
    proyectos: await model.proyectosDe(sesion.userId, sesion.role === 'superadmin'),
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
  const { tarifa, moneda } = await ajustesEfectivos(userId);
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
      if (d.project_id) {
        const suyos = await model.proyectosDe(userId, sesion.role === 'superadmin');
        if (!suyos.some((p) => p.id === d.project_id)) throw apartar('No tiene ese proyecto.', 'PROYECTO_AJENO');
      }
      await tramos.insertar({
        id: d.id, userId, equipoId: sesion.equipoId, projectId: d.project_id || null, nota: d.nota,
        inicio, fin, abierto: d.abierto, tarifa, moneda,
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
/** Lo propio siempre; lo de otra persona, solo si es de sus sociedades. */
async function exigirEnAmbito(user, userId) {
  if (userId === user.userId) return;
  const ambito = await ambitoDe(user);
  if (ambito && !(await model.personaEnAmbito(userId, ambito))) throw NO_ENCONTRADO();
}

export async function verTramos(user, { desde, hasta, user_id: pedido }, verAjenos) {
  const userId = pedido || user.userId;
  if (userId !== user.userId && !verAjenos) throw NO_ENCONTRADO();
  await exigirEnAmbito(user, userId);
  // Un día de margen por cada lado y luego se filtra por el día de Madrid.
  const filas = await model.tramosEntre(userId,
    new Date(Date.parse(`${desde}T00:00:00Z`) - 86400000), new Date(Date.parse(`${hasta}T00:00:00Z`) + 2 * 86400000));
  const dias = new Map();
  const tramos = filas.filter((t) => {
    const partes = repartirPorDias(t.inicio, t.fin).filter((p) => p.dia >= desde && p.dia <= hasta);
    for (const p of partes) dias.set(p.dia, (dias.get(p.dia) || 0) + p.segundos);
    return partes.length > 0;
  });
  return {
    user_id: userId,
    tramos,
    dias: [...dias].sort().map(([dia, segundos]) => ({ dia, segundos })),
  };
}

export async function verCapturas(user, { dia, user_id: userId }) {
  await exigirEnAmbito(user, userId);
  return model.capturasDelDia(userId, dia);
}

/** El archivo, para servirlo con sesión: nunca se da un enlace a R2. */
export async function imagenDeCaptura(user, id) {
  const c = await model.capturaPorId(id);
  if (!c || !c.r2_key || c.imagen_borrada_at) throw NO_ENCONTRADO();
  await exigirEnAmbito(user, c.user_id);
  return getFromR2(c.r2_key);
}

/** Lo general vale para todas las sociedades: solo quien no tiene recorte. */
export async function guardarAjustesGenerales(user, cambios) {
  if ((await ambitoDe(user)) !== null) {
    throw new AppError('Los ajustes generales valen para todas las empresas: los cambia un superadmin.', 403, 'FORBIDDEN');
  }
  await model.guardarAjustes(null, cambios, user.userId);
  return model.ajustesDe(null);
}

export async function verAjustes(user, userId = null) {
  if (userId) await exigirEnAmbito(user, userId);
  return model.ajustesDe(userId);
}

export async function guardarAjustesDePersona(user, userId, cambios) {
  await exigirEnAmbito(user, userId);
  await model.guardarAjustes(userId, cambios, user.userId);
  return model.ajustesDe(userId);
}
