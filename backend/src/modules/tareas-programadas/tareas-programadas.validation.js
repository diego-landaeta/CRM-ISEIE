import { z } from 'zod';

/** El nombre de una tarea: el de `vigilar()`, en minúsculas y con guiones bajos. */
export const nombreSchema = z.object({ nombre: z.string().regex(/^[a-z0-9_]+$/, 'Tarea desconocida') });

/**
 * Lo que se cambia de una tarea (#1276). `null` en un campo = devolverlo al
 * servidor (su variable del `.env`) o al de siempre.
 */
export const cambiosSchema = z.object({
  apagada: z.boolean().nullable().optional(),
  cada_minutos: z.number().int().min(1, 'Cada cuánto: un minuto como poco.').max(10080, 'Cada cuánto: una semana como mucho.').nullable().optional(),
  horas: z.record(
    z.string().regex(/^[A-Z0-9_]+$/),
    z.number().int().min(0, 'La hora va de 0 a 23.').max(23, 'La hora va de 0 a 23.').nullable(),
  ).optional(),
}).refine((c) => Object.keys(c).length > 0, { message: 'No hay nada que cambiar.' });

/** La clave de un módulo: su variable del `.env` (#1276, segunda parte). */
export const claveModuloSchema = z.object({ clave: z.string().regex(/^[A-Z0-9_]+$/, 'Módulo desconocido') });

/** Encendido (true), apagado (false) o como diga el servidor (null). */
export const cambioModuloSchema = z.object({
  encendido: z.boolean().nullable({ invalid_type_error: 'Encendido tiene que ser sí, no o «como diga el servidor».' }),
}).strict();
