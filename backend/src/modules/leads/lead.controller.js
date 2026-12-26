import * as leadService from './lead.service.js';
import { query } from '../../shared/config/db.js';
import * as leadModel from './lead.model.js';
import { webhookLeadSchema, listLeadsSchema, quickCountsSchema, updateStatusSchema, createInteractionSchema, updateInteractionSchema, createReminderSchema, reassignSchema, updateLeadSchema, createLeadManualSchema } from './lead.validation.js';
import * as dupQueue from './dup-queue.service.js';
import { leerFiltroPais } from './pais.js';
import * as leadProducts from './lead-products.service.js';
import { AppError } from '../../shared/utils/AppError.js';
import { veTodoElCrm, campusDeLaPersona, listaDelAmbito, exigirCampusSuyo } from '../../shared/utils/ambito.js';
import { leadsToWasapiCsv, leadsToWasapiXlsx, detectCountry } from '../../shared/utils/wasapiCsv.js';
import { tienePermiso } from '../../shared/middleware/permissions.js';
import { soloLoSuyo, alcanceComercial, alcanceDeLider, personasDentro, dentroDelAlcance } from '../../shared/utils/roles.js';
import { pluginMoodleActivo } from '../../shared/config/soloEnPruebas.js';
import { avanceDelAlumno } from './avance-moodle.js';
import { deLaFicha as diplomaDeLaFicha } from '../diploma-confirmacion/diploma-confirmacion.model.js';
import { marcarPuedeEliminar, MOTIVO_CON_VENTA } from './puede-eliminar.js';
import { marcarPuedeGestionarVenta } from './puede-gestionar-venta.js';
import { textoFaltaPermiso } from '../../shared/utils/faltaPermiso.js';
import { suspensionesDelAlumno, suspensionesListas } from './suspensiones-moodle.js';

// ============================================================
// WEBHOOK (publico, autenticado por API key en header)
// ============================================================

// ¿Este contacto es suyo?
//
// Un gestor solo trabaja los leads que tiene asignados. El listado ya lo
// recortaba, pero la FICHA no: bastaba con llegar al identificador —por una
// direccion, un enlace viejo o probando numeros— para ver el contacto de otra
// compañera con su telefono y su correo.
//
// Se hace aqui, en el servidor, y no escondiendo el boton: lo otro no es un
// permiso, es un adorno.
// Una gestora solo alcanza los leads que tiene asignados — la ficha Y su
// historial. Va en TODO handler que reciba un :id de lead: la ficha estaba
// protegida pero seis puertas al mismo lead no lo estaban, y por ahi se leia y
// se escribia el historial de fichas ajenas (#109).
//
// Con equipo comercial (09/11/2026): una administradora con gestoras a su
// cargo alcanza los suyos y los de ellas; los de otra compañera, igual que una
// gestora, no.
async function exigirQueSeaSuyo(req, leadId) {
  const alcance = await alcanceComercial(req.user);
  if (!alcance) return;                           // admin sin equipo, superadmin y soporte ven todo
  const { rows } = await query(
    'SELECT responsable_id FROM leads WHERE id = $1 AND deleted_at IS NULL', [leadId]);
  if (!rows.length) throw new AppError('Contacto no encontrado', 404, 'NOT_FOUND');
  if (!dentroDelAlcance(alcance, rows[0].responsable_id)) {
    throw new AppError('Ese contacto es de otra gestora', 403, 'NO_ES_TUYO');
  }
}

export async function webhook(req, res, next) {
  try {
    const { slug } = req.params;
    // Acepta Authorization: Bearer {key} (PDF spec) o X-API-Key (compat)
    let apiKey = req.headers['x-api-key'];
    if (!apiKey) {
      const authHeader = req.headers['authorization'];
      if (authHeader?.startsWith('Bearer ')) {
        apiKey = authHeader.slice(7).trim();
      }
    }
    if (!apiKey) throw new AppError('API key requerida (Authorization: Bearer o X-API-Key)', 401, 'API_KEY_REQUIRED');

    const parsed = webhookLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }

    const result = await leadService.processWebhook(slug, apiKey, parsed.data);
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

// ============================================================
// LISTADO + DETALLE + STATS
// ============================================================

export async function list(req, res, next) {
  try {
    const parsed = listLeadsSchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    const filters = { ...parsed.data };
    // Solo dentro de sus campus (#591). La lista no pasaba por `projectAccess`:
    // un admin de un campus podía pedir `?projectId=` de otro y el buscador
    // (Ctrl K) le encontraba personas que no puede abrir. Mismo criterio que
    // `campusPedidos`: lo ajeno se cae, y si no queda nada no casa con nada.
    if (!veTodoElCrm(req.user)) {
      const mios = await campusDeLaPersona(req.user?.userId);
      if (filters.projectId && !mios.includes(Number(filters.projectId))) {
        throw new AppError('No tienes acceso a ese campus', 403, 'FORBIDDEN');
      }
      if (Array.isArray(filters.projectIds)) {
        const quedan = filters.projectIds.filter((id) => mios.includes(Number(id)));
        filters.projectIds = quedan.length ? quedan : [-1];
      }
    }
    // SEGURIDAD: el rol 'gestor' SOLO puede ver leads asignados a él.
    // Ignoramos cualquier responsableId/unassigned que venga del cliente.
    // Con equipo (09/11/2026): ella y sus gestoras; si filtra por una de
    // ellas, esa. Los sin asignar no son de nadie de su equipo.
    const alcance = await alcanceComercial(req.user);
    if (alcance) {
      filters.responsableId = personasDentro(alcance, filters.responsableId);
      filters.unassigned = false;
    }
    if (soloLoSuyo(req.user)) {
      // Filtros operativos (admin/superadmin); gestor no los usa.
      filters.duplicated = false;
      filters.reincidente = false;
    }
    const result = await leadService.list(filters);
    // Si le sale «Eliminar» en cada fila, con la regla del borrado (CRM#1220).
    await marcarPuedeEliminar(req, result.leads);
    res.json({
      success: true,
      data: result.leads,
      pagination: { total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages },
    });
  } catch (err) { next(err); }
}

/**
 * GET /api/leads/quick-counts — cuántos hay en cada filtro rápido (gemela de la
 * #132 del 360), con la misma regla que el listado: solo campus propios (uno
 * ajeno, 403) y una gestora cuenta lo suyo (con equipo, lo de su equipo).
 */
export async function quickCounts(req, res, next) {
  try {
    const parsed = quickCountsSchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    const filtros = { ...parsed.data };
    if (!veTodoElCrm(req.user)) {
      const mios = await campusDeLaPersona(req.user?.userId);
      if (filtros.projectId && !mios.includes(Number(filtros.projectId))) {
        throw new AppError('No tienes acceso a ese campus', 403, 'FORBIDDEN');
      }
      if (Array.isArray(filtros.projectIds)) {
        const quedan = filtros.projectIds.filter((id) => mios.includes(Number(id)));
        filtros.projectIds = quedan.length ? quedan : [-1];
      }
    }
    const alcance = await alcanceComercial(req.user);
    if (alcance) filtros.responsableId = personasDentro(alcance, filtros.responsableId);
    res.json({ success: true, data: await leadModel.contarFiltrosRapidos(filtros) });
  } catch (err) { next(err); }
}

// GET /api/leads/export/wasapi?projectId=X&status=&responsableId=&dateFrom=&dateTo=&productId=&pais=&onlyWithPhone=
// Descarga CSV con formato Wasapi (plantilla bulk WhatsApp).
// Todos los filtros son opcionales — el único requisito real es `projectId`.
// SEGURIDAD: si el rol es 'gestor', filtra automáticamente a sus propios leads
// (ignora cualquier responsableId que venga por query).
export async function exportWasapi(req, res, next) {
  try {
    const projectId = parseInt(req.query.projectId);
    if (!projectId) throw new AppError('projectId requerido', 400, 'MISSING_PROJECT');

    const filters = {
      projectId,
      status: req.query.status || null,
      responsableId: req.query.responsableId ? parseInt(req.query.responsableId) : null,
      unassigned: false,
      canal: null,
      productId: req.query.productId ? parseInt(req.query.productId) : null,
      search: null,
      page: 1,
      limit: 10000, // tope defensivo — Wasapi en un envío típico nunca pasa de unos miles
      includeConverted: req.query.includeConverted === 'true',
      dateFrom: req.query.dateFrom || null,
      dateTo: req.query.dateTo || null,
      sort: 'fecha_desc',
      archived: false,
      duplicated: false,
      reincidente: false,
    };

    // Gestor solo ve los suyos — bloqueamos cualquier override por query.
    // Con equipo, los suyos y los de sus gestoras (09/11/2026).
    const alcance = await alcanceComercial(req.user);
    if (alcance) filters.responsableId = personasDentro(alcance, filters.responsableId);

    const result = await leadModel.findAll(filters);
    let leads = result.leads.map((l) => ({
      nombre: l.nombre,
      email: l.email,
      telefono: l.telefono,
      status: l.status,
      producto_nombre: l.producto_nombre, // el nombre del curso que trae findAll (producto_interes ya no existe)
    }));

    // Filtros aplicados POST-query (sobre el resultado, antes de generar CSV).
    // EXCLUIR estados (CSV): p.ej. excludeStatus=no_interesado,contactado.
    // Complementa al filtro "status" (que incluye uno): aqui quitas los que no
    // quieres que reciban el envio de WhatsApp.
    const excluirEstados = String(req.query.excludeStatus || '')
      .split(',').map((s) => s.trim()).filter(Boolean);
    if (excluirEstados.length) {
      leads = leads.filter((l) => !excluirEstados.includes(l.status));
    }

    if (req.query.onlyWithPhone === 'true') {
      leads = leads.filter((l) => l.telefono && String(l.telefono).replace(/[^\d]/g, '').length >= 7);
    }
    if (req.query.pais) {
      const paisFilter = String(req.query.pais).toLowerCase();
      leads = leads.filter((l) => (detectCountry(l.telefono) || '').toLowerCase() === paisFilter);
    }

    const format = String(req.query.format || 'csv').toLowerCase();
    const baseName = `wasapi-leads-${new Date().toISOString().slice(0, 10)}`;
    if (format === 'xlsx' || format === 'xls') {
      const buf = await leadsToWasapiXlsx(leads);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}.xlsx"`);
      res.send(buf);
      return;
    }
    const csv = leadsToWasapiCsv(leads, { withHeader: req.query.header !== 'false' });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.csv"`);
    res.send(csv);
  } catch (err) { next(err); }
}

// GET /api/leads/lookup-by-email?email=X&projectId=Y
// Devuelve metadata MÍNIMA (id, nombre, email, status, responsable_nombre)
// de leads con ese email en el proyecto. Bypassea el filtro RBAC de gestor
// porque el objetivo es informativo (detección de duplicados).
export async function lookupByEmail(req, res, next) {
  try {
    const email = (req.query.email || '').toLowerCase().trim();
    const projectId = parseInt(req.query.projectId);
    if (!email || !email.includes('@')) {
      return res.json({ success: true, data: [] });
    }
    if (isNaN(projectId)) throw new AppError('projectId requerido', 400, 'MISSING_PROJECT');
    const data = await leadService.lookupByEmail(email, projectId);
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// POST /api/leads/check-duplicate — body {email?, telefono?, project_id}
// Devuelve el lead duplicado existente si lo hay, sin crear nada.
// Sirve para que el FE muestre diálogo de confirmación antes de submit.
export async function checkDuplicate(req, res, next) {
  try {
    const data = await leadService.checkDuplicate(req.body, req.user);
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function getById(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirQueSeaSuyo(req, id);
    const lead = await leadService.getById(id);
    await marcarPuedeGestionarVenta(req, lead);
    res.json({ success: true, data: lead });
  } catch (err) { next(err); }
}

/**
 * El avance del alumno en Moodle (#532): sus cursos de cada campus con su último acceso,
 * el % hecho, las notas y el estado. Los mismos permisos que su ficha (una gestora, solo
 * los suyos; quien lleva un equipo, los de su equipo) y, además, solo los campus de quien
 * mira. Con el plugin del CRM sin aprobar en este servidor (PLUGIN_MOODLE_EN_PRODUCCION)
 * contesta `disponible: false` y no llama a ningún campus: el frontal no enseña el bloque.
 */
export async function avanceEnMoodle(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirQueSeaSuyo(req, id);
    if (!pluginMoodleActivo()) return res.json({ success: true, data: { disponible: false, campus: [] } });
    const { rows } = await query(
      'SELECT id, project_id, email FROM leads WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (!rows[0]) throw new AppError('Contacto no encontrado', 404, 'NOT_FOUND');
    await exigirCampusSuyo(req, rows[0].project_id, 'Contacto no encontrado');
    const campusPermitidos = veTodoElCrm(req.user) ? null : await campusDeLaPersona(req.user.userId);
    const refrescar = ['1', 'true'].includes(String(req.query.refrescar || ''));
    const data = await avanceDelAlumno(rows[0], { campusPermitidos, refrescar });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

/**
 * Sus suspensiones y reactivaciones en Moodle (gemela de CRM#531): el estado por campus y
 * el historial, de lo que avisa el plugin. Los mismos permisos que el avance en Moodle: su
 * ficha (una gestora, solo los suyos) y, dentro, solo los campus de quien mira. Con
 * SUSPENSIONES_MOODLE_EN_PRODUCCION apagado (o sin la migración 333), `disponible: false`.
 */
export async function suspensionesEnMoodle(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirQueSeaSuyo(req, id);
    if (!(await suspensionesListas())) {
      return res.json({ success: true, data: { disponible: false, suspendido: false, campus: [], historial: [] } });
    }
    const { rows } = await query('SELECT id, project_id FROM leads WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (!rows[0]) throw new AppError('Contacto no encontrado', 404, 'NOT_FOUND');
    await exigirCampusSuyo(req, rows[0].project_id, 'Contacto no encontrado');
    const campusPermitidos = veTodoElCrm(req.user) ? null : await campusDeLaPersona(req.user.userId);
    res.json({ success: true, data: await suspensionesDelAlumno(id, { campusPermitidos }) });
  } catch (err) { next(err); }
}

/**
 * El diploma del alumno en su ficha (#791): las confirmaciones de datos unidas a ESTA
 * ficha (`diploma_confirmaciones.lead_id`, que ya es la de su campus) y en qué están:
 * datos pedidos, contestados o emitido. Mismo acceso que el resto de la ficha y, además,
 * solo las confirmaciones de los campus de quien mira (como `avanceEnMoodle`).
 */
export async function diplomaDelAlumno(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirQueSeaSuyo(req, id);
    const { rows } = await query('SELECT id, project_id FROM leads WHERE id = $1 AND deleted_at IS NULL', [id]);
    if (!rows[0]) throw new AppError('Contacto no encontrado', 404, 'NOT_FOUND');
    await exigirCampusSuyo(req, rows[0].project_id, 'Contacto no encontrado');
    const campusPermitidos = veTodoElCrm(req.user) ? null : await campusDeLaPersona(req.user.userId);
    res.json({ success: true, data: await diplomaDeLaFicha(id, { campusPermitidos }) });
  } catch (err) { next(err); }
}

/*
  «Todos» o una EMPRESA en el Dashboard: la lista de campus en UNA peticion
  (#224). Antes el navegador pedia stats y today por cada campus —con CEDIA,
  catorce peticiones— y no pintaba nada hasta que llegaba la ultima.

  Siempre dentro de lo suyo, como `proyectosDelAmbito`: lo que no sea de la
  persona se cae de la lista, y si no queda ninguno es una lista que no casa
  con nada, nunca «todos».
*/
async function campusPedidos(req) {
  const ids = String(req.query.projectIds || '').split(',')
    .map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return null;
  if (veTodoElCrm(req.user)) return ids;
  const mios = await campusDeLaPersona(req.user?.userId);
  const quedan = ids.filter((id) => mios.includes(id));
  return quedan.length ? quedan : [-1];
}

export async function today(req, res, next) {
  try {
    const projectId = req.query.projectId ? parseInt(req.query.projectId) : null;
    const data = await leadService.getTodaySummary({
      userId: req.user.userId,
      role: req.user.role,
      soloSuyo: soloLoSuyo(req.user),
      personas: await alcanceComercial(req.user),
      projectId: projectId && !isNaN(projectId) ? projectId : null,
      projectIds: await campusPedidos(req),
    });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function stats(req, res, next) {
  try {
    const lista = await campusPedidos(req);
    const projectId = parseInt(req.query.projectId);
    if (!lista && isNaN(projectId)) throw new AppError('projectId requerido', 400, 'MISSING_PROJECT');
    // Aceptamos los mismos filtros que el listado para que los chips de stats
    // reflejen el subconjunto filtrado, no el total global.
    const opts = {
      responsableId: req.query.responsableId ? parseInt(req.query.responsableId) : null,
      dateFrom: req.query.dateFrom || null,
      dateTo: req.query.dateTo || null,
      productId: req.query.productId ? parseInt(req.query.productId) : null,
      canal: req.query.canal || null,
      // País de entrada (#221). Lo que no sea un código ni `sin_pais` se ignora.
      paisEntrada: leerFiltroPais(req.query.paisEntrada),
      search: req.query.search || null,
      // Mismo criterio que la lista: si piden un status, la tarjeta cuenta lo
      // mismo que la tabla (revision de Diego, gemela de CRM#868/#951).
      status: req.query.status || null,
      includeConverted: req.query.includeConverted === 'true',
      conConversion: req.query.conConversion === 'true',
    };

    // SEGURIDAD: gestor solo ve sus propios stats, ignoramos responsableId del query.
    // Con equipo, los de su equipo (09/11/2026).
    const alcance = await alcanceComercial(req.user);
    if (alcance) opts.responsableId = personasDentro(alcance, opts.responsableId);
    const data = await leadService.getStats(lista || projectId, opts);
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

export async function dashboardSummary(req, res, next) {
  try {
    const projectId = parseInt(req.query.projectId);
    if (isNaN(projectId)) throw new AppError('projectId requerido', 400, 'MISSING_PROJECT');
    const days = Math.max(1, Math.min(365, parseInt(req.query.days) || 30));
    const opts = { days };
    const alcance = await alcanceComercial(req.user);
    if (alcance) opts.responsableId = alcance;
    const data = await leadModel.getDashboardSummary(projectId, opts);
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// ============================================================
// OPERACIONES
// ============================================================

export async function changeStatus(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirQueSeaSuyo(req, id);
    const parsed = updateStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    const result = await leadService.changeStatus(id, parsed.data.status, parsed.data.motivo, req.user.userId,
      { feedback: parsed.data.feedback });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function addInteraction(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    await exigirQueSeaSuyo(req, id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const parsed = createInteractionSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    // El paso que se atiende desde la cola se marca solo si puede marcar pasos,
    // que es el mismo permiso que pide la checklist (PATCH /proceso/paso-lead).
    const pasoId = parsed.data.paso_id && await tienePermiso(req, 'proceso.trabajar')
      ? parsed.data.paso_id : null;
    const result = await leadService.addInteraction(id, parsed.data.tipo, parsed.data.nota, req.user.userId, parsed.data.fecha, { pasoId });
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function updateInteraction(req, res, next) {
  try {
    const leadId = parseInt(req.params.id);
    const interactionId = parseInt(req.params.interactionId);
    if (isNaN(leadId) || isNaN(interactionId)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirQueSeaSuyo(req, leadId);
    const parsed = updateInteractionSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const result = await leadService.updateInteractionFn(leadId, interactionId, parsed.data, req.user);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function deleteInteraction(req, res, next) {
  try {
    const leadId = parseInt(req.params.id);
    const interactionId = parseInt(req.params.interactionId);
    if (isNaN(leadId) || isNaN(interactionId)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirQueSeaSuyo(req, leadId);
    await leadService.deleteInteractionFn(leadId, interactionId, req.user);
    res.json({ success: true });
  } catch (err) { next(err); }
}

export async function addReminder(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirQueSeaSuyo(req, id);
    const parsed = createReminderSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    const result = await leadService.addReminder(id, parsed.data.fecha_recordatorio, parsed.data.nota, req.user.userId);
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function completeReminder(req, res, next) {
  try {
    const reminderId = parseInt(req.params.reminderId);
    if (isNaN(reminderId)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const result = await leadService.markReminderComplete(reminderId, req.user?.id ?? null);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function createManual(req, res, next) {
  try {
    const parsed = createLeadManualSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    const result = await leadService.createManualLead(parsed.data, { creatorUser: req.user });
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

// CRM-import CSV: bulk insert con tolerancia a errores por fila
export async function bulkCreate(req, res, next) {
  try {
    const { projectId, leads } = req.body || {};
    if (!projectId || !Array.isArray(leads)) {
      throw new AppError('projectId y leads[] requeridos', 400, 'VALIDATION_ERROR');
    }
    if (leads.length > 500) {
      throw new AppError('Máximo 500 leads por bulk', 400, 'BULK_TOO_LARGE');
    }
    let ok = 0; let fail = 0; const errors = [];
    const created = [];
    for (let i = 0; i < leads.length; i++) {
      const row = leads[i] || {};
      try {
        if (!row.nombre || !row.email) throw new Error('nombre y email requeridos');
        const result = await leadService.createManualLead({
          project_id: Number(projectId),
          nombre: row.nombre,
          email: String(row.email).toLowerCase().trim(),
          telefono: row.telefono || null,
          notas: row.notas || null,
          producto_interes_id: row.producto_interes_id ? parseInt(row.producto_interes_id) : null,
          canal: row.canal || null,
        });
        created.push({ line: i + 1, lead_id: result.lead_id || result.id });
        ok++;
      } catch (err) {
        errors.push({ line: i + 1, email: row.email || null, error: err.message?.slice(0, 200) || 'error' });
        fail++;
      }
    }
    res.status(201).json({ success: true, data: { ok, fail, errors, created } });
  } catch (err) { next(err); }
}

export async function update(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    await exigirQueSeaSuyo(req, id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const parsed = updateLeadSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    const result = await leadService.updateLead(id, parsed.data, { userId: req.user.userId });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// GET /api/leads/:id/purchase-history
// Devuelve todas las conversiones del email del lead en el proyecto.
export async function getPurchaseHistory(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirQueSeaSuyo(req, id);
    const data = await leadService.getPurchaseHistory(id);
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// Lo que una gestora puede alegar para eliminar: limpieza, no decisiones de
// negocio. «Otro» queda para quien administra.
export const MOTIVOS_DE_GESTORA = ['test', 'spam', 'duplicado_manual'];

// DELETE /api/leads/:id  (soft delete con motivo)
//
// Admin y superadmin, como siempre. Y desde el 01/10, la gestora que tenga el
// permiso `leads.delete` —se da persona a persona en Permisos—. Diego: «a
// Dayana y a Ana no les sale para eliminar leads, tienen que poder» (#204).
// Para ella, tres limites que comprueba el servidor, no la pantalla: solo sus
// leads, ninguno con venta, y solo por prueba, spam o duplicado.
export async function softDelete(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const reason = (req.body?.reason || 'otro').toLowerCase();
    const motivo = req.body?.motivo || null;
    if (!(await tienePermiso(req, 'leads.delete_cualquiera'))) {
      await exigirQueSeaSuyo(req, id);
      if (!MOTIVOS_DE_GESTORA.includes(reason)) {
        throw new AppError(`Puedes eliminar por prueba, spam o duplicado. ${textoFaltaPermiso('leads.delete_cualquiera', { para: 'eliminar por otro motivo' })}`, 403, 'MOTIVO_SOLO_ADMIN');
      }
      const { rows } = await query('SELECT 1 FROM conversions WHERE lead_id = $1 LIMIT 1', [id]);
      if (rows.length) {
        throw new AppError(MOTIVO_CON_VENTA, 403, 'TIENE_VENTA');
      }
    }
    const result = await leadService.softDelete(id, { reason, motivo, userId: req.user.userId });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// POST /api/leads/:id/merge   { loser_id, comment }
// Fusiona dos leads del mismo proyecto. :id es el WINNER (queda activo).
// loser_id es el lead que se borra (soft) tras mover su historial.
// Permisos: gestor + admin + superadmin. Comentario obligatorio (auditoría).
export async function mergeLeads(req, res, next) {
  try {
    const winnerId = parseInt(req.params.id);
    await exigirQueSeaSuyo(req, winnerId);
    // Acepta una ficha (loser_id) o varias (loser_ids). De la misma persona
    // llega a haber tres y cuatro, y de dos en dos no se acababa nunca (#102).
    const brutos = Array.isArray(req.body?.loser_ids) && req.body.loser_ids.length
      ? req.body.loser_ids
      : [req.body?.loser_id];
    const loserIds = [...new Set(
      brutos.map((x) => parseInt(x, 10)).filter((x) => Number.isInteger(x))
    )];
    const comment = (req.body?.comment || '').trim();
    if (isNaN(winnerId) || !loserIds.length) throw new AppError('IDs invalidos', 400, 'INVALID_ID');
    if (!comment || comment.length < 3) throw new AppError('Comentario obligatorio (mínimo 3 caracteres)', 400, 'COMMENT_REQUIRED');

    // Cualquiera puede fusionar: los duplicados suelen caer en carteras
    // distintas y exigir ser la dueña dejaba la fusion sin hacer.
    const result = await leadService.mergeLeads({ winnerId, loserIds, comment, userId: req.user.userId });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// #102 - Las fichas repetidas que ya estan en la base de datos, agrupadas.
// No es la cola de revision (#13), que solo recoge lo que llega por el webhook:
// esto repasa TODO lo que hay, incluido lo que se completo a mano despues.
export async function listDuplicateGroups(req, res, next) {
  try {
    const projectId = req.query.projectId ? parseInt(req.query.projectId) : null;
    const { groups, total } = await leadService.listDuplicateGroups({ projectId });
    res.json({ success: true, data: groups, total });
  } catch (err) { next(err); }
}

export async function restore(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    // `leads.restaurar` como excepción a un admin: solo los de sus campus.
    const { rows: [lead] } = await query('SELECT project_id FROM leads WHERE id = $1', [id]);
    if (!lead) throw new AppError('Lead no encontrado', 404, 'LEAD_NOT_FOUND');
    await exigirCampusSuyo(req, lead.project_id, 'Lead no encontrado', 'LEAD_NOT_FOUND');
    const result = await leadService.restore(id);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function reassign(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const parsed = reassignSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    // Una administradora con equipo (09/11/2026) solo reparte entre ella y sus
    // gestoras, y solo lo que ya es de ellas. A una gestora sin equipo no se le
    // cambia nada: lo que tenga por su permiso sigue igual. La líder de equipo
    // (CRM#1105 / ISEIE#761) siempre dentro del suyo, aunque hoy lo tenga vacío.
    const alcance = await alcanceDeLider(req.user);
    if (alcance) {
      await exigirQueSeaSuyo(req, id);
      if (!dentroDelAlcance(alcance, parsed.data.responsable_id)) {
        throw new AppError('Solo puedes pasárselo a alguien de tu equipo', 403, 'FUERA_DE_TU_EQUIPO');
      }
    }
    const result = await leadService.reassign(id, parsed.data.responsable_id, req.user.userId);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// POST /api/leads/reassign-pending?projectId=X
// Re-aplica round-robin a leads con responsable_id IS NULL del proyecto.
export async function reassignPending(req, res, next) {
  try {
    const projectId = parseInt(req.query.projectId);
    if (isNaN(projectId) || projectId <= 0) {
      throw new AppError('projectId requerido', 400, 'PROJECT_REQUIRED');
    }
    // Repartir los sin dueño del campus entero no es de quien lleva un equipo
    // (CRM#1105 / ISEIE#761): le caerían a gestoras de fuera. Ella reasigna dentro del suyo.
    if (await alcanceDeLider(req.user)) {
      throw new AppError('Repartir los prospectos sin gestora del campus es de administración', 403, 'FUERA_DE_TU_EQUIPO');
    }
    const result = await leadService.reassignPending(projectId);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function getLeadSequences(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    await exigirQueSeaSuyo(req, id);
    const result = await leadService.getLeadSequences(id, req.user);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// ── #13 Cola de revisión de duplicados ─────────────────────────
export async function listReviewQueue(req, res, next) {
  try {
    // Solo la de sus campus: sin campus, antes salía la cola de TODAS las empresas.
    const projectIds = await listaDelAmbito(req);
    const status = req.query.status || 'pending';
    const result = await dupQueue.list({ projectIds, status });
    const counts = await dupQueue.counts(null, projectIds);
    res.json({ success: true, data: result, counts });
  } catch (err) { next(err); }
}

export async function decideReviewQueue(req, res, next) {
  try {
    const queueId = parseInt(req.params.id);
    if (isNaN(queueId)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    // Decidir sobre un duplicado de otra empresa: «no encontrado», como si no existiera.
    const { rows: [entrada] } = await query('SELECT project_id FROM lead_duplicate_review_queue WHERE id = $1', [queueId]);
    if (!entrada) throw new AppError('Entrada no encontrada', 404, 'NOT_FOUND');
    if (!veTodoElCrm(req.user) && !(await campusDeLaPersona(req.user.userId)).includes(Number(entrada.project_id))) {
      throw new AppError('Entrada no encontrada', 404, 'NOT_FOUND');
    }
    const { action, notas } = req.body || {};
    const result = await dupQueue.decide({ queueId, action, notas, userId: req.user.userId });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// ── #18 Multi-cursos por lead ─────────────────────────────────
export async function listLeadProducts(req, res, next) {
  try {
    const leadId = parseInt(req.params.id);
    await exigirQueSeaSuyo(req, leadId);
    if (isNaN(leadId)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const items = await leadProducts.listForLead(leadId);
    res.json({ success: true, data: items });
  } catch (err) { next(err); }
}

export async function addLeadProduct(req, res, next) {
  try {
    const leadId = parseInt(req.params.id);
    await exigirQueSeaSuyo(req, leadId);
    if (isNaN(leadId)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const { product_id, responsable_id, notas } = req.body || {};
    const result = await leadProducts.addProduct({
      leadId, productId: parseInt(product_id),
      responsableId: responsable_id ? parseInt(responsable_id) : null,
      notas: notas || null,
      addedByUserId: req.user.userId,
      addedVia: 'manual',
    });
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function updateLeadProduct(req, res, next) {
  try {
    const leadId = parseInt(req.params.id);
    await exigirQueSeaSuyo(req, leadId);
    const leadProductId = parseInt(req.params.lpId);
    if (isNaN(leadId) || isNaN(leadProductId)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const result = await leadProducts.updateProduct({
      leadProductId, leadId, fields: req.body || {}, userId: req.user.userId,
    });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function removeLeadProduct(req, res, next) {
  try {
    const leadId = parseInt(req.params.id);
    await exigirQueSeaSuyo(req, leadId);
    const leadProductId = parseInt(req.params.lpId);
    if (isNaN(leadId) || isNaN(leadProductId)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const result = await leadProducts.removeProduct({ leadProductId, leadId });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}
