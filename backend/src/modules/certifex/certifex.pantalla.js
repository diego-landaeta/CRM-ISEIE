import crypto from 'node:crypto';
import { query, getClient } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { encrypt, decrypt } from '../../shared/utils/crypto.js';
import {
  SERVICIO_CERTIFEX, filaDeLaConexion, refrescarConexion, conexionEnUso, secretoEnUso,
  leerValor, ultimoAviso,
} from './certifex.conexion.js';
import { olvidarCapacidades } from './certifex.cliente.js';
import { proyectosDeCentro } from './certifex.programa.js';

/**
 * LA TARJETA «CERTIFEX» DE INTEGRACIONES (CRM#1206). De todo el CRM.
 *
 *   · la dirección de Certifex y, si es otra, la pública (la de los QR);
 *   · la clave del CRM: cifrada (AES-256-GCM, `api_credentials`, servicio
 *     `certifex`) y no se vuelve a enseñar, solo sus cuatro últimos caracteres;
 *   · el secreto de los avisos, con «Generar» (y «Rotar»): se enseña UNA vez,
 *     al generarlo, para pegarlo en Certifex; después, nunca;
 *   · «Probar»: `GET /yo` de Certifex, y qué deja hacer;
 *   · el estado, el último aviso recibido y «Quitar».
 *
 * Nada de aquí devuelve la clave ni el secreto guardados. Los errores salen en
 * castellano, para quien no entra al servidor.
 */

const FALTA_MIGRACION = new AppError(
  'Falta aplicar la migración 381 en este servidor: hasta entonces Certifex solo se conecta con el .env.',
  409, 'FALTA_MIGRACION');

const sinBarra = (s) => String(s || '').trim().replace(/\/+$/, '');

/** Lo que Certifex deja hacer siempre a un CRM conectado, y lo que depende de su versión. */
const SIEMPRE = ['ver y aprobar las solicitudes', 'emitir diplomas', 'avisar al alumno', 'revocar'];
const SEGUN_CAPACIDAD = { revertir: 'revertir un diploma aún sin entregar' };

/** El JSON cifrado que se guarda. */
const valorGuardado = ({ clave, secreto }) => JSON.stringify({
  ...(clave ? { clave } : {}),
  ...(secreto ? { webhook_secreto: secreto } : {}),
});

/** Lo guardado, descifrado (solo dentro de este fichero). */
async function guardado() {
  const { fila, faltaMigracion } = await filaDeLaConexion();
  if (!fila) return { fila: null, faltaMigracion, clave: '', secreto: '' };
  let valor = { clave: '', secreto: '' };
  try { valor = leerValor(decrypt(fila.encrypted_value, fila.iv, fila.auth_tag)); } catch (err) {
    logger.error({ err: err.message }, 'Certifex: la conexión guardada no se puede descifrar');
  }
  return { fila, faltaMigracion, ...valor };
}

/** Todo lo que pinta la tarjeta. Sin la clave ni el secreto. */
export async function estado(env = process.env) {
  const { fila, faltaMigracion, clave, secreto } = await guardado();
  const enUso = conexionEnUso(env);
  const s = secretoEnUso(env);
  const meta = fila?.metadata || {};
  return {
    falta_migracion: faltaMigracion,
    conectada: !!enUso,
    origen: enUso?.origen || null,
    url: enUso?.url || meta.api_url || null,
    publico_url: enUso ? (enUso.publicoUrl || null) : (meta.publico_url || null),
    guardada: {
      hay: !!fila,
      url: meta.api_url || null,
      publico_url: meta.publico_url || null,
      tiene_clave: !!clave,
      clave_cola: clave ? clave.slice(-4) : null,
      tiene_secreto: !!secreto,
      secreto_generado_at: meta.secreto_at || null,
      puesta_por: fila?.puesta_por || null,
      actualizada_at: fila?.updated_at || null,
    },
    secreto: { configurado: !!s.secreto, origen: s.origen },
    // El .env, de reserva: solo si tiene cada cosa, nunca su valor (salvo la dirección, que no es secreta).
    servidor: {
      url: sinBarra(env.CERTIFEX_API_URL) || null,
      tiene_clave: !!String(env.CERTIFEX_CRM_CLAVE || '').trim(),
      tiene_secreto: !!String(env.CERTIFEX_WEBHOOK_SECRETO || '').trim(),
    },
    ultima_prueba: fila?.last_tested_at
      ? { at: fila.last_tested_at, ok: fila.last_test_result === 'ok', mensaje: meta.ultima_prueba_mensaje || null }
      : null,
    ultimo_aviso: await ultimoAviso(),
    // La dirección que se pone en Certifex: la de las consultas; de ella salen las otras dos.
    ruta_avisos: '/certifex/consultas',
  };
}

// ── Probar ──────────────────────────────────────────────────────────────────

async function campusDelCrm() {
  const { rows } = await query('SELECT id, nombre, slug FROM projects WHERE NOT COALESCE(es_prueba, false)');
  return rows;
}

/**
 * `GET /yo` contra la dirección y la clave dadas. Nunca lanza: → { ok, mensaje, nombre?, centros?, puede? }
 * `pedir` solo lo cambian las pruebas.
 */
export async function preguntarYo({ url, clave }, { pedir = fetch, timeoutMs = 10_000 } = {}) {
  const base = sinBarra(url);
  if (!base || !clave) return { ok: false, mensaje: 'Faltan la dirección de Certifex y la clave del CRM.' };
  let r;
  try {
    r = await pedir(`${base}/api/crm/v1/yo`, {
      headers: { Authorization: `Bearer ${clave}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return { ok: false, mensaje: `No se ha podido hablar con Certifex en ${base}. Revisa la dirección (por ejemplo, https://certifex.tech) y que Certifex esté en marcha.` };
  }
  if (r.status === 401 || r.status === 403) {
    return { ok: false, mensaje: 'Certifex no acepta esta clave. Cópiala otra vez entera, empieza por «cfx_crm_»; si no la tienes, pide a quien administra Certifex la de este CRM.' };
  }
  if (r.status === 404) {
    return { ok: false, mensaje: `En ${base} no contesta la API de Certifex. Pon solo la dirección principal, sin /api ni nada detrás.` };
  }
  const yo = await r.json().catch(() => null);
  if (!r.ok || !yo || typeof yo !== 'object' || !Array.isArray(yo.centros)) {
    return { ok: false, mensaje: `Esa dirección contesta (${r.status}), pero no como Certifex. Revisa que sea la de Certifex.` };
  }
  const centros = yo.centros.map((c) => String(c).toUpperCase());
  const capacidades = Array.isArray(yo.capacidades) ? yo.capacidades.filter((x) => typeof x === 'string') : [];
  const puede = [...SIEMPRE, ...capacidades.filter((c) => SEGUN_CAPACIDAD[c]).map((c) => SEGUN_CAPACIDAD[c])];
  const avisos = [];
  if (yo.direccionPublica && yo.direccionPublica.ok === false) {
    avisos.push(yo.direccionPublica.motivo || 'Certifex no tiene una dirección pública: sus enlaces y sus avisos al alumno no saldrían.');
  }
  let proyectos = [];
  try { proyectos = await campusDelCrm(); } catch { /* sin la lista no se avisa */ }
  const sueltos = proyectos.length ? centros.filter((c) => proyectosDeCentro(c, proyectos).length === 0) : [];
  if (sueltos.length) avisos.push(`${sueltos.join(', ')} no casa con ningún campus de este CRM: sus diplomas no saldrán en ninguno.`);
  const lista = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}` : xs[0] || '');
  const mensaje = `Certifex reconoce a este CRM como «${yo.nombre || 'sin nombre'}», con ${centros.length === 1 ? 'el campus' : 'los campus'} ${lista(centros) || '(ninguno)'}. Deja ${lista(puede)}.`
    + (avisos.length ? ` Ojo: ${avisos.join(' ')}` : '');
  return { ok: avisos.length === 0, mensaje, nombre: yo.nombre || null, centros, puede, capacidades, avisos };
}

async function apuntarPrueba(ok, mensaje) {
  await query(
    `UPDATE api_credentials
        SET last_tested_at = NOW(), last_test_result = $2,
            metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('ultima_prueba_mensaje', $3::text)
      WHERE service = $1 AND project_id IS NULL AND active = true
        AND COALESCE(metadata->>'entorno', 'produccion') = 'produccion'`,
    [SERVICIO_CERTIFEX, ok ? 'ok' : 'failed', String(mensaje || '').slice(0, 1000)]
  );
}

/**
 * «Probar». Con `url` y `clave`, esos (antes de guardar); con solo `url`, esa
 * dirección con la clave guardada; sin nada, la conexión que se está usando, y
 * apunta el resultado si es la de la pantalla.
 */
export async function probar({ url, clave } = {}, opciones = {}) {
  let prueba;
  let apuntar = false;
  if (url || clave) {
    const g = clave ? null : await guardado();
    prueba = { url: url || g?.fila?.metadata?.api_url || conexionEnUso()?.url, clave: clave || g?.clave || conexionEnUso()?.clave };
  } else {
    const c = conexionEnUso();
    if (!c) return { ok: false, mensaje: 'Certifex no está conectado: pon su dirección y la clave del CRM y pulsa «Guardar».' };
    prueba = c;
    apuntar = c.origen === 'pantalla';
  }
  const r = await preguntarYo(prueba, opciones);
  if (apuntar) await apuntarPrueba(r.ok, r.mensaje);
  return r;
}

// ── Guardar, generar el secreto, quitar ─────────────────────────────────────

/**
 * La fila de la conexión (servicio `certifex`, project_id NULL), cifrada.
 *
 * En este CRM `api_credentials` solo tiene UNIQUE (project_id, service), y con
 * project_id NULL eso no evita duplicados (NULL no choca con NULL): el `upsert` de
 * credentials.model.js metería una fila nueva cada vez. Aquí se cambia la que hay
 * o, si no hay, se crea, con un candado para que dos «Guardar» a la vez no dejen
 * dos. `metadata` se FUSIONA: así no se pierde quién la puso ni la última prueba.
 */
async function guardarFila({ value, metadata, userId }) {
  const { encrypted, iv, authTag } = encrypt(value);
  const meta = JSON.stringify({ ...metadata, entorno: 'produccion', updated_by: userId ?? null });
  const cli = await getClient();
  try {
    await cli.query('BEGIN');
    await cli.query("SELECT pg_advisory_xact_lock(hashtext('api_credentials:certifex'))");
    const { rowCount } = await cli.query(
      `UPDATE api_credentials
          SET encrypted_value = $2, iv = $3, auth_tag = $4, active = true, updated_at = NOW(),
              metadata = COALESCE(metadata, '{}'::jsonb) || $5::jsonb
        WHERE service = $1 AND project_id IS NULL`,
      [SERVICIO_CERTIFEX, encrypted, iv, authTag, meta]);
    if (!rowCount) {
      await cli.query(
        `INSERT INTO api_credentials (project_id, service, encrypted_value, iv, auth_tag, metadata)
         VALUES (NULL, $1, $2, $3, $4, $5::jsonb)`,
        [SERVICIO_CERTIFEX, encrypted, iv, authTag, meta]);
    }
    await cli.query('COMMIT');
  } catch (err) {
    await cli.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    cli.release();
  }
}

/**
 * Guarda la dirección, la pública y la clave. Sin clave, se queda la guardada
 * (para cambiar solo la dirección); con `webhook_secreto`, ese (el que ya tiene
 * Certifex, para no tener que tocarlo). → { nueva, cambios: [...] }
 */
export async function guardar({ url, publico_url: publicoUrl, clave, webhook_secreto: secretoNuevo }, userId) {
  const g = await guardado();
  if (g.faltaMigracion) throw FALTA_MIGRACION;
  const claveFinal = clave ? String(clave).trim() : g.clave;
  if (!claveFinal) throw new AppError('Falta la clave del CRM.', 400, 'VALIDATION_ERROR');
  const secreto = secretoNuevo ? String(secretoNuevo).trim() : g.secreto;
  const meta = g.fila?.metadata || {};
  const cambios = [];
  if (sinBarra(url) !== (meta.api_url || '')) cambios.push('direccion');
  if ((sinBarra(publicoUrl) || null) !== (meta.publico_url || null)) cambios.push('publica');
  if (clave && claveFinal !== g.clave) cambios.push('clave');
  if (secretoNuevo && secreto !== g.secreto) cambios.push('secreto');
  await guardarFila({
    value: valorGuardado({ clave: claveFinal, secreto }),
    metadata: {
      api_url: sinBarra(url),
      publico_url: sinBarra(publicoUrl) || null,
      ...(secretoNuevo ? { secreto_at: new Date().toISOString() } : {}),
    },
    userId,
  });
  await refrescarConexion();
  olvidarCapacidades();
  return { nueva: !g.fila, cambios };
}

/** «Generar» o «Rotar» el secreto de los avisos. Se devuelve UNA vez. → { secreto, rotado } */
export async function generarSecreto(userId) {
  const g = await guardado();
  if (g.faltaMigracion) throw FALTA_MIGRACION;
  const secreto = crypto.randomBytes(32).toString('hex');
  // ¿Había uno (aquí o en el .env)? Se mira antes de guardar: después, el que hay es el nuevo.
  const rotado = !!(g.secreto || secretoEnUso().secreto);
  const meta = g.fila?.metadata || {};
  await guardarFila({
    value: valorGuardado({ clave: g.clave, secreto }),
    metadata: {
      api_url: meta.api_url || null,
      publico_url: meta.publico_url || null,
      secreto_at: new Date().toISOString(),
    },
    userId,
  });
  await refrescarConexion();
  return { secreto, rotado };
}

/** «Quitar»: se borra lo de la pantalla (nada cifrado se queda). Vuelve el .env, si lo hay. */
export async function quitar() {
  const { fila, faltaMigracion } = await filaDeLaConexion();
  if (faltaMigracion || !fila) return { habia: false };
  await query('DELETE FROM api_credentials WHERE service = $1 AND project_id IS NULL', [SERVICIO_CERTIFEX]);
  await refrescarConexion();
  olvidarCapacidades();
  return { habia: true };
}
