import { query } from '../../shared/config/db.js';
import { sendEmail } from '../../shared/services/brevo.service.js';
import * as P from '../../shared/services/email-plantilla.service.js';
import { marcaDeLosCampus, remitenteDe, nombreCortoDeEmpresa } from '../../shared/services/marca.service.js';
import { veTodoElCrm, campusDeLaPersona } from '../../shared/utils/ambito.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';

/**
 * EL REMITENTE DE «AVISAR AL TUTOR», DESDE LA PANTALLA (CRM#1251 / CRM-ISEIE#869).
 *
 * Norma del 27/11: todo ajuste desde el frontal. El buzón del que sale el aviso
 * de comisiones —y al que contesta el tutor con su factura— y el nombre con el
 * que sale se ponen por empresa en Comisiones de tutores › «Remitente del
 * aviso», con el permiso `tutores.ajustes`. Se guardan en
 * `aviso_tutor_remitentes` (migración 402) y valen en el siguiente aviso, sin
 * reiniciar: se leen en cada envío.
 *
 * EL ORDEN, para el buzón:
 *   1. lo puesto en la pantalla, si todas las empresas del aviso dicen el mismo;
 *   2. `AVISO_TUTOR_FROM` del `.env` (lo de antes: queda de respaldo);
 *   3. el correo de la empresa (`invoice_issuers.email`), si factura a una sola;
 *   4. nada: sale con el remitente de la marca, como cualquier otro correo.
 * Y para el nombre: la pantalla, `AVISO_TUTOR_FROM_NAME` o «<marca> · Facturación».
 *
 * Tiene que estar verificado en Brevo. Si no lo está, `sendEmail` lo reintenta
 * por la cuenta del CRM: llega igual, con otro remitente. «Probar» lo dice.
 */

/** El mismo criterio que ya usaba el aviso con el correo de la empresa. */
export const CORREO_VALIDO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const limpio = (v) => {
  const s = String(v ?? '').trim();
  return s || null;
};

/**
 * Lo puesto en la pantalla para esas empresas: issuer_id → { email, nombre,
 * cambiadoPor, cambiadoAt }. Sin la migración 402, nada (manda lo de antes).
 */
export async function remitentesGuardados(issuerIds = []) {
  const ids = [...new Set((issuerIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return new Map();
  try {
    const { rows } = await query(
      `SELECT r.issuer_id, r.email, r.nombre, r.updated_at, u.nombre AS cambiado_por
         FROM aviso_tutor_remitentes r
         LEFT JOIN users u ON u.id = r.updated_by
        WHERE r.issuer_id = ANY($1::int[])`,
      [ids],
    );
    return new Map(rows.map((r) => [Number(r.issuer_id), {
      email: limpio(r.email),
      nombre: limpio(r.nombre),
      cambiadoPor: r.cambiado_por || null,
      cambiadoAt: r.updated_at || null,
    }]));
  } catch (err) {
    if (err?.code !== '42P01') logger.warn({ err: err.message }, 'Aviso al tutor: no se pudo leer el remitente de la pantalla');
    return new Map();
  }
}

/**
 * Lo que dice la pantalla para un campo (`email` o `nombre`) del aviso: solo si
 * TODAS sus empresas lo tienen puesto y dicen lo mismo. Un aviso con dos
 * empresas y un buzón puesto solo en una no puede mandar la factura de la otra
 * a ese buzón: entonces se sigue con lo de antes. Las líneas sin empresa no
 * cuentan (el correo ya le pide que pregunte).
 */
export function deLaPantalla(grupos = [], campo) {
  const conEmpresa = (grupos || []).filter((g) => g?.empresa);
  if (!conEmpresa.length) return undefined;
  const valores = conEmpresa.map((g) => limpio(g.empresa.remitente?.[campo]));
  if (valores.some((v) => !v)) return undefined;
  const distintos = [...new Set(valores.map((v) => (campo === 'email' ? v.toLowerCase() : v)))];
  return distintos.length === 1 ? distintos[0] : undefined;
}

/**
 * El remitente del aviso y de dónde sale cada parte. `origen` del buzón:
 * 'pantalla' | 'servidor' | 'empresa' | 'marca'; del nombre:
 * 'pantalla' | 'servidor' | 'marca'.
 */
export function remitenteDelAviso(datos, { marcaNombre = null, env = process.env } = {}) {
  const grupos = datos?.grupos || [];
  let email; let origenEmail;
  const enPantalla = deLaPantalla(grupos, 'email');
  const delServidor = limpio(env.AVISO_TUTOR_FROM);
  if (enPantalla) { email = enPantalla; origenEmail = 'pantalla'; }
  else if (delServidor) { email = delServidor; origenEmail = 'servidor'; }
  else {
    const correos = [...new Set(grupos
      .map((g) => String(g.empresa?.email || '').trim().toLowerCase())
      .filter((e) => CORREO_VALIDO.test(e)))];
    if (correos.length === 1) { email = correos[0]; origenEmail = 'empresa'; }
    else { email = undefined; origenEmail = 'marca'; }
  }

  let nombre; let origenNombre;
  const nombreEnPantalla = deLaPantalla(grupos, 'nombre');
  const nombreDelServidor = limpio(env.AVISO_TUTOR_FROM_NAME);
  if (nombreEnPantalla) { nombre = nombreEnPantalla; origenNombre = 'pantalla'; }
  else if (nombreDelServidor) { nombre = nombreDelServidor; origenNombre = 'servidor'; }
  else { nombre = marcaNombre ? `${marcaNombre} · Facturación` : 'Facturación'; origenNombre = 'marca'; }

  return { email, nombre, origenEmail, origenNombre };
}

/** El buzón de facturación del aviso (ver el orden arriba). */
export function buzonDeFacturacion(datos, env = process.env) {
  return remitenteDelAviso(datos, { env }).email;
}

// ── La pantalla ─────────────────────────────────────────────────────────────

/**
 * Que la empresa sea de quien pide: alguno de sus campus es de ella. Super
 * admin y soporte, todas. Fuera de lo suyo, 404: no se confirma que exista.
 */
export async function exigirEmpresaSuya(req, issuerId) {
  const id = Number(issuerId);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('Empresa no encontrada', 404, 'NOT_FOUND');
  const todo = veTodoElCrm(req.user);
  const mios = todo ? null : await campusDeLaPersona(req.user?.userId);
  const { rows } = await query(
    `SELECT 1 FROM projects p
       JOIN invoice_issuers i ON i.id = p.sociedad_emisora_id
      WHERE i.id = $1 AND ($2::int[] IS NULL OR p.id = ANY($2::int[]))
      LIMIT 1`,
    [id, todo ? null : (mios.length ? mios : [-1])],
  );
  if (!rows.length) throw new AppError('Empresa no encontrada', 404, 'NOT_FOUND');
}

/**
 * Las empresas de quien mira (las de sus campus; super admin y soporte, todas
 * las que tienen algún campus), cada una con lo puesto en la pantalla y con el
 * remitente con el que saldría HOY su aviso y de dónde sale cada parte.
 */
export async function empresasDelAviso(req, { soloIssuer = null, env = process.env } = {}) {
  const todo = veTodoElCrm(req.user);
  const mios = todo ? null : await campusDeLaPersona(req.user?.userId);
  const { rows } = await query(
    `SELECT i.id, i.razon_social, i.alias, i.email,
            array_agg(p.id ORDER BY p.id) AS campus
       FROM invoice_issuers i
       JOIN projects p ON p.sociedad_emisora_id = i.id
      WHERE ($1::int[] IS NULL OR p.id = ANY($1::int[]))
        AND ($2::int IS NULL OR i.id = $2)
      GROUP BY i.id
      ORDER BY COALESCE(NULLIF(i.alias, ''), i.razon_social)`,
    [todo ? null : (mios.length ? mios : [-1]), soloIssuer ? Number(soloIssuer) : null],
  );
  const guardados = await remitentesGuardados(rows.map((r) => r.id));
  return Promise.all(rows.map(async (r) => {
    const campus = (r.campus || []).map(Number);
    const marca = await marcaDeLosCampus(campus).catch(() => null);
    const g = guardados.get(Number(r.id)) || null;
    const efectivo = remitenteDelAviso(
      { grupos: [{ empresa: { email: r.email, remitente: g } }] },
      { marcaNombre: marca?.nombre || null, env },
    );
    return {
      id: Number(r.id),
      nombre: nombreCortoDeEmpresa(r),
      razon_social: r.razon_social,
      campus,
      email_empresa: limpio(r.email),
      en_pantalla: g ? { email: g.email, nombre: g.nombre } : null,
      cambiado_por: g?.cambiadoPor || null,
      cambiado_at: g?.cambiadoAt || null,
      sale_de: {
        email: efectivo.email || null,
        nombre: efectivo.nombre,
        origen_email: efectivo.origenEmail,
        origen_nombre: efectivo.origenNombre,
      },
    };
  }));
}

/** Una fila del Registro (user_activity_log). Nunca lanza. */
async function anotar(req, details) {
  try {
    await query(
      'INSERT INTO user_activity_log (user_id, action, details, ip_address) VALUES ($1, $2, $3, $4)',
      [req.user?.userId || null, 'tutores.remitente_aviso', JSON.stringify(details), req.ip || req.headers?.['x-forwarded-for'] || null],
    );
  } catch (err) {
    logger.error({ err: err.message }, 'Aviso al tutor: no se pudo anotar el cambio de remitente en el Registro');
  }
}

/**
 * Pone el buzón y el nombre de una empresa. Los dos vacíos = quitarlo de la
 * pantalla: vuelve a mandar lo de antes (`.env` o el correo de la empresa).
 */
export async function guardarRemitente(req, issuerId, { email = null, nombre = null } = {}) {
  const id = Number(issuerId);
  await exigirEmpresaSuya(req, id);
  const antes = (await remitentesGuardados([id])).get(id) || null;
  const correo = limpio(email)?.toLowerCase() || null;
  const nom = limpio(nombre);
  if (!correo && !nom) {
    await query('DELETE FROM aviso_tutor_remitentes WHERE issuer_id = $1', [id]);
  } else {
    await query(
      `INSERT INTO aviso_tutor_remitentes (issuer_id, email, nombre, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (issuer_id) DO UPDATE
         SET email = EXCLUDED.email, nombre = EXCLUDED.nombre,
             updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [id, correo, nom, req.user?.userId || null],
    );
  }
  const despues = { email: correo, nombre: nom };
  if ((antes?.email || null) !== correo || (antes?.nombre || null) !== nom) {
    await anotar(req, {
      empresa: id,
      antes: { email: antes?.email || null, nombre: antes?.nombre || null },
      despues,
    });
  }
  const [empresa] = await empresasDelAviso(req, { soloIssuer: id });
  return empresa;
}

/**
 * Lo que contesta «Probar», en castellano. `r` es lo que devuelve `sendEmail`.
 * `verificado`: true si salió con ese buzón, false si Brevo no lo aceptó (y
 * salió por la cuenta del CRM o no salió), null si no hay buzón propio.
 */
export function explicarPrueba(r, { buzon = null, para }) {
  if (r?.sent && !r.primerFallo) {
    return {
      enviado: true,
      verificado: buzon ? true : null,
      mensaje: buzon
        ? `Enviado a ${para} desde ${buzon}${r.via === 'buzon' ? ' (por su propio buzón)' : ''}. Contéstalo para comprobar que la respuesta llega a ${buzon}.`
        : `Enviado a ${para}. Esta empresa no tiene buzón propio: el aviso sale con el remitente de la marca.`,
    };
  }
  if (r?.sent && r.primerFallo) {
    return {
      enviado: true,
      verificado: false,
      mensaje: `Brevo no ha aceptado ${buzon || 'el remitente de la marca'} como remitente (${r.primerFallo}). Casi siempre es que no está verificado en Brevo `
        + '(«Remitentes, dominios e IP dedicadas»). La prueba ha salido igual, pero desde el remitente del CRM, y así saldrían '
        + `los avisos hasta que se verifique${buzon ? '' : '.'}${buzon ? ' (las respuestas seguirían llegando al buzón de facturación).' : ''}`,
    };
  }
  const porque = {
    FRENO_DE_PRUEBAS: `Fuera de producción solo salen correos a la lista blanca, y ${para} no está en ella.`,
    NO_API_KEY: 'No hay clave de Brevo configurada en este entorno.',
    YA_ENVIADO: 'Brevo lo tiene por repetido.',
  }[r?.reason];
  return {
    enviado: false,
    verificado: porque ? null : (buzon ? false : null),
    mensaje: porque
      || `Brevo no lo ha aceptado${r?.reason ? ` (${r.reason})` : ''}. Lo primero que hay que mirar es si ${buzon || 'el remitente'} está verificado en Brevo.`,
  };
}

/**
 * «Probar»: un correo de prueba a quien pulsa, desde el buzón y con el nombre
 * que se van a usar (los del formulario si llegan, sin guardarlos; si no, los
 * de hoy), por la misma cuenta de Brevo que el aviso (la de la marca).
 */
export async function probarRemitente(req, issuerId, { email = null, nombre = null } = {}) {
  const id = Number(issuerId);
  await exigirEmpresaSuya(req, id);
  const [empresa] = await empresasDelAviso(req, { soloIssuer: id });
  if (!empresa) throw new AppError('Empresa no encontrada', 404, 'NOT_FOUND');
  const { rows: [yo] } = await query('SELECT nombre, email FROM users WHERE id = $1', [req.user?.userId || null]);
  if (!yo?.email) throw new AppError('No tienes correo en tu ficha: no hay a dónde mandar la prueba.', 400, 'SIN_CORREO');

  const buzon = limpio(email)?.toLowerCase() || empresa.sale_de.email || null;
  const deNombre = limpio(nombre) || empresa.sale_de.nombre;
  const marca = await marcaDeLosCampus(empresa.campus).catch(() => null);
  const { projectId } = remitenteDe(marca);

  const { htmlContent, textContent } = P.correo({
    proyecto: marca || {},
    titulo: 'Prueba del remitente del aviso a tutores',
    saludo: String(yo.nombre || '').trim().split(/\s+/)[0] || null,
    bloques: [
      P.parrafo(`Así le llega al tutor el aviso de comisiones de <strong>${P.esc(empresa.nombre)}</strong>: `
        + `con el nombre <strong>${P.esc(deNombre)}</strong>${buzon ? ` y desde <strong>${P.esc(buzon)}</strong>` : ''}.`),
      P.parrafo(buzon
        ? `Contesta a este correo: la respuesta tiene que llegar a ${P.esc(buzon)}, que es donde el tutor manda su factura.`
        : 'Esta empresa no tiene buzón de facturación: el aviso sale con el remitente de la marca.'),
    ],
    pie: 'Correo de prueba mandado desde Comisiones de tutores › Remitente del aviso.',
  });

  const r = await sendEmail({
    to: { email: yo.email, name: yo.nombre || undefined },
    subject: `Prueba · remitente del aviso a tutores de ${empresa.nombre}`,
    htmlContent,
    textContent,
    tags: ['aviso-tutor-prueba'],
    projectId,
    fromEmail: buzon || undefined,
    fromName: deNombre,
    replyTo: buzon || undefined,
  });
  return { ...explicarPrueba(r, { buzon, para: yo.email }), desde: buzon, nombre: deNombre };
}
