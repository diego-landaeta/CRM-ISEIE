import { z } from 'zod';

export const responderSchema = z.object({
  texto: z.string({ required_error: 'Falta la respuesta' }).trim()
    .min(1, 'Falta la respuesta: escríbela en «Tu respuesta».')
    .max(20000, 'La respuesta es demasiado larga: como mucho 20 000 caracteres.'),
});

export const reasignarSchema = z.object({
  tutorId: z.coerce.number({ invalid_type_error: 'Elige el tutor' }).int().positive('Elige el tutor'),
});

export const tokenTutorSchema = z.object({
  projectId: z.coerce.number({ invalid_type_error: 'Elige el campus' }).int().positive('Elige el campus'),
  // null o vacío: quitar el token.
  token: z.string().trim().max(200, 'Ese token es demasiado largo').nullable().optional(),
});

export const listarSchema = z.object({
  estado: z.enum(['pendientes', 'abierta', 'respondida', 'cerrada']).optional(),
  sinTutor: z.enum(['1', 'true']).optional(),
  buscar: z.string().trim().max(100).optional(),
});

// ─── Fase 3 (#189) ───────────────────────────────────────────────────────────

export const escribirSchema = z.object({
  texto: z.string({ required_error: 'Falta el mensaje' }).trim()
    .min(1, 'Falta el mensaje: escríbelo en «Mensaje al alumno».')
    .max(20000, 'El mensaje es demasiado largo: como mucho 20 000 caracteres.'),
});

export const cargaSchema = z.object({
  nivel: z.enum(['baja', 'media', 'alta', 'completa'], {
    errorMap: () => ({ message: 'Falta el nivel: elige baja, media, alta o completa en «Nivel de carga».' }),
  }),
  texto: z.string().trim().max(2000, 'El texto, como mucho 2000 caracteres.').nullable().optional(),
});

// Una fecha que existe: «2026-13-45» pasaba el formato y la base daba un 500.
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha en formato AAAA-MM-DD')
  .refine((v) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; },
    'Esa fecha no existe: revísala (AAAA-MM-DD).');
export const metricasSchema = z.object({
  desde: fecha.optional(),
  hasta: fecha.optional(),
  tutorId: z.coerce.number().int().positive().optional(),
});

// ─── Avisos del campus (CRM-ISEIE#1057) ──────────────────────────────────────

export const avisosCampusSchema = z.object({
  estado: z.enum(['nuevas', 'todas']).optional(),
  sinAsignar: z.enum(['1', 'true']).optional(),
});

export const avisosLeidosSchema = z.object({
  ids: z.array(z.coerce.number().int().positive().max(2147483647)).max(500, 'Como mucho 500 de una vez').optional(),
  todas: z.boolean().optional(),
}).refine((d) => d.todas || (d.ids && d.ids.length), { message: 'Elige qué avisos marcar como leídos' });

// ─── El plugin del CRM en cada Moodle (#679) ─────────────────────────────────
// Lo que llega del campus, sin sesión: la puerta es el código (al conectar) o la firma
// (cada aviso). Aun con la firma buena, el cuerpo se valida entero y con topes: que un
// campus con un plugin viejo o roto no meta cualquier cosa (revisión de la #689, 8e).

/** Un id de Moodle (número o texto con número, como lo manda PHP), mayor que 0. */
const idMoodle = z.coerce.number().int().positive();
const textoOpcional = (max) => z.string().max(max).nullish();

/** Una persona del campus, tal como la cuenta el plugin (classes/aviso.php, `usuario`). */
const personaDelCampus = z.object({
  id: idMoodle,
  nombre: textoOpcional(500),
  email: textoOpcional(320),
  personal: z.boolean().optional(),
  tutora: z.boolean().optional(),
}).passthrough();

/**
 * El aviso de un mensaje (classes/aviso.php, `del_mensaje`). Lo mismo llega por el aviso
 * firmado y por el repaso de cada 15 minutos (`local_crm_mensajes_desde`). En un privado
 * hace falta a quién va (`para`); en un chat de grupo del plugin, su alumno; en la
 * conversación de un grupo del curso (`grupo.tipo = 'curso'`), ninguno de los dos: ahí
 * escribe cualquiera y, si es una tutora, no hay «alumno».
 */
export const avisoSchema = z.object({
  evento: z.literal('mensaje'),
  sitio: textoOpcional(500),
  mensaje: z.object({
    id: idMoodle,
    conversacion_id: idMoodle,
    curso_id: z.coerce.number().int().nonnegative().nullish(),
    html: textoOpcional(1_000_000),
    fecha: z.coerce.number().int().nonnegative().nullish(),
    tipo: textoOpcional(50),
  }).passthrough(),
  de: personaDelCampus,
  para: z.array(personaDelCampus).max(500).nullish(),
  grupo: z.object({
    tipo: textoOpcional(50),
    nombre: textoOpcional(500),
    alumno: personaDelCampus.nullish(),
    curso: z.object({ id: idMoodle.nullish(), nombre: textoOpcional(500) }).passthrough().nullish(),
    // Cada miembro se vuelve a filtrar al guardarlo (consultas.avisos.js, `participantesDe`).
    miembros: z.array(z.object({}).passthrough()).max(500).nullish(),
  }).passthrough().nullish(),
}).passthrough().superRefine((a, ctx) => {
  if (a.grupo) {
    if (a.grupo.tipo !== 'curso' && !a.grupo.alumno) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['grupo', 'alumno'], message: 'Aviso incompleto: falta el alumno del chat de grupo' });
    }
  } else if (!a.para?.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['para'], message: 'Aviso incompleto: falta a quién va el mensaje' });
  }
});

/**
 * La suspensión o la reactivación de un alumno (plugin 1.13.0, classes/estado_alumno.php,
 * `aviso`; CRM#531): de su cuenta (`ambito: 'cuenta'`, sin curso) o de su matrícula en un
 * curso (`ambito: 'curso'`, con el curso). `cambio_id` es el sha1 que pone el plugin.
 */
export const estadoAlumnoSchema = z.object({
  evento: z.literal('estado_alumno'),
  sitio: textoOpcional(500),
  estado: z.object({
    cambio_id: z.string().trim().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/, 'cambio_id no válido'),
    ambito: z.enum(['cuenta', 'curso']),
    suspendido: z.boolean(),
    fecha: z.coerce.number().int().positive(),
    via: z.enum(['ws', 'cli', 'web']).nullish(),
  }).passthrough(),
  alumno: personaDelCampus,
  curso: z.object({ id: idMoodle, nombre: textoOpcional(500) }).passthrough().nullish(),
}).passthrough().superRefine((a, ctx) => {
  if (a.estado.ambito === 'curso' && !a.curso) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['curso'], message: 'Aviso incompleto: falta el curso de la matrícula' });
  }
});

/**
 * Una notificación del campus que recibe una tutora (CRM-ISEIE#1057, gemela de CRM#1360):
 * una entrega, un mensaje en un foro, un cuestionario enviado o un aviso del curso. La
 * manda el plugin (siguiente versión libre de local_crm) por el mismo aviso firmado que
 * los mensajes. `notificacion.id` es el id de la tabla `notifications` de Moodle: con él no
 * se duplica. `para` es la tutora que la recibe en Moodle.
 */
export const notificacionSchema = z.object({
  evento: z.literal('notificacion'),
  sitio: textoOpcional(500),
  notificacion: z.object({
    id: idMoodle,
    componente: z.string().trim().min(1, 'falta el componente').max(100),
    tipo: textoOpcional(100),
    asunto: textoOpcional(2000),
    texto: textoOpcional(100_000),
    url: textoOpcional(2000),
    curso_id: z.coerce.number().int().positive().nullish(),
    fecha: z.coerce.number().int().positive().nullish(),
  }).passthrough(),
  para: personaDelCampus,
  curso: z.object({ id: idMoodle, nombre: textoOpcional(500) }).passthrough().nullish(),
}).passthrough();

/** Lo que manda el plugin al conectar con el código (classes/conexion.php, `conectar`). */
const FALTAN_DATOS = 'Faltan datos: código, dirección del campus o token.';
export const conectarSchema = z.object({
  codigo: z.string({ required_error: FALTAN_DATOS, invalid_type_error: FALTAN_DATOS }).trim()
    .min(1, FALTAN_DATOS).max(200, 'El código no es válido. Genera otro en el CRM.'),
  sitio: z.string({ required_error: FALTAN_DATOS, invalid_type_error: FALTAN_DATOS }).trim()
    .min(1, FALTAN_DATOS).max(500, 'La dirección del campus es demasiado larga.'),
  token: z.string({ required_error: FALTAN_DATOS, invalid_type_error: FALTAN_DATOS }).trim()
    .min(1, FALTAN_DATOS).max(200, 'El token del campus no es válido.'),
});
