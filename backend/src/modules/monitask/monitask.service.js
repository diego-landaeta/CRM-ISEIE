import crypto from 'crypto';
import { encrypt, decrypt } from '../../shared/utils/crypto.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { notifyUsers } from '../notifications/notifications.service.js';
import { avisarA } from '../facturas-colaborador/facturas.model.js';
import { monitaskActivo } from './interruptor.js';
import * as model from './monitask.model.js';
import * as cliente from './monitask.client.js';
import * as datos from './monitask.datos.js';

/*
  Monitask en el CRM (#236).

  1. CONECTAR. En Integraciones se pegan el client id y el secreto de la aplicación
     OAuth creada en Monitask (cifrado el secreto). «Conectar con Monitask» manda a
     quien lo pulsa a Monitask (authorization code); Monitask vuelve a
     /api/monitask/oauth/callback con un código, y el CRM lo cambia por el access
     token y el refresh token, que se guardan cifrados. El access token se renueva
     solo con el refresh token cuando le quedan menos de dos minutos (o si la API
     contesta 401), y el refresh nuevo, si Monitask lo da, sustituye al anterior.

  2. SINCRONIZAR. Cada noche (y con el botón «Sincronizar») se traen las personas
     de la cuenta, se emparejan por correo con las fichas de colaborador y los
     usuarios del CRM, y por cada una sus entradas de tiempo y su actividad, que se
     resumen por día (de Madrid): horas, horas activas, % de actividad, proyectos y
     tareas. Las capturas no se guardan: se piden al abrir el día de una persona.

  3. COTEJAR. Para cada colaborador y mes: las horas de sus facturas (#202) frente
     a las de Monitask, con la diferencia en horas y en %. Si se pasa del margen
     (10 % de serie, se cambia en Integraciones), sale en rojo y, si la factura aún
     no está pagada, avisa en la campana a quien la paga (una vez por factura).

  Con MONITASK_ACTIVO apagado no se hace nada de esto: ni rutas, ni noche, ni red.
*/

const SEGUNDOS_DE_MARGEN_DEL_TOKEN = 120;
const VIDA_DEL_CONECTAR_MS = 10 * 60 * 1000;

const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const base64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const descifrar = (enc, iv, tag) => (enc && iv && tag ? decrypt(enc, iv, tag) : null);

// ─── Direcciones ────────────────────────────────────────────────────────────

/**
 * La «Redirect Uri» que hay que poner en la aplicación de Monitask: la API de ESTE
 * CRM + /api/monitask/oauth/callback. MONITASK_REDIRECT_URI la fija a mano; si no,
 * sale de CRM_BASE_URL (con su ruta: /crm, /testeo, /staging o nada).
 */
export function redirectUri(env = process.env) {
  const fija = String(env.MONITASK_REDIRECT_URI || '').trim();
  if (fija) return fija;
  const base = String(env.CRM_BASE_URL || '').trim().replace(/\/+$/, '');
  return base ? `${base}/api/monitask/oauth/callback` : null;
}

/** La pantalla de Integraciones en el frontal de este CRM. */
export const RUTA_INTEGRACIONES = '/accounting/integrations';

/** A dónde vuelve el navegador al terminar el OAuth: Integraciones, con el resultado. */
export function urlDeVuelta(resultado, motivo = null, env = process.env) {
  const base = String(env.CRM_BASE_URL || '').trim().replace(/\/+$/, '');
  const qs = new URLSearchParams({ monitask: resultado, ...(motivo ? { motivo } : {}) });
  return `${base}${RUTA_INTEGRACIONES}?${qs}`;
}

// ─── La conexión ────────────────────────────────────────────────────────────

let enMarcha = false;
export const sincronizando = () => enMarcha;

/**
 * Con qué cuenta de Monitask se entró, leído del propio token (es un JWT): su correo y
 * su empresa allí. Solo para enseñarlo; sin token, o si no se puede leer, null.
 */
export function cuentaDe(c) {
  if (!c?.access_cifrado) return null;
  try {
    const carga = JSON.parse(Buffer.from(decrypt(c.access_cifrado, c.access_iv, c.access_tag).split('.')[1], 'base64url').toString('utf8'));
    const empresa = carga.CompanyId ?? carga.companyId ?? null;
    return carga.email || empresa ? { correo: carga.email || null, empresa: empresa == null ? null : String(empresa) } : null;
  } catch { return null; }
}

/** Lo que enseña la tarjeta de UNA conexión. Nunca un secreto ni un token, ni cifrado. */
function estadoDe(c, env = process.env) {
  return {
    id: c?.id ?? null,
    nombre: c?.nombre || null,
    issuer_id: c?.issuer_id ?? null,
    issuer_nombre: c?.issuer_nombre || null,
    client_id: c?.client_id || null,
    tiene_secreto: !!c?.secreto_cifrado,
    secreto_cola: c?.secreto_cola || null,
    conectada: !!(c?.refresh_cifrado || c?.access_cifrado),
    conectada_at: c?.conectada_at || null,
    conectada_por: c?.conectada_por_nombre || null,
    renueva_sola: !!c?.refresh_cifrado,
    access_caduca_at: c?.access_caduca_at || null,
    margen_pct: c ? Number(c.margen_pct) : 10,
    redirect_uri: redirectUri(env),
    ultima_sync_at: c?.ultima_sync_at || null,
    ultima_sync: c?.ultima_sync_resultado || null,
    ultimo_error: c?.ultimo_error || null,
    ultimo_error_at: c?.ultimo_error_at || null,
    cuenta: cuentaDe(c)?.correo || null,
  };
}

/**
 * Lo que enseña la pantalla. Arriba, como siempre, la conexión 1 (la de serie);
 * en `conexiones`, todas: una por sociedad (CRM-ISEIE#1064).
 */
export async function estado(env = process.env) {
  const lista = await model.conexiones();
  const principal = lista.find((c) => Number(c.id) === 1) || null;
  // Dos sociedades con la misma cuenta de Monitask traen las mismas horas: se avisa.
  const empresas = new Map(lista.map((c) => [Number(c.id), cuentaDe(c)?.empresa || null]));
  const repetida = (c) => {
    const suya = empresas.get(Number(c.id));
    const otra = suya && lista.find((o) => Number(o.id) !== Number(c.id) && empresas.get(Number(o.id)) === suya);
    return otra ? (otra.nombre || otra.issuer_nombre || `Cuenta ${otra.id}`) : null;
  };
  return {
    activo: monitaskActivo(env),
    ...estadoDe(principal, env),
    id: 1,
    conexiones: lista.map((c) => ({ ...estadoDe(c, env), cuenta_repetida_con: repetida(c) })),
    sincronizando: enMarcha,
  };
}

/** La conexión pedida, o 404. La 1 puede no existir aún: se crea al guardar su aplicación. */
async function conexionPedida(conexionId) {
  const c = await model.conexion(conexionId);
  if (!c && Number(conexionId) !== 1) throw new AppError('Esa conexión de Monitask no existe', 404, 'NOT_FOUND');
  return c;
}

/**
 * Una conexión nueva para otra sociedad (CRM-ISEIE#1064): su nombre y su sociedad. La
 * aplicación OAuth (Client ID y Client Secret) se pega después en su tarjeta.
 */
export async function crearConexion({ nombre, issuerId = null }, userId) {
  if (issuerId && !(await model.existeSociedad(issuerId))) {
    throw new AppError('Esa sociedad no existe', 400, 'VALIDATION_ERROR');
  }
  // La 1 es la de serie: si aún no existe, la primera que se crea es ella.
  const hayUna = await model.conexion(1);
  try {
    if (!hayUna) {
      await model.guardarApp({ clientId: null, secreto: null, margenPct: null, userId, id: 1 });
      await model.renombrarConexion(1, { nombre, issuerId, userId });
    } else {
      await model.crearConexion({ nombre, issuerId, userId });
    }
  } catch (err) {
    if (err.code === '23505') throw new AppError('Esa sociedad ya tiene su conexión de Monitask', 409, 'DUPLICADA');
    throw err;
  }
  return estado();
}

/** El nombre y la sociedad de una conexión. */
export async function renombrarConexion(conexionId, { nombre, issuerId = null }, userId) {
  await conexionPedida(conexionId);
  if (issuerId && !(await model.existeSociedad(issuerId))) {
    throw new AppError('Esa sociedad no existe', 400, 'VALIDATION_ERROR');
  }
  try {
    await model.renombrarConexion(conexionId, { nombre, issuerId, userId });
  } catch (err) {
    if (err.code === '23505') throw new AppError('Esa sociedad ya tiene su conexión de Monitask', 409, 'DUPLICADA');
    throw err;
  }
  return estado();
}

/**
 * Guarda la aplicación OAuth. El secreto solo si viene. Si cambia el client id,
 * los tokens eran de la otra aplicación: se borran y hay que volver a conectar.
 */
export async function guardarApp({ clientId, clientSecret, margenPct, conexionId = 1 }, userId) {
  const antes = await conexionPedida(conexionId);
  const secreto = clientSecret ? { ...encrypt(clientSecret), cola: clientSecret.slice(-4) } : null;
  if (!antes?.secreto_cifrado && !secreto) {
    throw new AppError('Falta el secreto (Client Secret) de la aplicación de Monitask', 400, 'VALIDATION_ERROR');
  }
  await model.guardarApp({ clientId, secreto, margenPct, userId, id: conexionId });
  if (antes?.client_id && clientId && antes.client_id !== clientId) await model.borrarTokens(conexionId);
  return estado();
}

export async function desconectar({ todo = false, conexionId = 1 } = {}) {
  await conexionPedida(conexionId);
  if (todo) await model.borrarTodo(conexionId);
  else await model.borrarTokens(conexionId);
  return estado();
}

/** La dirección de Monitask a la que se manda el navegador de quien pulsa «Conectar». */
export async function iniciarConexion(userId, env = process.env, conexionId = 1) {
  const c = await conexionPedida(conexionId);
  if (!c?.client_id || !c?.secreto_cifrado) {
    throw new AppError('Guarda primero el Client ID y el Client Secret de la aplicación de Monitask', 400, 'MONITASK_SIN_APP');
  }
  const uri = redirectUri(env);
  if (!uri) {
    throw new AppError('Falta CRM_BASE_URL (o MONITASK_REDIRECT_URI) en el servidor: sin ella no se sabe a dónde vuelve Monitask', 409, 'MONITASK_SIN_REDIRECT');
  }
  const state = base64url(crypto.randomBytes(32));
  const verifier = base64url(crypto.randomBytes(48));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  await model.guardarEstadoOAuth({
    stateHash: sha256(state),
    verifier: encrypt(verifier),
    caducaAt: new Date(Date.now() + VIDA_DEL_CONECTAR_MS),
    userId,
    id: conexionId,
  });
  return { url: cliente.urlDeAutorizacion({ clientId: c.client_id, redirectUri: uri, state, codeChallenge: cliente.usaPkce(env) ? challenge : null, env }) };
}

/**
 * La vuelta de Monitask. Devuelve { ok } o { ok: false, motivo } y nunca lanza: el
 * navegador tiene que volver a Integraciones pase lo que pase.
 *
 *   sin_estado / estado_no_valido / caducado   el `state` no es el de un «Conectar» vivo
 *   denegado      quien autorizaba dijo que no en Monitask
 *   sin_codigo    Monitask no mandó el código
 *   token         Monitask no dio los tokens (secreto mal pegado, redirect distinta…)
 */
export async function completarConexion({ code, state, error }, env = process.env) {
  if (!state) return { ok: false, motivo: 'sin_estado' };
  const pendiente = await model.tomarEstadoOAuth(sha256(state));
  if (!pendiente) return { ok: false, motivo: 'estado_no_valido' };
  if (!pendiente.oauth_caduca_at || new Date(pendiente.oauth_caduca_at).getTime() < Date.now()) {
    return { ok: false, motivo: 'caducado' };
  }
  if (error) return { ok: false, motivo: 'denegado' };
  if (!code) return { ok: false, motivo: 'sin_codigo' };
  // La conexión del «Conectar» que se pulsó: la del `state` (CRM-ISEIE#1064).
  const conexionId = Number(pendiente.conexion_id) || 1;
  const c = await model.conexion(conexionId);
  try {
    const t = await cliente.cambiarCodigo({
      clientId: c.client_id,
      secreto: descifrar(c.secreto_cifrado, c.secreto_iv, c.secreto_tag),
      code,
      redirectUri: redirectUri(env),
      codeVerifier: cliente.usaPkce(env)
        ? descifrar(pendiente.oauth_verifier_cifrado, pendiente.oauth_verifier_iv, pendiente.oauth_verifier_tag) : null,
    });
    await model.guardarTokens({
      access: encrypt(t.accessToken),
      caducaAt: new Date(Date.now() + t.expiraEn * 1000),
      refresh: t.refreshToken ? encrypt(t.refreshToken) : null,
      conectadaPor: pendiente.oauth_iniciado_por || null,
      nuevaConexion: true,
      id: conexionId,
    });
    return { ok: true, conexionId };
  } catch (err) {
    logger.warn({ err: err.message, conexionId }, 'Monitask: no se pudo completar la conexión');
    await model.apuntarError(err.message, conexionId).catch(() => {});
    return { ok: false, motivo: 'token' };
  }
}

// ─── El token ───────────────────────────────────────────────────────────────

// Una renovación a la vez POR CONEXIÓN: cada cuenta tiene su refresh token.
const renovando = new Map();

async function renovarAhora(c) {
  const id = Number(c.id) || 1;
  try {
    const t = await cliente.renovar({
      clientId: c.client_id,
      secreto: descifrar(c.secreto_cifrado, c.secreto_iv, c.secreto_tag),
      refreshToken: descifrar(c.refresh_cifrado, c.refresh_iv, c.refresh_tag),
    });
    await model.guardarTokens({
      access: encrypt(t.accessToken),
      caducaAt: new Date(Date.now() + t.expiraEn * 1000),
      refresh: t.refreshToken ? encrypt(t.refreshToken) : null,
      id,
    });
    return t.accessToken;
  } catch (err) {
    // `invalid_grant`: el permiso ya no vale (lo retiraron en Monitask, o caducó sin
    // usarse). No hay arreglo sin una persona: se borran los tokens y se dice.
    if (err.codigo === 'invalid_grant') {
      await model.borrarTokens(id);
      const msg = 'Monitask ya no acepta la conexión (el permiso caducó o se retiró): vuelve a pulsar «Conectar con Monitask» en Integraciones.';
      await model.apuntarError(msg, id);
      throw new AppError(msg, 409, 'MONITASK_CADUCADO');
    }
    await model.apuntarError(err.message, id);
    throw err;
  }
}

/** Un access token que sirve ahora. Renueva si le quedan menos de dos minutos (o si se fuerza). */
export async function tokenVigente({ forzar = false, conexionId = 1 } = {}) {
  const c = await model.conexion(conexionId);
  if (!c?.access_cifrado && !c?.refresh_cifrado) {
    throw new AppError('Monitask no está conectado: pulsa «Conectar con Monitask» en Integraciones', 409, 'MONITASK_SIN_CONECTAR');
  }
  const vence = c.access_caduca_at ? new Date(c.access_caduca_at).getTime() : 0;
  if (!forzar && c.access_cifrado && vence - Date.now() > SEGUNDOS_DE_MARGEN_DEL_TOKEN * 1000) {
    return descifrar(c.access_cifrado, c.access_iv, c.access_tag);
  }
  if (!c.refresh_cifrado) {
    throw new AppError('El acceso a Monitask ha caducado y no se puede renovar solo: vuelve a pulsar «Conectar con Monitask»', 409, 'MONITASK_CADUCADO');
  }
  // Dos peticiones a la vez no renuevan dos veces: con refresh tokens de un solo uso,
  // la segunda gastaría uno ya cambiado y tumbaría la conexión.
  // Y se relee la conexión dentro: quien llegue cuando otra ya renovó no puede usar el
  // refresh token viejo (ya cambiado), que Monitask rechazaría y tumbaría la conexión.
  if (!renovando.has(conexionId)) {
    renovando.set(conexionId, (async () => {
      const fresca = await model.conexion(conexionId);
      const venceAhora = fresca?.access_caduca_at ? new Date(fresca.access_caduca_at).getTime() : 0;
      if (!forzar && fresca?.access_cifrado && venceAhora - Date.now() > SEGUNDOS_DE_MARGEN_DEL_TOKEN * 1000) {
        return descifrar(fresca.access_cifrado, fresca.access_iv, fresca.access_tag);
      }
      if (!fresca?.refresh_cifrado) {
        throw new AppError('Monitask no está conectado: pulsa «Conectar con Monitask» en Integraciones', 409, 'MONITASK_SIN_CONECTAR');
      }
      return renovarAhora(fresca);
    })().finally(() => { renovando.delete(conexionId); }));
  }
  return renovando.get(conexionId);
}

/** Llama a la API con el token de esa conexión; si contesta 401, renueva y lo intenta una vez más. */
async function conToken(llamada, conexionId = 1) {
  const token = await tokenVigente({ conexionId });
  try {
    return await llamada(token);
  } catch (err) {
    if (err?.status !== 401) throw err;
    return llamada(await tokenVigente({ forzar: true, conexionId }));
  }
}

// ─── Sincronizar ────────────────────────────────────────────────────────────

const enteroEnv = (v, def, min, max) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

export const diasNocturnos = (env = process.env) => enteroEnv(env.MONITASK_SYNC_DIAS, 3, 1, 62);
const diasPorTramo = (env = process.env) => enteroEnv(env.MONITASK_TRAMO_DIAS, 7, 1, 31);

const conectadaYa = (c) => !!(c?.refresh_cifrado || c?.access_cifrado);

/**
 * Trae de Monitask los días [desde, hasta] (de Madrid) de todas las personas, de
 * cada conexión conectada (una por sociedad, CRM-ISEIE#1064), o solo de `conexionId`.
 * Una vuelta a la vez: si ya hay una en marcha, 409. Los descuadres se miran una
 * vez, al final, con lo de todas.
 */
export async function sincronizar({ desde, hasta, nocturna = null, conexionId = null } = {}, env = process.env) {
  if (!monitaskActivo(env)) return { apagado: true };
  if (enMarcha) throw new AppError('Ya se está sincronizando con Monitask: espera a que termine', 409, 'OCUPADO');
  enMarcha = true;
  try {
    const lista = conexionId
      ? [await model.conexion(conexionId)].filter(conectadaYa)
      : (await model.conexiones()).filter(conectadaYa);
    // Sin ninguna conectada, la 1 (o la pedida) dice por qué, como siempre.
    const ids = lista.length ? lista.map((c) => Number(c.id)) : [Number(conexionId) || 1];
    const hechas = [];
    for (const id of ids) {
      try {
        hechas.push({ id, r: await sincronizarUna(id, { desde, hasta, nocturna }, env) });
      } catch (err) {
        // Con una sola, el fallo se dice tal cual; con varias, una caída no para a las demás.
        if (ids.length === 1) throw err;
        hechas.push({ id, fallo: String(err.message).slice(0, 300) });
      }
    }
    let avisos = 0;
    try {
      avisos = await avisarDescuadres();
    } catch (err) {
      logger.warn({ err: err.message }, 'Monitask: no se pudieron mirar los descuadres');
    }
    if (avisos) {
      for (const h of hechas.filter((x) => x.r)) {
        await model.apuntarSincronizacion({ ...h.r, avisos, termino: new Date().toISOString() }, {}, h.id);
      }
    }
    if (hechas.length === 1) return { ...hechas[0].r, avisos };
    const suma = (k) => hechas.reduce((s, h) => s + (Number(h.r?.[k]) || 0), 0);
    return {
      desde, hasta, avisos,
      personas: suma('personas'), dias: suma('dias'), emparejadas: suma('emparejadas'),
      sin_actividad: hechas.every((h) => !h.r || h.r.sin_actividad),
      errores: hechas.flatMap((h) => (h.r
        ? (h.r.errores || []).map((e) => ({ ...e, conexion_id: h.id }))
        : [{ que: 'conexion', conexion_id: h.id, error: h.fallo }])),
      conexiones: hechas.map((h) => ({ conexion_id: h.id, ...(h.r || { fallo: h.fallo }) })),
    };
  } finally {
    enMarcha = false;
  }
}

/** Una vuelta con UNA conexión: sus personas, sus días. Sin avisos (los da `sincronizar`). */
async function sincronizarUna(conexionId, { desde, hasta, nocturna = null }, env = process.env) {
  const tz = datos.zona(env);
  const resultado = {
    desde, hasta, personas: 0, dias: 0, emparejadas: 0, avisos: 0,
    sin_actividad: false, errores: [], campos: {}, empezo: new Date().toISOString(),
  };
  try {
    const usuarios = datos.lista(await conToken((t) => cliente.usuarios(t, env), conexionId));
    resultado.campos.usuarios = datos.camposDe(usuarios);
    const personas = usuarios.map(datos.normalizarUsuario).filter(Boolean);
    // La API de Monitask no documenta sus respuestas: si trae personas y no se
    // reconoce ninguna, se dice con los nombres de sus campos en vez de dar «0 personas».
    if (usuarios.length && !personas.length) {
      resultado.errores.push({ que: 'formato', error: datos.avisoDeFormato('personas', usuarios.length, resultado.campos.usuarios) });
    }
    for (const p of personas) await model.guardarPersona(p, conexionId);
    resultado.emparejadas = await model.emparejarPorCorreo();

    // Los nombres de los proyectos, por si las entradas solo traen el id.
    const nombres = new Map();
    try {
      const proyectos = datos.lista(await conToken((t) => cliente.proyectos(t, env), conexionId));
      resultado.campos.proyectos = datos.camposDe(proyectos);
      for (const p of proyectos.map(datos.normalizarProyecto).filter(Boolean)) nombres.set(p.id, p.nombre);
    } catch (err) {
      if (err.code === 'MONITASK_CADUCADO') throw err;
      resultado.errores.push({ que: 'proyectos', error: String(err.message).slice(0, 200) });
    }

    // Lo que llega de Monitask frente a lo que el CRM entiende, para el aviso de formato.
    const leidas = { entradas: [0, 0], actividad: [0, 0] };
    // La actividad se deja de pedir a TODOS solo si Monitask la niega a la cuenta
    // (401/403: el plan o el permiso). Otro fallo es de esa persona: las demás siguen
    // con su %. Antes, el primer fallo de cualquiera dejaba a todo el equipo sin %.
    let actividadNegada = false;
    let conActividad = 0;
    let falloDeActividad = false;

    for (const persona of personas) {
      try {
        const entradas = [];
        const actividad = [];
        let actividadDeEsta = true;
        for (const [a, b] of datos.tramos(desde, hasta, diasPorTramo(env))) {
          const rango = {
            userId: persona.id,
            desdeMs: datos.inicioDelDia(a, tz),
            hastaMs: datos.inicioDelDia(datos.sumarDias(b, 1), tz),
          };
          const crudas = datos.lista(await conToken((t) => cliente.entradas(t, rango, env), conexionId));
          if (crudas.length && !resultado.campos.entradas) resultado.campos.entradas = datos.camposDe(crudas);
          const buenas = crudas.map(datos.normalizarEntrada).filter(Boolean);
          leidas.entradas[0] += crudas.length;
          leidas.entradas[1] += buenas.length;
          entradas.push(...buenas);
          if (!actividadNegada && actividadDeEsta) {
            try {
              const act = datos.lista(await conToken((t) => cliente.actividad(t, rango, env), conexionId));
              if (act.length && !resultado.campos.actividad) resultado.campos.actividad = datos.camposDe(act);
              const tramosAct = act.map(datos.normalizarActividad).filter(Boolean);
              leidas.actividad[0] += act.length;
              leidas.actividad[1] += tramosAct.length;
              actividad.push(...tramosAct);
            } catch (err) {
              if (err.code === 'MONITASK_CADUCADO') throw err;
              // Sin actividad las horas siguen valiendo: se apunta y se sigue sin ella.
              falloDeActividad = true;
              actividadDeEsta = false;
              if (err.status === 401 || err.status === 403) actividadNegada = true;
              resultado.errores.push({
                que: actividadNegada ? 'actividad' : `actividad persona ${persona.id}`,
                error: String(err.message).slice(0, 200),
              });
            }
          }
        }
        if (actividad.length) conActividad += 1;
        const dias = datos.resumirPorDia({ entradas, actividad, desde, hasta, tz, proyectos: nombres });
        await model.guardarDias(persona.id, desde, hasta, dias);
        resultado.personas += 1;
        resultado.dias += Object.keys(dias).length;
      } catch (err) {
        if (err.code === 'MONITASK_CADUCADO') throw err;
        resultado.errores.push({ que: `persona ${persona.id}`, error: String(err.message).slice(0, 200) });
      }
    }
    // «Monitask no dio el % de actividad»: falló y nadie la tiene.
    resultado.sin_actividad = falloDeActividad && conActividad === 0;
    if (leidas.entradas[0] && !leidas.entradas[1]) {
      resultado.errores.push({ que: 'formato', error: datos.avisoDeFormato('entradas de tiempo', leidas.entradas[0], resultado.campos.entradas) });
    }
    if (leidas.actividad[0] && !leidas.actividad[1]) {
      resultado.errores.push({ que: 'formato', error: datos.avisoDeFormato('tramos de actividad', leidas.actividad[0], resultado.campos.actividad) });
    }
    resultado.leidas = {
      entradas: { llegan: leidas.entradas[0], se_entienden: leidas.entradas[1] },
      actividad: { llegan: leidas.actividad[0], se_entienden: leidas.actividad[1] },
    };

    const sinFallos = resultado.errores.filter((e) => e.que.startsWith('persona')).length === 0;
    await model.apuntarSincronizacion({ ...resultado, termino: new Date().toISOString() },
      { nocturna, cubierto: sinFallos ? desde : null }, conexionId);
    return resultado;
  } catch (err) {
    await model.apuntarError(err.message, conexionId).catch(() => {});
    await model.apuntarSincronizacion({ ...resultado, fallo: String(err.message).slice(0, 300) }, { nocturna }, conexionId)
      .catch(() => {});
    throw err;
  }
}

/** Lo mismo, sin esperar: para el botón y para después de conectar. */
export function sincronizarEnSegundoPlano(rango, env = process.env) {
  if (enMarcha) throw new AppError('Ya se está sincronizando con Monitask: espera a que termine', 409, 'OCUPADO');
  sincronizar(rango, env).catch((err) => logger.warn({ err: err.message }, 'Monitask: la sincronización falló'));
}

/** Los últimos `n` días hasta hoy (de Madrid), hoy incluido. */
export function ultimosDias(n, ahora = new Date(), env = process.env) {
  const hoy = datos.diaEn(ahora, datos.zona(env));
  return { desde: datos.sumarDias(hoy, -(n - 1)), hasta: hoy };
}

// ─── Actividad ──────────────────────────────────────────────────────────────

const horas = (seg) => Math.round((Number(seg) || 0) / 36) / 100;
const pct = (activos, medidos) => (medidos > 0 && activos !== null && activos !== undefined
  ? Math.round((Number(activos) / Number(medidos)) * 1000) / 10 : null);

export async function actividad({ desde, hasta, ambito, monitaskId = null, proyecto = null }) {
  const filas = await model.actividadPorPersona({ desde, hasta, ambito, monitaskId, proyecto });
  const proyectos = await model.proyectosDe({ ids: filas.map((f) => f.monitask_id), desde, hasta });
  return filas.map((f) => ({
    monitask_id: Number(f.monitask_id),
    nombre: f.nombre,
    correo: f.correo,
    colaborador_id: f.colaborador_id,
    colaborador_nombre: f.colaborador_nombre,
    user_id: f.user_id,
    usuario_nombre: f.usuario_nombre,
    conexion_id: f.conexion_id == null ? null : Number(f.conexion_id),
    empresa: f.empresa || null,
    horas: horas(f.segundos),
    horas_activas: f.segundos_activos === null ? null : horas(f.segundos_activos),
    actividad_pct: pct(f.segundos_activos, f.segundos_medidos),
    dias: f.dias,
    proyectos: proyectos.filter((p) => String(p.monitask_id) === String(f.monitask_id))
      .slice(0, 8).map((p) => ({ nombre: p.nombre, horas: horas(p.segundos) })),
  }));
}

export async function diasDePersona({ monitaskId, desde, hasta, ambito }) {
  const persona = await model.personaEnAmbito(monitaskId, ambito);
  if (!persona) throw new AppError('Persona no encontrada', 404, 'NOT_FOUND');
  const dias = await model.diasDe({ monitaskId, desde, hasta });
  return {
    persona: { monitask_id: Number(persona.monitask_id), nombre: persona.nombre },
    dias: dias.map((d) => ({
      dia: d.dia,
      horas: horas(d.segundos),
      horas_activas: d.segundos_activos === null ? null : horas(d.segundos_activos),
      actividad_pct: d.actividad_pct === null ? null : Number(d.actividad_pct),
      entradas: d.entradas,
      proyectos: (d.proyectos || []).map((p) => ({ nombre: p.nombre, horas: horas(p.segundos) })),
      tareas: (d.tareas || []).slice(0, 10).map((t) => ({ nombre: t.nombre, proyecto: t.proyecto, horas: horas(t.segundos) })),
    })),
  };
}

// ─── Un día de una persona: sus tramos y sus capturas ─────────────────────

/*
  Se pide a Monitask en el momento y no se guarda en la base. Las direcciones de las
  imágenes se quedan aquí, unos minutos y en memoria: cada una abre toda la carpeta de
  la cuenta, así que al navegador solo le llega la hora, y la imagen se la da el CRM
  (con sesión, permiso y ámbito) por `captura`.
*/
const VIDA_DE_LAS_CAPTURAS_MS = 15 * 60 * 1000;
const MAX_DIAS_EN_MEMORIA = 200;
const capturasEnMemoria = new Map();

const rangoDelDia = (persona, dia, tz) => ({
  userId: Number(persona.monitask_id),
  desdeMs: datos.inicioDelDia(dia, tz),
  hastaMs: datos.inicioDelDia(datos.sumarDias(dia, 1), tz),
});

/** Las capturas de ese día, por su hora (ms) → dirección. Dos a la vez no preguntan dos veces. */
function capturasDelDia(persona, dia, env) {
  const clave = `${persona.monitask_id}|${dia}`;
  const guardada = capturasEnMemoria.get(clave);
  if (guardada && guardada.hasta > Date.now()) return guardada.promesa;
  const promesa = conToken((t) => cliente.capturas(t, rangoDelDia(persona, dia, datos.zona(env)), env), persona.conexion_id || 1)
    .then((r) => new Map(datos.lista(r)
      .map((c) => [datos.aMs(c?.date), c?.fileUrl])
      .filter(([ms, url]) => ms !== null && /^https:\/\/[a-z0-9-]+\.blob\.core\.windows\.net\//.test(String(url)))
      .sort((x, y) => x[0] - y[0])));
  promesa.catch(() => capturasEnMemoria.delete(clave));
  capturasEnMemoria.delete(clave);
  capturasEnMemoria.set(clave, { promesa, hasta: Date.now() + VIDA_DE_LAS_CAPTURAS_MS });
  if (capturasEnMemoria.size > MAX_DIAS_EN_MEMORIA) capturasEnMemoria.delete(capturasEnMemoria.keys().next().value);
  return promesa;
}

async function personaDelAmbito(monitaskId, ambito) {
  const persona = await model.personaEnAmbito(monitaskId, ambito);
  if (!persona) throw new AppError('Persona no encontrada', 404, 'NOT_FOUND');
  return persona;
}

const falloDeMonitask = (err) => (err instanceof AppError ? err
  : new AppError('Monitask no ha contestado. Prueba otra vez en un momento.', 502, 'MONITASK_FALLO'));

/** Un día: cada tramo de trabajo (inicio, fin, duración, proyecto y tarea) y, con permiso, la hora de sus capturas. */
export async function detalleDelDia({ monitaskId, dia, ambito, conCapturas }, env = process.env) {
  const persona = await personaDelAmbito(monitaskId, ambito);
  const rango = rangoDelDia(persona, dia, datos.zona(env));
  try {
    const [crudas, imagenes] = await Promise.all([
      conToken((t) => cliente.entradas(t, rango, env), persona.conexion_id || 1),
      conCapturas ? capturasDelDia(persona, dia, env) : null,
    ]);
    return {
      tramos: datos.lista(crudas).filter((e) => !e?.isDeleted).map((e) => ({ ...datos.normalizarEntrada(e), manual: !!e?.isManual }))
        .filter((e) => e.inicio).map((e) => {
          // Lo que cruza la medianoche, recortado a este día: así suma lo mismo que la tabla.
          const inicio = Math.max(e.inicio, rango.desdeMs);
          const fin = Math.min(e.fin, rango.hastaMs);
          return {
            inicio: new Date(inicio).toISOString(), fin: new Date(fin).toISOString(), segundos: Math.round((fin - inicio) / 1000),
            proyecto: e.proyectoNombre || null, tarea: e.tareaNombre || null, manual: e.manual,
          };
        }).filter((e) => e.segundos > 0).sort((x, y) => x.inicio.localeCompare(y.inicio)),
      capturas: imagenes ? [...imagenes.keys()] : null,
    };
  } catch (err) {
    logger.warn({ monitaskId, dia, err: err.message }, 'monitask: no se pudo leer el día');
    throw falloDeMonitask(err);
  }
}

/** La imagen de una captura, traída por el servidor. `ms`: su hora, la que dio `detalleDelDia`. */
export async function captura({ monitaskId, dia, ms, ambito }, env = process.env) {
  const persona = await personaDelAmbito(monitaskId, ambito);
  let r;
  try {
    const url = (await capturasDelDia(persona, dia, env)).get(ms);
    if (!url) throw new AppError('Captura no encontrada', 404, 'NOT_FOUND');
    r = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' });
  } catch (err) { throw falloDeMonitask(err); }
  const tipo = { 'image/jpg': 'image/jpeg', 'image/jpeg': 'image/jpeg', 'image/png': 'image/png', 'image/webp': 'image/webp' }[r.headers.get('content-type')];
  if (!r.ok || !tipo) throw new AppError('Monitask ya no tiene esa captura', 404, 'NOT_FOUND');
  return { tipo, imagen: Buffer.from(await r.arrayBuffer()) };
}

// ─── Emparejar ──────────────────────────────────────────────────────────────

export async function personas() {
  const [lista, cand] = await Promise.all([model.listarPersonas(), model.candidatos()]);
  return { personas: lista.map((p) => ({ ...p, monitask_id: Number(p.monitask_id) })), ...cand };
}

export async function emparejar(monitaskId, { colaboradorId = null, userId = null, ninguno = false }, por) {
  let usuario = userId;
  if (colaboradorId) {
    const col = await model.existeColaborador(colaboradorId);
    if (!col) throw new AppError('Esa ficha de colaborador no existe', 400, 'VALIDATION_ERROR');
    // La ficha ya dice qué usuario es: si no se ha elegido otro, ese.
    if (!usuario && col.user_id) usuario = col.user_id;
  }
  if (usuario && !(await model.existeUsuario(usuario))) throw new AppError('Ese usuario no existe', 400, 'VALIDATION_ERROR');
  const r = await model.emparejarAMano(monitaskId, { colaboradorId, userId: usuario, ninguno, por });
  if (!r) throw new AppError('Persona no encontrada', 404, 'NOT_FOUND');
  return r;
}

// ─── El cotejo ──────────────────────────────────────────────────────────────

const suma = (xs) => Math.round(xs.reduce((s, x) => s + (Number(x) || 0), 0) * 100) / 100;

/**
 * El cotejo de un mes («2026-10-01»): por colaborador, horas facturadas · horas en
 * Monitask · diferencia (h y %), y si se pasa del margen. Las horas facturadas son
 * las de TODAS sus facturas por horas de ese mes (a cualquier empresa del grupo): es
 * lo que se compara con todo lo que registra Monitask. A quien no ve todas las
 * empresas se le dicen cuántas son de otras, pero no cuáles.
 */
export async function cotejo({ periodo, ambito, colaboradorId = null }) {
  const c = await model.conexion();
  const margen = c ? Number(c.margen_pct) : 10;
  const { colaboradores, facturas, horas: horasMonitask } = await model.datosDelCotejo({ periodo, ambito, colaboradorId });
  const filas = colaboradores.map((col) => {
    const suyas = facturas.filter((f) => f.colaborador_id === col.id);
    const porHoras = suyas.filter((f) => f.horas !== null && f.modalidad !== 'fijo');
    const horasFacturadas = porHoras.length ? suma(porHoras.map((f) => f.horas)) : null;
    const h = horasMonitask.find((x) => x.colaborador_id === col.id);
    const registradas = h ? horas(h.segundos) : 0;
    const r = datos.cotejar({ horasFacturadas, horasMonitask: registradas, margenPct: margen });
    return {
      colaborador_id: col.id,
      nombre: col.nombre,
      email: col.email,
      con_monitask: !!col.con_monitask,
      con_contador: !!col.con_contador,
      horas_facturadas: horasFacturadas,
      horas_otras_empresas: suma(porHoras.filter((f) => !f.en_ambito).map((f) => f.horas)),
      // Monitask y el contador propio, sin contar dos veces el mismo día: con esto se coteja.
      horas_registradas: registradas,
      horas_monitask: h ? horas(h.segundos_monitask) : 0,
      horas_contador: h ? horas(h.segundos_contador) : 0,
      horas_activas: h && h.segundos_activos !== null ? horas(h.segundos_activos) : null,
      actividad_pct: h ? pct(h.segundos_activos, h.segundos_medidos) : null,
      dias: h ? h.dias : 0,
      sin_cotejo: r.sinCotejo,
      diferencia_horas: r.diferenciaHoras,
      diferencia_pct: r.diferenciaPct,
      fuera_de_margen: r.fuera,
      sin_factura: suyas.length === 0,
      facturas: suyas.filter((f) => f.en_ambito).map((f) => ({
        id: f.id, empresa: f.empresa, horas: f.horas === null ? null : Number(f.horas), modalidad: f.modalidad,
        numero_factura: f.numero_factura, numero_recepcion: f.numero_recepcion,
        pagada: !!f.pagada_at, issuer_id: f.issuer_id,
      })),
    };
  });
  const fuera = filas.filter((f) => f.fuera_de_margen);
  return {
    periodo,
    margen_pct: margen,
    filas,
    resumen: {
      colaboradores: filas.length,
      con_cotejo: filas.filter((f) => !f.sin_cotejo).length,
      factura_de_mas: fuera.filter((f) => (f.diferencia_horas ?? 0) > 0).map((f) => f.colaborador_id),
      factura_de_menos: fuera.filter((f) => (f.diferencia_horas ?? 0) < 0).map((f) => f.colaborador_id),
    },
  };
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesEscrito = (p) => { const [a, m] = String(p).split('-').map(Number); return `${MESES[m - 1]} de ${a}`; };

/**
 * La campana: facturas por horas, sin pagar, de un mes ya cerrado y cubierto
 * entero por Monitask, que se pasan del margen. Una vez por factura, a quien la
 * paga (superadmin y los admin de esa empresa, como el aviso de factura recibida).
 */
export async function avisarDescuadres({ ahora = new Date() } = {}) {
  // Con varias cuentas (CRM-ISEIE#1064), el mes tiene que estar cubierto en TODAS las
  // conectadas: se toma el «cubierto desde» más tardío.
  const cubiertos = (await model.conexiones()).filter(conectadaYa).map((x) => x.cubierto_desde_txt);
  if (!cubiertos.length || cubiertos.some((x) => !x)) return 0;
  const c = { cubierto_desde_txt: cubiertos.sort().at(-1) };
  const hoy = datos.diaEn(ahora);
  const esteMes = `${hoy.slice(0, 7)}-01`;
  const mesAnterior = datos.sumarDias(esteMes, -1).slice(0, 7) + '-01';
  // El primer mes entero con datos.
  const cubierto = c.cubierto_desde_txt;
  const primero = cubierto.endsWith('-01') ? cubierto : `${datos.sumarDias(`${cubierto.slice(0, 7)}-01`, 40).slice(0, 7)}-01`;
  if (primero > mesAnterior) return 0;
  const pendientes = await model.facturasParaAvisar({ desdePeriodo: primero, hastaPeriodo: mesAnterior });
  let avisos = 0;
  for (const { colaborador_id: colaboradorId, periodo } of pendientes) {
    const { filas, margen_pct: margen } = await cotejo({ periodo, ambito: null, colaboradorId });
    const fila = filas[0];
    if (!fila || fila.sin_cotejo || !fila.fuera_de_margen || !fila.con_monitask) continue;
    for (const f of fila.facturas) {
      if (f.pagada || f.horas === null || f.modalidad === 'fijo') continue;
      const nuevo = await model.apuntarAviso({
        facturaId: f.id, horasFacturadas: fila.horas_facturadas, horasMonitask: fila.horas_registradas,
        diferenciaPct: fila.diferencia_pct,
      });
      if (!nuevo) continue;
      const destinatarios = await avisarA(f.issuer_id);
      if (!destinatarios.length) continue;
      const dif = fila.diferencia_pct === null ? 'no hay horas registradas' : `${fila.diferencia_pct > 0 ? '+' : ''}${fila.diferencia_pct} %`;
      await notifyUsers({
        targetUserIds: destinatarios,
        type: 'monitask_descuadre',
        title: `Horas que no cuadran: ${fila.nombre}`,
        message: `${mesEscrito(periodo)} · factura ${fila.horas_facturadas} h, ${fila.con_contador ? 'registradas' : 'Monitask'} ${fila.horas_registradas} h (${dif}; margen ${margen} %). Revísalo antes de pagarla.`,
        link_path: `/equipo/actividad?vista=cotejo&mes=${String(periodo).slice(0, 7)}`,
        metadata: { factura_id: f.id, colaborador_id: colaboradorId, periodo },
      });
      avisos += 1;
    }
  }
  return avisos;
}
