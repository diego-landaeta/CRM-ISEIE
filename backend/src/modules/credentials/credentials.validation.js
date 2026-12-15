import { z } from 'zod';
import { MODELOS_CONOCIDOS } from '../../shared/services/gastoIA.service.js';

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

/**
 * Los modelos de Claude que se pueden elegir desde la pantalla (gemela de
 * CRM#1211 / #843). Viene de `PRECIOS` de `gastoIA.service.js`, así la
 * pantalla y la validación nunca pueden desparejarse.
 */
export const MODELOS_IA = MODELOS_CONOCIDOS;

/**
 * Los ajustes de la IA, guardados en `metadata.ajustes` de la clave global de
 * Claude (gemela de CRM#1211 / #843). No son un secreto: por eso no pasan por
 * `value`, sino por `PATCH /api/credentials/ia/ajustes`.
 */
export const ajustarIaSchema = z.object({
  tope_mensual_usd: z.number().min(0).max(10000),
  preguntas_por_minuto: z.number().int().min(1).max(60),
  analisis_semanal: z.boolean(),
  modelo: z.enum(MODELOS_IA),
  chat_max_mensajes_hora: z.number().int().min(1).max(200),
});
