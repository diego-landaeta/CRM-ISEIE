import client, { API_BASE_URL } from '@/shared/api/client';
import type { ApiResponse } from '@/shared/types';

/** La app de escritorio de WhatsApp (CRM#1572): la de una persona, tal como la ve el CRM. */
export interface EstadoAppEscritorio {
  user_id: number;
  nombre: string;
  /** El principio de la clave viva (para reconocerla), o null si no tiene. */
  prefijo: string | null;
  clave_creada_at: string | null;
  last_used_at: string | null;
  version: string | null;
  equipo: string | null;
  vinculada: boolean;
  numero: string | null;
  ultimo_latido_at: string | null;
  ultimo_envio_at: string | null;
  ultimo_envio_mensajes: number | null;
  ultimo_envio_archivos: number | null;
  ultimo_error: string | null;
  /** Solo en «mi app»: si el instalador está subido al servidor. */
  hayInstalador?: boolean;
}

export const appEscritorioApi = {
  mia: (): Promise<ApiResponse<EstadoAppEscritorio>> => client.get('/whatsapp-app/mia'),
  equipo: (): Promise<ApiResponse<EstadoAppEscritorio[]>> => client.get('/whatsapp-app/equipo'),
  anularClave: (): Promise<ApiResponse<{ anulada: boolean }>> => client.delete('/whatsapp-app/clave'),
  /** El permiso firmado (15 minutos) para bajar el instalador y lo que pesa. */
  enlaceDescarga: (): Promise<ApiResponse<{ firma: string; mb: number }>> => client.get('/whatsapp-app/descarga-enlace'),
  /** La dirección que abre el navegador: la descarga es suya, con su barra de progreso. */
  urlInstalador: (firma: string) => `${API_BASE_URL}/whatsapp-app/instalador?${firma}`,
};

/** Cómo está la app de alguien, en una palabra para la tabla y la tarjeta. */
export type SaludApp = 'sin_app' | 'pendiente' | 'sin_vincular' | 'al_dia' | 'callada';

export function saludDe(e: Pick<EstadoAppEscritorio, 'prefijo' | 'vinculada' | 'ultimo_latido_at'>, ahora = new Date()): SaludApp {
  if (!e.prefijo) return 'sin_app';
  // Tiene clave, pero la app aún no ha llamado al CRM.
  if (!e.ultimo_latido_at) return 'pendiente';
  // La app da señales cada media hora: día y medio callada es un ordenador apagado.
  if ((ahora.getTime() - new Date(e.ultimo_latido_at).getTime()) / 3_600_000 > 36) return 'callada';
  return e.vinculada ? 'al_dia' : 'sin_vincular';
}
