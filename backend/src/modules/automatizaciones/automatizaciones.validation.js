import { z } from 'zod';

const ids = z.array(z.number().int().positive()).max(200);

export const condicionesSchema = z.object({
  paises: z.array(z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'El país va con dos letras (ES, IE…)')).max(60).optional(),
  canales: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  productos: ids.optional(),
  gestoras: ids.optional(),
}).strict();

export const crearSchema = z.object({
  nombre: z.string().trim().min(1, 'Falta el nombre').max(150),
  template_id: z.number().int().positive({ message: 'Elige la plantilla' }),
  condiciones: condicionesSchema.default({}),
}).strict();

export const cambiarSchema = z.object({
  nombre: z.string().trim().min(1, 'Falta el nombre').max(150).optional(),
  template_id: z.number().int().positive().optional(),
  condiciones: condicionesSchema.optional(),
  modo: z.enum(['apagada', 'ensayo', 'encendida']).optional(),
  /** Al encender: quien lo hace confirma que Make ya no contesta en este campus. */
  make_apagado: z.boolean().optional(),
}).strict();
