import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { encrypt, decrypt } from '../../shared/utils/crypto.js';
import * as model from './revision-formularios.model.js';
import { revisionActiva } from './revision-formularios.config.js';
import { correoDelEnvio, envioExcluido, resumir, sinResolver } from './revision-formularios.reglas.js';
import { ErrorDeCruce, huellaDe, preguntarALaWeb } from './revision-formularios.cruce.js';
import { avisar } from './revision-formularios.correo.js';

const MIN = 60_000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;
/** Cuánto hacia atrás se miran errores y dobles: cubre los días que no se pudo revisar. */
const VENTANA_MS = 7 * DIA;
/** Lo de la última media hora se deja para mañana: puede estar aún reintentándose. */
const MARGEN_MS = 30 * MIN;
const ESCUCHA_MS = DIA;
const CRUCE_MS = 48 * HORA;

const diaDeMadrid = (d) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
const ms = (f) => new Date(f).getTime();

/** Cada correo con la fecha de lo último que entró: envíos buenos y fichas. */
async function entradasDe(f, correos, desde, ahora) {
  const mapa = new Map();
  if (!correos.length) return mapa;
  const poner = (c, fecha) => { if (c) mapa.set(c, Math.max(mapa.get(c) || 0, ms(fecha))); };
  for (const e of await model.envios(f.id, ['success'], desde, new Date(ahora))) poner(correoDelEnvio(e.payload, f.field_mapping), e.created_at);
  for (const l of await model.fichasDe(f.project_id, correos, desde)) poner(l.correo, l.entro);
  return mapa;
}

async function mirarFormulario(f, exclusiones, marcas, ahora) {
  const desde = new Date(ahora - VENTANA_MS);
  const base = { project_id: f.project_id, campus: f.campus, form_id: f.id, formulario: f.nombre };
  const hallazgos = [];
  const envios = (await model.envios(f.id, ['error', 'sample_captured'], desde, new Date(ahora - MARGEN_MS)))
    .filter((e) => !envioExcluido(e.payload, exclusiones))
    .map((e) => ({ id: e.id, status: e.status, created_at: e.created_at, correo: correoDelEnvio(e.payload, f.field_mapping) }));
  const entradas = await entradasDe(f, [...new Set(envios.map((e) => e.correo).filter(Boolean))], desde, ahora);
  const pendientes = sinResolver(envios, entradas);
  const contar = (tipo, items) => {
    if (!items.length) return;
    const clave = `${tipo}:${f.id}`;
    hallazgos.push({ tipo, clave, ...base, ...resumir(items, marcas.get(clave)) });
  };
  contar('errores', pendientes.filter((e) => e.status === 'error'));
  // El primer envío en modo escucha se queda de muestra. Si llevaba más de un día
  // esperando, no era la prueba de quien lo conectaba: es un prospecto sin crear.
  const escucha = f.awaiting_since ? ms(f.awaiting_since) : null;
  contar('muestra', pendientes.filter((e) => e.status === 'sample_captured' && escucha !== null && ms(e.created_at) - escucha > ESCUCHA_MS));
  if (f.awaiting_sample && escucha !== null && ahora - escucha > ESCUCHA_MS) {
    const clave = `escucha:${f.id}`;
    const desdeIso = new Date(escucha).toISOString();
    hallazgos.push({
      tipo: 'escucha', clave, ...base, cuantas: 1, desde: desdeIso, desde_nuevas: desdeIso,
      nuevas: marcas.get(clave)?.desde === desdeIso ? 0 : 1, marca: { desde: desdeIso },
    });
  }
  return hallazgos;
}

async function mirarDobles(projectId, marcas, ahora) {
  const porCampus = new Map();
  for (const l of await model.dobles(projectId, new Date(ahora - VENTANA_MS))) {
    porCampus.set(l.project_id, [...(porCampus.get(l.project_id) || []), l]);
  }
  return [...porCampus].map(([id, items]) => ({
    tipo: 'dobles', clave: `dobles:${id}`, project_id: id, campus: items[0].campus, ...resumir(items, marcas.get(`dobles:${id}`)),
  }));
}

async function mirarCruce(c, marcas, ahora) {
  const desde = ahora - CRUCE_MS;
  let clave;
  try { clave = decrypt(c.clave_cifrada, c.clave_iv, c.clave_tag); } catch { throw new ErrorDeCruce('la clave guardada no se puede leer'); }
  const web = await preguntarALaWeb({ url: c.url, clave, desde, hasta: ahora - MARGEN_MS, formularios: c.formularios_web });
  // Diez minutos de más por si los dos relojes no van iguales.
  const inicio = new Date(desde - 10 * MIN);
  const [fichas, envios] = await Promise.all([model.correosDelCampus(c.project_id, inicio), model.enviosDelCampus(c.project_id, inicio)]);
  const estan = new Set([...fichas.map((f) => f.correo), ...envios.map((e) => correoDelEnvio(e.payload, e.field_mapping))]
    .filter(Boolean).map((correo) => huellaDe(clave, correo)));
  const faltan = web.huellas.filter((h) => !estan.has(h));
  const id = `cruce:${c.project_id}`;
  const ya = new Set(marcas.get(id)?.huellas || []);
  const iso = new Date(desde).toISOString();
  return faltan.length ? [{
    tipo: 'cruce', clave: id, project_id: c.project_id, campus: c.campus, form_id: c.form_template_id, formulario: c.formulario,
    cuantas: faltan.length, desde: iso, desde_nuevas: iso, nuevas: faltan.filter((h) => !ya.has(h)).length,
    en_la_web: web.recuento, marca: { huellas: faltan },
  }] : [];
}

/**
 * Mira todo (o un campus) y devuelve lo encontrado, sin guardar ni enviar nada.
 * Cada parte va por separado: la que no se puede mirar es un hallazgo más.
 */
export async function revisar({ projectId = null, fecha = new Date() } = {}) {
  const ahora = fecha.getTime();
  const [formularios, exclusiones, cruces, marcas, sinAcabar] = await Promise.all([
    model.formularios(projectId), model.exclusiones(projectId), model.cruces(projectId), model.marcas(),
    projectId ? [] : model.diasSinAcabar(diaDeMadrid(fecha)),
  ]);
  const hallazgos = [];
  const sinMirar = (que, motivo, datos) => {
    const clave = `sin_mirar:${que}`;
    const cuando = fecha.toISOString();
    hallazgos.push({
      tipo: 'sin_mirar', clave, ...datos, motivo, cuantas: 1, desde: cuando, desde_nuevas: cuando,
      nuevas: marcas.get(clave)?.motivo === motivo ? 0 : 1, marca: { motivo },
    });
  };
  const intentar = async (que, datos, mirar) => {
    try { hallazgos.push(...await mirar()); } catch (err) {
      if (!(err instanceof ErrorDeCruce)) logger.error({ err: err.message, que }, 'Revisión de formularios: una parte no se pudo mirar');
      sinMirar(que, err instanceof ErrorDeCruce ? err.message : 'ha fallado la consulta en el CRM', datos);
    }
  };
  if (sinAcabar.length) {
    sinMirar('dias', `la revisión no se completó el ${sinAcabar.map((d) => d.dia).join(', ')}`, { project_id: null, campus: null, que: 'los días anteriores' });
  }
  const fuera = new Set(exclusiones.filter((e) => e.tipo === 'formulario').map((e) => e.form_template_id));
  for (const f of formularios.filter((x) => !fuera.has(x.id))) {
    await intentar(`formulario:${f.id}`, { project_id: f.project_id, campus: f.campus, form_id: f.id, formulario: f.nombre, que: `el formulario «${f.nombre}»` },
      () => mirarFormulario(f, exclusiones.filter((e) => e.project_id === f.project_id && e.tipo !== 'formulario'), marcas, ahora));
  }
  await intentar(`dobles:${projectId ?? 'todos'}`, { project_id: projectId, campus: null, que: 'las altas repetidas' }, () => mirarDobles(projectId, marcas, ahora));
  for (const c of cruces.filter((x) => x.activo)) {
    await intentar(`cruce:${c.project_id}`, { project_id: c.project_id, campus: c.campus, que: 'los envíos de la web' }, () => mirarCruce(c, marcas, ahora));
  }
  return hallazgos;
}

/** Lo que se guarda y se enseña: sin las marcas. */
const sinMarca = ({ marca: _marca, clave: _clave, ...h }) => h;

/** La pasada del día. Si algo se rompe queda «fallida» y se reintenta a la media hora. */
export async function pasadaDelDia(fecha = new Date()) {
  if (!revisionActiva()) return null;
  const dia = diaDeMadrid(fecha);
  if (!await model.empezarPasada(dia)) return null;
  try {
    const hallazgos = await revisar({ fecha });
    const nuevos = hallazgos.filter((h) => h.nuevas > 0);
    const avisado = nuevos.length ? await avisar(nuevos) : false;
    // Las marcas, solo con el correo fuera: si no salió, mañana sigue siendo nuevo.
    if (avisado) await model.guardarMarcas(nuevos.map(({ clave, marca }) => ({ clave, marca })));
    await model.olvidarSinMirar(hallazgos.filter((h) => h.tipo === 'sin_mirar').map((h) => h.clave));
    await model.acabarPasada(dia, 'hecha', hallazgos.map(sinMarca), avisado);
    return { hallazgos: hallazgos.length, nuevos: nuevos.length, avisado };
  } catch (err) {
    await model.acabarPasada(dia, 'fallida').catch(() => {});
    throw err;
  }
}

// ── La pantalla, siempre de un campus ────────────────────────────────────────
export async function pantalla(projectId) {
  const [ultima, exclusiones, [cruce]] = await Promise.all([model.ultimaPasada(), model.exclusiones(projectId), model.cruces(projectId)]);
  return {
    encendida: revisionActiva(),
    ultima: ultima && { ...ultima, hallazgos: ultima.hallazgos.filter((h) => h.project_id === projectId || h.project_id === null) },
    exclusiones: exclusiones.map(({ project_id: _p, ...e }) => e),
    cruce: cruce ? { form_template_id: cruce.form_template_id, url: cruce.url, formularios_web: cruce.formularios_web, activo: cruce.activo } : null,
  };
}
export const revisarCampus = async (projectId) => (await revisar({ projectId })).map(sinMarca);

const exigirFormulario = async (formId, projectId) => {
  if (!await model.esWebhookDelCampus(formId, projectId)) throw new AppError('Ese formulario no es de este campus', 404, 'NOT_FOUND');
};
export async function excluir(projectId, d, userId) {
  if (d.tipo === 'formulario') await exigirFormulario(d.form_template_id, projectId);
  await model.crearExclusion(projectId, d, userId);
  return pantalla(projectId);
}
export async function quitarExclusion(id, projectId) {
  if (!(await model.borrarExclusion(id, projectId)).length) throw new AppError('Esa exclusión no existe', 404, 'NOT_FOUND');
  return pantalla(projectId);
}
export async function guardarCruce(projectId, { clave, ...d }, userId) {
  await exigirFormulario(d.form_template_id, projectId);
  const guardado = await model.guardarCruce(projectId, d, clave ? encrypt(clave) : null, userId);
  if (!guardado.length) throw new AppError('Falta la clave compartida con la web', 400, 'FALTA_CLAVE');
  return pantalla(projectId);
}
