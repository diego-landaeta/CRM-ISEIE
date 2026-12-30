import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { partesEnMadrid, enMadridA, paraElCampo, desdeElCampo } from '../../shared/utils/horaMadrid.js';
import { ambitoDe } from './facturas-colaborador.service.js';
import { prepararYMandar } from './facturas.service.js';
import { correosActivos } from './facturas.emails.js';

/**
 * El envío de los enlaces del mes, desde la pantalla (CRM-ISEIE#1322): cuándo salen los
 * de cada empresa, a quién no se le manda ese mes y «Enviar ahora».
 *
 * Sin tocar nada, sale como siempre: el último día del mes a las 10:00 de Madrid
 * (`facturasColaboradorJob`). Repetir no duplica: la fila del mes es única por
 * persona y empresa, y cada correo lleva su clave.
 */

export const HORA_DE_SERIE = 10;
/** Desde este día puede salir el del mes en curso; el 5 es el del recordatorio del anterior. */
export const PRIMER_DIA = 6;
/** Hasta este día del mes siguiente puede salir: el enlace vale hasta el 5. */
export const ULTIMO_DIA = 4;
/** Ese último día, hasta las 23:00: la tarea aún tiene que dar una vuelta antes del 5. */
const HORA_TOPE = 23;

const dos = (n) => String(n).padStart(2, '0');

/** El mes cuyos enlaces toca preparar hoy. */
export function periodoDeEnvio(ahora = new Date()) {
  const { anio, mes, dia } = partesEnMadrid(ahora);
  if (dia > ULTIMO_DIA) return `${anio}-${dos(mes)}-01`;
  return mes === 1 ? `${anio - 1}-12-01` : `${anio}-${dos(mes - 1)}-01`;
}

const mesDe = (periodo) => periodo.split('-').map(Number);

/** El último día del mes, a las 10:00 de Madrid. */
export function deSerie(periodo) {
  const [a, m] = mesDe(periodo);
  return enMadridA(a, m, new Date(Date.UTC(a, m, 0)).getUTCDate(), HORA_DE_SERIE);
}

/** Lo programado de un mes: [{ issuer_id, enviar_at }]. Lo mira también la tarea. */
export async function programadas(periodo) {
  const { rows } = await query(
    'SELECT issuer_id, enviar_at FROM facturas_colaborador_envios WHERE periodo = $1::date', [periodo]);
  return rows.map((r) => ({ issuer_id: Number(r.issuer_id), enviar_at: new Date(r.enviar_at) }));
}

/** Por empresa: cuándo sale y a quién le llega. Solo las empresas de quien mira. */
export async function ver(user, ahora = new Date()) {
  const ambito = await ambitoDe(user);
  const periodo = periodoDeEnvio(ahora);
  const { rows } = await query(
    `SELECT ii.id AS issuer_id, ii.razon_social, c.id AS colaborador_id, c.nombre, c.email, c.tipo,
            f.id AS factura_id, f.enviado_at, f.subida_at,
            EXISTS (SELECT 1 FROM facturas_colaborador_fuera x
                     WHERE x.periodo = $1::date AND x.colaborador_id = c.id AND x.issuer_id = ii.id) AS fuera
       FROM colaboradores c
       JOIN colaborador_empresas ce ON ce.colaborador_id = c.id
       JOIN invoice_issuers ii ON ii.id = ce.issuer_id AND ii.activo = true
       LEFT JOIN facturas_colaborador f ON f.colaborador_id = c.id AND f.issuer_id = ii.id
            AND f.periodo = $1::date AND f.anulada_at IS NULL
      WHERE ($2::int[] IS NULL OR ii.id = ANY($2::int[]))
        AND (f.id IS NOT NULL OR ((c.alta_desde IS NULL OR c.alta_desde <= $1::date)
             AND (c.baja_desde IS NULL OR c.baja_desde > $1::date)))
      ORDER BY ii.razon_social, ii.id, c.nombre, c.id`,
    [periodo, ambito]);
  const { rows: fechas } = await query(
    `SELECT e.issuer_id, e.enviar_at, e.updated_at, u.nombre AS cambiado_por
       FROM facturas_colaborador_envios e LEFT JOIN users u ON u.id = e.cambiado_por
      WHERE e.periodo = $1::date`, [periodo]);
  const puesta = new Map(fechas.map((f) => [Number(f.issuer_id), f]));
  const serie = deSerie(periodo);

  const empresas = new Map();
  for (const r of rows) {
    const id = Number(r.issuer_id);
    if (!empresas.has(id)) {
      const p = puesta.get(id);
      const cuando = p ? new Date(p.enviar_at) : serie;
      empresas.set(id, {
        issuer_id: id, razon_social: r.razon_social, enviar_at: cuando, campo: paraElCampo(cuando),
        cambiada: !!p, cambiado_por: p?.cambiado_por ?? null, personas: [],
      });
    }
    empresas.get(id).personas.push({
      colaborador_id: Number(r.colaborador_id), nombre: r.nombre, email: r.email, tipo: r.tipo, enviado_at: r.enviado_at,
      estado: r.subida_at ? 'subida' : r.enviado_at ? 'enviado' : r.fuera ? 'fuera' : 'pendiente',
      // Con la fila ya creada, dejarlo fuera es anularla desde la lista del mes.
      preparada: !!r.factura_id,
    });
  }
  const [a, m] = mesDe(periodo);
  return {
    periodo: periodo.slice(0, 7), ahora: paraElCampo(ahora), hasta: paraElCampo(enMadridA(a, m + 1, ULTIMO_DIA, HORA_TOPE)),
    de_serie: paraElCampo(serie), correos: correosActivos(), empresas: [...empresas.values()],
  };
}

async function comprobarEmpresa(user, issuerId) {
  const ambito = await ambitoDe(user);
  const { rows } = await query('SELECT id FROM invoice_issuers WHERE id = $1 AND activo = true', [issuerId]);
  if (!rows.length || (ambito && !ambito.includes(issuerId))) throw new AppError('Esa empresa no es de tus campus', 403, 'FORBIDDEN');
}

/** Cambia cuándo salen los de una empresa. `cuando` null = como siempre. */
export async function programar(user, { issuerId, cuando }, ahora = new Date()) {
  await comprobarEmpresa(user, issuerId);
  const periodo = periodoDeEnvio(ahora);
  if (cuando === null) {
    await query('DELETE FROM facturas_colaborador_envios WHERE periodo = $1::date AND issuer_id = $2', [periodo, issuerId]);
  } else {
    const fecha = desdeElCampo(cuando);
    if (!fecha) throw new AppError('Fecha u hora inválida', 400, 'VALIDATION_ERROR');
    const [pa, pm] = mesDe(periodo);
    if (fecha <= ahora) throw new AppError('Esa hora ya ha pasado. Para mandarlos ya, usa «Enviar ahora»', 400, 'VALIDATION_ERROR');
    if (fecha < enMadridA(pa, pm, PRIMER_DIA)) throw new AppError(`Como muy pronto, el día ${PRIMER_DIA}`, 400, 'VALIDATION_ERROR');
    if (fecha > enMadridA(pa, pm + 1, ULTIMO_DIA, HORA_TOPE)) {
      throw new AppError(`Como muy tarde, el día ${ULTIMO_DIA} del mes siguiente a las ${HORA_TOPE}:00: el enlace vale hasta el 5`, 400, 'VALIDATION_ERROR');
    }
    await query(
      `INSERT INTO facturas_colaborador_envios (periodo, issuer_id, enviar_at, cambiado_por)
       VALUES ($1::date, $2, $3, $4)
       ON CONFLICT (periodo, issuer_id) DO UPDATE SET enviar_at = $3, cambiado_por = $4, updated_at = NOW()`,
      [periodo, issuerId, fecha, user.userId]);
  }
  logger.info({ periodo, issuerId, cuando, userId: user.userId }, 'Facturas de colaboradores: cambia la fecha del envío');
  return ver(user, ahora);
}

/** Deja a alguien sin enlace ese mes, o lo vuelve a poner. No lo da de baja. */
export async function dejarFuera(user, { issuerId, colaboradorId, fuera }, ahora = new Date()) {
  await comprobarEmpresa(user, issuerId);
  const periodo = periodoDeEnvio(ahora);
  const { rows: [r] } = await query(
    `SELECT EXISTS (SELECT 1 FROM facturas_colaborador f WHERE f.colaborador_id = ce.colaborador_id
              AND f.issuer_id = ce.issuer_id AND f.periodo = $3::date AND f.anulada_at IS NULL) AS preparada
       FROM colaborador_empresas ce WHERE ce.colaborador_id = $1 AND ce.issuer_id = $2`,
    [colaboradorId, issuerId, periodo]);
  if (!r) throw new AppError('Ese colaborador no factura a esa empresa', 404, 'NOT_FOUND');
  if (fuera && r.preparada) throw new AppError('Ya tiene su enlace de este mes. Para quitárselo, anúlalo en la lista del mes', 409, 'CONFLICT');
  if (fuera) {
    await query(
      `INSERT INTO facturas_colaborador_fuera (periodo, colaborador_id, issuer_id, puesto_por)
       VALUES ($1::date, $2, $3, $4) ON CONFLICT DO NOTHING`, [periodo, colaboradorId, issuerId, user.userId]);
  } else {
    await query(
      'DELETE FROM facturas_colaborador_fuera WHERE periodo = $1::date AND colaborador_id = $2 AND issuer_id = $3',
      [periodo, colaboradorId, issuerId]);
  }
  logger.info({ periodo, issuerId, colaboradorId, fuera, userId: user.userId }, 'Facturas de colaboradores: quién recibe el enlace');
  return ver(user, ahora);
}

/** Manda ya los que faltan de una empresa, o el de una persona. */
export async function enviarAhora(user, { issuerId, colaboradorId = null }, ahora = new Date()) {
  await comprobarEmpresa(user, issuerId);
  if (!correosActivos()) throw new AppError('Los correos de facturas de colaboradores están apagados en este entorno', 409, 'CORREOS_APAGADOS');
  const periodo = periodoDeEnvio(ahora);
  const r = await prepararYMandar(periodo, { solo: [issuerId], colaboradorId });
  logger.info({ periodo, issuerId, colaboradorId, userId: user.userId, ...r }, 'Facturas de colaboradores: enviado desde la pantalla');
  return { ...r, estado: await ver(user, ahora) };
}
