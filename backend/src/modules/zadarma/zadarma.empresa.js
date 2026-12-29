import pool, { query } from '../../shared/config/db.js';
import { encrypt, decrypt, maskSecret } from '../../shared/utils/crypto.js';
import { AppError } from '../../shared/utils/AppError.js';
import { veTodoElCrm, campusDeLaPersona } from '../../shared/utils/ambito.js';
import { probarZadarma, zonaHorariaValida } from '../integrations/integrations.controller.js';
import { extensionesDelCampus } from './zadarma.service.js';
import * as model from './zadarma.model.js';
import { extensionesDeLaCentralita, saldo } from './zadarma.client.js';

/*
  ZADARMA POR EMPRESA (Diego, 23/12/2026: «tiene que ser por empresa»).

  La cuenta de Zadarma es de la empresa, no del campus: la clave, el secreto y la
  extensión de cada persona se ponen UNA vez y valen en todos sus campus.

  Se guarda donde ya se leía: una fila de `project_integrations` por campus y
  `user_projects.zadarma_extension`. Llamar, los avisos y el reporte no cambian
  (ya sabían que varios campus comparten cuenta). Si la empresa gana un campus
  después, sale en `faltan` y al guardar otra vez entra. Lo que hubiera puesto en
  un solo campus sirve de partida para toda la empresa.

  Siempre dentro de los campus de quien pide: los de otra empresa, 404.
*/

const CONECTADO = `(pi.active AND pi.encrypted_value IS NOT NULL AND pi.config_public ? 'zadarma_secret_encrypted')`;

async function filas(user, issuerId = null) {
  // Sin persona: la tarea del saldo, que mira todas las empresas.
  const campus = !user || veTodoElCrm(user) ? null : await campusDeLaPersona(user.userId);
  const { rows } = await query(
    `SELECT i.id AS issuer_id, i.razon_social, p.id AS project_id, p.nombre,
            pi.encrypted_value, pi.iv, pi.auth_tag, pi.config_public,
            pi.last_test_status, pi.last_test_message, pi.last_test_at, pi.updated_at,
            COALESCE(${CONECTADO}, false) AS conectado
       FROM projects p
       JOIN invoice_issuers i ON i.id = p.sociedad_emisora_id
       LEFT JOIN project_integrations pi ON pi.project_id = p.id AND pi.provider = 'zadarma'
      WHERE p.active
        AND ($1::int[] IS NULL OR p.id = ANY($1::int[]))
        AND ($2::int IS NULL OR i.id = $2::int)
      ORDER BY i.razon_social, i.id, p.id`,
    [campus, issuerId]
  );
  return rows;
}

/** La fila de la que salen las claves de la empresa: la última guardada. */
const deReferencia = (suyas) => suyas.filter((f) => f.conectado)
  .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))[0] || null;

/** Con cuánto saldo se avisa si la empresa no dice otra cosa (Diego, 23/12/2026). */
const SALDO_MINIMO = 5;

/** Lo que ve la pantalla. Nunca una clave, ni cifrada. */
function resumen(suyas) {
  const ref = deReferencia(suyas);
  let preview = null;
  if (ref) {
    try { preview = maskSecret(decrypt(ref.encrypted_value, ref.iv, ref.auth_tag)); } catch { preview = '(no descifrable)'; }
  }
  return {
    issuer_id: Number(suyas[0].issuer_id),
    empresa: suyas[0].razon_social,
    campus: suyas.map((f) => ({ id: Number(f.project_id), nombre: f.nombre, conectado: f.conectado })),
    faltan: ref ? suyas.filter((f) => !f.conectado).map((f) => f.nombre) : [],
    has_secret: !!ref,
    secret_preview: preview,
    zadarma_secret_preview: ref?.config_public?.zadarma_secret_preview || null,
    zona_horaria: ref?.config_public?.zona_horaria || 'Europe/Madrid',
    aviso_saldo_correo: ref?.config_public?.aviso_saldo_correo || '',
    aviso_saldo_minimo: ref?.config_public?.aviso_saldo_minimo ?? SALDO_MINIMO,
    last_test_status: ref?.last_test_status || null,
    last_test_message: ref?.last_test_message || null,
    last_test_at: ref?.last_test_at || null,
  };
}

async function deLaEmpresa(user, issuerId) {
  const suyas = await filas(user, issuerId);
  if (!suyas.length) throw new AppError('Empresa no encontrada', 404, 'NOT_FOUND');
  return suyas;
}

/** Las empresas de quien pide, cada una con su Zadarma. */
export async function empresas(user) {
  const porEmpresa = new Map();
  for (const f of await filas(user)) {
    if (!porEmpresa.has(f.issuer_id)) porEmpresa.set(f.issuer_id, []);
    porEmpresa.get(f.issuer_id).push(f);
  }
  return [...porEmpresa.values()].map(resumen);
}

async function enTransaccion(hacer) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await hacer(client);
    await client.query('COMMIT');
    return r;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally { client.release(); }
}

/** Guarda la cuenta en todos los campus de la empresa: o en todos o en ninguno. */
export async function guardar(user, issuerId, {
  api_key: clave, api_secret: secreto, zona_horaria: zona, aviso_saldo_correo: correo, aviso_saldo_minimo: minimo,
}) {
  const suyas = await deLaEmpresa(user, issuerId);
  const ref = deReferencia(suyas);
  if ((!clave && !ref) || (!secreto && !ref)) {
    throw new AppError('Zadarma necesita la clave (Key) y el secreto (Secret) de la API.', 400, 'VALIDATION_ERROR');
  }
  const zonaHoraria = zona || ref?.config_public?.zona_horaria || 'Europe/Madrid';
  if (!zonaHorariaValida(zonaHoraria)) {
    throw new AppError(`Zona horaria no válida: «${zonaHoraria.slice(0, 60)}» (por ejemplo, Europe/Madrid).`, 400, 'VALIDATION_ERROR');
  }
  const k = clave ? encrypt(clave) : { encrypted: ref.encrypted_value, iv: ref.iv, authTag: ref.auth_tag };
  const config = { ...(ref?.config_public || {}), zona_horaria: zonaHoraria };
  if (correo !== undefined) config.aviso_saldo_correo = correo;
  if (minimo !== undefined) config.aviso_saldo_minimo = minimo;
  if (secreto) {
    const s = encrypt(secreto);
    Object.assign(config, {
      zadarma_secret_encrypted: s.encrypted, zadarma_secret_iv: s.iv, zadarma_secret_auth_tag: s.authTag,
      zadarma_secret_preview: maskSecret(secreto),
    });
  }
  await enTransaccion(async (client) => {
    for (const f of suyas) {
      await client.query(
        `INSERT INTO project_integrations (project_id, provider, active, encrypted_value, iv, auth_tag, config_public)
         VALUES ($1, 'zadarma', true, $2, $3, $4, $5::jsonb)
         ON CONFLICT (project_id, provider) DO UPDATE
           SET active = true, encrypted_value = EXCLUDED.encrypted_value, iv = EXCLUDED.iv,
               auth_tag = EXCLUDED.auth_tag, config_public = EXCLUDED.config_public, updated_at = NOW()`,
        [f.project_id, k.encrypted, k.iv, k.authTag, JSON.stringify(config)]
      );
    }
    // Lo que ya estuviera puesto en un campus vale desde ahora en los demás.
    await repartirExtensiones(client, suyas.map((f) => Number(f.project_id)));
  });
  return resumen(await deLaEmpresa(user, issuerId));
}

/** A quien ya tiene extensión en un campus se la pone en los otros suyos, si está libre. */
async function repartirExtensiones(client, projectIds) {
  await client.query(
    `WITH puestas AS (
       SELECT DISTINCT ON (up.user_id) up.user_id, up.zadarma_extension AS extension
         FROM user_projects up JOIN users u ON u.id = up.user_id AND u.active
        WHERE up.project_id = ANY($1::int[]) AND up.active AND up.zadarma_extension IS NOT NULL
        ORDER BY up.user_id, up.project_id
     ), unicas AS (
       SELECT MIN(user_id) AS user_id, extension FROM puestas GROUP BY extension HAVING COUNT(*) = 1
     )
     UPDATE user_projects up SET zadarma_extension = x.extension
       FROM unicas x
      WHERE up.user_id = x.user_id AND up.project_id = ANY($1::int[]) AND up.active AND up.zadarma_extension IS NULL
        AND NOT EXISTS (SELECT 1 FROM user_projects o
                         WHERE o.project_id = up.project_id AND o.active AND o.zadarma_extension = x.extension)`,
    [projectIds]
  );
}

/** La prueba, una vez con la cuenta de la empresa (lee el saldo); el resultado, en todos sus campus. */
export async function probar(user, issuerId) {
  const suyas = await deLaEmpresa(user, issuerId);
  const ref = deReferencia(suyas);
  if (!ref) throw new AppError('Guarda primero la clave y el secreto de Zadarma.', 400, 'NO_CREDENTIAL');
  let clave;
  try { clave = decrypt(ref.encrypted_value, ref.iv, ref.auth_tag); } catch {
    throw new AppError('Credencial no descifrable (posible cambio de ENCRYPTION_KEY)', 500, 'DECRYPT_FAILED');
  }
  const r = await probarZadarma(clave, ref.config_public);
  await query(
    `UPDATE project_integrations SET last_test_status = $2, last_test_message = $3, last_test_at = NOW()
      WHERE provider = 'zadarma' AND project_id = ANY($1::int[])`,
    [suyas.filter((f) => f.conectado).map((f) => f.project_id), r.ok ? 'success' : 'error', String(r.message || '').slice(0, 1000)]
  );
  return r;
}

/**
 * El saldo de cada empresa que tenga un correo al que avisar. Si Zadarma no contesta
 * en una, sale con su `error` y las demás siguen.
 */
export async function saldosQueSeVigilan() {
  const porEmpresa = new Map();
  for (const f of await filas(null)) porEmpresa.set(f.issuer_id, [...(porEmpresa.get(f.issuer_id) || []), f]);
  const cuentas = [];
  for (const suyas of porEmpresa.values()) {
    const ref = deReferencia(suyas);
    const correo = ref?.config_public?.aviso_saldo_correo;
    if (!correo) continue;
    const cuenta = { issuer_id: Number(ref.issuer_id), empresa: ref.razon_social, correo, minimo: Number(ref.config_public.aviso_saldo_minimo ?? SALDO_MINIMO) };
    try {
      const credenciales = await model.credencialesDelCampus(ref.project_id);
      if (!credenciales) throw new Error('claves no descifrables');
      const r = await saldo(credenciales);
      const queda = Number.parseFloat(r.balance);
      if (!Number.isFinite(queda)) throw new Error('Zadarma no ha dado el saldo');
      cuentas.push({ ...cuenta, saldo: queda, moneda: r.currency || 'EUR' });
    } catch (err) { cuentas.push({ ...cuenta, error: String(err.message).slice(0, 200) }); }
  }
  return cuentas;
}

/** Las extensiones que hay en Zadarma, para elegirlas en vez de escribir el número. */
export async function centralita(user, issuerId) {
  const ref = deReferencia(await deLaEmpresa(user, issuerId));
  if (!ref) return [];
  const credenciales = await model.credencialesDelCampus(ref.project_id);
  if (!credenciales) return [];
  try {
    return await extensionesDeLaCentralita(credenciales);
  } catch (err) {
    throw new AppError(`Zadarma no ha dado sus extensiones: ${String(err.message).replace(/^Zadarma:\s*/, '')}`, 502, 'ZADARMA_FALLO');
  }
}

/** Quita la cuenta de todos los campus de la empresa. Las llamadas ya apuntadas se quedan. */
export async function quitar(user, issuerId) {
  const suyas = await deLaEmpresa(user, issuerId);
  await query(`DELETE FROM project_integrations WHERE provider = 'zadarma' AND project_id = ANY($1::int[])`,
    [suyas.map((f) => f.project_id)]);
  return resumen(await deLaEmpresa(user, issuerId));
}

/**
 * Cada persona de la empresa una vez, con su extensión. `incompleta`: la tiene en
 * unos campus y en otros no (entró en un campus después); al guardar se completa.
 */
export async function extensiones(user, issuerId) {
  const suyas = await deLaEmpresa(user, issuerId);
  const personas = new Map();
  for (const f of suyas) {
    for (const p of await extensionesDelCampus(Number(f.project_id))) {
      const x = personas.get(Number(p.user_id)) || { user_id: Number(p.user_id), nombre: p.nombre, role: p.role, vistas: [] };
      x.vistas.push(p.extension || null);
      personas.set(x.user_id, x);
    }
  }
  return [...personas.values()].map(({ vistas, ...p }) => {
    const extension = vistas.find(Boolean) || null;
    return { ...p, extension, incompleta: !!extension && vistas.some((v) => v !== extension) };
  }).sort((a, b) => Number(!a.extension) - Number(!b.extension) || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Pone la extensión de cada persona en todos los campus suyos de la empresa: todo o nada. */
export async function guardarExtensiones(user, issuerId, lista) {
  const suyas = await deLaEmpresa(user, issuerId);
  const projectIds = suyas.map((f) => Number(f.project_id));
  await enTransaccion(async (client) => {
    const { rows } = await client.query(
      `SELECT project_id, user_id FROM user_projects
        WHERE active AND project_id = ANY($1::int[]) AND user_id = ANY($2::int[])`,
      [projectIds, lista.map((x) => x.user_id)]);
    const dentro = new Set(rows.map((r) => Number(r.user_id)));
    const fuera = lista.filter((x) => !dentro.has(x.user_id)).map((x) => x.user_id);
    if (fuera.length) throw new AppError('Alguna de esas personas no está en esta empresa.', 400, 'FUERA_DE_LA_EMPRESA', { user_ids: fuera });
    for (const pid of projectIds) {
      const aqui = new Set(rows.filter((r) => Number(r.project_id) === pid).map((r) => Number(r.user_id)));
      const suya = lista.filter((x) => aqui.has(x.user_id));
      if (suya.length) await model.ponerExtensiones(client, pid, suya);
    }
  });
  return extensiones(user, issuerId);
}
