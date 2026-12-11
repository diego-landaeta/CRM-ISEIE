import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import * as cfg from './diploma-confirmacion.config.js';
import {
  COLUMNAS, enPantallaDeCampus, casaConLaLista, guardarAjustesCampus, quienCambioCampus, refrescarAjustesCampus,
} from './diploma-confirmacion.campus.js';

/**
 * Integraciones › Diplomas, el bloque de cada campus (CRM#1206).
 *
 * Cada ajuste dice su valor y de dónde sale (`origen`): 'pantalla' (puesto
 * aquí), 'servidor' (el `.env`, de reserva) o 'defecto' (el de siempre). El
 * interruptor general (Configuración › Módulos) no se toca aquí: si está
 * apagado, la pantalla lo dice y nada de esto hace nada.
 *
 * Ver, quien ve Integraciones; cambiar, `diplomas.ajustes`. Siempre en SU
 * campus (`projectAccess`, integrations.routes.js).
 */

/** Qué variable del servidor hace de reserva para cada ajuste. */
export const VARIABLES = Object.freeze({
  confirmacion: 'DIPLOMA_CONFIRMACION_CENTROS',
  dias: 'DIPLOMA_CONFIRMACION_DIAS',
  intentos: 'DIPLOMA_CONFIRMACION_INTENTOS',
  enviar_correo: 'DIPLOMA_CONFIRMACION_ENVIAR_CORREO',
  automatica: 'DIPLOMA_CONFIRMACION_AUTO',
});

const hay = (env, k) => String(env[VARIABLES[k]] ?? '').trim() !== '';

/** Lo que diría el servidor para este campus, y si lo dice él o es el de siempre. */
function delServidor(proyecto, columna, env = process.env) {
  switch (columna) {
    case 'confirmacion': {
      const lista = cfg.centrosDeLaLista();
      return lista.length
        ? { valor: casaConLaLista(proyecto, lista), origen: 'servidor' }
        : { valor: true, origen: 'defecto' };
    }
    case 'dias': {
      const v = cfg.diasDelServidor();
      return v !== null ? { valor: v, origen: 'servidor' } : { valor: cfg.POR_DEFECTO.dias, origen: 'defecto' };
    }
    case 'intentos': {
      const v = cfg.intentosDelServidor();
      return v !== null ? { valor: v, origen: 'servidor' } : { valor: cfg.POR_DEFECTO.intentos, origen: 'defecto' };
    }
    case 'enviar_correo':
      return { valor: cfg.enviarCorreoDelServidor(), origen: hay(env, columna) ? 'servidor' : 'defecto' };
    case 'automatica':
      return { valor: cfg.automaticaDelServidor(), origen: hay(env, columna) ? 'servidor' : 'defecto' };
    default:
      return { valor: null, origen: 'defecto' };
  }
}

async function proyectoDe(projectId) {
  const { rows } = await query('SELECT id, nombre, slug FROM projects WHERE id = $1', [projectId]);
  if (!rows[0]) throw new AppError('Ese campus no existe.', 404, 'NOT_FOUND');
  return rows[0];
}

/** Todo lo que pinta el bloque de un campus. */
export async function estado(projectId) {
  const proyecto = await proyectoDe(projectId);
  const ajustes = {};
  for (const k of COLUMNAS) {
    const p = enPantallaDeCampus(projectId, k);
    const s = delServidor(proyecto, k);
    ajustes[k] = {
      ...(p !== undefined ? { valor: p, origen: 'pantalla' } : s),
      // Lo que vuelve si se pulsa «Volver al valor de serie».
      de_serie: s.valor,
      variable: VARIABLES[k],
    };
  }
  const quien = await quienCambioCampus(projectId);
  return {
    campus: { id: proyecto.id, nombre: proyecto.nombre },
    // El interruptor general (Configuración › Módulos): apagado, nada de esto vale.
    modulo_encendido: cfg.activa(),
    ajustes,
    limites: cfg.LIMITES,
    cambiado_por: quien?.cambiadoPor || null,
    cambiado_at: quien?.cambiadoAt || null,
  };
}

// ── Guardar ─────────────────────────────────────────────────────────────────

const numero = (que, [min, max]) => z.number({ invalid_type_error: `${que}: un número.` })
  .int(`${que}: un número entero.`).min(min, `${que}: de ${min} a ${max}.`).max(max, `${que}: de ${min} a ${max}.`)
  .nullable().optional();

// null en uno = volver al valor del servidor o al de siempre.
export const ajustesSchema = z.object({
  projectId: z.union([z.number(), z.string()]).optional(),
  confirmacion: z.boolean().nullable().optional(),
  dias: numero('Días para contestar', cfg.LIMITES.dias),
  intentos: numero('Intentos del enlace', cfg.LIMITES.intentos),
  enviar_correo: z.boolean().nullable().optional(),
  automatica: z.boolean().nullable().optional(),
}).strict();

async function anotarCambio(req, details) {
  try {
    await query(
      'INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user?.userId || null, 'diplomas.ajustes', JSON.stringify(details), req.ip || req.headers['x-forwarded-for'] || null]
    );
  } catch (err) {
    logger.error({ err: err.message }, 'Diplomas: no se pudo anotar el cambio de ajustes');
  }
}

/** GET /integrations/certifex/diplomas?projectId= */
export async function ver(req, res, next) {
  try {
    await refrescarAjustesCampus();
    res.json({ success: true, data: await estado(req.projectId) });
  } catch (err) { next(err); }
}

/** PUT /integrations/certifex/diplomas — solo lo que viene; null = de serie. */
export async function guardar(req, res, next) {
  try {
    const r = ajustesSchema.safeParse(req.body || {});
    if (!r.success) throw new AppError(r.error.issues[0]?.message || 'Datos no válidos', 400, 'VALIDATION_ERROR');
    const cambios = Object.fromEntries(COLUMNAS.filter((k) => k in r.data).map((k) => [k, r.data[k] ?? null]));
    if (!Object.keys(cambios).length) throw new AppError('No hay nada que cambiar.', 400, 'VALIDATION_ERROR');
    await refrescarAjustesCampus();
    const { antes, despues } = await guardarAjustesCampus(req.projectId, cambios, req.user.userId);
    // Solo sí/no y números: aquí no hay nada secreto.
    await anotarCambio(req, { project_id: req.projectId, antes, despues });
    res.json({ success: true, data: await estado(req.projectId) });
  } catch (err) {
    if (err?.code === '42P01') {
      return next(new AppError('Falta aplicar la migración 381 en este servidor: hasta entonces los ajustes salen del .env.', 409, 'FALTA_MIGRACION'));
    }
    next(err);
  }
}
