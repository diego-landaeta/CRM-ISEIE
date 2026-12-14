import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';
import { errorFaltaPermiso } from '../../shared/utils/faltaPermiso.js';
import { tienePermiso } from '../../shared/middleware/permissions.js';
import { ajustesDeTareas, tareaRegistrada, tareasProgramadas, MAX_MINUTOS_CON_HORA } from '../../jobs/latido.js';
import * as ajustes from '../../jobs/tareas.ajustes.js';
import { nombreSchema, cambiosSchema, claveModuloSchema, cambioModuloSchema } from './tareas-programadas.validation.js';
import { refrescarModulos, quienCambioModulos, guardarModulo } from '../../shared/config/modulosPantalla.js';
import { MODULOS, GRUPOS, moduloDe, estadoDe } from './modulos.catalogo.js';

/**
 * Configuración › Módulos y tareas programadas, primera parte: las tareas
 * (CRM#1276). Cada tarea con si está encendida, cada cuánto va, sus horas, de
 * dónde sale cada cosa (la pantalla, el servidor o la de siempre), cuándo dio
 * su última vuelta y cómo le fue. Lo que se cambia vale sin reiniciar.
 *
 * Segunda parte: los módulos (`*_EN_PRODUCCION` y los `*_ACTIVO`), cada uno
 * con su interruptor, su frase y de dónde sale (modulos.catalogo.js).
 */

function validar(schema, datos) {
  const r = schema.safeParse(datos);
  if (!r.success) throw new AppError(r.error.errors[0].message, 400, 'VALIDATION_ERROR');
  return r.data;
}

/** La última vuelta de cada tarea, de `registro_tareas` (sobrevive a los reinicios). */
async function ultimasVueltas() {
  try {
    const { rows } = await query(
      `SELECT DISTINCT ON (nombre) nombre, termino, ok, mensaje, duracion_ms
         FROM registro_tareas
        ORDER BY nombre, termino DESC`
    );
    return new Map(rows.map((r) => [r.nombre, r]));
  } catch {
    return new Map();
  }
}

/** GET /api/tareas-programadas */
export async function listar(req, res, next) {
  try {
    await ajustes.refrescar();
    await refrescarModulos();
    const [vueltas, quien, quienModulos] = await Promise.all([ultimasVueltas(), ajustes.quienCambio(), quienCambioModulos()]);
    const estados = new Map(tareasProgramadas().map((t) => [t.nombre, t]));
    const tareas = ajustesDeTareas().map((t) => {
      const v = vueltas.get(t.nombre);
      const e = estados.get(t.nombre);
      return {
        ...t,
        estado: e?.estado || null,
        corriendo: !!e?.corriendo,
        ultima: v ? { cuando: v.termino, ok: v.ok, mensaje: v.ok ? null : v.mensaje, duracionMs: v.duracion_ms } : null,
        cambiadoPor: quien.get(t.nombre)?.cambiadoPor || null,
        cambiadoAt: quien.get(t.nombre)?.cambiadoAt || null,
      };
    });
    const modulos = MODULOS.map((m) => estadoDe(m, quienModulos.get(m.clave)));
    res.json({ success: true, data: { tareas, modulos, grupos: GRUPOS } });
  } catch (err) { next(err); }
}

/** PATCH /api/tareas-programadas/:nombre — { apagada?, cada_minutos?, horas? }; null = al servidor. */
export async function cambiar(req, res, next) {
  try {
    const { nombre } = validar(nombreSchema, req.params);
    const cambios = validar(cambiosSchema, req.body);
    const tarea = tareaRegistrada(nombre);
    if (!tarea) throw new AppError('Esa tarea no está programada en este servidor.', 404, 'NOT_FOUND');
    // Las que miran «¿es la hora?» (CRM#1288, revisión de Diego): con un ritmo de
    // 90 o 120 minutos la vuelta puede no caer nunca en su hora y el correo deja
    // de salir sin ningún error. Como mucho, una hora.
    if (tarea.conHora && cambios.cada_minutos != null && cambios.cada_minutos > MAX_MINUTOS_CON_HORA) {
      throw new AppError(
        `«${tarea.titulo}» sale a una hora fija: cada ${MAX_MINUTOS_CON_HORA} minutos como mucho, o se saltaría su hora.`,
        400, 'VALIDATION_ERROR');
    }

    if (cambios.horas) {
      const desconocida = Object.keys(cambios.horas).find((v) => !tarea.horas.includes(v));
      if (desconocida) throw new AppError(`«${tarea.titulo}» no tiene la hora ${desconocida}.`, 400, 'VALIDATION_ERROR');
      // Se mezcla con lo que ya hubiera; null quita esa hora de la pantalla.
      const antes = ajustes.ajusteDe(nombre)?.horas || {};
      const horas = { ...antes, ...cambios.horas };
      for (const k of Object.keys(horas)) if (horas[k] === null) delete horas[k];
      cambios.horas = Object.keys(horas).length ? horas : null;
    }

    const cambiados = await ajustes.guardar(nombre, cambios, req.user.userId);
    if (cambiados.length) {
      await anotar(req, nombre, tarea.titulo, Object.fromEntries(cambiados.map((c) => [c, cambios[c] ?? null])));
      logger.info({ userId: req.user.userId, tarea: nombre, cambiados }, 'Tareas: cambiada desde la pantalla');
    }
    const t = ajustesDeTareas().find((x) => x.nombre === nombre);
    res.json({ success: true, data: { tarea: t, cambiados } });
  } catch (err) { next(err); }
}

/**
 * PATCH /api/tareas-programadas/modulos/:clave — { encendido: true | false | null }.
 * null = devolverlo al servidor (su variable del `.env`) o a lo de siempre.
 * Vale en la siguiente petición o vuelta, sin reiniciar.
 */
export async function cambiarModulo(req, res, next) {
  try {
    const { clave } = validar(claveModuloSchema, req.params);
    const { encendido } = validar(cambioModuloSchema, req.body);
    const m = moduloDe(clave);
    if (!m) throw new AppError('Ese módulo no se puede encender desde aquí.', 404, 'NOT_FOUND');
    // Con su permiso propio (CRM#1252, el freno de correos a tutores), ese y no
    // el general: poder encender Monitask no basta para escribir a los tutores.
    if (m.permiso && !(await tienePermiso(req, m.permiso))) {
      throw errorFaltaPermiso(m.permiso, { para: `cambiar «${m.titulo}»` });
    }
    // A producción, solo lo que Diego revisó (CRM#1299): desde aquí se apaga,
    // pero encenderlo es desplegar su `=1`.
    if (encendido === true && estadoDe(m).solo_apagar) {
      throw new AppError(
        `En producción, «${m.titulo}» se enciende desplegando ${m.clave}=1, cuando Diego lo apruebe. Desde aquí solo se puede apagar.`,
        409, 'SOLO_DESPLEGANDO');
    }
    const estabaEncendido = estadoDe(m).encendido;
    const antes = await guardarModulo(clave, encendido, req.user.userId);
    const despues = estadoDe(m, (await quienCambioModulos()).get(clave));
    if (antes !== encendido) {
      await anotarEn(req, 'modulos.ajuste', {
        modulo: clave, titulo: m.titulo,
        antes: { en_pantalla: antes, encendido: estabaEncendido },
        despues: { en_pantalla: encendido, encendido: despues.encendido, origen: despues.origen },
      });
      logger.info({ userId: req.user.userId, modulo: clave, encendido, efectivo: despues.encendido }, 'Módulos: cambiado desde la pantalla');
    }
    res.json({ success: true, data: { modulo: despues } });
  } catch (err) { next(err); }
}

/** Una fila del Registro (user_activity_log), sin valores de claves. Nunca lanza. */
async function anotarEn(req, accion, details) {
  try {
    await query(
      'INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user?.userId || null, accion, JSON.stringify(details), req.ip || req.headers['x-forwarded-for'] || null]
    );
  } catch (err) {
    logger.error({ err: err.message, accion }, 'Módulos: no se pudo anotar el cambio en el Registro');
  }
}

/** El Registro (user_activity_log): qué tarea, qué se cambió y quién. Nunca lanza. */
async function anotar(req, nombre, titulo, cambios) {
  try {
    await query(
      `INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, 'tareas.ajuste', $2, $3)`,
      [req.user?.userId || null, JSON.stringify({ tarea: nombre, titulo, cambios }), req.ip || req.headers['x-forwarded-for'] || null]
    );
  } catch (err) {
    logger.error({ err: err.message, tarea: nombre }, 'Tareas: no se pudo anotar el cambio en el Registro');
  }
}
