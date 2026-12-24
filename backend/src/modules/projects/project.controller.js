import * as model from './project.model.js';
import * as service from './project.service.js';
import { createProjectSchema, updateProjectSchema, createSociedadSchema } from './project.validation.js';
import { AppError } from '../../shared/utils/AppError.js';
import { query } from '../../shared/config/db.js';
import { veTodoElCrm, exigirCampusSuyo, campusDeLaPersona, campusParaRecortar } from '../../shared/utils/ambito.js';
import { tienePermiso } from '../../shared/middleware/permissions.js';

// `projects.edit` de serie es de soporte. A un admin de empresa se le puede
// dar como excepción para configurar SUS campus (datos, módulos, columnas,
// clave del webhook): otro campus es un 404. Lo que no puede es pasar un campus
// a otra empresa: eso mueve sus datos y su equipo de una empresa a otra, y lo
// hace quien ve el CRM entero.
async function exigirQuePuedaConfigurar(req, id, cambios = {}) {
  await exigirCampusSuyo(req, id, 'Proyecto no encontrado');
  if (veTodoElCrm(req.user) || cambios.sociedad_emisora_id === undefined) return;
  const { rows: [p] } = await query('SELECT sociedad_emisora_id FROM projects WHERE id = $1', [id]);
  const antes = p?.sociedad_emisora_id == null ? null : Number(p.sociedad_emisora_id);
  if (antes !== cambios.sociedad_emisora_id) {
    throw new AppError('Pasar un campus a otra empresa lo hace el superadmin', 403, 'FORBIDDEN');
  }
}

/**
 * La clave del webhook de un campus (CRM#791), solo para quien puede configurarlo.
 *
 * `projects.view` lo tiene todo el mundo (tutores incluidos) y el listado y la
 * ficha devolvían `webhook_api_key` de TODOS los campus: con ella se dan de alta
 * prospectos en el CRM. Ahora va solo a quien tiene `projects.edit` (la regenera)
 * o `webhooks.edit` (monta los webhooks de entrada; el admin, de serie), y en SUS
 * campus (superadmin y soporte, en todos). Al resto (gestoras, tutores…), sin ella.
 */
async function sinClavesAjenas(req, proyectos) {
  const puedeConfigurar = await tienePermiso(req, 'projects.edit', 'webhooks.edit');
  const todos = veTodoElCrm(req.user);
  const suyos = puedeConfigurar && !todos ? new Set(await campusDeLaPersona(req.user?.userId)) : null;
  return proyectos.map((p) => {
    if (puedeConfigurar && (todos || suyos.has(Number(p.id)))) return p;
    const { webhook_api_key: _clave, ...resto } = p;
    return resto;
  });
}

export async function list(req, res, next) {
  try {
    // Diego, 21/11/2026 (gemela de CRM#979): «el gestor solo debe ver el
    // proyecto donde está, sus campus y su configuración». Superadmin y
    // soporte, todos; los demás, los suyos (`user_projects`), como desde #245.
    const recorte = await campusParaRecortar(req);
    const projects = (await model.findAll({ active: req.query.active }))
      .filter((p) => !recorte || recorte.includes(Number(p.id)));
    res.json({ success: true, data: await sinClavesAjenas(req, projects) });
  } catch (err) { next(err); }
}

export async function getById(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const project = await model.findById(id);
    if (!project) throw new AppError('Proyecto no encontrado', 404, 'NOT_FOUND');
    // Un campus que no es suyo, como si no existiera (igual que la lista).
    await exigirCampusSuyo(req, id, 'Proyecto no encontrado');
    const [visible] = await sinClavesAjenas(req, [project]);
    res.json({ success: true, data: visible });
  } catch (err) { next(err); }
}

export async function create(req, res, next) {
  try {
    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const exists = await model.slugExists(parsed.data.slug);
    if (exists) throw new AppError('El slug ya existe', 409, 'SLUG_EXISTS');
    // Por el servicio: el campus llega a los admins de su empresa (#220).
    const project = await service.crear(parsed.data);
    res.status(201).json({ success: true, data: project });
  } catch (err) { next(err); }
}

export async function update(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const parsed = updateProjectSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    await exigirQuePuedaConfigurar(req, id, parsed.data);
    const updated = await service.actualizar(id, parsed.data);
    if (!updated) throw new AppError('No se actualizo', 400, 'NO_FIELDS');
    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
}

export async function listSociedades(req, res, next) {
  try {
    const rows = await model.listSociedades();
    res.json({ success: true, data: rows });
  } catch (err) { next(err); }
}

export async function createSociedad(req, res, next) {
  try {
    const parsed = createSociedadSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const soc = await model.createSociedad(parsed.data);
    res.status(201).json({ success: true, data: soc });
  } catch (err) { next(err); }
}

export async function regenerateKey(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirQuePuedaConfigurar(req, id);
    const newKey = await model.regenerateWebhookKey(id);
    if (!newKey) throw new AppError('Proyecto no encontrado', 404, 'NOT_FOUND');
    res.json({ success: true, data: { webhook_api_key: newKey } });
  } catch (err) { next(err); }
}
