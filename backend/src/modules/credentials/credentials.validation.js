import { z } from 'zod';

// «moodle» (migración 264 de ISEIE, 220 del 360): el Moodle de cada campus, para el MCP
// y las consultas de alumnos. El valor es un JSON {"url":"https://…","token":"…"}.
// «github» (migración 299, CRM-ISEIE#435): el tablero ↔ GitHub. JSON {"webhook_secret":"…","token":"…"};
// se pone desde Configurar tablero › GitHub.
// «gsc» (desde la 001): Search Console del campus (CRM-ISEIE#899, gemela de CRM#36). El JSON
// de la cuenta de servicio de Google con `site_url` añadido.
// «google_analytics» (migración 360, CRM-ISEIE#899, gemela de CRM#55): GA4 del campus. El JSON
// de la cuenta de servicio de Google con `property_id` añadido.
const SERVICES = ['meta', 'google_ads', 'gsc', 'stripe', 'claude', 'brevo', 'moodle', 'github', 'google_analytics'];

export const upsertCredentialSchema = z.object({
  project_id: z.number().int().positive().nullable().optional(),
  service: z.enum(SERVICES),
  value: z.string().min(4, 'Valor muy corto').max(10000),
  metadata: z.record(z.string(), z.any()).optional().nullable(),
});

export const listCredentialsSchema = z.object({
  projectId: z.coerce.number().int().positive().optional(),
  service: z.enum(SERVICES).optional(),
});

/** Los servicios que admite `api_credentials` (para las pruebas, como en el 360). */
export const SERVICIOS = SERVICES;
