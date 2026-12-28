import { z } from 'zod';

/**
 * CRM-ISEIE#845 (gemela de CRM#1213): mover una matrícula y su venta a otro campus.
 * `abonar_facturas`: explícito, nunca automático — si hay facturas emitidas
 * en origen (puede haber más de una: una venta a plazos tiene una por cuota
 * cobrada), el que mueve elige cuáles abonar ahora, todas, o ninguna.
 */
export const moverCampusSchema = z.object({
  campus_destino_id: z.number().int().positive(),
  motivo: z.string().trim().min(1, 'El motivo es obligatorio').max(500),
  abonar_facturas: z.array(z.number().int().positive()).optional().default([]),
}).strict();
