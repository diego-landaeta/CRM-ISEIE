import { z } from 'zod';

/**
 * CRM-ISEIE#845 (gemela de CRM#1213): mover una matrícula y su venta a otro campus.
 * `abonar_factura`: explícito, nunca automático — si hay una factura emitida
 * en origen, el que mueve decide si se abona o se deja para otra vez.
 */
export const moverCampusSchema = z.object({
  campus_destino_id: z.number().int().positive(),
  motivo: z.string().trim().min(1, 'El motivo es obligatorio').max(500),
  abonar_factura: z.boolean().optional().default(false),
}).strict();
