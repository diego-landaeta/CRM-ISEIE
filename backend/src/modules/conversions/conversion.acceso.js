import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { campusDeLaPersona, veTodoElCrm } from '../../shared/utils/ambito.js';
import { alcanceComercial } from '../../shared/utils/roles.js';
import { esDeLaGestora } from './parteDeGestora.js';
import { alcanceDeFacturas } from '../invoices/invoices.alcance.js';

/**
 * Quién puede tocar UNA venta (y sus cuotas, pagos, devoluciones y reparto).
 *
 * El hueco que cierra: las rutas `/:id`, `/installments/:instId`,
 * `/payments/:paymentId`, `/refunds/:refundId` y `/by-lead/:leadId` trabajaban
 * con el id que llegaba en la URL y nada más. Cualquier persona con sesión,
 * de cualquier campus, podía leer o cambiar la venta de otro con solo probar
 * ids (IDOR). El listado sí estaba acotado; el detalle, no.
 *
 * La regla, con la sesión y nunca con parámetros de la URL:
 *   · super admin y soporte: todo;
 *   · el resto, solo ventas de SUS campus (`user_projects`);
 *   · además, la gestora, solo las suyas: es la responsable del prospecto, la
 *     vendedora de la venta o está en su reparto (el mismo criterio con el que
 *     se le filtra el listado).
 *   · una administradora con equipo comercial (09/11/2026), las suyas y las de
 *     sus gestoras, con el mismo criterio.
 *
 * Se engancha con `router.param`, así que cubre todas las rutas con esos
 * parámetros, también las que se añadan mañana, sin acordarse de nada en cada
 * controlador. Un id que no es número se deja pasar: el controlador responde 400.
 */

async function puede(user, { project_id, responsable_id = null, vendedora_id = null, en_reparto = false }) {
  if (veTodoElCrm(user)) return true;
  const mios = await campusDeLaPersona(user?.userId);
  if (!mios.includes(Number(project_id))) return false;
  const alcance = await alcanceComercial(user);
  if (!alcance) return true;
  return [responsable_id, vendedora_id].some((x) => x != null && alcance.includes(Number(x))) || en_reparto;
}

const PROHIBIDO = () => new AppError('No tienes acceso a esa venta', 403, 'FORBIDDEN');

/*
  UNA VENTA AJENA RESPONDE IGUAL QUE UNA QUE NO EXISTE (CRM-ISEIE#966, gemela de CRM#1356).

  Antes era un 403 «No tienes acceso a esa venta», y una venta inexistente, un
  404: probando ids se distinguía cuáles existen. Ahora la guardia responde a
  la ajena con SU 404 (el mismo texto y código que cuando el id no está: «Venta
  no encontrada», «Cuota no encontrada», «Pago no encontrado»…). Lo de dentro
  no cambia: ni antes ni ahora se devolvía un dato de la venta ajena.
  `prospectoPorId` y `puedeCrearEn` siguen con su 403: el prospecto inexistente
  ya devuelve una lista vacía y crear no revela nada.
*/
const SIN_ACCESO = Symbol('sin acceso a la venta');

async function exigirVenta(req, conversionId) {
  // «En su reparto»: ella o, si tiene equipo, alguna de sus gestoras.
  const alcance = await alcanceComercial(req.user);
  const { rows: [v] } = await query(
    `SELECT c.id, c.project_id, c.vendedora_id, l.responsable_id,
            ${esDeLaGestora('c', '$2')} AS en_reparto
       FROM conversions c JOIN leads l ON l.id = c.lead_id
      WHERE c.id = $1`,
    [conversionId, alcance || [Number(req.user?.userId ?? 0)]]
  );
  if (!v || !(await puede(req.user, v))) throw SIN_ACCESO;
}

/**
 * Un id solo vale si son DÍGITOS canónicos. `Number()` aceptaba `7.5`, `7e1`, `+7`, `007`…: la
 * guarda miraba una cosa y el controlador (`parseInt`) otra. `/conversions/7.5` pasaba por la
 * guarda como «no es entero» y el controlador servía la venta 7; `7e1` era la venta 70 para la
 * guarda y la 7 para el controlador. Lo que no sea un entero limpio es un 400, no un `next()`.
 */
const numero = (valor) => (/^[1-9]\d{0,14}$/.test(String(valor ?? '')) ? Number(valor) : null);

const IDENTIFICADOR_NO_VALIDO = () => new AppError('Identificador no válido', 400, 'INVALID_ID');

/*
  COBRO AUTOMÁTICO DE LAS CUOTAS (309): si la gestora cambia la fecha o el importe
  de una cuota, la borra, rehace el plan, apunta o borra un cobro, o cambia el
  total, el plan se vuelve a pasar a Stripe al acabar la petición (sin hacerla
  esperar). Solo en las ventas con cobro automático; en las demás no hace nada.
*/
function repasarAlAcabar(req, res, conversionId) {
  if (req.method === 'GET') return;
  const vistas = (req._ventasARepasar ??= new Set());
  if (vistas.has(Number(conversionId))) return;
  vistas.add(Number(conversionId));
  if (vistas.size > 1) return; // el `finish` de la primera ya repasa todas
  res.on('finish', () => {
    if (res.statusCode >= 400) return;
    // `alCambiarElPlan` es fire-and-forget y ya traga sus propios errores
    // (links-pago.cobro-auto.js): no devuelve promesa, así que no se le
    // encadena `.catch` (eso tiraba undefined.catch como unhandled rejection).
    import('../links-pago/links-pago.cobro-auto.js').then((m) => {
      for (const id of vistas) m.alCambiarElPlan(id);
    });
  });
}

/** Para `router.param(nombre, guardia(...))`. */
const guardia = (buscar, noEncontrada, codigo = 'NOT_FOUND') => async (req, res, next, valor) => {
  try {
    const id = numero(valor);
    if (id === null) throw IDENTIFICADOR_NO_VALIDO();
    const noEsta = () => new AppError(noEncontrada, 404, codigo);
    const conversionId = await buscar(id);
    if (conversionId === null) throw noEsta();
    // Ajena o inexistente: la misma respuesta (CRM-ISEIE#966 / CRM#1356).
    await exigirVenta(req, conversionId).catch((err) => { throw err === SIN_ACCESO ? noEsta() : err; });
    repasarAlAcabar(req, res, conversionId);
    next();
  } catch (err) { next(err); }
};

const primera = async (sql, id, columna = 'conversion_id') => {
  const { rows: [f] } = await query(sql, [id]);
  return f ? f[columna] : null;
};

export const ventaPorId = guardia(async (id) => id, 'Venta no encontrada', 'CONVERSION_NOT_FOUND');

/**
 * LA VENTA, PARA LEER SUS FACTURAS (16/12/2026). Las rutas de facturas por venta
 * (`/invoices/by-conversion/:id`, `/invoices/cola/venta/:id`).
 *
 * Diego, 19/11: quien tiene acceso a facturación ve TODAS las facturas de su
 * campus, no solo las suyas. La lista de Facturas ya lo hacía
 * (`alcanceDeFacturas`), pero el botón de cada venta pasaba por `ventaPorId`,
 * que recorta a la gestora a sus ventas: la lista le enseñaba la venta de una
 * compañera y al pulsar salía «Venta no encontrada» (17 veces en producción).
 * Con el mismo criterio que la lista: sin recorte por persona, basta con que
 * la venta sea de su campus; con recorte, la guarda de siempre.
 */
export async function ventaParaFacturas(req, res, next, valor) {
  try {
    const id = numero(valor);
    if (id === null) throw IDENTIFICADOR_NO_VALIDO();
    if ((await alcanceDeFacturas(req.user)) !== null) return ventaPorId(req, res, next, valor);
    const noEsta = () => new AppError('Venta no encontrada', 404, 'CONVERSION_NOT_FOUND');
    const { rows: [v] } = await query('SELECT project_id FROM conversions WHERE id = $1', [id]);
    if (!v) throw noEsta();
    if (!veTodoElCrm(req.user) && !(await campusDeLaPersona(req.user?.userId)).includes(Number(v.project_id))) throw noEsta();
    next();
  } catch (err) { next(err); }
}
export const cuotaPorId = guardia((id) => primera('SELECT conversion_id FROM conversion_installments WHERE id = $1', id), 'Cuota no encontrada');
export const pagoPorId = guardia((id) => primera('SELECT conversion_id FROM conversion_payments WHERE id = $1', id), 'Pago no encontrado');
export const comisionPorId = guardia((id) => primera('SELECT conversion_id FROM commissions WHERE id = $1', id), 'Comisión no encontrada');
export const devolucionPorId = guardia((id) => primera('SELECT conversion_id FROM conversion_refunds WHERE id = $1', id), 'Devolución no encontrada');

/** `/by-lead/:leadId`: el prospecto ha de ser de sus campus y, si es gestora, suyo. */
export async function prospectoPorId(req, res, next, valor) {
  try {
    const id = numero(valor);
    if (id === null) throw IDENTIFICADOR_NO_VALIDO();
    const { rows: [l] } = await query('SELECT project_id, responsable_id FROM leads WHERE id = $1', [id]);
    // Un prospecto que no existe devuelve lista vacía, como antes: no se delata nada.
    if (l && !(await puede(req.user, { project_id: l.project_id, responsable_id: l.responsable_id }))) throw PROHIBIDO();
    next();
  } catch (err) { next(err); }
}

/** `POST /`: no se puede crear una venta en un campus ajeno ni sobre un prospecto ajeno. */
export async function puedeCrearEn(req, res, next) {
  try {
    const crudoLead = req.body?.lead_id;
    const crudoProyecto = req.body?.project_id;
    // Si falta alguno, el esquema responde 400. Pero si VIENE y no es un entero limpio no se puede
    // dejar pasar: el esquema podría interpretarlo (p. ej. «1e0») y la guarda no habría mirado nada.
    if (crudoLead == null || crudoProyecto == null) return next();
    const leadId = numero(crudoLead);
    const projectId = numero(crudoProyecto);
    if (leadId === null || projectId === null) throw IDENTIFICADOR_NO_VALIDO();
    const { rows: [l] } = await query('SELECT project_id, responsable_id FROM leads WHERE id = $1', [leadId]);
    if (!l) return next();                                       // el servicio responde 404
    // Manda el campus del PROSPECTO. Si la venta dice otro, el servicio responde 400
    // («el prospecto no pertenece al proyecto»); aquí solo se corta lo ajeno.
    if (!(await puede(req.user, { project_id: l.project_id, responsable_id: l.responsable_id }))) throw PROHIBIDO();
    next();
  } catch (err) { next(err); }
}
