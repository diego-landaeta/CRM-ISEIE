import * as salesService from './sales.service.js';
import * as reportModel from '../reports/report.model.js';
import * as goalsService from './sales.goals.js';
import { createSaleSchema, facturadoQuerySchema } from './sales.validation.js';
import { exigirFechaSiTieneCurso } from '../conversions/fecha-inicio.js';
import { AppError } from '../../shared/utils/AppError.js';
import { proyectosDelAmbito } from '../../shared/utils/ambito.js';
import { tienePermiso } from '../../shared/middleware/permissions.js';
import { exigirNifEscrito } from '../../shared/utils/nifCliente.js';
import { alcanceComercial, alcanceDeLider, personasDentro } from '../../shared/utils/roles.js';
import { leerFiltroPais } from '../leads/pais.js';
import { leerCompartidas } from '../conversions/compartidas.js';

export async function create(req, res, next) {
  try {
    const parsed = createSaleSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    // «Enviar factura automáticamente»: solo quien tiene `facturas.envio_auto` (25/11).
    const { quitarSiNoPuede } = await import('../factura-automatica/factura-automatica.envio.js');
    await quitarSiNoPuede(req, parsed.data);
    // LA FECHA DE INICIO DEL CURSO, OBLIGATORIA AL CERRAR LA VENTA DE UN
    // PRODUCTO CON CURSO DE MOODLE (#767, CRM#1036). Esta ruta es la del
    // formulario «Registrar venta». Conciliación, la compra directa y los links
    // de pago crean la venta por el servicio y no pasan por aquí: siguen sin
    // ella, y entonces la matrícula va con el pago.
    await exigirFechaSiTieneCurso({
      project_id: parsed.data.project_id,
      producto_contratado_id: parsed.data.producto_interes_id,
      fecha_inicio: parsed.data.fecha_inicio,
    });
    // EL CANDADO DE «SIN GESTORA», EN EL SERVIDOR.
    //
    // La pantalla esconde el boton a quien no puede, pero esconder no es
    // impedir: la peticion se puede mandar a mano. Quien no tenga el permiso y
    // lo pida se lleva un 403, no una venta de nadie.
    if (parsed.data.sin_gestora) {
      if (!(await tienePermiso(req, 'conversions.sin_gestora'))) {
        throw new AppError('No tienes permiso para registrar una venta sin gestora', 403, 'FORBIDDEN');
      }
    }
    // El NIF que escribe la gestora al registrar la venta (CRM#1396): ni de
    // relleno ni con la letra mal. Vacío sí: la factura pedirá «Completar datos».
    exigirNifEscrito(parsed.data.identificacion_fiscal, undefined, parsed.data.datos_fiscales?.pais);
    exigirNifEscrito(parsed.data.datos_fiscales?.nif, undefined, parsed.data.datos_fiscales?.pais);
    const result = await salesService.createSale(parsed.data, req.user);
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

export async function topProducts(req, res, next) {
  try {
    // Solo dentro de los campus de quien pide (CRM#245): antes el `projectId`
    // iba tal cual y, sin él, salían los de todos.
    const { projectId, projectIds } = await proyectosDelAmbito(req);
    const limit = Math.min(parseInt(req.query.limit) || 10, 50);
    const days = req.query.days ? parseInt(req.query.days) : null; // null = all-time
    // Rango de fechas explícito YYYY-MM-DD (hoy/semana/mes/personalizado). Se ignora si el formato no es válido.
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    const from = dateRe.test(req.query.from || '') ? req.query.from : null;
    const to = dateRe.test(req.query.to || '') ? req.query.to : null;
    let responsableId = req.query.responsableId ? parseInt(req.query.responsableId) : null;
    // Gestor: forzar su propio responsableId (no puede consultar el de otros).
    // Con equipo comercial (09/11/2026), el suyo y el de sus gestoras.
    const alcance = await alcanceComercial(req.user);
    if (alcance) responsableId = personasDentro(alcance, responsableId);
    const result = await salesService.getTopProducts({
      projectId, projectIds, limit, days, from, to, responsableId, paisEntrada: leerFiltroPais(req.query.paisEntrada),
      compartidas: leerCompartidas(req.query.compartidas),
    });
    // `data` sigue siendo la lista, como siempre: el panel de inicio la lee así
    // y no tiene por qué enterarse. Lo que no es un programa va aparte, y los
    // totales y las ventas sin cobro también (#225): el total lo da el
    // servidor, no la suma de las filas que caben en el LIMIT.
    res.json({
      success: true,
      data: result.productos,
      sinAsignar: result.sinAsignar,
      totales: result.totales,
      sinCobro: result.sinCobro,
    });
  } catch (err) { next(err); }
}

// GET /api/ventas/facturado?issuerId|projectId&from&to — lo FACTURADO del
// Dashboard (#224): por gestora (con «Sin gestora») y por producto, de la
// misma consulta. Lo pintan el bloque del equipo y «Productos vendidos», y
// por eso no pueden dar dos cifras distintas.
export async function facturado(req, res, next) {
  try {
    const parsed = facturadoQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    }
    const { projectId, projectIds } = await proyectosDelAmbito(req);
    // Una gestora, solo su parte, pida lo que pida.
    const alcance = await alcanceComercial(req.user);
    const responsableId = alcance
      ? personasDentro(alcance, parsed.data.responsableId)
      : (parsed.data.responsableId ?? null);
    const data = await salesService.getFacturado({
      projectId, projectIds,
      from: parsed.data.from ?? null,
      to: parsed.data.to ?? null,
      responsableId,
      paisEntrada: leerFiltroPais(req.query.paisEntrada),
      compartidas: leerCompartidas(parsed.data.compartidas),
    });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// GET /api/sales/gestores-stats?periodo=YYYY-MM&projectId=N — ventas + metas por gestor
export async function gestoresStats(req, res, next) {
  try {
    // De sus campus (Diego, 04/11; antes, sin campus, las de todo el CRM).
    const { projectId, projectIds } = await proyectosDelAmbito(req);
    const periodo = req.query.periodo || null;
    // Las fechas mandan sobre el mes.
    const re = /^\d{4}-\d{2}-\d{2}$/;
    const from = re.test(req.query.from || '') ? req.query.from : null;
    const to = re.test(req.query.to || '') ? req.query.to : null;
    const result = await goalsService.getGestoresStats({ projectId, projectIds, periodo, from, to });
    // Una administradora con equipo comercial (09/11/2026) ve el ranking de su
    // equipo, no el de todas las compañeras del campus.
    // La líder de equipo (CRM#1105 / ISEIE#761), también con el equipo vacío: ella sola.
    const alcance = await alcanceDeLider(req.user);
    if (alcance) {
      result.gestores = result.gestores.filter((g) => alcance.includes(Number(g.user_id)));
    }
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// GET /api/sales/my-stats — el propio gestor consulta su progreso
export async function myStats(req, res, next) {
  try {
    const projectId = req.query.projectId ? parseInt(req.query.projectId) : null;
    const periodo = req.query.periodo || null;
    const result = await goalsService.getMyStats(req.user.userId, { projectId, periodo });
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// POST /api/sales/goals — gestor setea su propia meta, admin puede setear cualquier
export async function setGoal(req, res, next) {
  try {
    const { user_id, project_id, periodo_yyyymm, meta_ventas, meta_facturacion, notas } = req.body || {};
    if (!user_id) throw new AppError('user_id requerido', 400, 'MISSING_USER');
    const result = await goalsService.setGoal({
      user_id: parseInt(user_id),
      project_id: project_id ? parseInt(project_id) : null,
      periodo_yyyymm,
      meta_ventas: Number(meta_ventas),
      meta_facturacion: Number(meta_facturacion),
      notas: notas || null,
    }, req.user);
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
}

// DELETE /api/sales/goals/:id
export async function deleteGoal(req, res, next) {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) throw new AppError('ID no válido', 400, 'INVALID_ID');
    const result = await goalsService.deleteGoal(id, req.user);
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
}

// --- Vistas agregadas de Ventas -------------------------------------------
async function filtrosDeQuery(req) {
  const dateRe2 = /^\d{4}-\d{2}-\d{2}$/;
  let responsableId = req.query.responsableId ? parseInt(req.query.responsableId) : null;
  // Gestor: solo lo suyo, ignorando lo que pida por query. Con equipo comercial
  // (09/11/2026), lo suyo y lo de sus gestoras.
  const alcance = await alcanceComercial(req.user);
  if (alcance) responsableId = personasDentro(alcance, responsableId);
  return {
    // Un campus, una empresa o «Todos», SIEMPRE dentro de los campus de quien
    // pide (CRM#245, gemela #369). Antes el `projectId` llegaba tal cual: un
    // admin veía el resumen, las ventas por asesora y por cliente y la serie de
    // un campus que no es suyo cambiando la URL, y sin campus, los de todos.
    ...(await proyectosDelAmbito(req)),
    from: dateRe2.test(req.query.from || '') ? req.query.from : null,
    to: dateRe2.test(req.query.to || '') ? req.query.to : null,
    responsableId,
    // País de entrada del prospecto de cada venta (#221): un código o `sin_pais`.
    paisEntrada: leerFiltroPais(req.query.paisEntrada),
    search: (req.query.search || '').trim() || null,
    // Todas · Solo compartidas · Solo enteras (#163), validado con Zod (#186).
    compartidas: leerCompartidas(req.query.compartidas),
    page: req.query.page,
    limit: req.query.limit,
  };
}

// GET /api/sales/resumen
export async function resumenVentas(req, res, next) {
  try {
    res.json({ success: true, data: await salesService.getResumenVentas(await filtrosDeQuery(req)) });
  } catch (err) { next(err); }
}

// GET /api/sales/por-asesora
/**
 * Las ventas sin formacion del catalogo (#41).
 *
 * Solo admin: es la lista de lo que no cuadra de un proyecto entero, con
 * nombre y correo de cada alumno.
 */
export async function sinFormacion(req, res, next) {
  try {
    const { projectId, projectIds } = await proyectosDelAmbito(req);
    res.json({
      success: true,
      data: await salesService.ventasSinFormacion({
        projectId, projectIds,
        from: req.query.from || null,
        to: req.query.to || null,
        // Alumnos e importes: quien lleva un equipo comercial, los de su equipo (09/11/2026).
        responsableId: await alcanceComercial(req.user),
      }),
    });
  } catch (err) { next(err); }
}

export async function ventasPorAsesora(req, res, next) {
  try {
    res.json({ success: true, data: await salesService.getVentasPorAsesora(await filtrosDeQuery(req)) });
  } catch (err) { next(err); }
}

// GET /api/sales/por-cliente
export async function ventasPorCliente(req, res, next) {
  try {
    const r = await salesService.getVentasPorCliente(await filtrosDeQuery(req));
    res.json({
      success: true,
      data: r.clientes,
      pagination: { total: r.total, page: r.page, limit: r.limit, totalPages: r.totalPages },
    });
  } catch (err) { next(err); }
}

// GET /api/sales/desglose?projectId&from&to — de que se compone lo vendido.
export async function desglose(req, res, next) {
  try {
    const dateRe = /^\d{4}-\d{2}-\d{2}$/;
    const data = await salesService.getDesglose({
      ...(await proyectosDelAmbito(req)),
      from: dateRe.test(req.query.from || '') ? req.query.from : null,
      to: dateRe.test(req.query.to || '') ? req.query.to : null,
      // Una gestora ve su propio reparto, no el del proyecto entero.
      responsableId: await (async () => {
        const pedido = req.query.responsableId ? parseInt(req.query.responsableId) : null;
        const alcance = await alcanceComercial(req.user);
        return alcance ? personasDentro(alcance, pedido) : pedido;
      })(),
      paisEntrada: leerFiltroPais(req.query.paisEntrada),
      compartidas: leerCompartidas(req.query.compartidas),
    });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// GET /api/sales/paises — de donde vienen las ventas y los leads.
// Se reusa el ranking de los informes en vez de escribir aqui otra definicion
// de pais: es la que ya esta verificada y la que salta de prefijo telefonico.
export async function paises(req, res, next) {
  try {
    const f = await filtrosDeQuery(req);
    const hoy = new Date().toISOString().slice(0, 10);
    const data = await reportModel.paisesMasVendidos({
      projectId: f.projectId,
      projectIds: f.projectIds,
      from: f.from || `${new Date().getFullYear()}-01-01`,
      to: f.to || hoy,
      asesoraId: f.responsableId,
      paisEntrada: f.paisEntrada,
      compartidas: f.compartidas,
    });
    res.json({ success: true, data });
  } catch (err) { next(err); }
}

// GET /api/sales/serie?projectId&from&to — serie del periodo, el anterior para
// comparar, y el historial mes a mes. Una gestora solo ve lo suyo: el recorte
// lo pone filtrosDeQuery, no el cliente.
export async function serieVentas(req, res, next) {
  try {
    res.json({ success: true, data: await salesService.getSerieVentas(await filtrosDeQuery(req)) });
  } catch (err) { next(err); }
}
