import { z } from 'zod';

// Avisos del sistema desde la pantalla (gemela de CRM#1275): { CLAVE: valor | null }.
// Cada valor lo comprueba avisos.ajustes.js (validar), que sabe de qué tipo es.
export const avisosSchema = z.object({
  cambios: z.record(
    z.enum(['SOPORTE_EMAIL', 'SUSCRIPCION_AVISO_PARA', 'REVISION_FORMULARIOS_EMAIL', 'EMAIL_LISTA_BLANCA', 'MCP_AVISO_EMAIL', 'SUPERVISION_RESUMEN_CORREOS_ACTIVOS']),
    z.union([z.string().max(2000), z.boolean(), z.null()])
  ),
});

