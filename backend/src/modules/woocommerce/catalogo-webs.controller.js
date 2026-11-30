// Las otras webs del catálogo de un campus, cada una con su país (migración 355).
// La lógica está en catalogo-webs.js; aquí solo se valida y se responde.
import { z } from 'zod';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import * as webs from './catalogo-webs.js';

const pais = z.union([z.string().trim().regex(/^[A-Za-z]{2}$/, 'código de dos letras (IE, FR…)'), z.literal(''), z.null()]).optional();

const crearSchema = z.object({
  store_url: z.string().trim().min(4).max(300),
  pais,
  nombre: z.string().max(120).optional().nullable(),
});

const cambiarSchema = z.object({
  pais,
  nombre: z.string().max(120).optional().nullable(),
  active: z.boolean().optional(),
});

function validar(schema, body) {
  const r = schema.safeParse(body || {});
  if (!r.success) {
    const e = r.error.errors[0];
    throw new AppError(`Campo inválido: ${e.path.join('.')} - ${e.message}`, 400, 'VALIDATION_ERROR');
  }
  return r.data;
}

function idDe(req) {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('Web no válida', 400, 'VALIDATION_ERROR');
  return id;
}

export async function listar(req, res, next) {
  try {
    res.json({ success: true, data: await webs.listar(req.projectId) });
  } catch (e) { next(e); }
}

export async function crear(req, res, next) {
  try {
    const datos = validar(crearSchema, req.body);
    const web = await webs.crear(req.projectId, datos, req.user?.userId || null);
    res.status(201).json({ success: true, data: web });
  } catch (e) { next(e); }
}

export async function cambiar(req, res, next) {
  try {
    const datos = validar(cambiarSchema, req.body);
    res.json({ success: true, data: await webs.cambiar(req.projectId, idDe(req), datos) });
  } catch (e) { next(e); }
}

export async function borrar(req, res, next) {
  try {
    res.json({ success: true, data: await webs.borrar(req.projectId, idDe(req)) });
  } catch (e) { next(e); }
}

// POST /api/woocommerce/webs-catalogo/:id/importar — responde al momento y la
// importación sigue sola (fr.iseie.com son ~760 productos en 8 páginas). La
// pantalla pregunta cada pocos segundos hasta que la web deja de estar «importando».
export async function importar(req, res, next) {
  try {
    const web = await webs.empezarImportacion(req.projectId, idDe(req));
    if (!web) throw new AppError('Esa web ya se está importando', 409, 'IMPORTANDO');
    webs.ejecutarImportacion(web).catch((err) => logger.error({ err: err.message, webId: web.id }, 'catálogo por país'));
    res.status(202).json({ success: true, data: web });
  } catch (e) { next(e); }
}
