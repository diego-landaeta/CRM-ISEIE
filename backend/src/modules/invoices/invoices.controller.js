import fs from 'fs/promises';
import crypto from 'crypto';
import * as model from './invoices.model.js';
import { margenDeFecha, huecosDeLaSerie } from './fecha-en-orden.js';
import { query as consultar } from '../../shared/config/db.js';
import { alcanceDeFacturas } from './invoices.alcance.js';
import { puedeConLaFactura } from './invoices.acceso.js';
import { exigirNifParaSalir } from './nif-para-salir.js';
import * as service from './invoices.service.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { saveLocal, getLocal, deleteLocal } from '../../shared/services/localStorage.service.js';
import { exigirNifEscrito, nifEstrictoPara } from '../../shared/utils/nifCliente.js';
import { createInvoiceSchema, setSequenceSchema, updateConfigSchema, issuerSchema, cobrarProformaSchema, anularSchema, eliminarPorErrorSchema, devolverAColaSchema, fechasSchema } from './invoices.validation.js';
import { proyectosDelAmbito, veTodoElCrm, campusDeLaPersona, campusDeTodos } from '../../shared/utils/ambito.js';
import { tienePermiso } from '../../shared/middleware/permissions.js';
import { alcanceDeLider, alcanceComercial } from '../../shared/utils/roles.js';

function logoExt(mime) {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/svg+xml') return 'svg';
  return 'jpg';
}
function logoMime(ext) {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'svg') return 'image/svg+xml';
  return 'image/jpeg';
}


function projectId(req) {
  const pid = Number(req.query.projectId || req.body?.projectId);
  if (!pid) throw new AppError('projectId requerido', 400, 'BAD_REQUEST');
  return pid;
}

/**
 * Los campus que puede mirar quien pide la lista o las cifras (#591).
 *
 * La lista y `/stats` usaban el `projectId` que llegaba sin más: un admin de un
 * campus veía las facturas de otro cambiando el número, y con `issuerId` las de
 * toda la empresa, aunque solo tuviera uno de sus campus. Como en leads: un
 * campus ajeno es un 403, y por empresa solo cuentan los suyos. `null` es
 * «todos» (superadmin y soporte).
 */
async function campusPermitidos(req, pid) {
  if (veTodoElCrm(req.user)) return null;
  const mios = await campusDeLaPersona(req.user?.userId);
  if (pid && !mios.includes(Number(pid))) throw new AppError('No tienes acceso a ese campus', 403, 'FORBIDDEN');
  return mios.length ? mios : [-1];
}

export async function list(req, res, next) {
  try {
    const { estado, search, from, to, tipo, page, limit } = req.query;
    const issuerId = req.query.issuerId ? Number(req.query.issuerId) : null;
    // Vista por SOCIEDAD (todas las facturas de una empresa emisora entre
    // proyectos): global, solo admin/superadmin. Si no, se exige projectId.
    const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';
    // «Todos los proyectos» (#218): sin campus ni empresa, las de los campus de
    // quien pide (super admin y soporte, todos menos los de pruebas). Antes,
    // «projectId requerido» y la pantalla se quedaba tras el muro.
    const todos = !issuerId && !req.query.projectId;
    let pid = null;
    if (issuerId && isAdmin) {
      pid = req.query.projectId ? Number(req.query.projectId) : null; // opcional en modo sociedad
    } else if (!todos) {
      pid = projectId(req);
    }
    const projectIds = todos ? await campusDeTodos(req) : await campusPermitidos(req, pid);
    // Gestor: solo ve SUS facturas (las de sus leads). Admin/superadmin, todas.
    // Con equipo comercial (09/11/2026), las suyas y las de sus gestoras.
    const responsableId = await alcanceDeFacturas(req.user);
    const data = await model.list({ projectId: pid, projectIds, issuerId: issuerId && isAdmin ? issuerId : null,
      estado, search, from, to, tipo, responsableId,
      // «Faltan datos» (CRM#1396): las que piden «Completar datos» y no se pueden enviar.
      faltanDatos: req.query.faltanDatos === '1' || req.query.faltanDatos === 'true',
      // CRM#1301: para «Devolver a la cola», qué facturas son de SUS ventas.
      miAlcance: await alcanceComercial(req.user),
      page: Number(page) || 1, limit: Math.min(Number(limit) || 50, 200) });
    res.json({ success: true, data: data.rows, pagination: { total: data.total, page: Number(page) || 1, limit: Number(limit) || 50 } });
  } catch (e) { next(e); }
}

// Los filtros de la lista que tambien mandan en las tarjetas (#233). Solo fechas
// AAAA-MM-DD y un estado de los que existen: lo demas se ignora.
const ESTADOS_FACTURA = ['borrador', 'emitida', 'enviada', 'pagada', 'cancelada'];
function periodo(req) {
  const fecha = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const estado = ESTADOS_FACTURA.includes(req.query.estado) ? req.query.estado : null;
  return { from: fecha(req.query.from), to: fecha(req.query.to), estado };
}

export async function stats(req, res, next) {
  try {
    const issuerId = req.query.issuerId ? Number(req.query.issuerId) : null;
    // Con issuerId → stats de la sociedad (opcionalmente acotada a un proyecto).
    // Sin issuerId → stats del proyecto activo (comportamiento clásico).
    // Sin campus ni empresa: «Todos los proyectos» (#218), como la lista.
    const todos = !issuerId && !req.query.projectId;
    const pid = req.query.projectId ? Number(req.query.projectId) : null;
    const projectIds = todos ? await campusDeTodos(req) : await campusPermitidos(req, pid);
    // Con equipo comercial (QA del 09/11/2026), los de ella y su equipo.
    const personas = await alcanceDeFacturas(req.user, alcanceDeLider);
    res.json({ success: true, data: await model.getStats({ projectId: pid, projectIds, issuerId, ...periodo(req), personas }) });
  } catch (e) { next(e); }
}

export async function getOne(req, res, next) {
  try {
    const inv = await model.findById(Number(req.params.id));
    if (!inv) throw new AppError('Factura no encontrada', 404, 'NOT_FOUND');
    // Borrador: informar qué falta para poder emitir ("Falta: ...").
    const faltantes = inv.estado === 'borrador' ? model.invoiceFaltantes(inv) : [];
    // Entre qué fechas puede ir (la serie va en orden): el frontal lo avisa antes de guardar.
    // Con ?numero=N, el margen de ese otro número: quien cambia número y fecha
    // en la misma pantalla ve el aviso del número nuevo (Diego, 09/12/2026).
    const otroNumero = Number(req.query?.numero);
    const numeroMargen = inv.numero != null && Number.isInteger(otroNumero) && otroNumero > 0 ? otroNumero : inv.numero;
    const margen_fecha = inv.numero != null
      ? await margenDeFecha({ query: consultar }, { ano: inv.ano, serie: inv.serie, numero: numeroMargen, excluirId: inv.id })
      : null;
    const huecos_serie = inv.numero != null
      ? await huecosDeLaSerie({ query: consultar }, { ano: inv.ano, serie: inv.serie, excluirId: inv.id })
      : [];
    res.json({ success: true, data: { ...inv, faltantes, margen_fecha, huecos_serie } });
  } catch (e) { next(e); }
}

// POST /:id/emitir — valida el borrador (con datos opcionales para completar)
// y le asigna número fiscal. Devuelve la factura ya emitida.
export async function emitir(req, res, next) {
  try {
    const id = Number(req.params.id);
    const inv = await model.emitirBorrador(id, req.body || {});
    res.json({ success: true, data: inv });
  } catch (e) {
    logger.error({ e: e.message }, 'emitir borrador failed');
    next(e);
  }
}

// POST /:id/completar-datos — rellena los datos fiscales del cliente en una
// factura YA emitida (auto-emitida al pagar). Desbloquea descargar/enviar.
export async function completarDatos(req, res, next) {
  try {
    const id = Number(req.params.id);
    const inv = await model.completarDatosCliente(id, req.body || {});
    res.json({ success: true, data: { ...inv, faltantes: model.invoiceFaltantes(inv) } });
  } catch (e) {
    logger.error({ e: e.message }, 'completar datos failed');
    next(e);
  }
}

// GET preview por conversion - si existe la factura la devuelve
export async function byConversion(req, res, next) {
  try {
    const conversionId = Number(req.params.conversionId);
    // `?todas=1`: la lista de todas las de la venta (la ficha de la matrícula, 13/11/2026).
    // La misma guardia de la ruta (campus y, si es gestora, que la venta sea suya).
    if (req.query.todas === '1') return res.json({ success: true, data: await model.findAllByConversion(conversionId) });
    const inv = await model.findByConversion(conversionId);
    res.json({ success: true, data: inv });
  } catch (e) { next(e); }
}

// GET datos fiscales del lead para pre-rellenar modal
export async function leadFiscalData(req, res, next) {
  try {
    const leadId = Number(req.params.leadId);
    // `?conversionId=`: la factura de ESA venta (el botón de la ficha). Si el
    // alumno dio sus datos fiscales en el formulario (CRM#764), salen esos.
    const conversionId = Number(req.query.conversionId) || null;
    const lead = await model.getLeadFiscalData(leadId, { conversionId });
    if (!lead) throw new AppError('Lead no encontrado', 404, 'NOT_FOUND');
    const conversiones = await model.getLeadConversions(leadId);
    res.json({ success: true, data: { ...lead, conversiones } });
  } catch (e) { next(e); }
}

export async function create(req, res, next) {
  try {
    const parsed = createInvoiceSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'BAD_REQUEST');
    const d = parsed.data;

    // Facturas de abono (rectificativas): admin/superadmin o una gestora con permiso
    // factura_manager (sobre sus propias ventas).
    // Proforma de quien no pone números: se queda esperando el visto bueno de
    // quien lleva la facturacion. No gasta numero mientras tanto. (#423: por
    // permiso, «Poner número al cobrar»; antes, el rol o la casilla.)
    if (d.tipo === 'proforma' && !(await tienePermiso(req, 'facturas.emitir'))) {
      d.requiereAprobacion = true;
    }
    if (d.tipo === 'rectificativa' && !(await tienePermiso(req, 'facturas.gestionar'))) {
      throw new AppError('No tienes permiso para emitir facturas de abono.', 403, 'FORBIDDEN');
    }

    // REGLA: sin ningún pago no se puede emitir una FACTURA fiscal por la
    // conversión — solo una proforma. Al registrar el pago, ese pago genera su
    // factura. (No aplica a proforma ni borrador.)
    if (d.conversionId && d.tipo !== 'proforma' && !d.borrador) {
      if (await model.conversionSinPago(d.conversionId)) {
        throw new AppError('Sin ningún pago no se puede emitir una factura. Emite una proforma; al registrar el pago se generará la factura.', 400, 'NO_PAYMENT');
      }
    }

    // REGLA: una conversión no puede tener dos proformas. Si ya existe una activa,
    // se bloquea la segunda emisión (evita duplicados y quemar correlativo fiscal).
    if (d.conversionId && d.tipo === 'proforma' && !d.borrador) {
      if (!(await model.conversionSinPago(d.conversionId))) {
        throw new AppError('Esta venta ya tiene pagos registrados. No se puede emitir una proforma después del primer cobro.', 409, 'PROFORMA_WITH_PAYMENT');
      }
      const existente = await model.proformaActivaDeConversion(d.conversionId);
      if (existente) {
        throw new AppError(`Esta venta ya tiene la proforma ${existente.codigo}. Anúlala antes de emitir otra.`, 409, 'PROFORMA_DUPLICADA');
      }
    }

    // Calcular importes server-side (no confiar en cliente)
    const ivaPct = d.ivaPct ?? service.getDefaultIvaPct(d.clientePais);
    const { baseImponible, ivaImporte, total } = service.calcularImportes({
      items: d.items, ivaPct, ivaIncluido: d.ivaIncluido,
    });

    const leyendaIva = ivaPct === 0
      ? (d.leyendaIva || 'Operación exenta de IVA conforme a la normativa aplicable.')
      : (d.leyendaIva || null);

    // Doble moneda: los conceptos se teclean en la divisa, pero la contabilidad va en
    // EUROS. El total calculado pasa a ser el importe en divisa (solo presentación) y
    // el total/base/IVA se rehacen con el importe en euros que indicó la gestora.
    const moneda = (d.moneda || 'EUR').toUpperCase();
    const enDivisa = moneda !== 'EUR' && d.totalEur != null;
    const eur = service.repartirEnEuros({ totalEur: d.totalEur, ivaPct, ivaIncluido: d.ivaIncluido });

    // REGLA: la factura de una venta no pasa de lo cobrado y aún sin facturar
    // (06/10, la 87 de ICTESS y la 0188 de CEDIA). Se compara en euros, que es
    // en lo que van los cobros; una factura en otra divisa sin su importe en
    // euros no tiene con qué compararse y no se mira.
    if (d.conversionId && d.tipo !== 'proforma' && !d.borrador && !d.permitirMasDeLoCobrado
        && (moneda === 'EUR' || enDivisa)) {
      const cuadre = await model.cuadreDeVenta(d.conversionId);
      const motivo = cuadre && model.motivoParaNoFacturarDeMas({
        total: enDivisa ? eur.total : total,
        base: enDivisa ? eur.baseImponible : baseImponible,
        ivaPct, ivaIncluido: !!d.ivaIncluido, ...cuadre,
      });
      if (motivo) throw new AppError(motivo, 409, 'MAS_QUE_LO_COBRADO');
    }

    // Lo que escribe una persona en «Nueva factura» (CRM#1396). La cola y la
    // automática crean con los datos de la ficha y no pasan por aquí.
    exigirNifEscrito(d.clienteNif, undefined, d.clientePais);
    const inv = await model.create({
      ...d,
      ivaPct, leyendaIva, moneda,
      baseImponible: enDivisa ? eur.baseImponible : baseImponible,
      ivaImporte:    enDivisa ? eur.ivaImporte    : ivaImporte,
      total:         enDivisa ? eur.total         : total,
      totalDivisa:   enDivisa ? total             : null,
    }, req.user?.userId);
    res.json({ success: true, data: inv });
  } catch (e) {
    logger.error({ e: e.message }, 'create invoice failed');
    next(e);
  }
}

// PATCH /:id — edición COMPLETA de un borrador (solo admin/superadmin vía ruta).
export async function update(req, res, next) {
  try {
    const id = Number(req.params.id);
    const d = { ...(req.body || {}) };
    if (Array.isArray(d.items)) {
      const ivaPct = d.ivaPct ?? 0;
      const { baseImponible, ivaImporte, total } = service.calcularImportes({ items: d.items, ivaPct, ivaIncluido: d.ivaIncluido });
      d.baseImponible = baseImponible; d.ivaImporte = ivaImporte; d.total = total; d.ivaPct = ivaPct;
    }
    const inv = await model.updateBorrador(id, d);
    res.json({ success: true, data: inv });
  } catch (e) {
    logger.error({ e: e.message }, 'update borrador failed');
    next(e);
  }
}

// PATCH /:id/corregir — corrección de una factura YA emitida/pagada (admin).
// Permite enmendar IVA, datos del cliente y concepto manteniendo el número fiscal.
export async function corregir(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!(await model.esFacturaQueGestiona(req.user.userId, req.user.role, id))) {
      throw new AppError('Solo puedes editar tus propias facturas.', 403, 'FORBIDDEN');
    }
    const d = { ...(req.body || {}) };
    // La factura tal como esta: hace falta para saber de que cobro es y, mas
    // abajo, para el signo de un abono.
    const actual = await model.findById(id);
    if (Array.isArray(d.items)) {
      const exento = d.exento === true || Number(d.ivaPct) === 0;
      const ivaPct = exento ? 0 : (d.ivaPct ?? 0);
      // La factura de un cobro va por lo cobrado (15/10, venta 643 de MultiCRM):
      // si los conceptos suman justo lo cobrado, el IVA va dentro y no encima.
      if (!d.ivaIncluido && Number(ivaPct) > 0 && actual?.payment_id && actual.tipo === 'normal') {
        const cobro = await model.cobroDeLaFactura(id);
        if (service.ivaDentroSiEsLoCobrado({ items: d.items, ivaPct, ivaIncluido: false, cobrado: cobro?.importe })) {
          d.ivaIncluido = true;
        }
      }
      const { baseImponible, ivaImporte, total } = service.calcularImportes({ items: d.items, ivaPct, ivaIncluido: d.ivaIncluido });
      d.baseImponible = baseImponible; d.ivaImporte = ivaImporte; d.total = total; d.ivaPct = ivaPct;
      d.leyendaIva = exento ? (d.leyendaIva || 'Operación exenta de IVA conforme a la normativa aplicable.') : (ivaPct === 0 ? d.leyendaIva : null);
      // Doble moneda: lo tecleado en la divisa va a total_divisa (presentación) y la
      // contabilidad se rehace con el importe en euros indicado a mano.
      if ((d.moneda || 'EUR').toUpperCase() !== 'EUR' && d.totalEur != null) {
        const eur = service.repartirEnEuros({ totalEur: d.totalEur, ivaPct, ivaIncluido: d.ivaIncluido });
        d.totalDivisa = total;
        d.baseImponible = eur.baseImponible; d.ivaImporte = eur.ivaImporte; d.total = eur.total;
      } else {
        d.totalDivisa = null;
      }
    }
    delete d.exento; delete d.totalEur;

    // Un ABONO se guarda siempre en negativo, venga como venga.
    //
    // Quien corrige una rectificativa teclea importes en positivo —es lo natural,
    // y es lo que se ve en el papel— pero el dato tiene que seguir restando en
    // los informes. Se fuerza aqui y no en la pantalla: asi da igual desde donde
    // llegue la correccion, el signo nunca depende de que el cliente acierte.
    if (actual?.tipo === 'rectificativa') {
      const neg = (n) => -Math.abs(Number(n || 0));
      if (Array.isArray(d.items)) {
        d.items = d.items.map((it) => ({
          ...it,
          precio_unitario: neg(it.precio_unitario ?? it.precio ?? 0),
          ...(it.subtotal != null ? { subtotal: neg(it.subtotal) } : {}),
        }));
      }
      for (const k of ['baseImponible', 'ivaImporte', 'total', 'totalDivisa']) {
        if (d[k] != null) d[k] = neg(d[k]);
      }
    }

    const inv = await model.updateBorrador(id, d, { soloBorrador: false });
    res.json({ success: true, data: inv });
  } catch (e) {
    logger.error({ e: e.message }, 'corregir factura failed');
    next(e);
  }
}

// PATCH /:id/fechas — cambiar SOLO la fecha de emisión y/o de pago de una factura.
// Para quien tiene «Cambiar fechas» (facturas.editar_fechas): no pide el NIF ni
// ningún otro dato de la factura.
//
// `arrastrarAnteriores` (09/12/2026): si la fecha nueva choca con facturas
// anteriores de la serie (409 FECHA_FUERA_DE_ORDEN), las mueve también a esa
// fecha, en la misma transacción. Solo si quien lo pide puede con TODAS: mismo
// permiso (el de la ruta) y facturas de su campus y su alcance. Si alguna no es
// suya, 403 diciendo cuál y quién la lleva.
export async function updateFechas(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!(await tienePermiso(req, 'facturas.editar_fechas'))) {
      throw new AppError('No tienes permiso para cambiar fechas de facturas.', 403, 'FORBIDDEN');
    }
    const parsed = fechasSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError('Fecha inválida (formato YYYY-MM-DD).', 400, 'BAD_DATE');
    const { fechaEmision = null, fechaPago = null, arrastrarAnteriores } = parsed.data;
    if (fechaEmision == null && fechaPago == null) {
      throw new AppError('Indica al menos una fecha.', 400, 'NO_DATE');
    }
    let permitidas = null;
    if (arrastrarAnteriores && fechaEmision) {
      const anteriores = await model.anterioresQueArrastra(id, fechaEmision);
      const ajenas = [];
      for (const a of anteriores) {
        if (!(await puedeConLaFactura(req.user, a.id))) ajenas.push(a);
      }
      if (ajenas.length) {
        const cuales = ajenas.map((a) => `la ${a.codigo}${a.gestora ? ` (la lleva ${a.gestora})` : ''}`).join(', ');
        throw new AppError(
          `No puedes cambiar la fecha de ${cuales}: no es de tu cartera o de tus campus. `
          + 'Puede cambiarla quien la lleva o un administrador del campus, con «Cambiar fecha»; después, cambia la tuya.',
          403, 'ANTERIOR_AJENA',
          { ajenas: ajenas.map((a) => ({ id: a.id, codigo: a.codigo, fecha: a.fecha, gestora: a.gestora || null })) });
      }
      permitidas = anteriores.map((a) => a.id);
    }
    let inv;
    try {
      inv = await model.updateFechas(id, { fechaEmision, fechaPago, arrastrarAnteriores: !!permitidas, permitidas });
    } catch (err) {
      // Choca con las ANTERIORES de la serie: se dice cuáles habría que mover con
      // ella y si son suyas, para que el diálogo ofrezca «Cambiar también…».
      if (!permitidas && err?.code === 'FECHA_FUERA_DE_ORDEN' && err.data?.lado === 'anterior' && fechaEmision) {
        const anteriores = await model.anterioresQueArrastra(id, fechaEmision);
        err.data.arrastraria = [];
        for (const a of anteriores) {
          err.data.arrastraria.push({
            id: a.id, codigo: a.codigo, fecha: a.fecha, gestora: a.gestora || null,
            tuya: !!(await puedeConLaFactura(req.user, a.id)),
          });
        }
      }
      throw err;
    }
    if (inv?.arrastradas?.length) {
      logger.info({ invoiceId: id, userId: req.user?.userId, fechaEmision, arrastradas: inv.arrastradas },
        'cambiar fecha: anteriores de la serie movidas con ella');
    }
    res.json({ success: true, data: inv });
  } catch (e) {
    logger.error({ e: e.message }, 'updateFechas failed');
    next(e);
  }
}

// PATCH /:id/asociar — Opción B: asociar una factura existente a una venta del cliente.
export async function asociarVenta(req, res, next) {
  try {
    const id = Number(req.params.id);
    const conversionId = Number(req.body?.conversionId);
    if (!conversionId) throw new AppError('Falta la venta a asociar.', 400, 'NO_CONVERSION');
    // Sin cliente, la que manda es la venta destino (21/12/2026).
    if (!(await model.esFacturaQueGestiona(req.user.userId, req.user.role, id, { ventaDestino: conversionId }))) {
      throw new AppError('No tienes permiso para gestionar esta factura o esa venta.', 403, 'FORBIDDEN');
    }
    const inv = await model.asociarVenta(id, conversionId);
    if (!inv) throw new AppError('La venta no existe o es de otro proyecto.', 404, 'NOT_FOUND');
    res.json({ success: true, data: inv });
  } catch (e) {
    logger.error({ e: e.message }, 'asociarVenta failed');
    next(e);
  }
}

export async function pdf(req, res, next) {
  try {
    const id = Number(req.params.id);
    const inv = await model.findById(id);
    if (!inv) throw new AppError('Factura no encontrada', 404, 'NOT_FOUND');
    // ?preliminar=1 → vista previa SIN exigir datos completos. Sale con marca de
    // agua "PRELIMINAR / SIN VALIDEZ FISCAL". Sirve para ver la factura aunque
    // falten NIF/dirección del cliente (p.ej. las importadas/auto-emitidas).
    const preliminar = req.query.preliminar === '1' || req.query.preliminar === 'true';
    // ?forzar=1 → descarga la DEFINITIVA (sin marca de agua) aunque falten datos
    // del cliente. Los campos vacíos salen en blanco. El usuario decide descargarla
    // igual y completar luego.
    const forzar = req.query.forzar === '1' || req.query.forzar === 'true';
    // Factura EMITIDA con datos incompletos (auto-emitida al pagar): tiene su
    // número. Por defecto exige datos, pero con ?forzar=1 se descarga igual.
    // Una factura NUEVA no se descarga ni «igualmente» (CRM#1396, Diego 08/12:
    // «que no deje enviar factura ni descargar hasta que se llenen los datos,
    // para las nuevas»). El «forzar» queda para las de antes.
    // Sin DNI/NIF no sale, ni «igualmente» (Diego, 09/12/2026): 409 FALTAN_DATOS_FISCALES.
    if (!preliminar) exigirNifParaSalir(inv);
    if (!preliminar && (!forzar || nifEstrictoPara(inv)) && inv.tipo !== 'proforma' && inv.estado !== 'borrador') {
      const faltan = model.invoiceFaltantes(inv);
      if (faltan.length > 0) {
        throw new AppError(`Para descargar la factura ${inv.codigo || ''} debes rellenar: ${faltan.join(', ')}.`, 400, 'INVOICE_INCOMPLETE');
      }
    }
    // ?vista=gestor → COPIA DE GESTIÓN de un cobro por Stripe: mismo documento pero
    // por el importe NETO liquidado (bruto menos la comisión de Stripe). La factura
    // del alumno siempre va por el bruto. Solo aplica a facturas normales.
    const vistaGestor = req.query.vista === 'gestor' && inv.tipo !== 'proforma' && inv.tipo !== 'rectificativa';
    // ?moneda=eur → la misma factura totalizada EN EUROS. Una factura en divisa
    // sale por defecto en su moneda con el euro entre parentesis debajo; esta es
    // la version para quien la necesita en euros de arriba abajo.
    const enEuros = String(req.query.moneda || '').toLowerCase() === 'eur'
      && String(inv.moneda || 'EUR').toUpperCase() !== 'EUR';
    let bytes;
    // El preliminar y la copia de gestión nunca usan el PDF cacheado (definitivo).
    if (inv.pdf_path && !preliminar && !vistaGestor && !enEuros) {
      try { bytes = await fs.readFile(inv.pdf_path); } catch { bytes = null; }
    }
    if (!bytes) {
      const gen = await service.generatePDF(id, { preliminar, vistaGestor, enEuros });
      bytes = gen.bytes;
    }
    res.setHeader('Content-Type', 'application/pdf');
    // Borrador: no tiene código fiscal todavía.
    const fname = (preliminar ? 'PRELIMINAR-' : '') + (vistaGestor ? 'NETO-' : '') + (enEuros ? 'EUR-' : '') + (inv.codigo ? inv.codigo.replace('/', '-') : `BORRADOR-${inv.id}`);
    res.setHeader('Content-Disposition', `inline; filename="${fname}.pdf"`);
    res.send(Buffer.from(bytes));
  } catch (e) { next(e); }
}

// POST /api/invoices/:id/enviada-whatsapp — «Por enviar»: se descargó el PDF y
// se mandó por WhatsApp. Solo la marca; el PDF lo baja la pantalla.
export async function enviadaPorWhatsapp(req, res, next) {
  try {
    const id = Number(req.params.id);
    const inv = await model.findById(id);
    if (!inv) throw new AppError('Factura no encontrada', 404, 'NOT_FOUND');
    if (inv.estado === 'borrador') throw new AppError('Un borrador no se envía: emítela antes', 409, 'BORRADOR');
    // Sin DNI/NIF tampoco sale por WhatsApp (Diego, 09/12/2026).
    exigirNifParaSalir(inv);
    const { query: q } = await import('../../shared/config/db.js');
    const { rows: [u] } = await q('SELECT nombre FROM users WHERE id = $1', [req.user.userId]);
    const r = await model.markSentWhatsapp(id, u?.nombre || null);
    if (!r) throw new AppError('Esta factura ya estaba enviada', 409, 'YA_ENVIADA');
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
}

export async function send(req, res, next) {
  try {
    const id = Number(req.params.id);
    const inv = await model.findById(id);
    if (!inv) throw new AppError('Factura no encontrada', 404, 'NOT_FOUND');
    if (inv.estado === 'borrador') {
      const faltan = model.invoiceFaltantes(inv);
      throw new AppError(
        `Es un borrador sin validez fiscal: no se puede enviar.${faltan.length ? ` Falta: ${faltan.join(', ')}.` : ''} Usa "Validar y emitir" primero.`,
        400, 'DRAFT_CANNOT_SEND');
    }
    // Emitida pero con datos incompletos (auto-emitida al pagar): no se envía
    // hasta rellenar los datos del cliente.
    // Sin DNI/NIF no se envía (Diego, 09/12/2026): 409 FALTAN_DATOS_FISCALES.
    exigirNifParaSalir(inv);
    if (inv.tipo !== 'proforma') {
      const faltan = model.invoiceFaltantes(inv);
      if (faltan.length > 0) {
        throw new AppError(`Para enviar la factura ${inv.codigo || ''} debes rellenar: ${faltan.join(', ')}.`, 400, 'INVOICE_INCOMPLETE');
      }
    }
    const { email } = req.body || {};
    const result = await service.sendByEmail(id, email);
    res.json({ success: true, data: result });
  } catch (e) {
    logger.error({ e: e.message }, 'send invoice failed');
    next(e);
  }
}

export async function markPaid(req, res, next) {
  try {
    const id = Number(req.params.id);
    const inv = await model.findById(id);
    if (inv?.estado === 'borrador') {
      throw new AppError('Un borrador no puede marcarse pagado: primero "Validar y emitir".', 400, 'DRAFT_CANNOT_PAY');
    }
    await model.markPaid(id, req.body?.fechaPago);
    res.json({ success: true });
  } catch (e) { next(e); }
}

// POST /:id/cobrar-proforma  { importe, fecha, metodo?, notas? }
// Apunta el cobro en la venta y la proforma pasa a ser la factura (mismo numero).
export async function cobrarProforma(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new AppError('Proforma no válida', 400, 'BAD_ID');
    const parsed = cobrarProformaSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const inv = await service.cobrarProforma(id, parsed.data, req.user);
    res.json({ success: true, data: inv });
  } catch (e) { next(e); }
}

// POST /:id/cancel { motivo } — cancelar un borrador o una proforma. Una emitida
// responde 409 FACTURA_EMITIDA: se anula por /:id/anular (CRM#793).
export async function cancel(req, res, next) {
  try {
    const parsed = anularSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    await model.cancel(Number(req.params.id), { motivo: parsed.data.motivo, userId: req.user?.userId });
    res.json({ success: true });
  } catch (e) { next(e); }
}

// POST /:id/anular { motivo } — anular una factura EMITIDA (CRM#793, Diego 18/11).
// Queda quién y por qué, y sale su rectificativa por lo que quede sin abonar.
export async function anular(req, res, next) {
  try {
    const id = Number(req.params.id);
    const parsed = anularSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    if (!(await model.esFacturaQueGestiona(req.user.userId, req.user.role, id))) {
      throw new AppError('Solo puedes anular tus propias facturas.', 403, 'FORBIDDEN');
    }
    const { factura, abono } = await model.anularEmitida(id, { motivo: parsed.data.motivo, userId: req.user?.userId });
    res.json({ success: true, data: { factura, abono } });
  } catch (e) {
    logger.error({ e: e.message }, 'anular invoice failed');
    next(e);
  }
}

// DELETE /:id — borra un borrador o una proforma (solo admin/superadmin).
// Una emitida no se borra: 409 FACTURA_EMITIDA (CRM#793); se anula con su motivo.
export async function destroy(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!(await model.esFacturaQueGestiona(req.user.userId, req.user.role, id))) {
      throw new AppError('Solo puedes eliminar tus propias facturas.', 403, 'FORBIDDEN');
    }
    // Borradores y proformas. Una emitida da 409 FACTURA_EMITIDA: se anula, o,
    // si se emitió por error, POST /:id/eliminar-por-error (CRM#1034).
    const inv = await model.deleteInvoice(id);
    if (inv) logger.warn({ userId: req.user.userId, invoiceId: inv.id, codigo: inv.codigo, estado: inv.estado, tipo: inv.tipo }, 'factura eliminada');
    if (!inv) throw new AppError('Factura no encontrada', 404, 'NOT_FOUND');
    res.json({ success: true, data: { id: inv.id, codigo: inv.codigo } });
  } catch (e) {
    logger.error({ e: e.message }, 'delete invoice failed');
    next(e);
  }
}

// POST /:id/eliminar-por-error — CRM#1034. Una EMITIDA por error, con su motivo:
// solo si no se ha enviado, no tiene cobro y es la última de su serie (si no,
// 409 NO_SE_PUEDE_ELIMINAR con lo que hay que hacer: anularla). Queda el apunte
// en el Registro. La ruta pide `facturas.eliminar_por_error`.
export async function eliminarPorError(req, res, next) {
  try {
    const id = Number(req.params.id);
    const parsed = eliminarPorErrorSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    if (!(await model.esFacturaQueGestiona(req.user.userId, req.user.role, id))) {
      throw new AppError('Solo puedes eliminar tus propias facturas.', 403, 'FORBIDDEN');
    }
    const inv = await model.eliminarEmitidaPorError(id, {
      motivo: parsed.data.motivo, userId: req.user.userId, ip: req.ip || null,
    });
    if (!inv) throw new AppError('Factura no encontrada', 404, 'NOT_FOUND');
    logger.warn({ userId: req.user.userId, invoiceId: inv.id, codigo: inv.codigo }, 'factura emitida eliminada por error');
    res.json({ success: true, data: { id: inv.id, codigo: inv.codigo } });
  } catch (e) {
    logger.error({ e: e.message }, 'eliminar por error failed');
    next(e);
  }
}

// POST /:id/devolver-a-cola — CRM#1301. «Devolver a la cola de facturación»:
// una factura mal emitida y SIN ENVIAR, de tipo normal, sin abono y la última de
// su serie, se borra con su motivo y su cobro vuelve a «Pendientes de facturar»;
// el número queda libre para la buena. Es `eliminarEmitidaPorError` en su modo
// `devolverACola` (409 NO_SE_PUEDE_DEVOLVER si no cumple). La ruta pide
// `facturas.devolver_a_cola`.
//
// Alcance: la gestora, solo sobre las facturas de SUS ventas; la líder, las de
// su equipo (el alcance comercial de siempre). No basta con `facturaDeSuCampus`:
// con «Anular y abonar» una gestora ve y corrige cualquiera de su campus.
export async function devolverACola(req, res, next) {
  try {
    const id = Number(req.params.id);
    const parsed = devolverAColaSchema.safeParse(req.body || {});
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'VALIDATION_ERROR');
    const alcance = await alcanceComercial(req.user);
    if (alcance && !(await model.esProformaDe(alcance, id))) {
      throw new AppError('Solo puedes devolver a la cola las facturas de tus ventas.', 403, 'FORBIDDEN');
    }
    const inv = await model.eliminarEmitidaPorError(id, {
      motivo: parsed.data.motivo, userId: req.user.userId, ip: req.ip || null, devolverACola: true,
    });
    if (!inv) throw new AppError('Factura no encontrada', 404, 'NOT_FOUND');
    logger.warn({ userId: req.user.userId, invoiceId: inv.id, codigo: inv.codigo, paymentId: inv.payment_id }, 'factura devuelta a la cola de facturación');
    res.json({ success: true, data: {
      id: inv.id, codigo: inv.codigo, numero: inv.numero, serie: inv.serie,
      payment_id: inv.payment_id ?? null, conversion_id: inv.conversion_id ?? null,
      // La factura automática de esa venta, en pausa hasta que se corrijan los datos.
      factura_automatica_en_pausa: !!inv.factura_automatica_en_pausa,
    } });
  } catch (e) {
    logger.error({ e: e.message }, 'devolver a la cola failed');
    next(e);
  }
}

export async function rectificar(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!(await model.esFacturaQueGestiona(req.user.userId, req.user.role, id))) {
      throw new AppError('Solo puedes emitir abonos de tus propias facturas.', 403, 'FORBIDDEN');
    }
    const { motivo, parcial, issuerId } = req.body || {};
    const { abono, factura } = await model.rectificarConAutoAnulacion(id, {
      motivo,
      parcial: parcial != null && parcial !== '' ? Number(parcial) : null,
      overrideIssuerId: issuerId ? Number(issuerId) : null,
      userId: req.user?.userId,
    });
    res.json({ success: true, data: { ...abono, anulada_automaticamente: !!factura } });
  } catch (e) {
    logger.error({ e: e.message }, 'rectificar invoice failed');
    next(e);
  }
}

// ─── Emisores (multi-empresa) — solo admin gestiona ──────────────────────────
export async function listIssuers(req, res, next) {
  try {
    const pid = Number(req.query.projectId) || null;
    res.json({ success: true, data: await model.listIssuers(pid) });
  } catch (e) { next(e); }
}

export async function createIssuer(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) throw new AppError('Solo administradoras pueden añadir empresas', 403, 'FORBIDDEN');
    const parsed = issuerSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'BAD_REQUEST');
    const iss = await model.createIssuer(parsed.data, req.user?.userId);
    res.json({ success: true, data: iss });
  } catch (e) { next(e); }
}

export async function updateIssuer(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) throw new AppError('Solo administradoras', 403, 'FORBIDDEN');
    const parsed = issuerSchema.partial().safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'BAD_REQUEST');
    const iss = await model.updateIssuer(Number(req.params.id), parsed.data);
    res.json({ success: true, data: iss });
  } catch (e) { next(e); }
}

export async function deleteIssuer(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) throw new AppError('Solo administradoras', 403, 'FORBIDDEN');
    await model.deleteIssuer(Number(req.params.id));
    res.json({ success: true });
  } catch (e) { next(e); }
}

// Subir logo de empresa emisora al servidor (no solo URL).
export async function uploadIssuerLogo(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) throw new AppError('Solo administradoras', 403, 'FORBIDDEN');
    const id = Number(req.params.id);
    if (!id) throw new AppError('ID inválido', 400, 'INVALID_ID');
    if (!req.file) throw new AppError('Imagen requerida (campo file)', 400, 'FILE_REQUIRED');
    const iss = await model.getIssuer(id);
    if (!iss) throw new AppError('Empresa no encontrada', 404, 'NOT_FOUND');
    if (iss.logo_key) { try { await deleteLocal(iss.logo_key); } catch {} }

    const ext = logoExt(req.file.mimetype);
    const key = `logos/issuer-${id}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
    await saveLocal(key, req.file.buffer);
    const logoUrl = `/api/invoices/issuers/${id}/logo?v=${Date.now()}`;
    const updated = await model.updateIssuer(id, { logoUrl, logoKey: key });
    res.json({ success: true, data: updated });
  } catch (e) { next(e); }
}

export async function getIssuerLogo(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!id) throw new AppError('ID inválido', 400, 'INVALID_ID');
    const iss = await model.getIssuer(id);
    if (!iss?.logo_key) return res.status(404).end();
    const ext = iss.logo_key.split('.').pop();
    let buffer, size;
    try { ({ buffer, size } = await getLocal(iss.logo_key)); }
    catch (e) { if (e.code === 'ENOENT') return res.status(404).end(); throw e; }
    res.setHeader('Content-Type', logoMime(ext));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Content-Length', size);
    res.end(buffer);
  } catch (e) { next(e); }
}

export async function deleteIssuerLogo(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) throw new AppError('Solo administradoras', 403, 'FORBIDDEN');
    const id = Number(req.params.id);
    const iss = await model.getIssuer(id);
    if (!iss) throw new AppError('Empresa no encontrada', 404, 'NOT_FOUND');
    if (iss.logo_key) { try { await deleteLocal(iss.logo_key); } catch {} }
    const updated = await model.updateIssuer(id, { logoUrl: null, logoKey: null });
    res.json({ success: true, data: updated });
  } catch (e) { next(e); }
}

// ── Regímenes fiscales + coletillas ────────────────────────────────────────
export async function listRegimenes(req, res, next) {
  try {
    const pid = Number(req.query.projectId) || null;
    res.json({ success: true, data: await model.listRegimenes(pid) });
  } catch (e) { next(e); }
}

// Motor fiscal: resuelve el régimen aplicable (IVA + coletilla) según producto + cliente.
export async function resolveRegimen(req, res, next) {
  try {
    const pid = projectId(req);
    const { productId, pais, cp, provincia, tipo, vies } = req.query;
    const out = await model.resolveRegimen(pid, {
      productId: productId ? Number(productId) : null,
      pais, cp, provincia, tipo,
      viesValido: vies === 'true' || vies === '1',
    });
    res.json({ success: true, data: out });
  } catch (e) { next(e); }
}
export async function createRegimen(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) throw new AppError('Solo administradoras', 403, 'FORBIDDEN');
    res.json({ success: true, data: await model.createRegimen(req.body) });
  } catch (e) { next(e); }
}
export async function updateRegimen(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) throw new AppError('Solo administradoras', 403, 'FORBIDDEN');
    res.json({ success: true, data: await model.updateRegimen(Number(req.params.id), req.body) });
  } catch (e) { next(e); }
}
export async function deleteRegimen(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) throw new AppError('Solo administradoras', 403, 'FORBIDDEN');
    await model.deleteRegimen(Number(req.params.id));
    res.json({ success: true });
  } catch (e) { next(e); }
}

// ── Plantillas (editor Canva) ──────────────────────────────────────────────
export async function listTemplates(req, res, next) {
  try {
    const pid = Number(req.query.projectId) || null;
    res.json({ success: true, data: await model.listTemplates(pid) });
  } catch (e) { next(e); }
}
export async function getTemplate(req, res, next) {
  try { res.json({ success: true, data: await model.getTemplate(Number(req.params.id)) }); }
  catch (e) { next(e); }
}
export async function createTemplate(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) throw new AppError('Solo administradoras', 403, 'FORBIDDEN');
    res.json({ success: true, data: await model.createTemplate(req.body, req.user?.userId) });
  } catch (e) { next(e); }
}
export async function updateTemplate(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) throw new AppError('Solo administradoras', 403, 'FORBIDDEN');
    res.json({ success: true, data: await model.updateTemplate(Number(req.params.id), req.body) });
  } catch (e) { next(e); }
}
export async function deleteTemplate(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) throw new AppError('Solo administradoras', 403, 'FORBIDDEN');
    await model.deleteTemplate(Number(req.params.id));
    res.json({ success: true });
  } catch (e) { next(e); }
}

export async function ventasSinFactura(req, res, next) {
  try {
    const pid = projectId(req);
    res.json({ success: true, data: await model.listVentasSinFactura({ projectId: pid, from: periodo(req).from, to: periodo(req).to,
      personas: await alcanceDeFacturas(req.user, alcanceDeLider) }) });
  } catch (e) { next(e); }
}

// GET /pendientes-de-anular — CRM-ISEIE#1025. Facturas con abono por el
// total pero sin marcar anuladas (el hueco histórico), para revisar y marcar.
export async function pendientesDeAnular(req, res, next) {
  try {
    const pid = projectId(req);
    // Mismo alcance que Facturas y Ventas sin factura: una líder ve lo suyo y
    // lo de su equipo; una gestora sin equipo, todo el campus (revisión del PR #1085).
    const personas = await alcanceDeFacturas(req.user, alcanceDeLider);
    res.json({ success: true, data: await model.listFacturasConAbonoTotalSinAnular(pid, { personas }) });
  } catch (e) { next(e); }
}

// POST /:id/marcar-anulada-por-abono — CRM-ISEIE#1025. Marca a mano una de
// la lista de arriba, tras revalidar en el servidor que sigue cumpliendo.
export async function marcarAnuladaPorAbono(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!(await model.esFacturaQueGestiona(req.user.userId, req.user.role, id))) {
      throw new AppError('Solo puedes anular tus propias facturas.', 403, 'FORBIDDEN');
    }
    const factura = await model.marcarAnuladaPorAbono(id, req.user?.userId);
    res.json({ success: true, data: factura });
  } catch (e) {
    logger.error({ e: e.message }, 'marcar anulada por abono failed');
    next(e);
  }
}

export async function listSequences(req, res, next) {
  try {
    const pid = projectId(req);
    res.json({ success: true, data: await model.listSequences(pid) });
  } catch (e) { next(e); }
}

export async function setSequence(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) {
      throw new AppError('Solo admin/superadmin/soporte', 403, 'FORBIDDEN');
    }
    const parsed = setSequenceSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'BAD_REQUEST');
    await model.setSequence(parsed.data.projectId, parsed.data.ano, parsed.data.serie, parsed.data.ultimoNumero);
    res.json({ success: true });
  } catch (e) { next(e); }
}

export async function getConfig(req, res, next) {
  try {
    const pid = projectId(req);
    const data = await model.getProjectInvoicerData(pid);
    res.json({ success: true, data });
  } catch (e) { next(e); }
}

export async function updateConfig(req, res, next) {
  try {
    if (!(await tienePermiso(req, 'facturas.configurar'))) {
      throw new AppError('Solo admin/superadmin/soporte', 403, 'FORBIDDEN');
    }
    const parsed = updateConfigSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(parsed.error.errors[0].message, 400, 'BAD_REQUEST');
    await model.updateProjectFacturacionConfig(parsed.data.projectId, parsed.data);
    res.json({ success: true });
  } catch (e) { next(e); }
}

// GET /api/invoices/facturacion-al-dia?projectId=N
export async function facturacionAlDia(req, res, next) {
  try {
    const projectId = parseInt(req.query.projectId);
    if (!projectId) throw new AppError('projectId requerido', 400, 'MISSING_PROJECT');
    // Con equipo comercial (QA del 09/11/2026), solo lo de ella y su equipo.
    const personas = await alcanceDeLider(req.user);
    res.json({ success: true, data: await service.getFacturacionAlDia(projectId, { personas }) });
  } catch (err) { next(err); }
}

// PUT /api/invoices/facturacion-al-dia  { projectId, alDiaHasta }
export async function setFacturacionAlDia(req, res, next) {
  try {
    const projectId = parseInt(req.body?.projectId);
    const alDiaHasta = req.body?.alDiaHasta || null;
    if (!projectId) throw new AppError('projectId requerido', 400, 'MISSING_PROJECT');
    if (alDiaHasta && !/^\d{4}-\d{2}-\d{2}$/.test(alDiaHasta)) {
      throw new AppError('Formato de fecha: YYYY-MM-DD', 400, 'BAD_DATE');
    }
    // Solo quien lleva la facturacion mueve el corte. El superadmin siempre puede.
    // El flag no viaja en el token, asi que se consulta en la base de datos.
    if (!(await tienePermiso(req, 'facturas.cola'))) {
      throw new AppError('Solo quien gestiona la facturación puede mover esta fecha', 403, 'FORBIDDEN');
    }
    const r = await service.setFacturacionAlDia(projectId, alDiaHasta, req.user.userId, req.body?.stripeOkHasta || null);
    res.json({ success: true, data: r });
  } catch (err) { next(err); }
}

// POST /api/invoices/cola/generar  { projectId, paymentId, forzar }
export async function generarDeCola(req, res, next) {
  try {
    const projectId = parseInt(req.body?.projectId);
    const paymentId = parseInt(req.body?.paymentId);
    if (!projectId || !paymentId) throw new AppError('projectId y paymentId requeridos', 400, 'BAD_REQUEST');
    if (!(await tienePermiso(req, 'facturas.cola'))) {
      throw new AppError('Solo quien gestiona la facturación puede emitir desde la cola', 403, 'FORBIDDEN');
    }
    const inv = await service.generarFacturaDePago(projectId, paymentId, req.user.userId,
      {
        forzar: req.body?.forzar === true, personas: await alcanceDeLider(req.user),
        // «Emitir igualmente» tras el aviso de posible duplicada (CRM#819).
        confirmarDuplicada: req.body?.confirmar_duplicada === true,
        // «Facturación 2026» o «Facturación 2027»: solo en los cobros del 30 y 31 de diciembre.
        ano: req.body?.ano ? Number(req.body.ano) : null,
        // El número que haya elegido quien factura. Sin él, el siguiente libre.
        numero: req.body?.numero != null && req.body?.numero !== '' ? Number(req.body.numero) : null,
      });
    res.json({ success: true, data: inv });
  } catch (err) { next(err); }
}

// GET /api/invoices/cola/venta/:conversionId — los cobros de esa venta que
// esperan en la cola y las facturas que ya tiene (CRM#1043).
export async function cobrosDeVentaEnCola(req, res, next) {
  try {
    const conversionId = Number(req.params.conversionId);
    if (!Number.isInteger(conversionId) || conversionId <= 0) throw new AppError('Venta no válida', 400, 'BAD_ID');
    const data = await service.cobrosDeVentaEnCola(conversionId, { personas: await alcanceDeLider(req.user) });
    // Si puede emitirlos aquí mismo: el botón «Emitir ya» solo sale con «Emitir desde la cola».
    res.json({ success: true, data: { ...data, puede_emitir: await tienePermiso(req, 'facturas.cola') } });
  } catch (err) { next(err); }
}

// POST /api/invoices/cola/emitir-hasta  { projectId, hasta }
export async function emitirColaHasta(req, res, next) {
  try {
    const projectId = parseInt(req.body?.projectId);
    const hasta = req.body?.hasta;
    if (!projectId || !hasta) throw new AppError('projectId y hasta requeridos', 400, 'BAD_REQUEST');
    if (!(await tienePermiso(req, 'facturas.cola'))) {
      throw new AppError('Solo quien gestiona la facturación puede emitir desde la cola', 403, 'FORBIDDEN');
    }
    // «Emitir hasta» emite la cola ENTERA del campus: con equipo comercial no
    // (QA del 09/11/2026); sus cobros, uno a uno desde su cola.
    if (await alcanceDeLider(req.user)) {
      throw new AppError('Emitir la cola entera es de administración sin equipo: emite tus cobros uno a uno.', 403, 'FUERA_DE_TU_EQUIPO');
    }
    res.json({ success: true, data: await service.emitirColaHasta(projectId, hasta, req.user.userId) });
  } catch (err) { next(err); }
}


/** GET /invoices/siguiente-numero — que numero saldria ahora, y los huecos. */
export async function siguienteNumero(req, res, next) {
  try {
    const projectId = Number(req.query.projectId);
    if (!projectId) throw new AppError('projectId requerido', 400, 'BAD_REQUEST');
    const issuerId = req.query.issuerId ? Number(req.query.issuerId) : null;
    const ano = req.query.ano ? Number(req.query.ano) : null;
    res.json({ success: true, data: await model.siguienteLibre({ projectId, issuerId, ano }) });
  } catch (e) { next(e); }
}

/** PATCH /invoices/:id/entregada — apunta que ya se le paso al cliente. No envia. */
export async function marcarEntregada(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new AppError('Factura no válida', 400, 'BAD_ID');
    const fila = await model.marcarEntregada(id, {
      entregada: req.body?.entregada !== false,
      userId: req.user?.userId,
    });
    if (!fila) throw new AppError('Esa factura no existe', 404, 'NOT_FOUND');
    res.json({ success: true, data: fila });
  } catch (e) { next(e); }
}
