/**
 * Tipos compartidos del CRM. Reflejan los schemas Zod del backend
 * (backend/src/modules/{leads,projects,users,conversions,...}/*.validation.js).
 *
 * Pilot de TypeScript (CRM-207). Nuevas migraciones a TS deben:
 * 1. Importar de aquí los tipos compartidos.
 * 2. Extender este archivo con tipos nuevos cuando aparezcan.
 * 3. Mantener nombres en singular (`Lead`, no `Leads`).
 */

export type LeadStatus =
  | 'nuevo'
  | 'por_contactar'
  | 'contactado'
  | 'en_seguimiento'
  | 'convertido'
  | 'no_interesado';

export type LeadOrigen =
  | 'meta_ads'
  | 'google_ads'
  | 'tiktok_ads'
  | 'organico'
  | 'referido'
  | 'directo'
  | 'web'
  | 'whatsapp'
  | 'meta_whatsapp'
  | 'chatgpt_ia'
  | 'otro';

export type UserRole = 'superadmin' | 'admin' | 'gestor' | 'lider_equipo' | 'soporte' | 'tutor' | 'colaborador' | 'tutor_redactor';

export type ProjectType = 'crm' | 'ia';

export interface Project {
  id: number;
  nombre: string;
  slug: string;
  type: ProjectType;
  active: boolean;
  emoji?: string | null;
  logo_url?: string | null;
  dias_alerta_inactividad: number;
  meta_account_id?: string | null;
  google_account_id?: string | null;
  gsc_property?: string | null;
  producto_label: string;
  producto_label_plural: string;
  modules?: Record<string, boolean>;
  webhook_api_key?: string;
  lead_columns?: Array<{ key: string; label: string; visible: boolean }>;
  lead_base_fields_config?: Record<string, { required?: boolean; visible?: boolean }>;
}

export interface User {
  id: number;
  nombre: string;
  email: string;
  /** El rol PRINCIPAL. Es el que mira medio CRM y el que sale en las listas. */
  role: UserRole;
  /** Roles de MAS. Solo SUMAN permisos. */
  roles_extra?: UserRole[];
  custom_role_id?: number | null;
  active?: boolean;
  project_ids?: number[];
  projects?: number[];
  last_login_at?: string | null;
  permissions?: Record<string, boolean>;
}

export interface Lead {
  id: number;
  /** 'wordpress' si la ficha nació con una compra de la web, sin gestor. */
  alta_automatica?: string | null;
  /** CRM#1220: si quien pide la lista puede eliminarlo. CRM#1341: y si no, por qué. */
  puede_eliminar?: boolean;
  motivo_no_eliminar?: string;
  /** Igual pero para gestionar su venta (dar de baja, registrar pago...). */
  puede_gestionar_venta?: boolean;
  motivo_no_gestionar_venta?: string;
  project_id: number;
  proyecto_nombre?: string;
  nombre: string;
  email: string;
  telefono?: string | null;
  /** El usuario de WhatsApp, cuando no hay numero o ademas del numero. */
  whatsapp_usuario?: string | null;
  estado: LeadStatus;
  status?: LeadStatus;
  origen?: LeadOrigen | null;
  canal?: LeadOrigen | string | null;
  canal_detectado?: LeadOrigen | null;
  producto_interes?: string | null;
  producto_interes_id?: number | null;
  producto_nombre?: string | null;
  producto_precio?: number | string | null;
  producto_moneda?: string | null;
  /**
   * Cuándo empieza su formación y cuándo cierra la convocatoria.
   *
   * Son huecos de las plantillas del proceso (#88) y salen del catálogo, que
   * es donde se mantienen. Solo llegan en la ficha, no en el listado.
   */
  fecha_inicio_texto?: string | null;
  fecha_cierre_convocatoria?: string | null;
  valor_oportunidad?: 'alto' | 'medio' | 'bajo' | null;
  deleted_at?: string | null;
  deleted_reason?: 'spam' | 'test' | 'duplicado_manual' | 'otro' | null;
  deleted_motivo?: string | null;
  deleted_by?: number | null;
  responsable_id?: number | null;
  responsable_nombre?: string | null;
  pais?: string | null;
  // Datos fiscales (globales del cliente; se rellenan al completar una factura).
  identificacion_fiscal?: string | null;
  direccion_fiscal?: string | null;
  ciudad_fiscal?: string | null;
  codigo_postal_fiscal?: string | null;
  pais_fiscal?: string | null;
  fecha_solicitud?: string | null;
  created_at: string;
  updated_at?: string;
  notas?: string | null;
  lead_duplicado_de?: number | null;
  custom_fields?: Record<string, unknown>;
  statusHistory?: Array<{
    id?: number | string;
    status_nuevo?: string;
    status_anterior?: string;
    changed_by_nombre?: string;
    changed_at?: string;
  }>;
  last_interaction_at?: string | null;
  next_reminder_at?: string | null;
  dias_inactivo?: number | null;
  dias_alerta_inactividad?: number | null;
  reincidente?: boolean | null;
  es_propuesto?: boolean | null;
  propuesto_de?: number | null;
  has_pending_spam_report?: boolean | null;
  gestor?: string | null;
  utms?: Utms | null;
  // UTMs pueden venir embebidos directamente en el lead segun endpoint
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  utm_term?: string | null;
  landing_url?: string | null;
  // País de entrada (#221): código ISO del subdominio por el que entró, o null.
  pais_origen?: string | null;
  // Algunos endpoints de detalle inyectan interacciones/recordatorios
  interactions?: Interaction[];
  reminders?: Reminder[];
}

export interface Client {
  id: number;
  project_id: number;
  nombre: string;
  email: string;
  telefono?: string | null;
  responsable_id?: number | null;
  /** 'wordpress': la creó el CRM al cobrarse una compra de la web. */
  alta_automatica?: string | null;
  responsable_nombre?: string | null;
  programas?: string[];
  total_cuotas: number;
  cuotas_pagadas: number;
  cuotas_pendientes: number;
  total_pagos: number;
  proximo_vencimiento?: string | null;
  // Sigue suspendido en Moodle (gemela de CRM#531). Solo viene con las suspensiones encendidas.
  suspendido_moodle?: boolean;
  last_interaction_at?: string | null;
  origen?: LeadOrigen | null;
  notas?: string | null;
}

export type ConversionEstado = 'pagado' | 'pendiente' | 'parcial' | 'reembolsado';

export interface Conversion {
  id: number;
  project_id: number;
  lead_id: number;
  producto_id?: number | null;
  producto_nombre?: string | null;
  // El backend usa varios nombres en distintos endpoints
  importe?: number | string;
  importe_total?: number | string;
  cobrado?: number | string;
  importe_pagado?: number | string;
  pendiente?: number | string;
  metodo_pago?: string | null;
  estado: ConversionEstado;
  fecha_conversion?: string;
  fecha_compra?: string;
  fecha_pago?: string | null;
  created_at?: string;
  notas?: string | null;
}

export interface Interaction {
  id: number;
  lead_id: number;
  tipo: 'llamada' | 'email' | 'whatsapp' | 'nota';
  nota?: string | null;
  fecha: string;
  created_by_nombre?: string;
}

export interface Reminder {
  id: number;
  lead_id: number;
  fecha_recordatorio: string;
  nota?: string | null;
  completado: boolean;
  created_by_nombre?: string;
}

export interface Utms {
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  utm_term?: string | null;
  canal_detectado?: LeadOrigen | null;
  landing_url?: string | null;
  /** De dónde venía la persona (document.referrer), #48: chatgpt.com, perplexity.ai, google.com… */
  referrer?: string | null;
  /** Identificador de clic de Google Ads (#48). */
  gclid?: string | null;
  ttclid?: string | null;
  /** Clic de Meta en formato fbc (fb.1.<hora>.<fbclid>), #474. */
  fbc?: string | null;
}

/**
 * Forma estándar de respuesta API. El backend siempre devuelve esta estructura.
 */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
  pagination?: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}
