import { randomUUID } from 'node:crypto';
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { encrypt, decrypt } from '../../shared/utils/crypto.js';
import { logger } from '../../shared/utils/logger.js';
import { hoyEnMadrid } from '../../shared/utils/diaDeMadrid.js';
import { eventoDeCompra } from './compras-meta.evento.js';
import { enviarEvento } from './compras-meta.client.js';

/**
 * LAS COMPRAS, A META (API de conversiones), para que los anuncios aprendan de quien
 * compra y no solo de quien escribe.
 *
 *  · Un envío por venta, por su total, cuando está cobrada entera. Las cuotas no salen
 *    una a una y editar la venta no la reenvía.
 *  · Con un día de margen: Meta no deja restar una compra ya enviada.
 *  · Meta solo admite eventos de los últimos 7 días: ni histórico, ni cobros que se
 *    apuntan más tarde (salen en la lista como «fuera de plazo»).
 *  · Correo y teléfono, siempre con hash.
 *  · Cada campus, a su píxel. Apagado hasta que alguien lo enciende en la pantalla.
 */
const DIAS_QUE_ADMITE = 6; // 7 de Meta, menos uno: del cobro no se sabe la hora
const REINTENTOS = 5;
const TANDA = 50;

const guardarCifrado = (texto) => { const { encrypted, iv, authTag } = encrypt(texto); return `${iv}:${authTag}:${encrypted}`; };
const abrir = (v) => { const [iv, authTag, encrypted] = String(v).split(':'); return decrypt(encrypted, iv, authTag); };

const fila = async (projectId) => (await query(
  `SELECT a.*, a.desde::text AS desde, u.nombre AS privacidad_nombre
     FROM compras_meta_ajustes a LEFT JOIN users u ON u.id = a.privacidad_por WHERE a.project_id = $1`, [projectId])).rows[0] || null;

/** Lo que ve la pantalla. El token no sale nunca: solo sus cuatro últimas letras. */
export async function ver(projectId) {
  const a = await fila(projectId);
  const { rows: envios } = await query(
    `SELECT e.id, e.conversion_id, e.importe::float AS importe, e.moneda, e.cobrada_el::text AS cobrada_el, e.estado, e.detalle,
            e.intentos, e.intentada_at, l.nombre AS alumno, c.lead_id,
            (e.estado = 'aceptada' AND (c.id IS NULL OR c.baja_fecha IS NOT NULL OR c.importe_pagado < c.importe_total
              OR EXISTS (SELECT 1 FROM conversion_refunds r WHERE r.conversion_id = c.id))) AS deshecha
       FROM compras_meta_envios e
       LEFT JOIN conversions c ON c.id = e.conversion_id
       LEFT JOIN leads l ON l.id = c.lead_id
      WHERE e.project_id = $1 ORDER BY e.id DESC LIMIT 100`, [projectId]);
  const { rows: cuentas } = await query(
    'SELECT estado, COUNT(*)::int AS n FROM compras_meta_envios WHERE project_id = $1 GROUP BY estado', [projectId]);
  return {
    activo: Boolean(a?.activo), pixelId: a?.pixel_id || '', token: a?.token_cifrado ? `••••${a.token_final || ''}` : null,
    moneda: a?.moneda || 'EUR', desde: a?.desde || null,
    privacidad: a?.privacidad_at ? { por: a.privacidad_nombre, el: a.privacidad_at } : null,
    cuentas: Object.fromEntries(cuentas.map((c) => [c.estado, c.n])), envios,
  };
}

export async function guardar(projectId, d, userId) {
  const a = await fila(projectId);
  const pixel = d.pixel_id ?? a?.pixel_id ?? null;
  const token = d.token ? guardarCifrado(d.token) : a?.token_cifrado ?? null;
  const activo = d.activo ?? a?.activo ?? false;
  const confirmada = Boolean(d.privacidad_confirmada || a?.privacidad_at);
  if (activo && !(pixel && token)) throw new AppError('Para encenderlo faltan el píxel y el token.', 409, 'FALTAN_DATOS');
  if (activo && !confirmada) throw new AppError('Antes de encenderlo, confirma que la política de privacidad del campus cubre este envío.', 409, 'FALTA_PRIVACIDAD');
  // Al encender cuenta lo cobrado desde hoy.
  const desde = activo && !a?.activo ? hoyEnMadrid() : a?.desde ?? null;
  await query(
    `INSERT INTO compras_meta_ajustes (project_id, activo, pixel_id, token_cifrado, token_final, moneda, desde, privacidad_por, privacidad_at, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (project_id) DO UPDATE SET activo = EXCLUDED.activo, pixel_id = EXCLUDED.pixel_id, token_cifrado = EXCLUDED.token_cifrado,
       token_final = EXCLUDED.token_final, moneda = EXCLUDED.moneda, desde = EXCLUDED.desde, privacidad_por = EXCLUDED.privacidad_por,
       privacidad_at = EXCLUDED.privacidad_at, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [projectId, activo, pixel, token, d.token ? d.token.slice(-4) : a?.token_final ?? null, d.moneda ?? a?.moneda ?? 'EUR', desde,
      a?.privacidad_at ? a.privacidad_por : (d.privacidad_confirmada ? userId : null),
      a?.privacidad_at ?? (d.privacidad_confirmada ? new Date() : null), userId]);
}

/** Una compra inventada con el código de «Probar eventos» de Meta: no cuenta en los anuncios. */
export async function probar(projectId, codigo, { enviar = enviarEvento } = {}) {
  const a = await fila(projectId);
  if (!a?.pixel_id || !a?.token_cifrado) throw new AppError('Guarda antes el píxel y el token.', 409, 'FALTAN_DATOS');
  const evento = eventoDeCompra({
    evento_id: `prueba-${randomUUID()}`, cobrada_el: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
    importe: 1, moneda: a.moneda, producto: 'Compra de prueba', lead_id: 0, email: 'prueba@example.com',
  });
  return enviar({ pixelId: a.pixel_id, token: abrir(a.token_cifrado), evento, codigoPrueba: codigo });
}

// El día en que quedó cobrada: el de su última cuota cobrada o, sin cuotas, el de la venta.
const COBRADA_EL = `COALESCE((SELECT MAX(i.fecha_cobro) FROM conversion_installments i WHERE i.conversion_id = c.id), c.fecha_conversion)`;

/** Ventas cobradas enteras, con un día de margen y sin enviar. Las mensualidades son cobros de otra venta: no. */
async function apuntarLasNuevas(a, hoy) {
  await query(
    `INSERT INTO compras_meta_envios (project_id, conversion_id, evento_id, importe, moneda, cobrada_el, estado, detalle)
     SELECT x.project_id, x.id, 'venta-' || x.id, x.importe_total, $2, x.cobrada_el,
            CASE WHEN x.cobrada_el < $4::date - ${DIAS_QUE_ADMITE} THEN 'fuera_de_plazo' ELSE 'enviando' END,
            CASE WHEN x.cobrada_el < $4::date - ${DIAS_QUE_ADMITE} THEN 'El cobro se apuntó tarde: Meta solo admite los últimos 7 días' END
       FROM (SELECT c.id, c.project_id, c.importe_total, ${COBRADA_EL} AS cobrada_el
               FROM conversions c JOIN leads l ON l.id = c.lead_id AND l.deleted_at IS NULL
              WHERE c.project_id = $1 AND c.importe_total > 0 AND c.importe_pagado >= c.importe_total
                AND NOT c.es_mensualidad AND c.baja_fecha IS NULL
                AND NOT EXISTS (SELECT 1 FROM conversion_refunds r WHERE r.conversion_id = c.id)
                AND NOT EXISTS (SELECT 1 FROM compras_meta_envios e WHERE e.evento_id = 'venta-' || c.id)) x
      WHERE x.cobrada_el >= $3::date AND x.cobrada_el < $4::date
     ON CONFLICT DO NOTHING`, [a.project_id, a.moneda, a.desde, hoy]);
}

/** Aparta la fila antes de enviar (dos procesos a la vez no la mandan dos veces) y guarda qué contestó Meta. */
async function enviarUna(a, id, token, enviar) {
  const { rows: [e] } = await query(
    `UPDATE compras_meta_envios SET estado = 'enviando', intentos = intentos + 1, intentada_at = NOW(), pixel_id = $2
      WHERE id = $1 AND estado <> 'aceptada' AND (intentada_at IS NULL OR intentada_at < NOW() - INTERVAL '2 minutes')
      RETURNING id, conversion_id, evento_id, importe, moneda, cobrada_el::text AS cobrada_el`, [id, a.pixel_id]);
  if (!e) return null;
  const { rows: [p] } = await query(
    `SELECT c.producto_contratado AS producto, l.id AS lead_id, l.email, l.telefono, u.fbc, u.fbp, u.client_ip, u.user_agent, u.meta_lead_id
       FROM conversions c JOIN leads l ON l.id = c.lead_id AND l.deleted_at IS NULL
       LEFT JOIN LATERAL (SELECT * FROM lead_utms x WHERE x.lead_id = l.id ORDER BY x.id DESC LIMIT 1) u ON true
      WHERE c.id = $1 AND c.importe_pagado >= c.importe_total AND c.baja_fecha IS NULL
        AND NOT EXISTS (SELECT 1 FROM conversion_refunds r WHERE r.conversion_id = c.id)`, [e.conversion_id]);
  const r = p ? await enviar({ pixelId: a.pixel_id, token, evento: eventoDeCompra({ ...p, ...e }) })
    : { estado: 'error', detalle: 'La venta ya no está cobrada: no se ha enviado' };
  await query('UPDATE compras_meta_envios SET estado = $2, detalle = $3 WHERE id = $1', [id, r.estado, r.detalle]);
  return r.estado;
}

const enPlazo = `cobrada_el >= $2::date - ${DIAS_QUE_ADMITE}`;
const caducar = (projectId, hoy) => query(
  `UPDATE compras_meta_envios SET estado = 'fuera_de_plazo', detalle = LEFT(CONCAT_WS(' · ', detalle, 'Han pasado los 7 días que admite Meta'), 300)
    WHERE project_id = $1 AND estado IN ('enviando', 'sin_confirmar', 'error') AND NOT ${enPlazo}`, [projectId, hoy]);

async function enviarLas(a, hoy, estados, maxIntentos, enviar) {
  const { rows } = await query(
    `SELECT id FROM compras_meta_envios WHERE project_id = $1 AND ${enPlazo} AND estado = ANY($3::text[]) AND intentos < $4 ORDER BY id LIMIT ${TANDA}`,
    [a.project_id, hoy, estados, maxIntentos]);
  const r = { aceptadas: 0, fallidas: 0 };
  if (!rows.length) return r;
  const token = abrir(a.token_cifrado);
  for (const { id } of rows) {
    const estado = await enviarUna(a, id, token, enviar);
    if (estado === 'aceptada') r.aceptadas += 1; else if (estado) r.fallidas += 1;
  }
  return r;
}

/** Cada hora: las nuevas y las que Meta no contestó. Las rechazadas esperan a que alguien las reenvíe. */
export async function vuelta({ enviar = enviarEvento, hoy = hoyEnMadrid(), projectId = null } = {}) {
  const { rows } = await query(
    `SELECT a.*, a.desde::text AS desde FROM compras_meta_ajustes a JOIN projects p ON p.id = a.project_id AND p.active
      WHERE a.activo AND NOT COALESCE(p.es_prueba, false) AND ($1::int IS NULL OR a.project_id = $1)`, [projectId]);
  const total = { aceptadas: 0, fallidas: 0 };
  for (const a of rows) {
    try {
      await caducar(a.project_id, hoy);
      await apuntarLasNuevas(a, hoy);
      const r = await enviarLas(a, hoy, ['enviando', 'sin_confirmar'], REINTENTOS, enviar);
      total.aceptadas += r.aceptadas; total.fallidas += r.fallidas;
    } catch (err) {
      logger.error({ err: err.message, projectId: a.project_id }, 'Compras a Meta: no se pudo dar la vuelta');
    }
  }
  return total;
}

/** «Reenviar las fallidas». Mismo identificador de evento: si alguna llegó hace menos de 48 h, Meta cuenta solo una. */
export async function reenviar(projectId, { enviar = enviarEvento, hoy = hoyEnMadrid() } = {}) {
  const a = await fila(projectId);
  if (!a?.activo) throw new AppError('El envío está apagado en este campus.', 409, 'APAGADO');
  await caducar(projectId, hoy);
  return enviarLas(a, hoy, ['enviando', 'sin_confirmar', 'error'], 1000, enviar);
}
