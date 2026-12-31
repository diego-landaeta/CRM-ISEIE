import { z } from 'zod';

const idDeEnvio = z.string().regex(/^[0-9a-f]{32}$/, 'Identificador no válido');
const instante = z.string().datetime({ offset: true, message: 'Fecha y hora no válidas' }).transform((v) => {
  const d = new Date(v);
  d.setUTCMilliseconds(0);
  return d;
});
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const dia = z.string().refine((v) => DIA.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
  && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, 'Fecha no válida (AAAA-MM-DD)');
const id = z.coerce.number().int().positive('Identificador no válido').max(2147483647);

export const entrarSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, 'Falta el correo').max(255),
  password: z.string().min(1, 'Falta la contraseña').max(200),
  equipo: z.string().trim().max(120).optional(),
});

export const aceptarSchema = z.object({ version: z.coerce.number().int().positive().optional() });

export const tramoSchema = z.object({
  id: idDeEnvio,
  project_id: id.optional().nullable(),
  tarea_id: id.optional().nullable(),
  nota: z.string().max(500, 'La nota es demasiado larga').default(''),
  inicio: instante,
  fin: instante,
  abierto: z.boolean().default(false),
});

export const capturaSchema = z.object({
  id: idDeEnvio,
  tramo_id: idDeEnvio,
  momento: instante,
  segundos: z.coerce.number().int().min(0),
  actividad: z.coerce.number().int().min(0).max(100),
  programa: z.string().default('').transform((v) => v.slice(0, 120)),
});

/** Lo más largo que se puede pedir de una vez. */
export const MAX_DIAS = 93;
export const tramosSchema = z.object({ desde: dia, hasta: dia, user_id: id.optional() })
  .refine((v) => v.desde <= v.hasta, 'El periodo está al revés')
  .refine((v) => (Date.parse(v.hasta) - Date.parse(v.desde)) / 86400000 < MAX_DIAS, `Como mucho ${MAX_DIAS} días`);

export const capturasSchema = z.object({ dia, user_id: id.optional() });
export const tareasSchema = z.object({ user_id: id.optional() });
export const idSchema = z.object({ id });
const nombreDeTarea = z.string().trim().min(1, 'Pon un nombre a la tarea').max(200, 'El nombre es demasiado largo');
export const tareaSchema = z.object({ nombre: nombreDeTarea, project_id: id.optional().nullable() });
export const cambioDeTareaSchema = z.object({ nombre: nombreDeTarea.optional(), project_id: id.optional().nullable() })
  .refine((v) => v.nombre !== undefined || v.project_id !== undefined, 'No hay nada que cambiar');
export const capturaIdSchema = z.object({ id: idDeEnvio });
export const personaSchema = z.object({ userId: id });

const ajustes = {
  capturas: z.enum(['completas', 'borrosas', 'sin']).nullable().optional(),
  cada_min: z.number().int().min(1).max(10).nullable().optional(),
  pausa_min: z.number().int().min(1).max(30).nullable().optional(),
};
export const ajustesGeneralesSchema = z.object({
  ...ajustes,
  guardar_dias: z.number().int().min(1).max(365).optional(),
  dias_tras_pago: z.number().int().min(0).max(90).optional(),
});
export const ajustesPersonaSchema = z.object({ ...ajustes, conservar: z.boolean().optional() });
