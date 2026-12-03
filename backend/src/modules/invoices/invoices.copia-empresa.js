import { query } from '../../shared/config/db.js';
import { logger } from '../../shared/utils/logger.js';
import { correo, parrafo, nota, esc } from '../../shared/services/email-plantilla.service.js';
import { marcaDeLaEmpresa } from '../../shared/services/marca.service.js';

/*
  COPIA DE CADA FACTURA ENVIADA AL CORREO DE FACTURACIÓN DE LA EMPRESA
  (Diego, 03/12/2026: «los mensajes de facturación y facturas de ICTESS deben
  llegar a facturacion@solvenic.es», y lo mismo en todos los campus).

  Las facturas RECIBIDAS (de colaboradores) ya llegan a esa dirección: el aviso
  «Ha llegado 1 factura» va a `invoice_issuers.email` con la copia adjunta. Las
  ENVIADAS al alumno no dejaban rastro en la empresa: como mucho, una copia en
  «Enviados» si el campus tiene buzón conectado.

  Ahora, cada vez que una factura (o un presupuesto) sale al cliente —con el
  botón «Enviar factura» o sola, con la factura automática— sale además una
  copia con el mismo PDF al correo de facturación de su empresa:

    · el de la empresa AHORA (`invoice_issuers.email`), no el que quedó copiado
      en la factura al emitirla: si la empresa cambia de dirección, las copias
      van a la nueva;
    · varias direcciones separadas por comas: una copia a cada una;
    · sin correo de facturación, no hay copia (y no pasa nada);
    · si el cliente es la misma dirección, no se le manda dos veces;
    · nunca rompe el envío: si la copia falla, queda en el registro.

  Sale por `sendEmail`, como todo: con el freno de pruebas (en staging solo
  llega a las direcciones de la lista blanca) y sin repetirse (clave por factura
  y destinatario).
*/

/** «a@x.com, b@x.com» → una dirección por destinatario. */
export function destinatariosDe(email) {
  return String(email || '').split(/[,;\s]+/).map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))
    .filter((e, i, todas) => todas.indexOf(e) === i)
    .map((e) => ({ email: e }));
}

/** El correo de facturación de la empresa de la factura: el de ahora y, si no, el que quedó en ella. */
export async function correoDeLaEmpresa(inv) {
  if (inv?.issuer_id) {
    const { rows: [e] } = await query('SELECT email FROM invoice_issuers WHERE id = $1', [inv.issuer_id]);
    if (e?.email) return e.email;
  }
  return inv?.issuer_email || null;
}

const importe = (inv) => {
  try {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency: inv.moneda || 'EUR' }).format(Number(inv.total || 0));
  } catch { return `${inv.total} ${inv.moneda || ''}`.trim(); }
};

/** El correo de la copia. */
export function armarCopia({ inv, para, marca = null }) {
  const doc = inv.tipo === 'proforma' ? 'Presupuesto' : 'Factura';
  const cliente = inv.cliente_nombre || 'el cliente';
  const asunto = `Copia · ${doc} ${inv.codigo} enviada a ${cliente}`;
  const { htmlContent, textContent } = correo({
    proyecto: marca || {},
    titulo: `${doc} ${inv.codigo} enviada`,
    resumen: `${doc} ${inv.codigo} · ${cliente} · ${importe(inv)}`,
    bloques: [
      parrafo(`Se ha enviado ${doc === 'Factura' ? 'la factura' : 'el presupuesto'} <strong>${esc(inv.codigo)}</strong> a <strong>${esc(cliente)}</strong> (${esc(para)}), por <strong>${esc(importe(inv))}</strong>.`),
      nota(`${inv.issuer_razon_social ? `Emisor: ${esc(inv.issuer_razon_social)}.<br>` : ''}Va adjunta la misma copia en PDF que ha recibido el cliente. Este correo es una copia para el archivo de facturación de la empresa.`),
    ],
  });
  return { asunto, htmlContent, textContent };
}

/**
 * Manda la copia. `para`: a quién se le envió la factura. `attachment`: el mismo
 * adjunto que llevó (`[{ name, content }]`). Nunca lanza.
 */
export async function copiaALaEmpresa({ inv, para, attachment, projectId = null }) {
  try {
    const cliente = String(para || '').trim().toLowerCase();
    const dest = destinatariosDe(await correoDeLaEmpresa(inv)).filter((d) => d.email !== cliente);
    if (!dest.length) return { sent: false, reason: 'SIN_CORREO' };
    const marca = inv.issuer_id ? await marcaDeLaEmpresa(inv.issuer_id).catch(() => null) : null;
    const c = armarCopia({ inv, para: cliente, marca });
    const { sendEmail } = await import('../../shared/services/brevo.service.js');
    const r = await sendEmail({
      to: dest,
      subject: c.asunto,
      htmlContent: c.htmlContent,
      textContent: c.textContent,
      attachment,
      tags: ['factura-copia-empresa', 'factura'],
      projectId: projectId ?? inv.project_id ?? null,
      clave: `factura-copia-empresa-${inv.id}-${cliente}`.slice(0, 200),
    });
    if (!r?.sent && !r?.repetido) {
      logger.warn({ invoiceId: inv.id, motivo: r?.reason }, 'copia de la factura a la empresa: no salió');
    }
    return r;
  } catch (err) {
    logger.warn({ err: err.message, invoiceId: inv?.id }, 'copia de la factura a la empresa: error');
    return { sent: false, reason: 'ERROR' };
  }
}
