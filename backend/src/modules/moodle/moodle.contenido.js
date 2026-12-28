import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import multer from 'multer';
import { z } from 'zod';
import { query } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';
import { logger } from '../../shared/utils/logger.js';
import { contenidoMoodleActivo, pluginMoodleActivo } from '../../shared/config/soloEnPruebas.js';
import {
  contenidoDelCurso, crearContenidoEnMoodle, cursosDelCampus, MoodleError, subirAlBorrador,
  TIPOS_DE_CONTENIDO, CONTENIDO_CON_ARCHIVO,
} from '../../shared/services/moodle.client.js';
import { conexionDelCampus } from '../tutores/tutor.campus.js';
import * as mcpModel from '../mcp/mcp.model.js';

/**
 * Subir contenido a los módulos de un curso de Moodle desde el CRM (tutoras redactoras;
 * Diego, 11/12: «subir archivos, crear tareas, vídeos y todo eso para el Moodle desde el CRM»).
 *
 * La redactora elige el campus, el curso y el módulo (la sección), y sube lo que ha hecho:
 * un archivo, un vídeo (archivo o enlace de YouTube/Vimeo), un enlace, una página, una tarea,
 * un paquete H5P o un SCORM. El CRM lo manda al Moodle del campus con el plugin local_crm
 * 1.19.0: primero el archivo al borrador de la cuenta del CRM (`webservice/upload.php`) y
 * después `local_crm_contenido_crear`, que crea la actividad al final de la sección.
 *
 * Reglas:
 *   · Permiso `moodle.subir_contenido` (tutora redactora, admin y soporte de serie) y solo en
 *     los campus de quien sube (los de su ficha; el super admin, todos).
 *   · Solo AÑADE. No borra ni cambia nada de lo que ya hay en el curso.
 *   · Lo nuevo nace OCULTO a los alumnos salvo que se marque «visible», para que lo revise
 *     quien lleva el curso.
 *   · El archivo pasa por el disco del servidor (no por memoria) y se borra al terminar, vaya
 *     bien o mal. El CRM no se lo queda: solo apunta nombre y tamaño en `moodle_contenido_subido`.
 *   · Apagado en producción hasta que se apruebe (CONTENIDO_MOODLE_EN_PRODUCCION=1).
 */

const num = z.coerce.number().int().positive();
const seccionNum = z.coerce.number().int().min(0).max(1000);

/** Tope del archivo, en MB (CONTENIDO_MOODLE_MAX_MB; 500 de serie). */
export function topeMb(env = process.env) {
  const n = parseInt(env.CONTENIDO_MOODLE_MAX_MB || '500', 10);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 4096) : 500;
}

/** Las extensiones que admite cada tipo con archivo. `null` = cualquiera salvo las peligrosas. */
export const EXTENSIONES = Object.freeze({
  archivo: null,
  video: ['mp4', 'm4v', 'webm', 'mov', 'ogv', 'mkv', 'avi', 'mp3', 'm4a', 'wav', 'ogg'],
  h5p: ['h5p'],
  scorm: ['zip'],
});
/** Lo que nunca se sube a un campus: código que el servidor podría ejecutar. */
const PELIGROSAS = new Set(['php', 'phtml', 'phar', 'php3', 'php4', 'php5', 'php7', 'php8', 'pht', 'exe', 'sh', 'bat', 'cmd', 'com', 'msi', 'dll', 'cgi', 'pl', 'py', 'jsp', 'asp', 'aspx', 'htaccess']);

const extensionDe = (nombre) => {
  const base = path.basename(String(nombre || ''));
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i + 1).toLowerCase() : '';
};

/** ¿Vale este archivo para este tipo? Devuelve el motivo si no vale, o null. */
export function motivoDeArchivoMalo(tipo, nombre) {
  const ext = extensionDe(nombre);
  if (!ext) return 'El archivo no tiene extensión (.pdf, .mp4, .h5p, .zip…).';
  if (PELIGROSAS.has(ext) || /\.(php\d?|phtml|phar)\./i.test(String(nombre))) return `No se suben archivos .${ext} al campus.`;
  const admitidas = EXTENSIONES[tipo];
  if (admitidas && !admitidas.includes(ext)) {
    if (tipo === 'h5p') return 'Un H5P es un archivo .h5p.';
    if (tipo === 'scorm') return 'Un SCORM es un paquete .zip.';
    return `Un vídeo o un audio: ${admitidas.map((e) => `.${e}`).join(', ')}.`;
  }
  return null;
}

/** La dirección de un enlace: http(s), sin usuario ni contraseña. */
export function enlaceValido(url) {
  try {
    const u = new URL(String(url || '').trim());
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && Boolean(u.hostname);
  } catch { return false; }
}

const cuerpoSchema = z.object({
  tipo: z.enum(Object.keys(TIPOS_DE_CONTENIDO), { errorMap: () => ({ message: 'Elige qué vas a subir' }) }),
  nombre: z.string().trim().min(1, 'Ponle un nombre').max(255, 'El nombre pasa de 255 caracteres'),
  descripcion: z.string().max(20000, 'La descripción es demasiado larga').optional().default(''),
  visible: z.union([z.boolean(), z.enum(['0', '1', 'true', 'false'])]).optional()
    .transform((v) => v === true || v === '1' || v === 'true'),
  url: z.string().trim().max(2000).optional().default(''),
  texto: z.string().max(500000, 'La página es demasiado larga').optional().default(''),
  // AAAA-MM-DD o AAAA-MM-DDTHH:mm (hora de Madrid si no lleva zona); vacío = sin fecha.
  fecha_entrega: z.string().trim().max(40).optional().default(''),
  // Solo para apuntarlo en la lista de lo subido (el curso lo dice la ruta).
  curso_nombre: z.string().trim().max(300).optional().default(''),
});

function validar(schema, datos) {
  const r = schema.safeParse(datos);
  if (!r.success) throw new AppError(r.error.errors[0].message, 400, 'VALIDATION_ERROR');
  return r.data;
}

/** La fecha de entrega como marca de tiempo de Moodle (segundos), o 0. Un día solo = a las 23:59 de ese día. */
export function marcaDeEntrega(texto) {
  const t = String(texto || '').trim();
  if (!t) return 0;
  const conHora = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t) ? t : /^\d{4}-\d{2}-\d{2}$/.test(t) ? `${t}T23:59` : null;
  if (!conHora) throw new AppError('La fecha de entrega no es válida', 400, 'VALIDATION_ERROR');
  const ms = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(conHora) ? conHora : `${conHora}:00Z`);
  if (!Number.isFinite(ms)) throw new AppError('La fecha de entrega no es válida', 400, 'VALIDATION_ERROR');
  return Math.floor(ms / 1000);
}

function apagado() {
  if (!contenidoMoodleActivo() || !pluginMoodleActivo()) {
    throw new AppError('Subir contenido al Moodle aún no está activado en este CRM.', 403, 'CONTENIDO_APAGADO');
  }
}

/** Los campus (de educación) de quien pregunta. Uno ajeno, nunca. */
async function campusDe(req) {
  const user = await mcpModel.findUserById(req.user.userId);
  if (!user) throw new AppError('Usuario no encontrado', 404, 'NOT_FOUND');
  return (await mcpModel.proyectosDeLaPersona(user, { conPruebas: true, pantalla: true })).filter((p) => p.tipo !== 'ia');
}

/** La conexión del Moodle de un campus de quien pregunta, o un error que se entienda. */
async function conexionPropia(req, proyectoId) {
  const campus = await campusDe(req);
  const p = campus.find((c) => Number(c.id) === Number(proyectoId));
  if (!p) throw new AppError('No tienes acceso a ese campus', 403, 'FORBIDDEN');
  const conexion = await conexionDelCampus(p.id);
  if (!conexion) throw new AppError(`${p.nombre} no tiene su Moodle conectado en Integraciones.`, 409, 'SIN_MOODLE');
  if (conexion.error) throw new AppError(conexion.error, 502, 'MOODLE_NO_DISPONIBLE');
  return { campus: p, conexion };
}

/** Un error de Moodle como respuesta del CRM: 502 si es del campus, 409 si falta encender algo. */
function deMoodle(err) {
  if (!(err instanceof MoodleError)) return err;
  const conflicto = new Set(['SUBIDA_APAGADA', 'PLUGIN_ANTIGUO', 'APAGADO', 'MUY_GRANDE']);
  const e = new AppError(err.message, conflicto.has(err.codigo) ? 409 : 502, err.codigo === 'MUY_GRANDE' ? 'ARCHIVO_GRANDE' : `MOODLE_${err.codigo}`);
  return e;
}

/** GET /api/moodle/contenido/campus — los campus de quien sube, y si tienen el Moodle conectado. */
export async function campus(req, res, next) {
  try {
    apagado();
    const lista = await campusDe(req);
    const ids = lista.map((p) => Number(p.id));
    const { rows } = ids.length ? await query(
      `SELECT project_id FROM project_integrations
        WHERE provider = 'moodle' AND active = true AND encrypted_value IS NOT NULL AND project_id = ANY($1::int[])`,
      [ids]
    ) : { rows: [] };
    const conectados = new Set(rows.map((r) => Number(r.project_id)));
    const campus = lista.map((p) => ({ id: Number(p.id), nombre: p.nombre, conectado: conectados.has(Number(p.id)) }))
      .sort((a, b) => Number(b.conectado) - Number(a.conectado) || a.nombre.localeCompare(b.nombre));
    res.json({ success: true, data: { campus, tope_mb: topeMb() } });
  } catch (err) { next(err); }
}

/** GET /api/moodle/contenido/cursos?proyecto_id=&texto= — los cursos del campus (con los ocultos). */
export async function cursos(req, res, next) {
  try {
    apagado();
    const q = validar(z.object({ proyecto_id: num, texto: z.string().trim().max(100).optional().default('') }), req.query);
    const { conexion } = await conexionPropia(req, q.proyecto_id);
    let lista;
    try { lista = await cursosDelCampus(conexion); } catch (err) { throw deMoodle(err); }
    const buscar = q.texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const filtrados = lista
      .filter((c) => !buscar || String(c.nombre || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().includes(buscar))
      .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || '')));
    res.json({ success: true, data: { total: filtrados.length, cursos: filtrados.slice(0, 200) } });
  } catch (err) { next(err); }
}

/** GET /api/moodle/contenido/cursos/:id?proyecto_id= — sus módulos (secciones) con lo que ya tienen, y lo último subido desde el CRM. */
export async function curso(req, res, next) {
  try {
    apagado();
    const { id } = validar(z.object({ id: num }), req.params);
    const q = validar(z.object({ proyecto_id: num }), req.query);
    const { conexion } = await conexionPropia(req, q.proyecto_id);
    let secciones;
    try { secciones = await contenidoDelCurso(conexion, id); } catch (err) { throw deMoodle(err); }
    const { rows } = await query(
      `SELECT m.id, m.seccion, m.tipo, m.nombre, m.archivo_nombre, m.archivo_bytes, m.cmid, m.url, m.visible, m.created_at,
              u.nombre AS subido_por
         FROM moodle_contenido_subido m
         LEFT JOIN users u ON u.id = m.user_id
        WHERE m.project_id = $1 AND m.curso_id = $2
        ORDER BY m.created_at DESC
        LIMIT 50`,
      [q.proyecto_id, id]
    );
    res.json({ success: true, data: { secciones, subidos: rows } });
  } catch (err) { next(err); }
}

// ─── Subir ───────────────────────────────────────────────────────────────

const carpetaTemporal = () => {
  const dir = path.join(os.tmpdir(), 'crm-contenido-moodle');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
};

/** El archivo, al disco (no a memoria): un vídeo puede pesar cientos de MB. */
export function recibirArchivo(req, res, next) {
  const subir = multer({
    storage: multer.diskStorage({
      destination: (_r, _f, cb) => { try { cb(null, carpetaTemporal()); } catch (e) { cb(e); } },
      // Nombre propio al azar: el original solo se usa para Moodle, nunca como ruta.
      filename: (_r, _f, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}`),
    }),
    limits: { fileSize: topeMb() * 1024 * 1024, files: 1, fields: 12, fieldSize: 600_000, parts: 14 },
  }).single('archivo');
  subir(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new AppError(`El archivo pasa de ${topeMb()} MB.`, 413, 'ARCHIVO_GRANDE'));
    if (err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT') return next(new AppError('Sube un solo archivo.', 400, 'VALIDATION_ERROR'));
    return next(err);
  });
}

const borrar = (ruta) => { if (ruta) fs.promises.unlink(ruta).catch(() => {}); };

/**
 * POST /api/moodle/contenido/cursos/:id/secciones/:seccion?proyecto_id= (multipart)
 * Campos: tipo, nombre, descripcion, visible, url (enlace), texto (página), fecha_entrega (tarea)
 * y el archivo en `archivo` (archivo, vídeo, H5P o SCORM; un vídeo también puede ir como enlace).
 */
export async function subir(req, res, next) {
  const ruta = req.file?.path || null;
  try {
    apagado();
    const { id: cursoId, seccion } = validar(z.object({ id: num, seccion: seccionNum }), req.params);
    const { proyecto_id: proyectoId } = validar(z.object({ proyecto_id: num }), req.query);
    const b = validar(cuerpoSchema, req.body || {});

    // Un vídeo puede ir como archivo o como enlace (YouTube, Vimeo…): con enlace, es un «enlace».
    let tipo = b.tipo;
    if (tipo === 'video' && !req.file && b.url) tipo = 'enlace';
    const conArchivo = CONTENIDO_CON_ARCHIVO.includes(tipo);
    if (conArchivo && !req.file) throw new AppError('Falta el archivo.', 400, 'VALIDATION_ERROR');
    if (!conArchivo && req.file) throw new AppError('Este tipo no lleva archivo.', 400, 'VALIDATION_ERROR');
    if (conArchivo) {
      const motivo = motivoDeArchivoMalo(tipo, req.file.originalname);
      if (motivo) throw new AppError(motivo, 400, 'TIPO_NO_ADMITIDO');
      if (!req.file.size) throw new AppError('El archivo está vacío.', 400, 'VALIDATION_ERROR');
    }
    if (tipo === 'enlace' && !enlaceValido(b.url)) throw new AppError('La dirección no es válida: tiene que empezar por https://', 400, 'VALIDATION_ERROR');
    if (tipo === 'pagina' && !b.texto.replace(/<(?!img|iframe|video|audio)[^>]*>/gi, '').trim()) {
      throw new AppError('Escribe el contenido de la página.', 400, 'VALIDATION_ERROR');
    }
    const fechaEntrega = tipo === 'tarea' ? marcaDeEntrega(b.fecha_entrega) : 0;

    const { campus, conexion } = await conexionPropia(req, proyectoId);
    // El módulo tiene que existir (y así se apunta su nombre).
    let secciones;
    try { secciones = await contenidoDelCurso(conexion, cursoId); } catch (err) { throw deMoodle(err); }
    const laSeccion = secciones.find((s) => s.numero === seccion);
    if (!laSeccion) throw new AppError(`El curso no tiene el módulo ${seccion}.`, 404, 'NOT_FOUND');

    let archivo = 0;
    if (conArchivo) {
      try {
        const r = await subirAlBorrador(conexion, { ruta, nombre: path.basename(req.file.originalname), tipo: req.file.mimetype });
        archivo = r.itemid;
      } catch (err) { throw deMoodle(err); }
    }
    let creado;
    try {
      creado = await crearContenidoEnMoodle(conexion, {
        cursoId, seccion, tipo, nombre: b.nombre, descripcion: b.descripcion, visible: b.visible,
        archivo, url: tipo === 'enlace' ? b.url.trim() : '', texto: tipo === 'pagina' ? b.texto : '', fechaEntrega,
      });
    } catch (err) { throw deMoodle(err); }

    const { rows } = await query(
      `INSERT INTO moodle_contenido_subido
         (user_id, project_id, curso_id, curso_nombre, seccion, seccion_nombre, tipo, nombre, archivo_nombre, archivo_bytes, cmid, url, visible)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id, created_at`,
      [req.user.userId, campus.id, cursoId, b.curso_nombre || null,
        seccion, laSeccion.nombre, tipo, creado.nombre, conArchivo ? path.basename(req.file.originalname).slice(0, 300) : null,
        conArchivo ? req.file.size : null, creado.cmid, creado.url, creado.visible]
    );
    logger.info({ userId: req.user.userId, projectId: campus.id, cursoId, seccion, tipo, cmid: creado.cmid }, 'moodle/contenido: subido al campus');
    res.status(201).json({ success: true, data: { ...creado, tipo, seccion, id: rows[0]?.id, created_at: rows[0]?.created_at } });
  } catch (err) {
    next(err);
  } finally {
    borrar(ruta);
  }
}
