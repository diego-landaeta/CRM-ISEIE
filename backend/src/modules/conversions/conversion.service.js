import { AppError } from '../../shared/utils/AppError.js';
import { marcarAdicionales } from './adicionales.js';
import { programarAlta } from '../apostillas/apostillas.alta.js';
import { activa as facturaAutomaticaActiva } from '../factura-automatica/factura-automatica.config.js';
import * as conversionModel from './conversion.model.js';
import * as commissionModel from '../commissions/commission.model.js';
import * as installmentsModel from './installments.model.js';
import { avisoComisionPagada, avisoComisionPagadaAlApuntar, negarSiLaVentaNoSeBorra } from './cobro-facturado.js';
import * as seqModel from '../email-sequences/sequence.model.js';
import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import * as leadModel from '../leads/lead.model.js';
import { dispararCobro } from '../webhooks-salientes/webhooks-salientes.service.js';
import { buscarVentaRepetida, errorVentaYaExiste, apuntarForzada } from './venta-repetida.js';
import { alVender } from '../cursos-pendientes/cursos-pendientes.venta.js';

/**
 * SE HA APUNTADO (O CAMBIADO) UN COBRO: el único sitio desde el que
 * conversiones avisa al webhook de transferencias (Diego, 15/10; migración 206).
 *
 * Lo llaman los cuatro caminos que apuntan un cobro a mano —el alta de la venta
 * con su primer pago, el abono, la proforma «Cobrada» (que entra por
 * `addPayment`) y la cuota cobrada— y la edición de una cuota que pasa A
 * transferencia o depósito. Siempre después del COMMIT, y sin esperar: el envío
 * va por detrás, como la factura y la comisión.
 *
 * Qué sale y qué no lo decide `dispararCobro` con la forma de pago GUARDADA:
 * solo transferencia y depósito. Tarjeta, Stripe, efectivo, Bizum o PayPal,
 * nunca. Los cobros de Stripe ni pasan por aquí: entran por el modelo.
 */
export function cobroApuntado(paymentId, { userId = null, metodo } = {}) {
  dispararCobro(paymentId, { userId, metodo });
}

async function triggerSequences(triggerEvent, leadId, projectId) {
  try {
    const { rows: seqs } = await query(
      `SELECT id FROM email_sequences WHERE project_id = $1 AND trigger_event = $2 AND active = true`,
      [projectId, triggerEvent]
    );
    for (const seq of seqs) await seqModel.startRun(seq.id, leadId);
    if (seqs.length) logger.info({ triggerEvent, leadId, count: seqs.length }, 'Email sequences disparadas');
  } catch (err) {
    logger.warn({ err: err.message, triggerEvent, leadId }, 'Error disparando email sequences');
  }
}


// Un lead no puede comprar antes de existir. Si la fecha de la venta es la
// buena, entonces la que esta mal es la de entrada, y esa no la arregla quien
// registra la venta: por eso el mensaje manda a soporte en vez de dejar pasar
// el dato o pedir que lo cambie por su cuenta.
async function validarFechaNoAnteriorAlLead(leadId, fechaConversion) {
  if (!leadId || !fechaConversion) return;
  const { rows } = await query(
    `SELECT COALESCE(fecha_solicitud, created_at)::date AS entrada,
            to_jsonb(l) ->> 'landing_url' AS landing_url
       FROM leads l WHERE id = $1`,
    [leadId]
  );
  const entrada = rows[0]?.entrada;
  if (!entrada) return;
  const venta = new Date(fechaConversion);
  const alta = new Date(entrada);
  if (Number.isNaN(venta.getTime())) return;
  if (venta < alta) {
    // UN ALTA A MANO NO TIENE «ENTRADA» DE VERDAD (Diego, 28/09). Ana dio de
    // alta hoy a personas que compraron el 22 para registrarles la venta, y
    // esto no la dejaba. Si el prospecto NO vino de la web (sin landing_url),
    // su fecha de entrada es cuando alguien lo tecleó, no cuando pidió
    // información: la que manda es la de la venta. Se lleva la entrada a ese
    // día y se sigue. Si vino de la web, la entrada es real y la venta
    // anterior es un error: eso se sigue parando.
    if (!rows[0]?.landing_url) {
      await query('UPDATE leads SET fecha_solicitud = $2::date, updated_at = NOW() WHERE id = $1', [leadId, fechaConversion]);
      logger.info({ leadId, entradaAntes: entrada, venta: fechaConversion },
        'venta anterior a un alta manual: la entrada pasa a la fecha de la venta');
      return;
    }
    const dia = (d) => new Date(d).toLocaleDateString('es-ES');
    throw new AppError(
      `La fecha de la venta (${dia(venta)}) es anterior a la fecha de entrada del prospecto ` +
      `(${dia(alta)}). Revisa la fecha del pago. Si la correcta es la de la venta, ` +
      `la que está mal es la de entrada: avisa a soporte para que la corrijan.`,
      400, 'FECHA_ANTERIOR_AL_LEAD'
    );
  }
}

/**
 * Con id del catálogo, el programa de la venta se llama como el catálogo (#160).
 * El id manda sobre el texto, siempre: el texto es lo que alguien tecleó (o lo
 * que ya había), el id es lo que se eligió de una lista. Se busca solo por el
 * id: filtrando por campus, un producto de otro campus dejaba el texto malo.
 */
async function ponerNombreDelCatalogo(venta) {
  if (!venta.producto_contratado_id) return;
  try {
    const { rows } = await query('SELECT nombre FROM products WHERE id = $1', [venta.producto_contratado_id]);
    if (rows[0]?.nombre) venta.producto_contratado = rows[0].nombre;
  } catch (err) {
    logger.warn({ err: err.message }, 'nombre del producto por id fallo (no bloqueante)');
  }
}

/**
 * Alta de una venta.
 *
 * `opciones.repetida` (CRM#898): quien llama ya buscó la venta repetida y
 * trae lo que encontró (o null). Lo usa `createSale`, que lo mira ANTES de
 * crear el prospecto. Sin él, se busca aquí con el prospecto de la venta.
 * `data.forzar` crea la venta aunque repita otra, y lo deja apuntado.
 */
export async function create(data, userId, opciones = {}) {
  const forzar = Boolean(data.forzar);
  delete data.forzar;
  const envioFactura = data.envio_factura || null;
  delete data.envio_factura;
  const datosFiscales = data.datos_fiscales || null;
  delete data.datos_fiscales;
  // Validar que el lead pertenece al project_id
  const ok = await conversionModel.leadBelongsToProject(data.lead_id, data.project_id);
  if (!ok) throw new AppError('El lead no pertenece a este proyecto', 400, 'LEAD_PROJECT_MISMATCH');

  // Un lead no puede comprar antes de llegar. Sin esto se colaban ventas con
  // fecha anterior a la entrada y las tasas de conversion salian sin sentido:
  // 220 fichas acabaron asi, con entrada de julio y venta de junio.
  await validarFechaNoAnteriorAlLead(data.lead_id, data.fecha_conversion);

  // Los adicionales (la apostilla, CRM#1298 / ISEIE#913) son líneas de la venta
  // pero no su curso: se marcan aquí y el modelo no los usa para el curso ni
  // les aplica el descuento.
  if (Array.isArray(data.items) && data.items.length) data.items = await marcarAdicionales(data.items);

  // Auto-lookup de producto_contratado_id si llega el texto pero no el id.
  // Evita el bug histórico de tener `producto_contratado` (varchar) sin FK al
  // catálogo de products. Matching por nombre normalizado (sin acentos,
  // lowercase). Solo aceptamos si el match es ÚNICO en el proyecto — si hay
  // varios productos con el mismo nombre normalizado, dejamos NULL para no
  // adivinar mal.
  if (!data.producto_contratado_id && data.producto_contratado) {
    try {
      const { rows } = await query(
        `WITH norm AS (
           SELECT id FROM products
           WHERE project_id = $1 AND active = TRUE
             AND LOWER(TRANSLATE(nombre, 'áéíóúÁÉÍÓÚñÑ', 'aeiouAEIOUnN'))
                 = LOWER(TRANSLATE($2::text, 'áéíóúÁÉÍÓÚñÑ', 'aeiouAEIOUnN'))
         )
         SELECT id FROM norm`,
        [data.project_id, data.producto_contratado]
      );
      if (rows.length === 1) {
        data.producto_contratado_id = rows[0].id;
      } else if (rows.length > 1) {
        logger.warn({ project: data.project_id, texto: data.producto_contratado, candidatos: rows.length },
          'producto_contratado_id: lookup ambiguo, dejamos NULL');
      }
    } catch (err) {
      // No bloqueamos la creación si el lookup falla — solo dejamos NULL y log.
      logger.warn({ err: err.message }, 'auto-lookup producto_contratado_id falló (no bloqueante)');
    }
  }

  /*
    Y EL CAMINO CONTRARIO: con el id del catalogo, el nombre sale de ahi (#160).

    `createSale` manda como `producto_contratado` el NOMBRE DEL CLIENTE
    --«override por service si tiene lookup», dice su comentario-- contando con
    que este bloque lo corrija. Pero el de arriba solo va de texto a id, y
    cuando el id ya viene puesto no se ejecuta: el texto se quedaba tal cual.
    Resultado, toda venta registrada desde el formulario guardaba al cliente
    como producto, y la lista de Ventas enseñaba «Pedro Sanchez» en la columna
    de programa. (`createSale` ya no manda al cliente; esto se queda para
    quien llame con un id y otro texto.)
  */
  await ponerNombreDelCatalogo(data);

  // EL MISMO ALUMNO YA TIENE ESTE PROGRAMA (CRM#898): 409 con la venta que
  // existe, para apuntar ahí el cobro en vez de crear otra.
  const repetida = 'repetida' in opciones
    ? opciones.repetida
    : await buscarVentaRepetida({
      projectId: data.project_id,
      productoId: data.producto_contratado_id || null,
      productoTexto: data.producto_contratado || null,
      leadId: data.lead_id,
    });
  if (repetida && !forzar) throw errorVentaYaExiste(repetida);

  const conv = await conversionModel.create({ ...data, changed_by: userId });

  // Apostilla de La Haya (CRM#1130): si la venta la lleva, nace su ficha y se
  // avisa a su gestora. Después de responder y sin poder tumbar la venta.
  programarAlta(conv.id);

  // «Enviar factura automáticamente» y «Enviar a este correo» (#764, 24/11):
  // antes de que el primer cobro llegue a la factura automática (más abajo,
  // `autoInvoice`), para que el formulario vaya ya al correo confirmado.
  if (envioFactura) {
    try {
      const { guardarEnLaVenta } = await import('../factura-automatica/factura-automatica.envio.js');
      await guardarEnLaVenta(conv.id, envioFactura, userId);
    } catch (err) {
      logger.warn({ err: err.message, conversionId: conv.id }, 'no se pudo guardar el envío de la factura (no bloqueante)');
    }
  }

  // Los datos fiscales que cargó la gestora (25/11), en la ficha, antes de que
  // el primer cobro llegue a la factura automática (`autoInvoice`, más abajo).
  if (datosFiscales && data.lead_id) {
    try {
      const { normalizar } = await import('../factura-automatica/datos-fiscales.js');
      const { guardarFichaFiscal } = await import('../factura-automatica/factura-automatica.model.js');
      await guardarFichaFiscal(data.lead_id, normalizar(datosFiscales));
    } catch (err) {
      logger.warn({ err: err.message, conversionId: conv.id }, 'no se pudieron guardar los datos fiscales de la venta (no bloqueante)');
    }
  }

  if (repetida && forzar) {
    await apuntarForzada(conv.id, repetida.id, userId);
    logger.info({ conversionId: conv.id, repetidaDe: repetida.id, userId }, 'venta repetida creada igualmente (forzar)');
  }

  // Si al cliente ya se le habia emitido una PROFORMA antes de registrar la venta,
  // se engancha ahora. Sin esto la proforma quedaba suelta y no aparecia en su ficha
  // (el panel busca los documentos DE la venta), aunque estuviera en el cliente correcto.
  // Solo se hace si hay UNA sola proforma suelta: con varias no se adivina cual es.
  try {
    const { query } = await import('../../shared/config/db.js');
    const { rows } = await query(
      `SELECT id FROM invoices
        WHERE lead_id = $1 AND tipo = 'proforma' AND conversion_id IS NULL AND estado <> 'cancelada'`,
      [data.lead_id]
    );
    if (rows.length === 1) {
      await query(`UPDATE invoices SET conversion_id = $2, updated_at = NOW() WHERE id = $1`, [rows[0].id, conv.id]);
      logger.info({ conversionId: conv.id, invoiceId: rows[0].id }, 'proforma suelta enganchada a la venta nueva');
    }
  } catch (err) {
    logger.warn({ err: err.message }, 'enganche de proforma suelta fallo (no bloqueante)');
  }

  // Cursos vendidos sin desarrollar (#770): si la venta lleva alguno marcado así
  // en Productos, se crea su «Curso pendiente» (o se suma la alumna), se asigna
  // a su responsable y se le avisa con la fecha límite. `alVender` no lanza:
  // un fallo se queda en el log y la venta sigue.
  await alVender({ conversionId: conv.id, userId });

  // Hook: crear comision automaticamente si hay regla
  commissionModel.createCommissionForConversion(conv.id).catch(err =>
    logger.warn({ err: err.message, conversionId: conv.id }, 'createCommission failed (non-blocking)')
  );

  // Hook: disparar email sequences con trigger conversion_created
  triggerSequences('conversion_created', data.lead_id, data.project_id);

  // Auto-factura del abono inicial: factura SOLO el monto pagado (no el total).
  if (conv._initial_payment_id) {
    autoInvoice(conv.id, userId, { paymentId: conv._initial_payment_id, importe: conv._initial_payment_importe });
    // Si el primer pago fue por transferencia o depósito, el webhook (206).
    // Una venta con forma de pago transferencia y NADA pagado no avisa: aún
    // no ha entrado dinero; avisará el cobro cuando llegue.
    cobroApuntado(conv._initial_payment_id, { userId, metodo: conv._initial_payment_metodo });
  }

  return conv;
}

// Auto-emisión de factura POR PAGO (spec owner 2026-07-16): cada abono genera
// su propia factura por el monto pagado; el resto queda pendiente. No bloqueante:
// si falla se loguea y el pago sigue su curso.
// - Con paymentInfo {paymentId, importe} → factura por ese abono.
// - Sin paymentInfo (legacy) → factura por el total de la conversión.
export function autoInvoice(conversionId, userId = null, paymentInfo = null) {
  /*
    FACTURA AUTOMATICA CON FORMULARIO (#452, gemela de CRM#764). Solo con
    FACTURA_AUTOMATICA_ACTIVA encendido y en los campus de
    FACTURA_AUTOMATICA_CAMPUS: en vez de emitir en el acto con la ficha, pide
    los datos fiscales al alumno y emite con ellos (ver modules/factura-automatica).
    Apagado, o si la venta no le toca (ya se facturaba a mano, tiene proforma),
    sigue el camino de siempre, el de abajo.
  */
  if (paymentInfo?.paymentId && facturaAutomaticaActiva()) {
    import('../factura-automatica/factura-automatica.service.js')
      .then((fa) => fa.alCobrar({ conversionId, paymentId: paymentInfo.paymentId }))
      .then((tomado) => { if (!tomado) autoInvoiceDeSiempre(conversionId, userId, paymentInfo); })
      .catch((err) => logger.warn({ err: err.message, conversionId }, 'factura automatica: fallo (no bloqueante)'));
    return;
  }
  autoInvoiceDeSiempre(conversionId, userId, paymentInfo);
}

function autoInvoiceDeSiempre(conversionId, userId = null, paymentInfo = null) {
  (async () => {
    // El cobro se asocia siempre, pero la factura espera a que la facturacion
    // este al dia hasta esa fecha. Si no, la numeracion se adelantaria a quien
    // esta facturando a mano y ya no habria forma de recolocarla.
    if (paymentInfo?.paymentId) {
      try {
        const { rows } = await query(
          `SELECT cp.fecha::text AS fecha, c.project_id
             FROM conversion_payments cp
             JOIN conversions c ON c.id = cp.conversion_id
            WHERE cp.id = $1`,
          [paymentInfo.paymentId]
        );
        const pg = rows[0];
        if (pg) {
          const invSrv = await import('../invoices/invoices.service.js');
          const ok = await invSrv.puedeFacturarAhora(pg.project_id, pg.fecha, paymentInfo.paymentId);
          if (!ok) {
            logger.info({ conversionId, paymentId: paymentInfo.paymentId, fecha: pg.fecha },
              'factura en espera: va a la cola, hay cobros anteriores sin facturar');
            return;
          }
        }
      } catch (err) {
        logger.warn({ err: err.message }, 'no se pudo comprobar el corte de facturacion, se factura igual');
      }
    }
    const m = await import('../invoices/invoices.model.js');

    // Quien registra la venta no siempre pone los numeros. Si no puede, el cobro
    // se queda en la cola: asi la gestora completa los datos fiscales del cliente
    // con calma y quien factura emite despues, ya con los datos buenos. Antes se
    // emitia en el acto y salian facturas numeradas a nombre del relleno con el
    // que se crea el lead desde WhatsApp.
    if (!(await m.puedeEmitirFactura(userId))) {
      logger.info({ conversionId, userId, paymentId: paymentInfo?.paymentId },
        'factura no emitida: quien registro la venta no pone numeros; el cobro queda en la cola');
      return;
    }

    // Facturacion pausada por la auditoria (#765): el cobro espera en la cola
    // de la pausa y se factura, en orden de cobro, al reanudar.
    if (paymentInfo?.paymentId) {
      const auditoria = await import('../facturacion-auditoria/facturacion-auditoria.service.js');
      if (await auditoria.encolarSiPausada({ paymentId: paymentInfo.paymentId, conversionId, userId })) return;
    }

    const inv = paymentInfo?.paymentId
      ? await m.emitirFacturaDePago(conversionId, { ...paymentInfo, fechaDelCobro: true }, userId)
      : await m.autoEmitirPorPago(conversionId, userId);
    if (inv?.codigo) {
      logger.info({ conversionId, paymentId: paymentInfo?.paymentId, invoiceId: inv.id, codigo: inv.codigo },
        'auto-factura por pago');
    }
  })().catch((err) => {
    // Posible duplicada (CRM#819 / CRM-ISEIE#500): la emision automatica no
    // decide. No emite, y el cobro se queda en la cola con ese motivo.
    if (err?.code === 'POSIBLE_DUPLICADA') {
      logger.info({ conversionId, paymentId: paymentInfo?.paymentId, otra: err.data?.otra?.numero },
        'factura automatica no emitida: posible duplicada; el cobro queda en la cola');
      return;
    }
    logger.warn({ err: err.message, conversionId }, 'auto-factura por pago fallo (no bloqueante)');
  });
}

export async function getById(id) {
  const conversion = await conversionModel.findById(id);
  if (!conversion) throw new AppError('Conversión no encontrada', 404, 'CONVERSION_NOT_FOUND');
  return conversion;
}

export async function listByLead(leadId) {
  return await conversionModel.findByLead(leadId);
}

export async function listProductos(filters) {
  return await conversionModel.listProductos(filters);
}

export async function list(filters) {
  return await conversionModel.findAll(filters);
}

export async function update(id, fields) {
  const existing = await conversionModel.findById(id);
  if (!existing) throw new AppError('Conversión no encontrada', 404, 'CONVERSION_NOT_FOUND');

  // Si cambian importe_total, no puede ser menor a importe_pagado
  if (fields.importe_total !== undefined && fields.importe_total < Number(existing.importe_pagado)) {
    throw new AppError('importe_total no puede ser menor a importe_pagado', 400, 'INVALID_TOTAL');
  }

  // «Atar» en Ventas sin formación manda solo el id: sin esto la venta quedaba
  // atada al curso y con el texto de antes (#160).
  await ponerNombreDelCatalogo(fields);

  const updated = await conversionModel.update(id, fields);
  if (!updated) throw new AppError('No se actualizo', 400, 'NO_FIELDS');
  return updated;
}

// `userId`: quien apunta el cobro (va como `registrado_por` en el webhook).
export async function addPayment(conversionId, data, { userId = null } = {}) {
  const { permitir_duplicado, ...pago } = data || {};
  const result = await conversionModel.addPayment(conversionId, pago,
    { allowDuplicate: !!permitir_duplicado, manual: true });
  if (result.error === 'NOT_FOUND') throw new AppError('Conversión no encontrada', 404, 'CONVERSION_NOT_FOUND');
  if (result.error === 'OVERPAY') throw new AppError('El importe excede el pendiente', 400, 'OVERPAY');
  if (result.error === 'DUPLICATE') {
    const d = result.existing;
    throw new AppError(
      `Ya hay un pago de ${Number(d.importe).toFixed(2)} EUR el ${String(d.fecha).slice(0, 10)} en esta venta. `
      + 'Si de verdad son dos cobros distintos, marca la casilla de duplicado permitido.',
      409, 'DUPLICATE_PAYMENT');
  }
  if (result.error === 'CARGO_STRIPE_SUELTO') {
    // Mismo código que el duplicado: la pantalla ya pregunta «¿registrarlo
    // igualmente?» y, con un sí, vuelve con `permitir_duplicado` (CRM#888).
    const d = result.existing;
    throw new AppError(
      `Ese pago ya entró por Stripe: un cargo de ${Number(d.importe).toFixed(2)} EUR el ${String(d.fecha).slice(0, 10)} `
      + 'de este cliente, sin enlazar a ningún cobro. Enlázalo desde la ficha de la venta en vez de apuntarlo otra vez.',
      409, 'DUPLICATE_PAYMENT', { cargo: d });
  }
  if (result.error === 'DUPLICATE_AUTOMATICO') {
    const d = result.existing;
    const deDonde = d.origen === 'paypal' ? 'PayPal' : 'el extracto del banco';
    throw new AppError(
      `Ese cobro ya entró solo desde ${deDonde}: ${Number(d.importe).toFixed(2)} EUR el ${String(d.fecha).slice(0, 10)}. `
      + 'No se puede apuntar otra vez a mano.',
      409, 'DUPLICATE_AUTOMATIC_PAYMENT');
  }
  // Recalcular comision en cada pago (importe_base = importe_pagado actualizado).
  // La de la gestora ya PAGADA no se reescribe (CRM-ISEIE#858): lo pagado es lo que
  // salió; lo de este cobro se regulariza a mano, igual que al borrar. Y no en
  // silencio (revisión de Diego, 28/11): se espera al recálculo para devolver el
  // aviso, que sale en pantalla. Si falla, el cobro ya está apuntado: no frena.
  let aviso = null;
  try {
    aviso = avisoComisionPagadaAlApuntar(
      await commissionModel.recalculateCommission(conversionId, { conservarPagada: true }));
  } catch (err) {
    logger.warn({ err: err.message, conversionId }, 'recalculateCommission failed (non-blocking)');
  }
  // Auto-factura al registrar el abono: una factura por ESTE pago (su monto).
  if (result.payment?.id) {
    autoInvoice(conversionId, null, { paymentId: result.payment.id, importe: Number(result.payment.importe) });
    // Transferencia o depósito: el webhook (206). Aquí entran el abono y la
    // proforma «Cobrada».
    cobroApuntado(result.payment.id, { userId, metodo: result.payment.metodo });
  }
  return { ...result, aviso };
}

export async function removePayment(paymentId, { userId = null, ip = null } = {}) {
  const deleted = await conversionModel.deletePayment(paymentId, { userId, ip });
  if (!deleted) throw new AppError('Pago no encontrado', 404, 'PAYMENT_NOT_FOUND');
  await recalcularComisionTrasBorrar(deleted.conversion_id);
  return { message: 'Pago eliminado', aviso: avisoComisionPagada(deleted.comision_pagada) };
}

// La comision sale de lo cobrado: al quitar un cobro se recalcula, igual que
// al apuntarlo (CRM#1230: el cobro repetido inflaba tambien la comision). Pero
// la ya PAGADA no se rebaja: ese dinero ya salio; se avisa y se regulariza a
// mano. Lo mismo para «Eliminar pago» y «Deshacer el pago».
async function recalcularComisionTrasBorrar(conversionId) {
  try {
    await commissionModel.recalculateCommission(conversionId, { conservarPagada: true });
  } catch (err) {
    logger.warn({ err: err.message, conversionId }, 'recalculateCommission failed (non-blocking)');
  }
}

// «Deshacer el pago» de una cuota: borra su cobro con la misma regla que
// «Eliminar pago» y recalcula la comision igual (CRM#1228 + CRM#1230).
export async function unpayInstallment(instId, { userId = null, ip = null } = {}) {
  const cuota = await installmentsModel.unpay(instId, { userId, ip });
  if (!cuota) return null;
  const { comision_pagada: comisionPagada, ...resto } = cuota;
  await recalcularComisionTrasBorrar(resto.conversion_id);
  return { ...resto, aviso: avisoComisionPagada(comisionPagada) };
}

export async function movePayment(paymentId, destinoConversionId, { comentario = null, userId = null, ip = null } = {}) {
  const result = await conversionModel.movePayment(paymentId, destinoConversionId, { comentario, userId, ip });
  if (result.error === 'NOT_FOUND') throw new AppError('Pago no encontrado', 404, 'PAYMENT_NOT_FOUND');
  if (result.error === 'SAME_CONVERSION') throw new AppError('Ese cobro ya es de esta venta', 400, 'SAME_CONVERSION');
  if (result.error === 'DESTINO_NOT_FOUND') throw new AppError('Esa venta destino no existe', 404, 'CONVERSION_NOT_FOUND');
  if (result.error === 'DISTINTO_CAMPUS') throw new AppError('Las dos ventas tienen que ser del mismo campus', 400, 'DISTINTO_CAMPUS');
  if (result.error === 'PAYMENT_IS_ADICIONAL') throw new AppError('Ese cobro es de un adicional de la venta: no se puede mover', 400, 'PAYMENT_IS_ADICIONAL');
  if (result.error === 'PAYMENT_HAS_REFUND') throw new AppError('Ese cobro ya tiene una devolución apuntada: no se puede mover', 400, 'PAYMENT_HAS_REFUND');
  if (result.error === 'OVERPAY') throw new AppError('El importe excede el pendiente de la venta destino', 400, 'OVERPAY');
  // La comisión ya PAGADA no se reescribe (igual que al borrar o apuntar un
  // cobro), y se avisa de cada venta por separado si hace falta (revisión de
  // molinangel, 28/12: faltaba `conservarPagada` aquí).
  let avisoOrigen = null;
  let avisoDestino = null;
  try {
    avisoOrigen = avisoComisionPagadaAlApuntar(
      await commissionModel.recalculateCommission(result.origenId, { conservarPagada: true }));
  } catch (err) {
    logger.warn({ err: err.message, conversionId: result.origenId }, 'recalculateCommission failed (non-blocking)');
  }
  try {
    avisoDestino = avisoComisionPagadaAlApuntar(
      await commissionModel.recalculateCommission(result.destinoId, { conservarPagada: true }));
  } catch (err) {
    logger.warn({ err: err.message, conversionId: result.destinoId }, 'recalculateCommission failed (non-blocking)');
  }
  return { message: 'Cobro movido', origenId: result.origenId, destinoId: result.destinoId, aviso: avisoOrigen || avisoDestino };
}

export async function buscarDestino(paymentId, q, { responsableIds = null } = {}) {
  const rows = await conversionModel.buscarDestino(paymentId, q, { responsableIds });
  if (rows === null) throw new AppError('Pago no encontrado', 404, 'PAYMENT_NOT_FOUND');
  return rows;
}

export async function refundExcess(paymentId, { userId = null, ip = null, comentario = null } = {}) {
  const result = await conversionModel.refundExcess(paymentId, { userId, ip, comentario });
  if (result.error === 'NOT_FOUND') throw new AppError('Pago no encontrado', 404, 'PAYMENT_NOT_FOUND');
  if (result.error === 'NOT_OVERPAID') throw new AppError('Esta venta no tiene cobrado de más', 400, 'NOT_OVERPAID');
  await recalcularComisionTrasBorrar(result.conversionId);
  return {
    message: result.borrado ? 'Pago eliminado' : 'Cobro reducido al importe que corresponde',
    devuelto: result.devuelto,
    importeFinal: result.importeFinal,
    borrado: result.borrado,
    aviso: result.borrado ? avisoComisionPagada(result.comisionPagada) : null,
  };
}

export async function remove(id, { reason, motivo, userId } = {}) {
  const existing = await conversionModel.findById(id);
  if (!existing) throw new AppError('Conversión no encontrada', 404, 'CONVERSION_NOT_FOUND');

  // Con facturas sin anular o comisiones ya pagadas no se borra (CRM-ISEIE#862): se
  // mira antes, para contestar pronto. Lo que manda es la comprobación del
  // modelo, con la venta bloqueada; Moodle y Stripe van después de ella, dentro
  // del borrado (revisión de Diego, 28/11).
  await negarSiLaVentaNoSeBorra({ query }, id);
  await conversionModel.deleteConversion(id);

  // Rastro en lead_interactions para auditoría, cuando ya se ha borrado: un 409
  // (o Stripe que no deja cancelar) no deja una nota de algo que no pasó.
  if (existing.lead_id && reason) {
    try {
      const { query } = await import('../../shared/config/db.js');
      const REASON_LABELS = {
        duplicada: 'Compra duplicada',
        error_carga: 'Error al cargar',
        anulacion_cliente: 'Anulación del cliente',
        otro: 'Otro',
      };
      const nota = `Compra eliminada — ${REASON_LABELS[reason] || reason}: ${existing.producto_contratado} (${existing.importe_total}€)${motivo ? `. Motivo: ${motivo}` : ''}`;
      await query(
        `INSERT INTO lead_interactions (lead_id, tipo, nota, created_by, fecha)
         VALUES ($1, 'nota', $2, $3, NOW())`,
        [existing.lead_id, nota, userId || null]
      );
    } catch (err) {
      // El log no debe bloquear el borrado
    }
  }

  await devolverEstadoSiNoQuedanVentas(existing.lead_id, userId);
  return { message: 'Conversión eliminada', reason, motivo };
}

/*
  BORRAR LA ULTIMA VENTA DEVUELVE LA FICHA A DONDE ESTABA (06/10).

  Registrar una venta pone la ficha en «convertido»; borrarla la dejaba ahi. Con
  ninguna venta, no salia ni en Prospectos (esconde los convertidos) ni en
  Clientes (solo los que tienen venta). Paso en MultiCRM con Orlando
  Villalobos (ICTESS): venta registrada a las 17:03, borrada a las 19:24 como
  «Error al cargar», y al dia siguiente no lo encontraba. Igual aqui.

  Vuelve al ultimo estado que tuvo antes de «convertido» (el historial), y si no
  hay ninguno, a «contactado»: si se le llego a vender, se hablo con el. Solo si
  ya no le queda ninguna venta y sigue en «convertido» --si alguien lo cambio a
  mano despues, eso manda--.

  Con `updateStatus` (estado + historial) y no con `changeStatus`, que dispara
  las secuencias de correo de «cambio de estado»: borrar una venta mal cargada
  no puede escribirle a nadie. Y si falla, la venta ya esta borrada: se avisa en
  el registro y ya.
*/
async function devolverEstadoSiNoQuedanVentas(leadId, userId) {
  if (!leadId) return;
  try {
    const { rows: [l] } = await query(
      `SELECT l.status,
              EXISTS (SELECT 1 FROM conversions c WHERE c.lead_id = l.id) AS quedan_ventas,
              (SELECT h.status_nuevo FROM lead_status_history h
                WHERE h.lead_id = l.id AND h.status_nuevo <> 'convertido'
                ORDER BY h.changed_at DESC, h.id DESC LIMIT 1) AS antes
         FROM leads l WHERE l.id = $1`,
      [leadId]);
    if (!l || l.quedan_ventas || l.status !== 'convertido') return;
    await leadModel.updateStatus(leadId, l.antes || 'contactado', 'convertido', userId || null);
  } catch (err) {
    logger.warn({ err: err.message, leadId }, 'No se pudo devolver la ficha a su estado tras borrar su ultima venta');
  }
}
