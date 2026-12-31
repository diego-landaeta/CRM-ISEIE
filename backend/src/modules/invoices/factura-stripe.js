import { query } from '../../shared/config/db.js';
import { VENTA_SIN_FACTURA } from '../../shared/utils/facturaFuera.js';
import { logger } from '../../shared/utils/logger.js';

/*
  EL COBRO DE STRIPE SE FACTURA DE UNA VEZ (Diego, 09/12/2026).

    · Cobro por Stripe: la factura sale sola, en el momento, con su número y
      con fecha de emisión = el día en que llegó el cobro (no el día en que se
      genera). No pasa por la cola de facturación.
    · Aunque falte el DNI/NIF: sin él, la factura existe y lo único bloqueado
      es descargarla o enviarla al cliente (nif-para-salir.js). Queda con su
      aviso y «Completar datos», y se envía cuando se completan.
    · La fecha respeta el orden de la serie (`fechaQueCabe`): si el cobro es
      anterior a la última factura de la serie, la factura lleva la fecha de
      esa última (la más cercana al cobro que cabe). Lo normal es que se emita
      al momento y no pase.
    · Cobro manual (transferencia, efectivo, PayPal a mano…): NO entra por
      aquí; sigue yendo a la cola, como siempre.

  Si no puede salir (venta «No requiere factura», facturación pausada por la
  auditoría, posible duplicada, total que no cuadra…), el cobro se queda en la
  cola como hasta ahora y se anota por qué. Nunca rompe el registro del cobro.
*/

/** Emite la factura del cobro de Stripe `paymentId`. La factura, o null si se queda en la cola. */
export async function facturarCobroDeStripe(conversionId, paymentId) {
  if (!conversionId || !paymentId) return null;
  try {
    const { rows: [v] } = await query(`SELECT ${VENTA_SIN_FACTURA('c')} AS sin_factura FROM conversions c WHERE c.id = $1`, [conversionId]);
    if (!v || v.sin_factura) return null;
    // Con la facturación pausada (#765) espera en la cola de la pausa y sale,
    // con la fecha de su cobro, al reanudar.
    const auditoria = await import('../facturacion-auditoria/facturacion-auditoria.service.js');
    if (await auditoria.encolarSiPausada({ paymentId, conversionId, userId: null })) return null;
    const { rows: [cp] } = await query('SELECT importe FROM conversion_payments WHERE id = $1', [paymentId]);
    if (!cp || !(Number(cp.importe) > 0)) return null;
    const model = await import('./invoices.model.js');
    const inv = await model.emitirFacturaDePago(
      conversionId, { paymentId, importe: Number(cp.importe), fechaDelCobro: true }, null);
    if (inv?.id) {
      logger.info({ conversionId, paymentId, invoiceId: inv.id, codigo: inv.codigo, fecha: inv.fecha_emision },
        'cobro de Stripe facturado al momento');
    }
    return inv?.id ? inv : null;
  } catch (err) {
    logger.warn({ err: err.message, code: err.code || null, conversionId, paymentId },
      'cobro de Stripe: la factura no salió sola; el cobro queda en la cola de facturación');
    return null;
  }
}
