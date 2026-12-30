/**
 * Asociar un cobro de Stripe a su alumno desde Claude (tarea 2059, 28/12/2026).
 *
 * Es lo mismo que «Asociar» en Finanzas → Pagos Stripe, con dos diferencias:
 *
 *   · Solo entra lo CLARO. Si hay dos ventas posibles, dos cuotas que encajan,
 *     un importe que no cuadra, un reembolso o una disputa, no se adivina: se
 *     contesta qué opciones hay y lo decide quien pregunta.
 *   · NO emite factura. El cobro queda en la cola de facturación y la emite una
 *     persona. No se reembolsa, no se cambian importes y no se crean ni se
 *     borran ventas ni cuotas.
 *
 * Solo existe para quien tiene «Asociar cobros desde Claude»
 * (`mcp.asociar_cobros`), que no trae ningún rol, y además exige el permiso de
 * la pantalla (`stripe.edit`). Queda en la auditoría del MCP, en la ficha y en
 * el propio cobro (`link_method = 'claude'`), y se deshace desde aquí o con
 * «Desasociar» en la pantalla.
 */
import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { diaDeMadrid } from '../../shared/utils/diaDeMadrid.js';
import { acotarProyectos } from './mcp.acceso.js';
import { anotar, exigirPermiso, prospectoDeSuAlcance, tienePermisoMcp } from './mcp.escritura.js';

export const PERMISO_COBROS = 'mcp.asociar_cobros';

export const INSTRUCCIONES_COBROS = 'Además puedes ASOCIAR cobros de Stripe con «asociar_pago_stripe» y deshacerlo con «desasociar_pago_stripe». '
  + 'Busca antes los cobros con «listar_pagos_stripe» (sin_asociar: true) y al alumno con «buscar_prospectos» y «ver_prospecto». '
  + 'Asocia solo si está claro de quién es; si la herramienta contesta que hay varias opciones, no elijas al azar: pregunta. '
  + 'Asociar no emite factura.';

/** Margen entre lo cobrado y la cuota: el redondeo del plan, el mismo que usa la pantalla. */
const MARGEN = 1;
const euros = (n) => `${Number(n).toFixed(2).replace('.', ',')} €`;
const encaja = (a, b) => Math.abs(Number(a) - Number(b)) <= MARGEN + 0.001;
const negar = (texto, codigo, estado = 409) => { throw new AppError(texto, estado, codigo); };

export const puedeAsociarCobros = (userId) => tienePermisoMcp(userId, PERMISO_COBROS);

/** El cargo, si es de sus campus. Si no, no se dice si existe. */
async function cargoDeSusCampus(ambito, cobroId) {
  const campus = acotarProyectos(ambito, {});
  const { rows } = await query(
    `SELECT * FROM stripe_payments WHERE stripe_id = $1 AND project_id = ANY($2::int[]) ORDER BY id LIMIT 2`,
    [cobroId, campus]);
  if (rows.length > 1) negar(`El cobro ${cobroId} está en dos campus: asócialo desde la pantalla Pagos Stripe.`, 'MCP_COBRO_REPETIDO');
  if (!rows[0]) {
    negar(`El cobro ${cobroId} no existe o no es de tus campus. Usa el «stripe_id» que da «listar_pagos_stripe» (empieza por ch_).`, 'MCP_COBRO_FUERA', 404);
  }
  return rows[0];
}

const cuotasDe = async (ventaId) => (await query(
  `SELECT id, numero, importe_previsto::float8 AS importe, fecha_vencimiento::text AS vence,
          fecha_cobro::text AS cobrada_el, payment_id
     FROM conversion_installments WHERE conversion_id = $1 ORDER BY numero, id`, [ventaId])).rows;

const enTexto = (cuotas) => cuotas
  .map((c) => `cuota ${c.numero} (cuota_id ${c.id}, ${euros(c.importe)}, vence ${c.vence || 'sin fecha'})`).join('; ');

/** Cómo queda el cobro: lo que se le devuelve a Claude. */
async function comoQueda(cargoId) {
  const { rows: [r] } = await query(
    `SELECT sp.stripe_id AS cobro, sp.amount::float8 AS importe, sp.lead_id AS prospecto_id, l.nombre AS cliente,
            sp.conversion_id AS venta_id, COALESCE(pr.nombre, cv.producto_contratado) AS formacion,
            cv.importe_total::float8 AS venta_total, cv.importe_pagado::float8 AS venta_cobrado,
            sp.conversion_payment_id AS pago_id,
            ci.id AS cuota_id, ci.numero AS cuota_numero, ci.fecha_cobro::text AS cuota_cobrada_el,
            (SELECT f.codigo FROM invoices f
              WHERE f.payment_id = sp.conversion_payment_id AND f.tipo <> 'proforma' AND f.estado <> 'cancelada'
              ORDER BY f.id LIMIT 1) AS factura
       FROM stripe_payments sp
       LEFT JOIN conversions cv ON cv.id = sp.conversion_id
       LEFT JOIN leads l ON l.id = COALESCE(sp.lead_id, cv.lead_id)
       LEFT JOIN products pr ON pr.id = cv.producto_contratado_id
       LEFT JOIN LATERAL (SELECT * FROM conversion_installments x
                           WHERE x.payment_id = sp.conversion_payment_id ORDER BY x.numero LIMIT 1) ci ON true
      WHERE sp.id = $1`, [cargoId]);
  const { cuota_id: cuotaId, cuota_numero: numero, cuota_cobrada_el: cobrada, factura, ...resto } = r;
  return {
    ...resto,
    cuota: cuotaId ? { id: cuotaId, numero, estado: cobrada ? 'pagada' : 'pendiente', cobrada_el: cobrada } : null,
    factura: factura || 'sin emitir: el cobro queda en la cola de facturación',
  };
}

/** La venta del alumno a la que va el cobro. Con más de una posible, no se elige. */
async function ventaClara(lead, ventaId) {
  const { rows } = await query(
    `SELECT cv.id, cv.project_id, cv.baja_fecha, COALESCE(pr.nombre, cv.producto_contratado) AS formacion,
            cv.importe_total::float8 AS total, cv.importe_pagado::float8 AS cobrado
       FROM conversions cv LEFT JOIN products pr ON pr.id = cv.producto_contratado_id
      WHERE cv.lead_id = $1 ORDER BY cv.id`, [lead.id]);
  if (!rows.length) negar(`El prospecto ${lead.id} no tiene ninguna venta. Desde Claude no se crean ventas.`, 'MCP_SIN_VENTA');
  if (ventaId) {
    return rows.find((v) => Number(v.id) === Number(ventaId))
      || negar(`La venta ${ventaId} no es del prospecto ${lead.id}.`, 'MCP_VENTA_DE_OTRO', 400);
  }
  if (rows.length === 1) return rows[0];
  return negar(`El prospecto ${lead.id} tiene ${rows.length} ventas: ${rows.map((v) => `venta_id ${v.id} «${v.formacion}» (cobrado ${euros(v.cobrado)} de ${euros(v.total)})`).join('; ')}. Indica «venta_id».`, 'MCP_VARIAS_VENTAS');
}

/** La cuota que paga este cobro, o null si la venta no tiene plan. */
async function cuotaClara(venta, importe, cuotaId) {
  const cuotas = await cuotasDe(venta.id);
  if (cuotaId) {
    const c = cuotas.find((x) => Number(x.id) === Number(cuotaId));
    if (!c) negar(`La cuota ${cuotaId} no es de la venta ${venta.id}.`, 'MCP_CUOTA_DE_OTRA_VENTA', 400);
    if (c.cobrada_el) negar(`La cuota ${c.numero} ya está pagada (${c.cobrada_el}).`, 'MCP_CUOTA_YA_PAGADA');
    if (!encaja(c.importe, importe)) negar(`El cobro es de ${euros(importe)} y la cuota ${c.numero} de ${euros(c.importe)}: no encajan (margen de 1 €).`, 'MCP_IMPORTE_NO_ENCAJA');
    return c;
  }
  if (!cuotas.length) {
    const falta = venta.total - venta.cobrado;
    if (importe > falta + MARGEN) negar(`El cobro es de ${euros(importe)} y a la venta ${venta.id} le faltan ${euros(Math.max(0, falta))}.`, 'MCP_COBRO_DE_MAS');
    return null;
  }
  const pendientes = cuotas.filter((c) => !c.cobrada_el);
  const posibles = pendientes.filter((c) => encaja(c.importe, importe));
  if (posibles.length === 1) return posibles[0];
  if (!posibles.length) {
    return negar(`Ninguna cuota pendiente de la venta ${venta.id} encaja con ${euros(importe)}. Pendientes: ${enTexto(pendientes) || 'ninguna'}.`, 'MCP_IMPORTE_NO_ENCAJA');
  }
  return negar(`Hay ${posibles.length} cuotas pendientes de ${euros(importe)}: ${enTexto(posibles)}. Indica «cuota_id» (lo normal es la que vence antes).`, 'MCP_VARIAS_CUOTAS');
}

export async function asociarPago(ambito, { cobro_id, prospecto_id, venta_id, cuota_id, motivo }) {
  await exigirPermiso(ambito, 'stripe.edit', 'Asociar pagos de Stripe');
  const visto = await cargoDeSusCampus(ambito, cobro_id);
  const lead = await prospectoDeSuAlcance(ambito, prospecto_id);
  if (Number(lead.project_id) !== Number(visto.project_id)) {
    negar('El cobro y el prospecto son de campus distintos.', 'MCP_OTRO_CAMPUS', 400);
  }

  const { conElCargoReservado, manualLink } = await import('../stripe-payments/stripe-payments.service.js');
  const stripe = await import('../stripe-payments/stripe-payments.model.js');

  // Todo lo que decide se mira con el cargo reservado: si a la vez entra el aviso
  // de Stripe o alguien pulsa «Asociar», solo gana uno.
  const hacer = async (cargo) => {
    if (cargo.status !== 'succeeded') negar(`El cobro ${cobro_id} no se llegó a cobrar (${cargo.status}).`, 'MCP_COBRO_NO_COBRADO');
    if (cargo.refunded || Number(cargo.refunded_amount) > 0) negar(`El cobro ${cobro_id} está reembolsado: míralo en la pantalla.`, 'MCP_COBRO_REEMBOLSADO');
    if (cargo.disputed) negar(`El cobro ${cobro_id} está en disputa: míralo en la pantalla.`, 'MCP_COBRO_EN_DISPUTA');
    if (String(cargo.currency || 'EUR').toUpperCase() !== 'EUR') negar(`El cobro ${cobro_id} no está convertido a euros: asócialo desde la pantalla.`, 'MCP_COBRO_SIN_CONVERTIR');
    if (cargo.lead_id && Number(cargo.lead_id) !== Number(lead.id)) {
      negar(`El cobro ${cobro_id} ya es de otra persona (prospecto ${cargo.lead_id}).`, 'MCP_COBRO_DE_OTRO');
    }
    const venta = await ventaClara(lead, venta_id);
    if (cargo.conversion_id && Number(cargo.conversion_id) !== Number(venta.id)) {
      negar(`El cobro ${cobro_id} ya está asociado a la venta ${cargo.conversion_id}.`, 'MCP_COBRO_DE_OTRO');
    }
    if (Number(venta.project_id) !== Number(cargo.project_id)) negar('La venta es de otro campus que el cobro.', 'MCP_OTRO_CAMPUS', 400);
    if (venta.baja_fecha) negar(`La venta ${venta.id} está de baja: que lo mire una persona.`, 'MCP_VENTA_DE_BAJA');

    // Ese dinero ya está apuntado a mano: se engancha a ese pago y no suma otra vez.
    const importe = Number(cargo.amount);
    const repetido = await stripe.findPagoDuplicado(venta.id, importe, diaDeMadrid(cargo.stripe_created_at), cargo.stripe_id);
    let cuota = null;
    if (repetido) {
      const { rows: [p] } = await query('SELECT conversion_id FROM conversion_payments WHERE id = $1', [repetido.id]);
      if (Number(p?.conversion_id) !== Number(venta.id)) {
        negar(`El cobro ${cobro_id} ya está apuntado en otra venta (${p?.conversion_id}): que lo mire una persona.`, 'MCP_COBRO_EN_OTRA_VENTA');
      }
      if (cuota_id) {
        const suya = (await cuotasDe(venta.id)).find((c) => Number(c.payment_id) === Number(repetido.id));
        if (Number(suya?.id) !== Number(cuota_id)) {
          negar(`Ese dinero ya está apuntado en la venta ${venta.id}${suya ? `, en la cuota ${suya.numero}` : ''}: no puede pagar la cuota ${cuota_id}. Si es el mismo, repite sin «cuota_id».`, 'MCP_PAGO_YA_APUNTADO');
        }
      }
    } else {
      cuota = await cuotaClara(venta, importe, cuota_id);
    }

    await manualLink(cargo.id, {
      leadId: lead.id, conversionId: venta.id, userId: ambito.userId,
      cuotaId: cuota?.id || null, sinFactura: true, metodo: 'claude',
    });
    return { yaApuntado: Boolean(repetido) };
  };

  const r = await conElCargoReservado(visto, hacer, { ocupado: null });
  if (!r) {
    // Ya tenía su cobro (o lo está enlazando otro ahora mismo).
    const ahora = await comoQueda(visto.id);
    if (ahora.pago_id && Number(ahora.prospecto_id) === Number(lead.id)
        && (!venta_id || Number(venta_id) === Number(ahora.venta_id))
        && (!cuota_id || Number(cuota_id) === Number(ahora.cuota?.id))) {
      return { sin_cambios: true, nota: 'Ya estaba asociado así.', ...ahora };
    }
    negar(ahora.venta_id
      ? `El cobro ${cobro_id} ya está asociado a la venta ${ahora.venta_id}${ahora.cuota ? `, cuota ${ahora.cuota.numero}` : ''}.`
      : `El cobro ${cobro_id} lo está asociando alguien ahora mismo. Prueba en un par de minutos.`, 'MCP_COBRO_YA_ASOCIADO');
  }
  const queda = await comoQueda(visto.id);
  await anotar(lead.id, ambito.userId, `cobro de Stripe ${cobro_id} (${euros(queda.importe)}) asociado a la venta ${queda.venta_id}`
    + `${queda.cuota ? `, cuota ${queda.cuota.numero} pagada` : ''}. Sin emitir factura. Motivo: ${motivo}`);
  return {
    hecho: true,
    ...(r.yaApuntado ? { nota: 'Ese dinero ya estaba apuntado a mano en la venta: se ha enlazado sin sumarlo otra vez.' } : {}),
    ...queda,
  };
}

export async function desasociarPago(ambito, { cobro_id, motivo }) {
  await exigirPermiso(ambito, 'stripe.edit', 'Asociar pagos de Stripe');
  const cargo = await cargoDeSusCampus(ambito, cobro_id);
  if (!cargo.conversion_id && !cargo.lead_id) return { cobro: cobro_id, sin_cambios: true, nota: 'No estaba asociado.' };
  if (cargo.lead_id) await prospectoDeSuAlcance(ambito, cargo.lead_id);
  // Claude solo deshace lo que hizo Claude: lo que asoció una persona o el CRM se
  // quita en la pantalla.
  if (!['claude', 'claude_dedup'].includes(cargo.link_method)) {
    negar(`El cobro ${cobro_id} no se asoció desde Claude: se desasocia en Finanzas → Pagos Stripe.`, 'MCP_NO_ES_DE_CLAUDE');
  }
  const { deshacerAsociacion } = await import('../stripe-payments/stripe-payments.service.js');
  const { cobroBorrado } = await deshacerAsociacion(cargo, { userId: ambito.userId });
  if (cargo.lead_id) await anotar(cargo.lead_id, ambito.userId, `deshecha la asociación del cobro de Stripe ${cobro_id}. Motivo: ${motivo}`);
  return {
    hecho: true, cobro: cobro_id, venta_id: cargo.conversion_id,
    nota: cobroBorrado ? 'El pago se ha quitado de la venta y su cuota vuelve a estar pendiente.'
      : 'Se ha quitado el enlace. El pago que ya estaba apuntado a mano sigue en la venta.',
  };
}

const cobroId = z.string().trim().regex(/^(ch|py|pi)_[A-Za-z0-9_]+$/, 'Un id de cobro de Stripe (ch_…)').max(255)
  .describe('El «stripe_id» de «listar_pagos_stripe» (ch_…)');
const motivo = z.string().trim().min(3).max(300);

export const HERRAMIENTAS_COBROS = [
  {
    nombre: 'asociar_pago_stripe',
    titulo: 'Asociar un cobro de Stripe a su alumno',
    descripcion: 'Asocia un cobro de Stripe sin asociar a un prospecto con venta, apunta el pago en la venta y marca como pagada la cuota que encaja (margen de 1 €). '
      + 'Devuelve cobro, alumno, venta, cuota y cómo queda. NO emite factura: el cobro queda en la cola de facturación. '
      + 'Si el cobro ya es de otra persona, está reembolsado o en disputa, o hay varias ventas o cuotas posibles, no hace nada y dice por qué. '
      + 'Se deshace con «desasociar_pago_stripe» o con «Desasociar» en Pagos Stripe.',
    entrada: {
      cobro_id: cobroId,
      prospecto_id: z.number().int().positive().describe('Id del prospecto o cliente'),
      venta_id: z.number().int().positive().optional().describe('Id de la venta; hace falta si tiene más de una'),
      cuota_id: z.number().int().positive().optional().describe('Id de la cuota; hace falta si encaja más de una'),
      motivo: motivo.describe('Por qué es de esta persona (mismo correo, mismo nombre e importe…)'),
    },
    soloLectura: false,
    ejecutar: (ambito, a) => asociarPago(ambito, a),
  },
  {
    nombre: 'desasociar_pago_stripe',
    titulo: 'Deshacer la asociación de un cobro',
    descripcion: 'Deshace una asociación hecha desde Claude: quita el pago de la venta y la cuota vuelve a pendiente. '
      + 'Si el cobro ya tiene factura emitida no se puede, y lo dice. Lo que asoció una persona se deshace en la pantalla.',
    entrada: { cobro_id: cobroId, motivo: motivo.describe('Por qué se deshace') },
    soloLectura: false,
    ejecutar: (ambito, a) => desasociarPago(ambito, a),
  },
];
