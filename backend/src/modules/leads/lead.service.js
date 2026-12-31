import { AppError } from '../../shared/utils/AppError.js';
import * as leadModel from './lead.model.js';
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { normalizePhone } from '../../shared/utils/normalizePhone.js';
import { notifyAdmins } from '../notifications/notifications.service.js';
import * as dupQueue from './dup-queue.service.js';
import * as leadProducts from './lead-products.service.js';
import { CANAL_META_WHATSAPP, afinarWhatsappDeMeta, deducirCanal, clicsDelOrigen, utmsDeLaDireccion, navegadorDelAlta, limpiarFbp, direccionConRastro } from './canal.js';
import { resolverPrograma } from './programa.js';
// La campaña, el conjunto y el anuncio de Meta de cada prospecto (puerta 8, #487; gemela de CRM#806).
import { idsMetaDelEnvio, resolverOrigenMeta, guardarOrigenMeta, completarOrigen } from './origen-meta.js';
// La formación de quien entra sin ella (#1241, gemela de CRM#1625).
import { deducirFormacion } from './formacion-deducida.js';
import { planificarPasosDeLead, ajustarPaso } from '../proceso/proceso.model.js';
import { cruzarConPulsacion } from '../widget/widget.pulsaciones.js';
import { avisarGestoraDelLeadNuevo } from './aviso-gestora.js';
import { alEntrarProspecto } from '../automatizaciones/automatizaciones.service.js';
import { alcanceComercial, dentroDelAlcance, ROLES_DE_TUTOR, esRolDeGestora } from '../../shared/utils/roles.js';

// Dispara secuencias de email activas. STUB v1 mientras email-sequences no este portado.
async function triggerSequences(_triggerEvent, _leadId, _projectId) {
  return;
}

// ============================================================
// DETECCION DE CANAL
// ============================================================
//
// La regla vive en ./canal.js (#48): una sola para el alta de un prospecto y
// para el script que la aplica hacia atrás. Aquí solo se llama.

/**
 * Saca las UTM de dentro de la propia direccion.
 *
 * Make manda la pagina donde la persona dejo sus datos, y esa direccion YA trae
 * las UTM pegadas — es como llegan de Meta:
 *
 *   .../curso-de-coaching-familiar/?fbclid=...&utm_source=fb&utm_medium=paid
 *      &utm_campaign=120244428100730715&utm_content=...&utm_term=...
 *
 * El CRM guardaba esa direccion entera y no la leia, asi que un lead de Meta se
 * quedaba en «directo» teniendo `utm_source=fb` delante. Pedirle a Make que las
 * mande otra vez aparte seria mandar dos veces el mismo dato y confiar en que
 * nadie se olvide de una.
 *
 * Lo que venga suelto en el cuerpo MANDA sobre lo que diga la direccion: si
 * alguien se molesto en mapearlo a mano, sabra por que.
 *
 * Recortadas a su columna de `lead_utms` (canal.js): la validación del webhook
 * solo mira los campos sueltos, no lo que viene dentro de la dirección, y un
 * `utm_content` de más de 255 tumbaba el alta entera (#48, revisión de Diego).
 */
const utmsDeLaUrl = (url) => utmsDeLaDireccion(url);

// ============================================================
// WEBHOOK (publico, autenticado por API key)
// ============================================================

export async function processWebhook(slug, apiKey, leadData) {
  const project = await leadModel.findProjectBySlug(slug);
  if (!project) throw new AppError('Proyecto no encontrado', 404, 'PROJECT_NOT_FOUND');
  if (project.webhook_api_key !== apiKey) throw new AppError('API key no válida', 401, 'INVALID_API_KEY');
  return _createLeadCore(project, leadData);
}

// Entrypoint para webhooks externos que YA validaron su propio secret
// (ej. Make webhooks, Meta Lead Ads). Reutiliza toda la lógica de
// dedupe/spam/round-robin sin requerir el webhook_api_key del proyecto.
export async function createFromExternalWebhook(projectId, leadData, _opts = {}) {
  const { rows } = await query(
    `SELECT id, nombre, slug, webhook_api_key FROM projects WHERE id = $1 AND active = true`,
    [projectId]
  );
  const project = rows[0];
  if (!project) throw new AppError('Proyecto no encontrado o inactivo', 404, 'PROJECT_NOT_FOUND');
  return _createLeadCore(project, leadData);
}

async function _createLeadCore(project, leadData) {
  // Las UTM, sacadas de la propia direccion si no vinieron sueltas.
  //
  // Va AQUI y no en processWebhook porque hay dos puertas de entrada y por la
  // otra —la de Make, `createFromExternalWebhook`— entran casi todos. Ponerlo en
  // una sola dejaba fuera justo el camino que importa: el lead #3417 de ISAEG
  // llego con `utm_source=fb` dentro de la direccion y se guardo como «directo».
  //
  // Este es el sitio por el que pasan las dos.
  //
  // La página también puede llegar como `page_url` (Elementor, Make): sin
  // `landing_url`, se usa esa. De ella salen el canal, el producto y el país (#221).
  if (!leadData.landing_url && typeof leadData.page_url === 'string' && leadData.page_url.trim()) {
    leadData.landing_url = leadData.page_url.trim();
  }
  // Si cambió de página antes de pedir información, los datos del anuncio están en la anterior.
  const entrada = direccionConRastro(leadData.landing_url, leadData.referrer);
  const paraElOrigen = () => ({ ...leadData, landing_url: entrada });
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
    if (!leadData[k]) {
      const deLaUrl = utmsDeLaUrl(entrada);
      if (deLaUrl[k]) leadData[k] = deLaUrl[k];
    }
  }
  // De qué campaña, conjunto y anuncio de Meta viene (puerta 8, #487). Solo
  // lee; si falla, el prospecto entra igual, sin ese dato.
  let origenMeta = null;
  try {
    origenMeta = await resolverOrigenMeta(project.id, paraElOrigen());
  } catch (err) {
    logger.warn({ err: err.message, projectId: project.id }, 'origen de Meta: no se pudo resolver');
  }

  // Idempotency: si Make reintenta con el mismo key dentro de 24h, devolvemos
  // el lead que ya creamos en lugar de duplicar.
  if (leadData.idempotency_key) {
    const existing = await leadModel.findLeadByIdempotencyKey(project.id, leadData.idempotency_key);
    if (existing) {
      return {
        lead_id: existing.id,
        responsable_id: existing.responsable_id,
        duplicado: false,
        reincidente: false,
        canal: null,
        idempotent_replay: true,
      };
    }
  }

  // El mismo envío de un formulario instantáneo de Meta, entregado otra vez (Make
  // reintenta, o dos escenarios escuchan el mismo formulario): no es un prospecto
  // nuevo ni un duplicado. Si la persona rellena otro, su `leadgen_id` es distinto
  // y sigue el camino normal.
  const envioDeMeta = idsMetaDelEnvio(leadData).explicitos.lead;
  if (envioDeMeta) {
    let yaEntro = null;
    try {
      yaEntro = await leadModel.findLeadByMetaLeadId(project.id, envioDeMeta);
    } catch (err) {
      logger.warn({ err: err.message, projectId: project.id }, 'envío de Meta: no se pudo mirar si ya había entrado');
    }
    if (yaEntro) {
      logger.info({ leadId: yaEntro.id, projectId: project.id }, 'envío de Meta repetido: ya había entrado');
      return {
        lead_id: yaEntro.id,
        responsable_id: yaEntro.responsable_id,
        duplicado: false,
        reincidente: false,
        canal: null,
        idempotent_replay: true,
      };
    }
  }

  // Resolver producto: id > sku > nombre > landing_url (slug) > nada.
  // El SKU es clave en multi-sitio (mismo catálogo, nombres distintos por idioma).
  // landing_url (slug) cubre el caso de subdominios espejo donde el form NO
  // manda SKU explícito pero la URL termina en el slug del producto.
  // Si entra por una web de catálogo con su país (ie.iseie.com, fr.iseie.com;
  // migración 355), primero se busca en SU catálogo: `programa.js`.
  const programa = await resolverPrograma(project.id, leadData);
  let productoInteresId = programa?.id || null;
  // Y si no vino ninguna, se deduce (#1241, gemela de CRM#1625): la asociada a su
  // publicidad de Meta (puerta 8), el nombre de su conjunto, la ficha por la que
  // entró o su primer WhatsApp (`formacion-deducida.js`). Aquí y no solo en el alta
  // porque hace falta ya para saber si es reincidente. `null` = se miró y no hay.
  let formacionDeducida;
  if (!productoInteresId) {
    try {
      formacionDeducida = await deducirFormacion(project.id, {
        origenMeta,
        landingUrl: leadData.landing_url || null,
        utms: leadData,
        customFields: leadData.custom_fields || null,
        notas: leadData.notas || leadData.message || null,
        telefono: leadData.telefono || null,
      });
      if (formacionDeducida) productoInteresId = formacionDeducida.productId;
    } catch (err) {
      logger.warn({ err: err.message, projectId: project.id }, 'formación deducida: no se pudo mirar');
    }
  }

  // Resolver responsable forzado (Make decide): id directo > email > nombre.
  // El nombre se resuelve dentro del proyecto (case-insensitive, primera palabra
  // del nombre completo del user). Así Make puede mandar "Dayana" o "Ana" sin
  // tener que conocer los emails.
  let forcedResponsableId = leadData.responsable_id || null;
  if (!forcedResponsableId && leadData.responsable_email) {
    const user = await leadModel.findUserByEmail(leadData.responsable_email);
    if (user && user.active) forcedResponsableId = user.id;
  }
  if (!forcedResponsableId && leadData.responsable_nombre) {
    const user = await leadModel.findProjectUserByName(leadData.responsable_nombre, project.id);
    if (user) forcedResponsableId = user.id;
  }

  // Detección de SPAM recurrente: si este email ya fue marcado como spam en este
  // proyecto, el nuevo lead nace ya marcado como spam (queda fuera de listas y
  // round-robin). Devolvemos un flag para que el llamante sepa que ocurrió.
  const spamHistory = leadData.email ? await leadModel.findSpamMatch(leadData.email, project.id) : null;

  // Detectar duplicado por email O por teléfono normalizado (cualquiera basta).
  const telNormWebhook = normalizePhone(leadData.telefono);
  const duplicate = (leadData.email || telNormWebhook || leadData.whatsapp_usuario)
    ? await leadModel.findDuplicateByEmailOrPhone(
        leadData.email, telNormWebhook, project.id, leadData.whatsapp_usuario || null)
    : null;
  const duplicadoDe = duplicate ? duplicate.id : null;

  // Reincidente = mismo proyecto + mismo producto que duplicado
  const reincidente = !!(
    duplicate &&
    productoInteresId &&
    duplicate.producto_interes_id === productoInteresId
  );

  // Canal: override de Make > deteccion automatica por UTMs.
  //
  // Se declara AQUI y no mas abajo porque el burst-merge de justo debajo lo
  // devuelve, y `const` no se puede leer antes de su linea: daba
  // `ReferenceError: Cannot access 'canalDetectado' before initialization`, o
  // sea un 500 cada vez que entraba esa rama.
  const canalDeducido = deducirCanal({
    utm_source: leadData.utm_source,
    utm_medium: leadData.utm_medium,
    referrer: leadData.referrer,
    landing_url: entrada,
    gclid: leadData.gclid,
    fbclid: leadData.fbclid,
    ttclid: leadData.ttclid,
  });
  // Con un anuncio, un conjunto o una campaña de Meta reconocidos, no es «directo»
  // (un formulario instantáneo de Meta llega por Make sin UTM ni dirección).
  const canalDetectado = afinarWhatsappDeMeta(
    leadData.canal || (origenMeta && canalDeducido === 'directo' ? 'meta_ads' : canalDeducido),
    { ...leadData, origenMeta }
  );

  // Burst-merge: si el MISMO email/tel pide el MISMO producto en una ventana
  // corta (default 2min), no creamos un lead nuevo — sumamos una interacción
  // al lead original. Esto agrupa los rebotes de Make / form duplicados y
  // mantiene limpia la cola del gestor.
  const BURST_WINDOW_S = parseInt(process.env.LEAD_BURST_WINDOW_SECONDS || '120', 10);
  if (duplicate && reincidente && BURST_WINDOW_S > 0) {
    const dupAgeS = (Date.now() - new Date(duplicate.created_at).getTime()) / 1000;
    if (dupAgeS <= BURST_WINDOW_S) {
      const msg = leadData.notas || leadData.message || null;
      const msgTag = msg ? ` — mensaje: "${String(msg).substring(0, 200)}"` : '';
      const utmTag = leadData.utm_source ? ` · utm_source=${leadData.utm_source}` : '';
      const text = `🔁 Re-envío del mismo formulario (mismo producto) detectado por webhook · hace ${Math.round(dupAgeS)}s${msgTag}${utmTag}`;
      leadModel.createInteraction(duplicate.id, 'nota', text, null, null)
        .catch((err) => logger.warn({ err: err.message, leadId: duplicate.id }, 'No se pudo registrar burst-merge interaction'));
      logger.info({ leadId: duplicate.id, dupAgeS, window: BURST_WINDOW_S, project: project.id }, 'lead burst-merged into existing');
      // El segundo envío puede traer el anuncio que al primero le faltaba.
      await completarOrigen(project.id, duplicate.id, { ...paraElOrigen(), canal: leadData.canal || null });
      return {
        lead_id: duplicate.id,
        responsable_id: duplicate.responsable_id || null,
        assignment_source: 'burst_merged',
        duplicado: true,
        reincidente: true,
        burst_merged: true,
        canal: canalDetectado,
      };
    }
  }

  // Propuesto (cross-sell) = ya existe un lead CONVERTIDO del mismo email
  // y este nuevo pregunta por OTRO producto. Es una oportunidad calificada.
  const converted = leadData.email
    ? await leadModel.findConvertedByEmail(leadData.email, project.id)
    : null;
  const esPropuesto = !!(
    converted &&
    productoInteresId &&
    converted.producto_interes_id !== productoInteresId
  );
  const propuestoDe = esPropuesto ? converted.id : null;

  // Si es spam recurrente, no malgastamos un slot del round-robin.
  // Forzamos responsable null pasandolo como flag y luego lo soft-deleteamos.
  const skipAssign = !!spamHistory;

  // Crear lead con round-robin (o asignacion forzada si forcedResponsableId)
  const lead = await leadModel.createLeadWithRoundRobin({
    projectId: project.id,
    nombre: leadData.nombre,
    email: leadData.email || null,
    telefono: normalizePhone(leadData.telefono),
    whatsappUsuario: leadData.whatsapp_usuario || null,
    productoInteresId,
    notas: leadData.notas || null,
    landingUrl: leadData.landing_url || null,
    duplicadoDe,
    reincidente,
    esPropuesto,
    propuestoDe,
    forcedResponsableId: skipAssign ? null : forcedResponsableId,
    // Si ya tiene ficha aquí, para su gestora (14/12): ver createLeadWithRoundRobin.
    preferirGestoraDelDuplicado: true,
    skipRoundRobin: skipAssign,
    idempotencyKey: leadData.idempotency_key || null,
    customFields: leadData.custom_fields || null,
    // Ya deducida arriba (o `null`: se miró y no hay): el alta no la repite.
    formacionDeducida: formacionDeducida ?? null,
    utms: {
      utm_source: leadData.utm_source || null,
      utm_medium: leadData.utm_medium || null,
      utm_campaign: leadData.utm_campaign || null,
      utm_content: leadData.utm_content || null,
      utm_term: leadData.utm_term || null,
      landing_url: leadData.landing_url || null,
      referrer: leadData.referrer || null,
      ...clicsDelOrigen(paraElOrigen()),
      ctwa_clid: leadData.ctwa_clid || null,
      // IP, navegador y _fbp, para Meta (CRM#1571).
      ...navegadorDelAlta(leadData),
      fbp: limpiarFbp(leadData.fbp),
      canal_detectado: canalDetectado,
    },
  });

  // El origen de Meta, aparte del alta (puerta 8): si la columna no está o algo
  // falla, el prospecto ya ha entrado y se completa en la siguiente sincronización.
  if (origenMeta) {
    try {
      await guardarOrigenMeta(lead.id, origenMeta, { canal: canalDetectado });
    } catch (err) {
      logger.warn({ err: err.message, leadId: lead.id }, 'origen de Meta: no se pudo guardar');
    }
  }

  // Si es spam recurrente, lo marcamos como eliminado automaticamente con
  // motivo 'spam' (auditoria) y NO disparamos secuencias ni notificaciones.
  if (skipAssign) {
    await leadModel.softDeleteLead(lead.id, {
      reason: 'spam',
      motivo: `Auto: email ya marcado como spam previamente (lead #${spamHistory.id})`,
      userId: null,
    });
    return {
      lead_id: lead.id,
      responsable_id: null,
      assignment_source: 'spam_skipped',
      duplicado: !!duplicadoDe,
      reincidente: false,
      spam_recurrente: true,
      spam_previous_lead_id: spamHistory.id,
      canal: canalDetectado,
    };
  }

  // La agenda de esta persona: sus pasos del proceso comercial, con la fecha
  // contada desde que entro (#89 · #90).
  //
  // Se AWAITA a proposito, no como el correo: son cuatro filas de una sola
  // consulta, y si se dispara y se olvida, un fallo deja al prospecto sin
  // agenda y nadie se entera hasta que no aparece en la cola de nadie.
  //
  // Y va envuelto: que la planificacion falle NO puede tumbar el alta de un
  // lead. Sin agenda se puede trabajar —se replanifica—, sin lead no.
  try {
    await planificarPasosDeLead(lead.id);
  } catch (err) {
    logger.warn({ err: err.message, leadId: lead.id }, 'No se pudo planificar la agenda del prospecto');
  }

  // Disparar email sequences con trigger lead_created (async)
  triggerSequences('lead_created', lead.id, project.id);

  // Trazabilidad de duplicado por webhook (admin lo verá en el filtro).
  if (duplicadoDe) {
    const reincidenteTag = reincidente ? ' [REINCIDENTE — mismo producto]' : '';
    Promise.all([
      leadModel.createInteraction(lead.id, 'nota', `🔁 Marcado como duplicado del lead #${duplicadoDe}${reincidenteTag} — entrada por webhook.`, null, null),
      leadModel.createInteraction(duplicadoDe, 'nota', `📌 Llegó un nuevo lead duplicado #${lead.id} (${lead.nombre || 'sin nombre'}) por webhook.${reincidenteTag}`, null, null),
    ]).catch((err) => logger.warn({ err: err.message, leadId: lead.id, duplicadoDe }, 'No se pudo registrar interaction de duplicado webhook'));

    // #13: encolar para revisión de admin (no bloquea Make — fire-and-forget)
    dupQueue.enqueue({
      leadId: lead.id,
      originalLeadId: duplicadoDe,
      projectId: project.id,
      matchByEmail: !!(duplicate && duplicate.match_by_email),
      matchByPhone: !!(duplicate && duplicate.match_by_phone),
      source: 'webhook',
      leadName: lead.nombre,
    });

    // #18: si el duplicado pidió OTRO producto, añadirlo al lead original como secundario.
    // Esto permite al admin ver "este cliente ya pidió esto + ahora también esto otro" en una sola ficha.
    if (productoInteresId && duplicate && duplicate.producto_interes_id !== productoInteresId) {
      leadProducts.autoAddFromReincidente({
        originalLeadId: duplicadoDe,
        newProductId: productoInteresId,
        newLeadId: lead.id,
        addedByUserId: null,
      });
    }
  }

  // La campana y el correo a su gestora salen de `aviso-gestora.js`, el mismo
  // sitio que usan el webhook de formularios y el de token (gemela de MultiCRM,
  // revisión del reparto 18/11). Antes aquí solo salía el correo.
  avisarGestoraDelLeadNuevo({ lead, proyecto: project, canal: canalDetectado });
  // Y las reglas propias del campus, si tiene alguna puesta (CRM#1714).
  alEntrarProspecto(lead.id);

  return {
    lead_id: lead.id,
    responsable_id: lead.responsableId,
    assignment_source: lead.assignmentSource,  // 'webhook' (Make decidió) o 'round_robin'
    duplicado: !!duplicadoDe,
    duplicado_de: duplicadoDe,
    reincidente,
    canal: canalDetectado,
  };
}

// ============================================================
// SOFT DELETE (superadmin)
// ============================================================

export async function softDelete(leadId, { reason, motivo, userId }) {
  const validReasons = ['spam', 'test', 'duplicado_manual', 'otro'];
  if (!validReasons.includes(reason)) {
    throw new AppError('reason no válido (spam, test, duplicado_manual, otro)', 400, 'INVALID_REASON');
  }
  // Lookup datos antes del delete para incluirlos en la notif (deleted_at filtra después).
  const leadRow = await leadModel.findByIdLight(leadId);
  const { rows: leadFull } = await query(`SELECT nombre, email, telefono FROM leads WHERE id = $1`, [leadId]);
  const leadInfo = leadFull[0] || {};
  const result = await leadModel.softDeleteLead(leadId, { reason, motivo, userId });
  if (!result) throw new AppError('Lead no encontrado o ya eliminado', 404, 'LEAD_NOT_FOUND');

  // Registrar como interacción para trazabilidad en el feed (aparte de notif).
  // Iconos varían según reason — facilitan lectura rápida del timeline.
  if (motivo && motivo.trim()) {
    const icon = reason === 'spam' ? '🛑' : reason === 'duplicado_manual' ? '🔁' : reason === 'test' ? '🧪' : '🗑️';
    const label = reason === 'spam' ? 'Marcado spam' : reason === 'duplicado_manual' ? 'Duplicado manual' : reason === 'test' ? 'Lead de prueba' : 'Eliminado';
    try {
      await leadModel.createInteraction(leadId, 'nota', `${icon} ${label} · ${motivo.trim()}`, userId, null);
    } catch (_) { /* no crítico */ }
  }

  // Notif admin/superadmin (#16)
  notifyAdmins({
    type: 'lead_deleted',
    title: `Lead #${leadId} eliminado`,
    message: `${leadInfo.nombre || '—'} (${leadInfo.email || leadInfo.telefono || '—'}) — motivo: ${reason}${motivo ? ' · ' + motivo : ''}`,
    link_path: `/leads/papelera`,
    metadata: { lead_id: leadId, reason, motivo, project_id: leadRow?.project_id },
    triggered_by_user_id: userId || null,
  });

  return result;
}

export async function restore(leadId) {
  const result = await leadModel.restoreLead(leadId);
  if (!result) throw new AppError('Lead no encontrado', 404, 'LEAD_NOT_FOUND');
  return result;
}

// Historial de compra del email del lead: todas las conversiones previas en el proyecto.
// Util para mostrar en la ficha cuando el lead es "propuesto" (cross-sell).
export async function getPurchaseHistory(leadId) {
  const { rows } = await query(`SELECT email, project_id FROM leads WHERE id = $1`, [leadId]);
  if (!rows[0]?.email) return [];
  return await leadModel.findPurchaseHistory(rows[0].email, rows[0].project_id);
}

// ============================================================
// LISTADO + DETALLE
// ============================================================

export async function list(filters) {
  const result = await leadModel.findAll(filters);

  // Calcular valor_oportunidad por percentiles del proyecto.
  // - alto:  precio >= percentil 67 (top tercio)
  // - medio: percentil 34-66
  // - bajo:  percentil < 34
  // - n/a:   sin producto matcheado
  // Calculamos contra TODO el catálogo de productos del proyecto del lead.
  // Cache por proyecto para no recalcular en cada fila.
  // v1: `products.precio` no existe; todos los leads salen con producto_precio=NULL.
  // Skip todo el cálculo de oportunidad. Cuando se porte products extendido,
  // quitar el early-return.
  if (!result.leads.some((l) => l.producto_precio != null)) {
    for (const lead of result.leads) {
      lead.valor_oportunidad = 'sin_producto';
      lead.valor_oportunidad_score = 0;
    }
    return result;
  }

  const projectThresholdsCache = new Map();
  async function getThresholds(projectId) {
    if (projectThresholdsCache.has(projectId)) return projectThresholdsCache.get(projectId);
    try {
      const { rows } = await query(
        `SELECT
           PERCENTILE_CONT(0.34) WITHIN GROUP (ORDER BY precio) AS p34,
           PERCENTILE_CONT(0.67) WITHIN GROUP (ORDER BY precio) AS p67
         FROM products
         WHERE project_id = $1 AND active = true AND precio IS NOT NULL AND precio > 0`,
        [projectId]
      );
      const t = rows[0] && rows[0].p34 != null
        ? { p34: Number(rows[0].p34), p67: Number(rows[0].p67) }
        : { p34: 100, p67: 500 }; // fallback genérico
      projectThresholdsCache.set(projectId, t);
      return t;
    } catch (_) {
      const fallback = { p34: 100, p67: 500 };
      projectThresholdsCache.set(projectId, fallback);
      return fallback;
    }
  }
  for (const lead of result.leads) {
    if (lead.producto_precio == null) {
      lead.valor_oportunidad = 'sin_producto';
      lead.valor_oportunidad_score = 0;
      continue;
    }
    const t = await getThresholds(lead.project_id);
    const p = Number(lead.producto_precio);
    if (p >= t.p67) lead.valor_oportunidad = 'alto';
    else if (p >= t.p34) lead.valor_oportunidad = 'medio';
    else lead.valor_oportunidad = 'bajo';
    lead.valor_oportunidad_score = p;
  }
  return result;
}

export async function getById(id) {
  const lead = await leadModel.findById(id);
  if (!lead) throw new AppError('Lead no encontrado', 404, 'LEAD_NOT_FOUND');
  return lead;
}

export async function getStats(projectId, opts = {}) {
  return await leadModel.getStats(projectId, opts);
}

export async function getTodaySummary(ctx) {
  return await leadModel.getTodaySummary(ctx);
}

// ============================================================
// OPERACIONES
// ============================================================

export async function changeStatus(leadId, newStatus, motivo, userId, opts = {}) {
  const lead = await leadModel.findByIdLight(leadId);
  if (!lead) throw new AppError('Lead no encontrado', 404, 'LEAD_NOT_FOUND');
  if (lead.status === newStatus) throw new AppError('El lead ya tiene ese status', 400, 'SAME_STATUS');

  await leadModel.updateStatus(leadId, newStatus, lead.status, userId);

  // Cuando se marca como NO INTERESADO con motivo: guardar también una nota
  // en interacciones para que el motivo quede en el feed del lead (no solo en
  // status_history). El equipo necesita trazabilidad rápida del por qué.
  if (newStatus === 'no_interesado' && motivo && motivo.trim()) {
    try {
      await leadModel.createInteraction(leadId, 'nota', `❌ No interesado · ${motivo.trim()}`, userId, null);
    } catch (err) {
      logger.warn({ err: err.message, leadId }, 'No se pudo registrar interaction de no_interesado');
    }
  }

  // Disparar email sequences con trigger status_changed (async)
  triggerSequences('status_changed', leadId, lead.project_id);

  // «¿POR QUE HAS DESISTIDO?» (#169): YA NO SALE AL DESCARTAR. Diego, 09/10:
  // «mandarlo solamente a los 7 días que no haya interacción». Lo manda solo
  // `feedbackDia7Scheduler`, cuando la persona lleva 7 días sin ninguna.

  return { previous: lead.status, current: newStatus };
}

/**
 * El texto que pone la cola cuando se pulsa «Contactado, al siguiente» sin
 * escribir nada (ColaDelDiaPage y SeguimientoPage).
 *
 * Diego, 29/10: a las gestoras «se les ponen interacciones sin ellas ponerlas».
 * Salían por dos caminos: la gestora escribía su nota en la ficha y luego
 * pulsaba el botón para pasar a la siguiente —una «llamada» que nunca hizo—, y
 * ráfagas de 20 a 40 en unos segundos, una cada 0,2–0,4 s, con el botón
 * repetido. Se mira aquí y no solo en la pantalla porque el navegador puede
 * tener guardada la versión de antes.
 */
export const NOTA_DE_LA_COLA = /^(Contacto del seguimiento \d+|Seguimiento de fin de mes)$/;

async function contactoDeLaColaSobra(leadId, userId) {
  const { rows } = await query(
    `SELECT
       (SELECT id FROM lead_interactions
         WHERE lead_id = $1 AND created_by = $2
           AND created_at > NOW() - INTERVAL '12 hours'
           AND nota NOT LIKE 'Copiado el mensaje%'
         ORDER BY created_at DESC LIMIT 1) AS ya_apuntado,
       EXISTS (SELECT 1 FROM lead_interactions
         WHERE created_by = $2 AND created_at > NOW() - INTERVAL '2 seconds'
           AND nota ~ '^(Contacto del seguimiento [0-9]+|Seguimiento de fin de mes)$') AS rafaga`,
    [leadId, userId]
  );
  return rows[0] || {};
}

/**
 * «Contactar» en la cola del día cierra el paso que la cola enseñaba (#212,
 * gemela de diego-landaeta/CRM#259).
 *
 * Diego, 07/10: «si en la cola del día hice el seguimiento 3 y le doy a
 * contactar, se guarda pero aún se mantiene, y la checklist no lo guarda. Si lo
 * hago luego en la checklist, sí sale». Pasaba porque la cola solo apuntaba el
 * contacto y dejaba que la regla de los contactos (pasoCerrado.js) dedujera el
 * paso. Esa regla cierra UN paso por día de contacto: si esa mañana ya se había
 * hablado con la persona, el seguimiento 3 se quedaba abierto y la persona
 * volvía a la cola. Y la checklist, que desde el 09/10 es manual, lo enseñaba
 * «por hacer» siempre (617 de los 632 «Contactar» de la cola en producción).
 *
 * Ahora el paso se marca hecho por el MISMO camino que la checklist
 * (`ajustarPaso`, que recoloca los que quedan). Solo un paso de esta persona y
 * que siga pendiente: un id de otra persona o uno ya hecho no se tocan.
 */
async function marcarPasoDeLaCola(leadId, pasoId, userId) {
  const { rows } = await query(
    `SELECT id FROM lead_steps WHERE id = $1 AND lead_id = $2 AND estado = 'pendiente'`,
    [pasoId, leadId]);
  if (!rows[0]) return null;
  return ajustarPaso(pasoId, { estado: 'hecho' }, userId);
}

export async function addInteraction(leadId, tipo, nota, userId, fecha, { pasoId = null } = {}) {
  const lead = await leadModel.findByIdLight(leadId);
  if (!lead) throw new AppError('Lead no encontrado', 404, 'LEAD_NOT_FOUND');

  // Una nota interna no es haber hablado con nadie: no cierra ningún paso.
  const cierraPaso = pasoId && tipo !== 'nota';

  if (NOTA_DE_LA_COLA.test(nota || '')) {
    const { ya_apuntado, rafaga } = await contactoDeLaColaSobra(leadId, userId);
    if (rafaga) {
      throw new AppError('Más despacio: un contacto por persona. Este no se ha apuntado.', 429, 'DEMASIADO_RAPIDO');
    }
    // Ya apuntó algo suyo en esta persona: no se crea otro contacto, pero el
    // paso que la cola enseñaba sí se cierra; si no, volvía a salir (#212).
    if (ya_apuntado) {
      const r = { id: ya_apuntado, lead_id: leadId, ya_apuntado: true };
      if (!cierraPaso) return r;
      const paso = await marcarPasoDeLaCola(leadId, pasoId, userId);
      return { ...r, paso_hecho: paso ? paso.id : null };
    }
  }

  // Con el paso de la cola lo marca `marcarPasoDeLaCola`; sin él, el contacto
  // tacha solo el que toca (tacharPaso.js).
  const interaccion = cierraPaso
    ? await leadModel.createInteraction(leadId, tipo, nota, userId, fecha, { tachar: false })
    : await leadModel.createInteraction(leadId, tipo, nota, userId, fecha);
  if (!cierraPaso) return interaccion;

  // Si falla, el contacto se queda apuntado; el paso se puede marcar en la ficha.
  const pasoHecho = await marcarPasoDeLaCola(leadId, pasoId, userId).catch((err) => {
    logger.warn({ err: err.message, leadId, pasoId }, 'No se pudo marcar el paso de la cola');
    return null;
  });
  return { ...interaccion, paso_hecho: pasoHecho ? pasoHecho.id : null };
}

// Edición de una interacción existente. Gestor solo puede editar las suyas;
// admin/superadmin pueden editar cualquiera. Útil para corregir notas/fecha
// que se grabaron mal sin tener que borrar y re-crear.
export async function updateInteractionFn(leadId, interactionId, fields, requestUser) {
  const interaction = await leadModel.findInteractionById(interactionId);
  if (!interaction) throw new AppError('Interacción no encontrada', 404, 'INTERACTION_NOT_FOUND');
  if (interaction.lead_id !== leadId) throw new AppError('Interacción no pertenece al lead', 400, 'WRONG_LEAD');
  // Las suyas; con equipo (09/11/2026), también las de sus gestoras.
  if (!dentroDelAlcance(await alcanceComercial(requestUser), interaction.created_by)) {
    throw new AppError('No tienes permiso para editar esta interacción', 403, 'FORBIDDEN');
  }
  const updated = await leadModel.updateInteraction(interactionId, fields);
  if (!updated) throw new AppError('Sin cambios', 400, 'NO_FIELDS');
  return updated;
}

export async function deleteInteractionFn(leadId, interactionId, requestUser) {
  const interaction = await leadModel.findInteractionById(interactionId);
  if (!interaction) throw new AppError('Interacción no encontrada', 404, 'INTERACTION_NOT_FOUND');
  if (interaction.lead_id !== leadId) throw new AppError('Interacción no pertenece al lead', 400, 'WRONG_LEAD');
  if (!dentroDelAlcance(await alcanceComercial(requestUser), interaction.created_by)) {
    throw new AppError('No tienes permiso para eliminar esta interacción', 403, 'FORBIDDEN');
  }
  await leadModel.deleteInteraction(interactionId);
  return { deleted: true };
}

export async function addReminder(leadId, fechaRecordatorio, nota, userId) {
  const lead = await leadModel.findByIdLight(leadId);
  if (!lead) throw new AppError('Lead no encontrado', 404, 'LEAD_NOT_FOUND');

  return await leadModel.createReminder(leadId, fechaRecordatorio, nota, userId);
}

export async function markReminderComplete(reminderId, userId = null) {
  await leadModel.completeReminder(reminderId, userId);
  return { message: 'Recordatorio completado' };
}

export async function reassign(leadId, newResponsableId, userId) {
  const lead = await leadModel.findByIdLight(leadId);
  if (!lead) throw new AppError('Lead no encontrado', 404, 'LEAD_NOT_FOUND');

  // Ni profesores ni quien lleva las colaboraciones. Se comprueba AQUI y no solo
  // escondiendolos del desplegable: quien no sale en una lista sigue teniendo un
  // numero, y basta con mandarlo a mano para colarlo. Y un prospecto en la
  // bandeja de alguien que no atiende prospectos no lo llama nadie.
  const { rows: destino } = await query(
    `SELECT nombre, role, COALESCE(gestor_colaboraciones, false) AS colaboraciones
       FROM users WHERE id = $1 AND active = true AND NOT ya_no_trabaja_aqui`, [newResponsableId]);
  if (!destino.length) throw new AppError('Esa persona no existe, está desactivada o ya no trabaja aquí', 400, 'DESTINO_INVALIDO');
  const quien = destino[0];
  // El tutor redactor (CRM#708) tampoco lleva prospectos.
  if (ROLES_DE_TUTOR.includes(quien.role)) {
    throw new AppError(`${destino[0].nombre} es profesor: no lleva prospectos`, 400, 'NO_ATIENDE_PROSPECTOS');
  }
  if (destino[0].colaboraciones) {
    throw new AppError(`${destino[0].nombre} lleva las colaboraciones de los profesores: no atiende prospectos`, 400, 'NO_ATIENDE_PROSPECTOS');
  }

  const prevResponsableId = lead.responsable_id || null;
  await leadModel.reassignLead(leadId, newResponsableId);
  await leadModel.updateStatus(leadId, lead.status, lead.status, userId);

  // Registrar en historial: gestor anterior → nuevo gestor, quién lo hizo
  try {
    const { rows } = await query(
      `SELECT id, nombre, email FROM users WHERE id = ANY($1::int[])`,
      [[prevResponsableId, newResponsableId, userId].filter(Boolean)]
    );
    const byId = Object.fromEntries(rows.map((u) => [u.id, u.nombre || u.email]));
    const prevName = prevResponsableId ? (byId[prevResponsableId] || `gestor #${prevResponsableId}`) : 'sin asignar';
    const newName = byId[newResponsableId] || `gestor #${newResponsableId}`;
    const actorName = byId[userId] || 'sistema';
    await leadModel.createInteraction(
      leadId,
      'nota',
      `👤 Reasignado de ${prevName} a ${newName} por ${actorName}.`,
      userId,
      null
    );
  } catch (err) {
    logger.warn({ err: err.message, leadId }, 'No se pudo registrar interaction de reasignación (no crítico)');
  }

  return { message: 'Lead reasignado', responsable_id: newResponsableId };
}

export async function reassignPending(projectId) {
  return await leadModel.reassignPendingRoundRobin(projectId);
}

// Fusiona dos leads (winner + loser). Validaciones de negocio antes de llamar al model.
export async function mergeLeads({ winnerId, loserId, loserIds, comment, userId }) {
  if (!comment || comment.trim().length < 3) {
    throw new AppError('Comentario obligatorio para auditoría', 400, 'COMMENT_REQUIRED');
  }
  try {
    const result = await leadModel.mergeLeads({ winnerId, loserId, loserIds, comment: comment.trim(), userId });
    // Si el loser estaba en cola de revisión, marcarlo como merged.
    // CON AWAIT: sin él, el endpoint podía devolver respuesta antes de que la
    // UPDATE corra, dejando la entrada como 'pending' aunque el merge se hizo.
    for (const id of result.loser_ids) {
      await dupQueue.markMerged(id, userId);
    }
    const cuantas = result.loser_ids.length;
    // Notif admin/superadmin (visibilidad operativa, como en softDelete)
    notifyAdmins({
      type: 'lead_merged',
      title: cuantas > 1
        ? `Fusión: ${cuantas} fichas → #${winnerId}`
        : `Fusión: lead #${result.loser_ids[0]} → #${winnerId}`,
      message: comment.trim(),
      link_path: `/leads/${winnerId}`,
      metadata: { winner_id: winnerId, loser_id: result.loser_ids[0], loser_ids: result.loser_ids },
      triggered_by_user_id: userId || null,
    });
    return result;
  } catch (err) {
    throw new AppError(err.message || 'Error en fusión', 400, 'MERGE_FAILED');
  }
}

// #102 - Las fichas repetidas que YA estan en la base de datos.
//
// La deteccion de siempre corre solo en el instante de crear, con los datos que
// hubiera en ese instante. Si una gestora completa el correo o el telefono
// despues —que es lo normal— las dos fichas se quedan sueltas para siempre.
// Eso paso el 02/09 con Magally Mora: la ficha original no tenia correo cuando
// se creo la segunda, y una hora mas tarde se lo pusieron.
//
// Esto repasa lo que ya hay. Dos fichas caen en el mismo grupo si comparten
// correo, telefono o usuario de WhatsApp, y el grupo se encadena: si A comparte
// el correo con B y B el telefono con C, las tres son la misma persona. De ahi
// salen los grupos de tres y cuatro que hay que poder fusionar de una vez.
export async function listDuplicateGroups({ projectId }) {
  if (!projectId) throw new AppError('project_id requerido', 400, 'MISSING_PROJECT');
  const filas = await leadModel.findDuplicateKeys(projectId);
  if (!filas.length) return { groups: [], total: 0 };

  // Conjuntos disjuntos: cada clave compartida une a todas las fichas que la tienen.
  const padre = new Map();
  const raiz = (x) => {
    while (padre.get(x) !== x) { padre.set(x, padre.get(padre.get(x))); x = padre.get(x); }
    return x;
  };
  const unir = (a, b) => { const ra = raiz(a), rb = raiz(b); if (ra !== rb) padre.set(ra, rb); };
  for (const f of filas) if (!padre.has(f.id)) padre.set(f.id, f.id);

  const porClave = new Map();
  const motivosDe = new Map();
  for (const f of filas) {
    const k = `${f.por}|${f.clave}`;
    if (!porClave.has(k)) porClave.set(k, []);
    porClave.get(k).push(f.id);
    if (!motivosDe.has(f.id)) motivosDe.set(f.id, new Set());
    motivosDe.get(f.id).add(f.por);
  }
  for (const ids of porClave.values()) {
    for (let i = 1; i < ids.length; i++) unir(ids[0], ids[i]);
  }

  const componentes = new Map();
  for (const id of padre.keys()) {
    const r = raiz(id);
    if (!componentes.has(r)) componentes.set(r, []);
    componentes.get(r).push(id);
  }

  const conRepetidas = [...componentes.values()].filter((g) => g.length > 1);
  const fichas = await leadModel.findLeadsForDuplicates(conRepetidas.flat());
  const porId = new Map(fichas.map((l) => [l.id, l]));

  const groups = [];
  for (const ids of conRepetidas) {
    const leads = ids.map((i) => porId.get(i)).filter(Boolean);
    if (leads.length < 2) continue;
    const motivos = new Set();
    for (const i of ids) for (const m of (motivosDe.get(i) || [])) motivos.add(m);
    groups.push({
      key: `g${Math.min(...ids)}`,
      motivos: [...motivos],
      total: leads.length,
      ya_marcado: leads.some((l) => l.lead_duplicado_de),
      con_conversion: leads.filter((l) => Number(l.n_conversiones) > 0).length,
      leads,
    });
  }
  // Primero lo que nadie ha mirado, y dentro de eso los grupos mas grandes.
  groups.sort((a, b) => (a.ya_marcado === b.ya_marcado ? b.total - a.total : (a.ya_marcado ? 1 : -1)));
  return { groups, total: groups.length };
}

// Lookup público: devuelve leads con ese email en el proyecto, sólo metadata
// segura para mostrar a un gestor (sin acceso a contenido sensible).
export async function lookupByEmail(email, projectId) {
  const { rows } = await query(
    `SELECT l.id, l.nombre, l.email, l.status, l.created_at, l.responsable_id,
            u.nombre AS responsable_nombre
     FROM leads l
     LEFT JOIN users u ON u.id = l.responsable_id
     WHERE l.project_id = $1
       AND LOWER(l.email) = $2
       AND l.deleted_at IS NULL
     ORDER BY l.created_at DESC
     LIMIT 5`,
    [projectId, email]
  );
  return rows;
}

// Comprueba duplicado SIN crear nada. Para el confirm dialog del frontend.
// Si gestor consulta, solo busca dentro de leads asignados a él/su proyecto (delegamos seguridad a projectAccess).
export async function checkDuplicate({ project_id, email, telefono, whatsapp_usuario }, requestUser) {
  if (!project_id) throw new AppError('project_id requerido', 400, 'MISSING_PROJECT');
  const telNorm = normalizePhone(telefono);
  const cleanEmail = email ? String(email).toLowerCase().trim() : null;
  const cleanWa = whatsapp_usuario ? String(whatsapp_usuario).trim() : null;
  if (!cleanEmail && !telNorm && !cleanWa) return { duplicate: null };
  const dup = await leadModel.findDuplicateByEmailOrPhone(cleanEmail, telNorm, project_id, cleanWa);
  if (!dup) return { duplicate: null };
  // Entre gestoras se ENSEÑAN los datos del duplicado, sin enmascarar.
  //
  // Es lo que permite decidir si es la misma persona sin tener que preguntarle a
  // nadie. Aqui habia una rama que devolvia una version tapada cuando el
  // duplicado era de otra gestora, y estaba desactivada con `if (false && ...)`
  // — o sea codigo muerto que no se podia ejecutar de ninguna manera, pero que
  // se leia como si el enmascarado siguiera existiendo.
  //
  // Se quita entera. El comportamiento es exactamente el mismo que ya habia; lo
  // que cambia es que ahora se lee lo que de verdad pasa. Si algun dia hay que
  // volver a tapar datos entre gestoras, se escribe de nuevo con su condicion de
  // verdad y su prueba.
  return { duplicate: dup };
}

export async function createManualLead({ project_id, nombre, email, telefono, whatsapp_usuario, producto_interes_id, canal, notas, custom_fields }, opts = {}) {
  const creatorUser = opts.creatorUser || null;
  // Detectar duplicado por email O por teléfono normalizado (cualquiera basta).
  const telNorm = normalizePhone(telefono);
  const duplicate = (email || telNorm || whatsapp_usuario)
    ? await leadModel.findDuplicateByEmailOrPhone(email, telNorm, project_id, whatsapp_usuario || null)
    : null;

  // Dedupe rapido: si el duplicado es del mismo nombre y fue creado en los ultimos 10s,
  // asumimos doble submit y devolvemos el lead existente en vez de crear otro
  if (duplicate && duplicate.nombre === nombre) {
    const age = Date.now() - new Date(duplicate.created_at || duplicate.fecha_solicitud).getTime();
    if (age < 10_000) {
      return {
        lead_id: duplicate.id,
        responsable_id: duplicate.responsable_id,
        duplicado: true,
        reincidente: false,
        deduped: true,
      };
    }
  }

  const duplicadoDe = duplicate ? duplicate.id : null;

  const reincidente = !!(
    duplicate &&
    producto_interes_id &&
    duplicate.producto_interes_id === producto_interes_id
  );

  // Cross-sell: cliente ya convertido pregunta por otro producto
  const converted = email ? await leadModel.findConvertedByEmail(email, project_id) : null;
  const esPropuesto = !!(
    converted &&
    producto_interes_id &&
    converted.producto_interes_id !== producto_interes_id
  );
  const propuestoDe = esPropuesto ? converted.id : null;

  // Si el creador es gestor/admin (no superadmin/soporte), el lead se le asigna
  // a el/ella aunque venga por formulario manual — el round-robin avanza igual,
  // asi que la siguiente asignacion automatica no le vuelve a tocar.
  // Un lead que entra por WhatsApp no es un lead repartido: es una conversacion
  // que ya llego a alguien. Se queda con quien la atiende y NO mueve la rueda,
  // asi que el reparto de los formularios sigue su orden intacto.
  //
  // Diego, 18/09: «si llega por whatsapp no afecta el robin lead».
  //
  // Antes se avanzaba el puntero una posicion sin asignar a nadie, con la idea
  // de que a quien se quedaba el lead no le tocara otro enseguida. Pero el
  // puntero no apunta a ella, apunta a la SIGUIENTE: el turno saltado se lo
  // comia una tercera, que perdia un lead de formulario sin haber recibido
  // nada a cambio. Con 176 leads de WhatsApp en 30 dias, eran 176 turnos
  // saltados a personas que no tenian nada que ver.
  //
  // Esto vale mientras reparta el CRM. Cuando Make decida, manda el
  // responsable en el webhook y este camino ni se usa.
  let forcedResponsableId = null;
  const advanceRoundRobin = false;
  if (creatorUser && (esRolDeGestora(creatorUser.role) || creatorUser.role === 'admin')) {
    forcedResponsableId = creatorUser.userId;
  }

  // SIN DUENO, A PROPOSITO (venta sin gestora).
  //
  // No es lo mismo que no pasarle creador: sin creador el round-robin le encaja
  // el lead a la gestora que toque, y esa persona no ha vendido nada. Aqui se
  // pide expresamente que no sea de nadie.
  if (opts.sinResponsable) {
    forcedResponsableId = null;
  }

  const lead = await leadModel.createLeadWithRoundRobin({
    projectId: project_id,
    nombre,
    email,
    telefono: normalizePhone(telefono),
    whatsappUsuario: whatsapp_usuario || null,
    productoInteresId: producto_interes_id || null,
    notas: notas || null,
    landingUrl: null,
    duplicadoDe,
    reincidente,
    esPropuesto,
    propuestoDe,
    forcedResponsableId,
    skipRoundRobin: Boolean(opts.sinResponsable),
    advanceRoundRobinAnyway: advanceRoundRobin,
    utms: {
      utm_source: null,
      utm_medium: null,
      utm_campaign: null,
      utm_content: null,
      utm_term: null,
      landing_url: null,
      canal_detectado: canal || 'directo',
      // De dónde viene, si lo dice quien llama (p. ej. un link de pago: fuente
      // `link_de_pago`). Solo fuente, medio y campaña.
      ...(opts.utms ? {
        utm_source: opts.utms.utm_source || null,
        utm_medium: opts.utms.utm_medium || null,
        utm_campaign: opts.utms.utm_campaign || null,
      } : {}),
    },
    customFields: custom_fields,
  });

  // Disparar email sequences con trigger lead_created (async)
  triggerSequences('lead_created', lead.id, project_id);

  // Registrar trazabilidad de duplicado en el historial de AMBOS leads, enlazados.
  // El usuario quiere ver claramente que es duplicado de X (y desde el original
  // ver que se creó Y como duplicado).
  if (duplicadoDe) {
    const creatorId = creatorUser?.userId || null;
    const creatorName = creatorUser?.email || creatorUser?.name || 'sistema';
    const reincidenteTag = reincidente ? ' [REINCIDENTE — mismo producto]' : '';
    try {
      await Promise.all([
        leadModel.createInteraction(
          lead.id,
          'nota',
          `🔁 Marcado como duplicado del lead #${duplicadoDe}${reincidenteTag} — creado por ${creatorName} tras confirmar el aviso de duplicado.`,
          creatorId,
          null
        ),
        leadModel.createInteraction(
          duplicadoDe,
          'nota',
          `📌 Se creó un nuevo lead duplicado #${lead.id} (${nombre || 'sin nombre'}) por ${creatorName}.${reincidenteTag}`,
          creatorId,
          null
        ),
      ]);
    } catch (err) {
      logger.warn({ err: err.message, leadId: lead.id, duplicadoDe }, 'No se pudo registrar interaction de duplicado (no crítico)');
    }
  }

  // LA AGENDA DEL PROCESO, TAMBIEN AQUI.
  //
  // Esto faltaba, y se notaba en todo: un prospecto dado de alta desde el boton
  // «Nuevo prospecto» --o por carga masiva, que pasa por aqui-- se quedaba SIN
  // agenda. Sin agenda no sale en la cola del dia, la pestaña «Proceso» esta
  // vacia y Recordatorios dice que no hay nada. Solo la montaba el camino del
  // webhook (`_createLeadCore`), asi que el proceso comercial funcionaba con
  // los leads que entraban solos y no con los que damos de alta nosotros.
  //
  // Diego, 23/09: «sigo registrando un prospecto y aun no pasa eso».
  //
  // Se AWAITA y va envuelto, igual que en el otro camino: son cuatro filas de
  // una consulta, pero que falle la agenda NO puede tumbar el alta. Sin agenda
  // se puede trabajar --se replanifica--; sin lead, no.
  try {
    await planificarPasosDeLead(lead.id);
  } catch (err) {
    logger.warn({ err: err.message, leadId: lead.id },
      'No se pudo planificar la agenda del prospecto (alta manual)');
  }

  // EL BOTÓN DE WHATSAPP DE LA WEB (Diego, 29/10: «tocan y ellas cargan»). Si la
  // gestora lo da de alta con origen WhatsApp, se le cruza su última pulsación
  // del botón de las 24 h anteriores: así se mide cuántos de los que pulsan pasan
  // a la conversación. No puede tumbar el alta.
  // También si elige «Meta · WhatsApp»: sin cruzarla, la pulsación quedaba libre
  // para el siguiente alta por WhatsApp, que no era suya.
  if (['whatsapp', CANAL_META_WHATSAPP].includes(canal) && lead.responsableId) {
    try {
      await cruzarConPulsacion({ leadId: lead.id, projectId: project_id, userId: lead.responsableId });
    } catch (err) {
      logger.warn({ err: err.message, leadId: lead.id }, 'No se pudo cruzar el alta con una pulsación del botón');
    }
  }

  return {
    lead_id: lead.id,
    responsable_id: lead.responsableId,
    duplicado: !!duplicadoDe,
    duplicado_de: duplicadoDe,
    reincidente,
    canal: canal || 'directo',
  };
}

export async function updateLead(leadId, data, opts = {}) {
  const lead = await leadModel.findById(leadId);
  if (!lead) throw new AppError('Lead no encontrado', 404, 'LEAD_NOT_FOUND');

  // Normalizar teléfono si viene en el update
  if (Object.prototype.hasOwnProperty.call(data, 'telefono')) {
    const telefonoOriginal = data.telefono;
    data.telefono = normalizePhone(telefonoOriginal);
    if (telefonoOriginal && !data.telefono) {
      throw new AppError('El teléfono no tiene un formato válido. Incluye el código de país y al menos 7 dígitos.', 400, 'INVALID_PHONE');
    }
  }
  // Normalizar email vacío a null
  if (Object.prototype.hasOwnProperty.call(data, 'email') && (data.email === '' || !data.email)) {
    data.email = null;
  }

  // El canal NO va en tabla leads sino en lead_utms — se maneja aparte
  const newCanal = data.canal;
  if (newCanal !== undefined) delete data.canal;

  // Snapshot de valores ANTERIORES (solo de campos que vienen en `data`).
  // Capturamos antes del UPDATE para registrar en el audit log.
  const auditFields = ['nombre', 'email', 'telefono', 'notas', 'producto_interes_id'];
  const auditableData = {};
  for (const f of auditFields) {
    if (Object.prototype.hasOwnProperty.call(data, f) && data[f] !== lead[f]) {
      auditableData[f] = { old: lead[f], new: data[f] };
    }
  }
  // Canal también auditable (viene en variable separada porque va a lead_utms)
  if (newCanal !== undefined) {
    const oldCanal = lead.utms?.canal_detectado || null;
    if (oldCanal !== newCanal) {
      auditableData.canal = { old: oldCanal, new: newCanal };
    }
  }

  // Un cambio exclusivo de canal no toca la tabla leads; aun así es válido.
  const updated = Object.keys(data).length > 0
    ? await leadModel.updateLead(leadId, data)
    : lead;

  // UPDATE/INSERT lead_utms.canal_detectado si se cambió
  if (newCanal !== undefined) {
    await query(
      `INSERT INTO lead_utms (lead_id, canal_detectado, created_at)
       VALUES ($1, $2::utm_channel, NOW())
       ON CONFLICT (lead_id) DO UPDATE SET canal_detectado = EXCLUDED.canal_detectado`,
      [leadId, newCanal]
    );
  }
  if (!updated) throw new AppError('No se actualizo el lead', 400, 'NO_FIELDS');

  // Audit log: una fila por campo modificado. Si falla, log pero no rompe.
  const userId = opts.userId || null;
  for (const [field, { old, new: nv }] of Object.entries(auditableData)) {
    try {
      await query(
        `INSERT INTO lead_audit_log (lead_id, field_name, old_value, new_value, changed_by_user_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [leadId, field, old != null ? String(old) : null, nv != null ? String(nv) : null, userId]
      );
    } catch (err) {
      logger.warn({ err: err.message, leadId, field }, 'audit log insert falló (no crítico)');
    }
  }

  // Al COMPLETAR los datos de contacto se vuelve a mirar si esta ficha ya
  // existia. Antes solo se miraba al crearla: si la gestora anadia el correo o
  // el telefono despues, las dos fichas se quedaban sueltas para siempre (#102).
  const camposContacto = ['email', 'telefono', 'whatsapp_usuario'];
  const tocoContacto = camposContacto.some(
    (f) => Object.prototype.hasOwnProperty.call(data, f) && data[f] !== lead[f]
  );
  if (tocoContacto && !lead.lead_duplicado_de) {
    try {
      const ficha = { ...lead, ...data };
      const otra = await leadModel.findDuplicateByEmailOrPhone(
        ficha.email, ficha.telefono, lead.project_id, ficha.whatsapp_usuario, leadId
      );
      if (otra) {
        // Se marca la mas NUEVA como duplicada de la mas vieja, que es el
        // criterio de siempre. Nada se borra ni se fusiona sola: solo queda
        // avisado, y la fusion la decide una persona.
        const yoSoyMasNueva = new Date(lead.created_at) > new Date(otra.created_at);
        const nuevaId = yoSoyMasNueva ? leadId : otra.id;
        const viejaId = yoSoyMasNueva ? otra.id : leadId;
        const marcada = await query(
          `UPDATE leads SET lead_duplicado_de = $1, updated_at = NOW()
           WHERE id = $2 AND lead_duplicado_de IS NULL
           RETURNING id`,
          [viejaId, nuevaId]
        );
        if (marcada.rowCount) {
          await query(
            `INSERT INTO lead_interactions (lead_id, tipo, nota, created_by, fecha)
             VALUES ($1, 'nota', $2, $3, NOW()), ($4, 'nota', $5, $3, NOW())`,
            [
              nuevaId,
              `\u{1F501} Duplicado detectado al completar los datos: es la misma persona que el lead #${viejaId}.`,
              userId,
              viejaId,
              `\u{1F501} Duplicado detectado al completar los datos: el lead #${nuevaId} es la misma persona.`,
            ]
          );
          logger.info({ nuevaId, viejaId, leadId }, 'duplicado detectado al editar');
        }
      }
    } catch (err) {
      logger.warn({ err: err.message, leadId }, 'recheck de duplicado al editar falló (no crítico)');
    }
  }

  // APRENDIZAJE: si el usuario vinculó manualmente un producto a este lead
  // y el lead tiene landing_url, guardamos el slug como alias. Los futuros
  // leads desde esa URL se vincularán solos.
  if (
    'producto_interes_id' in data &&
    data.producto_interes_id &&
    data.producto_interes_id !== lead.producto_interes_id &&
    lead.landing_url
  ) {
    try {
      await leadModel.learnUrlAlias({
        projectId: lead.project_id,
        productId: data.producto_interes_id,
        landingUrl: lead.landing_url,
        userId: opts.userId || null,
      });
    } catch (err) {
      logger.warn({ err: err.message, leadId, productId: data.producto_interes_id }, 'learnUrlAlias failed (no critico)');
    }
  }

  return updated;
}

export async function getLeadSequences(_leadId, _requestUser) {
  // STUB v1 (depende de email_sequence_runs / email_sequences).
  return [];
}
