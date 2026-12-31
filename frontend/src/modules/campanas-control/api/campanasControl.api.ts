import client from '@/shared/api/client';

/** Pausar y activar campañas de Meta y de Google Ads desde el CRM. */

export type Plataforma = 'meta' | 'google';
export type EstadoCampana = 'activa' | 'pausada';
export type Accion = 'pausar' | 'activar';

export interface CambioDeCampana {
  id: number;
  plataforma: Plataforma;
  campaign_id: string;
  campaign_nombre: string | null;
  accion: Accion;
  motivo: string | null;
  resultado: 'en_curso' | 'hecho' | 'sin_cambio' | 'error' | 'sin_confirmar';
  error: string | null;
  created_at: string;
  por: string | null;
}
export interface ControlDeCampanas { activo: Partial<Record<Plataforma, boolean>>; cambios: CambioDeCampana[] }
export interface ResultadoDelCambio { cambiada: boolean; estado: EstadoCampana; mensaje: string }

const datos = <T,>(p: Promise<unknown>) => p.then((r) => (r as { data: T }).data);

export const campanasControlApi = {
  ver: (projectId: number) => datos<ControlDeCampanas>(client.get(`/campanas-control/${projectId}`)),
  encender: (projectId: number, plataforma: Plataforma, activo: boolean) =>
    datos<ControlDeCampanas>(client.put(`/campanas-control/${projectId}/ajustes`, { plataforma, activo })),
  cambiar: (projectId: number, d: { plataforma: Plataforma; campaign_id: string; accion: Accion; estado_visto: EstadoCampana; motivo?: string }) =>
    datos<ResultadoDelCambio>(client.post(`/campanas-control/${projectId}/cambios`, d)),
};
