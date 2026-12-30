import client from '@/shared/api/client';
import type { ApiResponse } from '@/shared/types';

/** Las respuestas automáticas propias, en vez de Make (CRM#1714). */
export type Modo = 'apagada' | 'ensayo' | 'encendida';
export type Estado = 'pendiente' | 'enviando' | 'enviado' | 'ensayo' | 'omitido' | 'fallido';

export interface Condiciones {
  paises?: string[];
  canales?: string[];
  productos?: number[];
  gestoras?: number[];
}

export interface Regla {
  id: number;
  nombre: string;
  modo: Modo;
  condiciones: Condiciones;
  template_id: number | null;
  plantilla: string | null;
  plantilla_activa: boolean;
  encendida_por_nombre: string | null;
  encendida_at: string | null;
  /** De los últimos 30 días. */
  enviados: number;
  ensayados: number;
  omitidos: number;
  fallidos: number;
}

export interface Opcion { id: number; nombre: string }

export interface Pantalla {
  reglas: Regla[];
  opciones: { productos: Opcion[]; gestoras: Opcion[] };
  puede_editar: boolean;
}

export interface Ejecucion {
  id: number;
  lead_id: number;
  prospecto: string | null;
  estado: Estado;
  asunto: string | null;
  motivo: string | null;
  created_at: string;
}

export interface Simulacion {
  filas: Array<{ lead_id: number; prospecto: string | null; contestaria: boolean; motivo: string | null; asunto: string | null; created_at: string }>;
  ejemplo: { lead_id: number; asunto: string; html: string } | null;
}

const url = (projectId: number, resto = '') => `/automatizaciones${resto}?projectId=${projectId}`;

export const automatizacionesApi = {
  pantalla: (p: number): Promise<ApiResponse<Pantalla>> => client.get(url(p)),
  ejecuciones: (p: number, id: number): Promise<ApiResponse<Ejecucion[]>> => client.get(url(p, `/${id}/ejecuciones`)),
  simular: (p: number, id: number): Promise<ApiResponse<Simulacion>> => client.get(url(p, `/${id}/simular`)),
  crear: (p: number, d: { nombre: string; template_id: number; condiciones: Condiciones }): Promise<ApiResponse<Regla>> => client.post(url(p), d),
  cambiar: (p: number, id: number, d: { nombre?: string; template_id?: number; condiciones?: Condiciones; modo?: Modo; make_apagado?: boolean }): Promise<ApiResponse<Regla>> =>
    client.patch(url(p, `/${id}`), d),
  borrar: (p: number, id: number): Promise<ApiResponse<null>> => client.delete(url(p, `/${id}`)),
  reintentar: (p: number, ejecucionId: number): Promise<ApiResponse<Ejecucion>> => client.post(url(p, `/ejecuciones/${ejecucionId}/reintentar`), {}),
};
