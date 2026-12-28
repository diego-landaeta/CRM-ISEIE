import { query } from '../shared/config/db.js';
import { conPantalla } from '../shared/config/modulosPantalla.js';
import { sendEmail } from '../shared/services/brevo.service.js';
import * as P from '../shared/services/email-plantilla.service.js';
import { candidatas } from '../modules/stripe-payments/aviso-comercial.js';
import { asociarClaros, asociarClarosActivo } from '../modules/stripe-payments/asociar-claros.js';
import { margenDeCuota } from '../modules/conversions/saldar-cuotas.js';
import { logger } from '../shared/utils/logger.js';
import { enMadrid } from './facturasColaboradorJob.js';
import { vigilar } from './latido.js';

/**
 * Correo de los cobros de Stripe sin asociar (tarea 2024, 28/12/2026).
 *
 * La campana ya avisa UNA vez a la comercial cuando el cobro parece de una venta
 * suya (aviso-comercial.js). Si no se resuelve, o si no se sabe de quién es, nadie
 * volvía a acordarse. A las 9:00, 16:00 y 21:00 de Madrid sale un correo por
 * persona con SOLO sus cobros, y se repite mientras sigan sueltos:
 *
 *   · con una venta probable → a quien lleva esa venta;
 *   · con varias, o ninguna  → a los correos de esa empresa, con las candidatas.
 *
 * Dirección recibe un resumen: a las 9:00, lo que lleva más de 48 horas suelto; y en
 * cada pasada, lo que se haya asociado solo (asociar-claros.js, con su interruptor
 * aparte, que va antes que los correos). No crea ventas y no emite facturas.
 *
 * APAGADO DE SERIE. Los correos por empresa van en el .env, no aquí:
 *   STRIPE_SIN_ASOCIAR_CORREO_ACTIVO=true
 *   STRIPE_ASOCIAR_CLAROS_ACTIVO=true
 *   STRIPE_SIN_ASOCIAR_CORREO_A="8:una@x.com,otra@x.com;10:otra@y.com"  (id de sociedad)
 *   STRIPE_SIN_ASOCIAR_RESUMEN_A=direccion@x.com
 */
export const HORAS = [9, 16, 21];
const TICK_MS = 15 * 60 * 1000;
const DIAS_ATRAS = 30;
const HORAS_TARDE = 48;
const euros = (n) => `${Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

export function correoSinAsociarActivo(env = process.env) {
  return conPantalla('STRIPE_SIN_ASOCIAR_CORREO_ACTIVO',
    () => ['1', 'true'].includes(String(env.STRIPE_SIN_ASOCIAR_CORREO_ACTIVO || '').trim().toLowerCase()));
}

const correos = (texto) => [...new Set(String(texto || '').split(',').map((c) => c.trim().toLowerCase()).filter((c) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c)))];

/** "8:a@x,b@x;10:c@y" → Map { 8 → [a@x, b@x], 10 → [c@y] } */
export function correosPorEmpresa(texto) {
  const mapa = new Map();
  for (const trozo of String(texto || '').split(';')) {
    const corte = trozo.indexOf(':');
    const id = Number(trozo.slice(0, corte).trim());
    const lista = correos(trozo.slice(corte + 1));
    if (corte > 0 && Number.isInteger(id) && id > 0 && lista.length) mapa.set(id, lista);
  }
  return mapa;
}

/** Los cobros sueltos, con la venta que ya se avisó como probable, si la hay. */
async function sueltos() {
  const { rows } = await query(
    `SELECT sp.id, sp.project_id, sp.amount::float8 AS importe, sp.stripe_created_at AS entro,
            to_char(sp.stripe_created_at AT TIME ZONE 'Europe/Madrid', 'DD/MM/YYYY') AS dia,
            sp.customer_name AS titular, sp.customer_email AS correo_pagador,
            p.nombre AS campus, p.sociedad_emisora_id AS empresa_id,
            c.lead_id, l.nombre AS alumno, u.email AS correo_comercial
       FROM stripe_payments sp
       JOIN projects p ON p.id = sp.project_id
       LEFT JOIN conversions c ON c.id = sp.aviso_comercial_conversion_id
       LEFT JOIN leads l ON l.id = c.lead_id AND l.deleted_at IS NULL
       LEFT JOIN users u ON u.id = COALESCE(c.vendedora_id, l.responsable_id) AND u.active
      WHERE sp.status = 'succeeded'
        AND sp.conversion_id IS NULL AND sp.conversion_payment_id IS NULL
        AND COALESCE(sp.refunded, false) = false AND COALESCE(sp.refunded_amount, 0) = 0
        AND COALESCE(sp.disputed, false) = false
        AND sp.stripe_created_at > NOW() - make_interval(days => ${DIAS_ATRAS})
        AND sp.stripe_created_at < NOW() - interval '1 hour'
      ORDER BY sp.stripe_created_at`);
  return rows;
}

/** Las fichas que podrían ser, las del mejor nivel y tres como mucho, por cobro. */
async function posibles(projectIds) {
  const porCobro = new Map();
  for (const f of await candidatas(projectIds, await margenDeCuota(query), { conAvisados: true })) {
    const lista = porCobro.get(f.cargo_id) || [];
    if (!lista.some((x) => x.lead_id === f.lead_id)) lista.push(f);
    porCobro.set(f.cargo_id, lista);
  }
  for (const [id, lista] of porCobro) {
    const mejor = Math.min(...lista.map((f) => f.nivel));
    porCobro.set(id, lista.filter((f) => f.nivel === mejor).slice(0, 3));
  }
  return porCobro;
}

const ficha = (leadId, nombre) => `<a href="${P.esc(P.enlace(`leads/${leadId}`))}">${P.esc(nombre || `Ficha ${leadId}`)}</a>`;

function bloque(c, candidatos = []) {
  const quien = [c.titular, c.correo_pagador].filter(Boolean).map(P.esc).join(' · ') || 'sin nombre ni correo';
  let que = 'No se encuentra ninguna ficha. Si sabes de quién es, dilo a administración.';
  if (c.lead_id && c.correo_comercial) que = `Parece de ${ficha(c.lead_id, c.alumno)}. Entra en su ficha y apúntalo con un clic.`;
  else if (c.lead_id) que = `Parece de ${ficha(c.lead_id, c.alumno)}, que no tiene comercial activa. Se apunta desde su ficha con un clic.`;
  else if (candidatos.length) que = `Podría ser de: ${candidatos.map((f) => ficha(f.lead_id, f.alumno)).join(', ')}.`;
  return P.parrafo(`<strong>${P.esc(euros(c.importe))}</strong> · ${P.esc(c.dia)} · ${P.esc(c.campus)}<br>Pagó: ${quien}<br>${que}`);
}

const plural = (n) => (n === 1 ? '1 cobro sin asociar' : `${n} cobros sin asociar`);

export async function avisarCobrosSueltos({ ahora = new Date(), env = process.env } = {}) {
  if (!correoSinAsociarActivo(env)) return { omitido: 'apagado' };
  const { hora } = enMadrid(ahora);
  if (!HORAS.includes(hora)) return { omitido: 'fuera de hora' };
  let lista = await sueltos();
  let solos = [];
  if (lista.length && asociarClarosActivo(env)) {
    solos = await asociarClaros([...new Set(lista.map((c) => c.project_id))], await margenDeCuota(query));
    if (solos.length) lista = await sueltos();
  }
  if (!lista.length && !solos.length) return { cobros: 0, asociados: 0, correos: 0, sin_destino: 0 };

  const pasada = `${ahora.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })}-${hora}`;
  const porEmpresa = correosPorEmpresa(env.STRIPE_SIN_ASOCIAR_CORREO_A);
  const candidatos = await posibles([...new Set(lista.map((c) => c.project_id))]);

  const porPersona = new Map();
  let sinDestino = 0;
  for (const c of lista) {
    const a = c.correo_comercial ? [c.correo_comercial.toLowerCase()] : porEmpresa.get(Number(c.empresa_id)) || [];
    if (!a.length) sinDestino += 1;
    for (const correo of a) porPersona.set(correo, [...(porPersona.get(correo) || []), c]);
  }

  let enviados = 0;
  for (const [to, suyos] of porPersona) {
    const correo = P.correo({
      titulo: plural(suyos.length), resumen: 'Entraron por Stripe y no se sabe de qué venta son',
      bloques: [
        P.parrafo('Estos pagos ya están cobrados, pero no están en ninguna venta. Hasta que se asocien, la cuota del alumno sale como impagada.'),
        ...suyos.map((c) => bloque(c, candidatos.get(c.id))),
        P.nota('Este correo sale a las 9:00, 16:00 y 21:00 mientras quede alguno sin asociar.'),
      ],
    });
    const r = await sendEmail({
      to, subject: `Stripe · ${plural(suyos.length)}`, ...correo, tags: ['stripe-sin-asociar'], cuenta: 'crm',
      clave: `stripe-sin-asociar-${to}-${pasada}`,
    });
    if (r?.sent) enviados += 1;
  }

  const tarde = hora === HORAS[0] ? lista.filter((c) => ahora - new Date(c.entro) > HORAS_TARDE * 3600 * 1000) : [];
  if (tarde.length || solos.length) {
    const trozos = [
      solos.length && (solos.length === 1 ? '1 cobro asociado solo' : `${solos.length} cobros asociados solos`),
      tarde.length && `${plural(tarde.length)} desde hace más de 48 horas`,
    ].filter(Boolean).join(' y ');
    for (const to of correos(env.STRIPE_SIN_ASOCIAR_RESUMEN_A)) {
      const correo = P.correo({
        titulo: trozos, resumen: `Quedan ${plural(lista.length)}`,
        bloques: [
          ...(solos.length ? [P.parrafo('<strong>Asociados solos en esta pasada</strong>, sin emitir factura:'),
            ...solos.map((s) => P.parrafo(`${P.esc(euros(s.importe))} · ${ficha(s.lead_id, s.alumno)} (${P.esc(s.por)} e importe)`))] : []),
          ...(tarde.length ? [P.parrafo(`<strong>Sueltos desde hace más de 48 horas</strong>: ${P.esc(euros(tarde.reduce((s, c) => s + c.importe, 0)))}.`),
            ...tarde.map((c) => bloque(c, candidatos.get(c.id)))] : []),
          P.boton({ texto: 'Ver Pagos Stripe', url: P.enlace('accounting/pagos-stripe') })],
      });
      const r = await sendEmail({
        to, subject: `Stripe · ${trozos}`, ...correo,
        tags: ['stripe-sin-asociar'], cuenta: 'crm', clave: `stripe-sin-asociar-resumen-${to}-${pasada}`,
      });
      if (r?.sent) enviados += 1;
    }
  }
  if (sinDestino) logger.warn({ sinDestino }, 'cobros sin asociar: hay cobros sin nadie a quien avisar (STRIPE_SIN_ASOCIAR_CORREO_A)');
  return { cobros: lista.length, asociados: solos.length, correos: enviados, sin_destino: sinDestino };
}

export function startStripeSinAsociarCorreo() {
  vigilar('stripe_sin_asociar', 'Stripe: correo de cobros sin asociar', () => avisarCobrosSueltos(), TICK_MS, {
    frase: 'A las 9:00, 16:00 y 21:00, un correo a cada comercial con los cobros que siguen sin venta.',
    conHora: true, alArrancarMs: 4 * 60 * 1000,
  });
}
