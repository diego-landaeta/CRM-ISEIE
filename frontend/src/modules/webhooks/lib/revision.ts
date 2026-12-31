import client from '@/shared/api/client';
import type { ApiResponse } from '@/shared/types';

/** La revisión diaria de los formularios de las webs. */
export type TipoHallazgo = 'errores' | 'muestra' | 'escucha' | 'dobles' | 'cruce' | 'sin_mirar';
export interface Hallazgo {
  tipo: TipoHallazgo;
  formulario?: string;
  cuantas: number;
  desde: string;
  que?: string;
  motivo?: string;
}
export type TipoExclusion = 'formulario' | 'formulario_web' | 'pagina';
export interface Exclusion { id: number; tipo: TipoExclusion; form_template_id: number | null; valor: string; formulario: string | null }
export interface Cruce { form_template_id: number; url: string; formularios_web: string[]; activo: boolean }
export interface Revision {
  encendida: boolean;
  ultima: { dia: string; estado: 'en_curso' | 'hecha' | 'fallida'; hallazgos: Hallazgo[]; avisado: boolean; acabada_at: string | null } | null;
  exclusiones: Exclusion[];
  cruce: Cruce | null;
}
export type NuevaExclusion = { tipo: 'formulario'; form_template_id: number } | { tipo: 'formulario_web' | 'pagina'; valor: string };

const url = (projectId: number, resto = '') => `/revision-formularios${resto}?projectId=${projectId}`;
export const revisionApi = {
  ver: (p: number): Promise<ApiResponse<Revision>> => client.get(url(p)),
  revisar: (p: number): Promise<ApiResponse<Hallazgo[]>> => client.post(url(p, '/revisar'), {}),
  excluir: (p: number, d: NuevaExclusion): Promise<ApiResponse<Revision>> => client.post(url(p, '/exclusiones'), d),
  quitar: (p: number, id: number): Promise<ApiResponse<Revision>> => client.delete(url(p, `/exclusiones/${id}`)),
  guardarCruce: (p: number, d: Cruce & { clave?: string }): Promise<ApiResponse<Revision>> => client.put(url(p, '/cruce'), d),
};

export const cuando = (iso: string) => new Date(iso).toLocaleString('es-ES', {
  timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
});

const QUE: Record<Exclude<TipoHallazgo, 'sin_mirar' | 'escucha'>, [string, string]> = {
  errores: ['envío con error', 'envíos con error'],
  muestra: ['envío se quedó de muestra, sin prospecto', 'envíos se quedaron de muestra, sin prospecto'],
  dobles: ['alta repetida en 15 minutos', 'altas repetidas en 15 minutos'],
  cruce: ['envío de la web no está en el CRM', 'envíos de la web no están en el CRM'],
};
export function fraseDe(h: Hallazgo): string {
  if (h.tipo === 'sin_mirar') return `No se ha podido mirar ${h.que}: ${h.motivo}`;
  const form = h.formulario ? `${h.formulario}: ` : '';
  if (h.tipo === 'escucha') return `${form}en modo escucha desde el ${cuando(h.desde)}`;
  return `${form}${h.cuantas} ${QUE[h.tipo][h.cuantas === 1 ? 0 : 1]}, desde el ${cuando(h.desde)}`;
}

/** 64 caracteres al azar, del navegador. */
export const generarClave = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
