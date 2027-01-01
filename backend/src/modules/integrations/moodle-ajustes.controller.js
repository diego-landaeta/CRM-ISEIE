import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { AppError } from '../../shared/utils/AppError.js';
import {
  AJUSTES, GRUPOS_AJUSTES, ajusteDe, ajusteDelCampus, origenDelAjuste, valorEnPantallaCampus,
  cambioEnPantallaCampus, guardarAjustesCampus, refrescarAjustesCampus,
} from '../../shared/config/moodleAjustesCampus.js';

/**
 * Integraciones › Moodle › «Ajustes del campus» (CRM-ISEIE#840, gemela de CRM#1207).
 *
 * La matrícula automática, los plazos y avisos de consultas, de cursos pendientes y de
 * las subidas, y el «sin acceso» del avance, campus a campus y sin `.env` (norma del
 * 27/11). Se guardan en `moodle_ajustes_campus` (387) y valen en la siguiente vuelta,
 * sin reiniciar. El `.env` queda de reserva y la pantalla dice de dónde sale cada valor.
 *
 *   GET  ver (`integrations.view` y el campus suyo): cada ajuste con su valor, de dónde
 *        sale, lo que diría el servidor, quién lo cambió y cuándo; y el estado de la
 *        matrícula automática del campus (la última y cuántas esperan).
 *   PUT  guardar `{ projectId, cambios: { CLAVE: valor | null } }` (null = volver al de
 *        serie). Pide `integrations.moodle_ajustes`. Cada cambio queda en el Registro.
 *
 * No hay secretos aquí: nada que cifrar ni que esconder. No se llama al Moodle.
 */

async function campusDe(pid) {
  const { rows } = await query('SELECT id, slug, nombre FROM projects WHERE id = $1', [pid]);
  if (!rows[0]) throw new AppError('Ese campus no existe.', 404, 'NOT_FOUND');
  return { id: Number(rows[0].id), slug: rows[0].slug, nombre: rows[0].nombre };
}

/** El nombre de quien cambió cada ajuste, en una sola consulta. */
async function nombresDe(ids) {
  const unicos = [...new Set(ids.filter((x) => Number.isInteger(Number(x)) && x !== null).map(Number))];
  if (!unicos.length) return new Map();
  const { rows } = await query('SELECT id, nombre FROM users WHERE id = ANY($1::int[])', [unicos]);
  return new Map(rows.map((r) => [Number(r.id), r.nombre]));
}

/**
 * Cómo va la matrícula automática en ese campus: la última que se resolvió (hecha, lista,
 * fallo o cancelada) y cuántas esperan. Sin la migración 311, null.
 */
export async function estadoDeLaMatricula(projectId) {
  try {
    const { rows: [ultima] } = await query(
      `SELECT id, estado, motivo, intentos, programada_para, lista_at, hecha_at, cancelada_at, updated_at
         FROM matriculas_moodle
        WHERE project_id = $1 AND estado <> 'programada'
        ORDER BY updated_at DESC, id DESC
        LIMIT 1`, [projectId]);
    const { rows: [n] } = await query(
      `SELECT COUNT(*) FILTER (WHERE estado = 'programada')::int AS programadas,
              COUNT(*) FILTER (WHERE estado = 'fallo')::int AS con_fallo
         FROM matriculas_moodle WHERE project_id = $1`, [projectId]);
    return {
      ultima: ultima ? {
        id: Number(ultima.id), estado: ultima.estado, motivo: ultima.motivo || null, intentos: Number(ultima.intentos) || 0,
        cuando: ultima.hecha_at || ultima.lista_at || ultima.cancelada_at || ultima.updated_at,
      } : null,
      programadas: n?.programadas || 0,
      con_fallo: n?.con_fallo || 0,
    };
  } catch (err) {
    if (err?.code !== '42P01') logger.warn({ err: err.message, projectId }, 'Ajustes de Moodle: no se pudo leer el estado de la matrícula');
    return null;
  }
}

/** Lo que ve la pantalla de un campus. */
export async function estadoDeLosAjustes(campus, env = process.env) {
  const cambios = AJUSTES.map((a) => cambioEnPantallaCampus(campus.id, a.clave));
  const nombres = await nombresDe(cambios.map((c) => c?.updatedBy ?? null));
  const ajustes = AJUSTES.map((a, i) => {
    const servidor = a.delServidor(env, campus);
    return {
      clave: a.clave,
      grupo: a.grupo,
      tipo: a.tipo,
      titulo: a.titulo,
      frase: a.frase,
      min: a.min ?? null,
      max: a.max ?? null,
      unidad: a.unidad ?? null,
      valor: ajusteDelCampus(a.clave, campus, env),
      origen: origenDelAjuste(a.clave, campus, env),
      en_pantalla: valorEnPantallaCampus(campus.id, a.clave) ?? null,
      servidor: servidor === undefined ? null : servidor,
      de_serie: a.deSerie ?? null,
      cambiado_por: cambios[i]?.updatedBy ? (nombres.get(Number(cambios[i].updatedBy)) || null) : null,
      cambiado_at: cambios[i]?.updatedAt || null,
    };
  });
  return {
    campus: { id: campus.id, nombre: campus.nombre },
    grupos: Object.entries(GRUPOS_AJUSTES).map(([clave, titulo]) => ({ clave, titulo })),
    ajustes,
    matricula: await estadoDeLaMatricula(campus.id),
  };
}

// GET /api/integrations/moodle/ajustes?projectId=
export async function ver(req, res, next) {
  try {
    const campus = await campusDe(req.projectId);
    await refrescarAjustesCampus();
    res.json({ success: true, data: await estadoDeLosAjustes(campus) });
  } catch (err) { next(err); }
}

/** El esquema de cada ajuste: lo mismo que valida el navegador. null = volver al de serie. */
function esquemaDe(a) {
  const fuera = `«${a.titulo}» va de ${a.min} a ${a.max}${a.unidad ? ` ${a.unidad}` : ''}.`;
  if (a.tipo === 'si_no') return z.boolean({ invalid_type_error: `«${a.titulo}» es sí o no.` }).nullable();
  if (a.tipo === 'plazos_tipo') {
    const dias = z.number({ invalid_type_error: `«${a.titulo}»: cada plazo es un número de días.` })
      .int(`«${a.titulo}»: días enteros.`).min(a.min, fuera).max(a.max, fuera);
    return z.object({ curso: dias, diplomado: dias, master: dias }).strict().nullable();
  }
  return z.number({ invalid_type_error: `«${a.titulo}» es un número.` })
    .int(`«${a.titulo}» va en números enteros.`).min(a.min, fuera).max(a.max, fuera).nullable();
}

const cambiosSchema = z.object(Object.fromEntries(AJUSTES.map((a) => [a.clave, esquemaDe(a)])))
  .partial().strict()
  .refine((c) => Object.keys(c).length > 0, 'No hay nada que guardar.');

const guardarSchema = z.object({
  projectId: z.coerce.number().int().positive(),
  cambios: cambiosSchema,
}).strict();

/** Anota el cambio en el Registro (`user_activity_log`). Nunca rompe el guardado. */
async function anotarCambio(req, details) {
  try {
    await query(
      `INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)`,
      [req.user?.userId || null, 'integracion.moodle.ajustes', JSON.stringify(details),
        req.ip || req.headers['x-forwarded-for'] || null]
    );
  } catch (err) {
    logger.error({ err: err.message }, 'Integraciones Moodle: no se pudo anotar el cambio de los ajustes del campus');
  }
}

// PUT /api/integrations/moodle/ajustes  { projectId, cambios: { CONSULTAS_PLAZO_HORAS: 48, MATRICULA_MOODLE_ACTIVA: null } }
export async function guardar(req, res, next) {
  try {
    const d = guardarSchema.safeParse(req.body || {});
    if (!d.success) {
      const issue = d.error.issues[0];
      const msg = issue?.code === 'unrecognized_keys' ? 'Hay un ajuste que esta pantalla no conoce.' : (issue?.message || 'Los ajustes no son válidos.');
      throw new AppError(msg, 400, 'VALIDATION_ERROR');
    }
    const campus = await campusDe(req.projectId);
    const hechos = await guardarAjustesCampus(campus.id, d.data.cambios, req.user?.userId || null);
    if (hechos.length) {
      await anotarCambio(req, {
        servicio: 'moodle', project_id: campus.id, campus: campus.nombre,
        cambios: hechos.map((h) => ({ ...h, titulo: ajusteDe(h.clave)?.titulo || h.clave })),
      });
    }
    res.json({ success: true, data: await estadoDeLosAjustes(campus), cambios: hechos.length });
  } catch (err) { next(err); }
}
