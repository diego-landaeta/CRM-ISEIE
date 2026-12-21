import client from '@/shared/api/client';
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

export interface ClaveNueva {
  clave: string;
  prefijo: string;
  creada: string;
}

export const appEscritorioApi = {
  mia: (): Promise<ApiResponse<EstadoAppEscritorio>> => client.get('/whatsapp-app/mia'),
  equipo: (): Promise<ApiResponse<EstadoAppEscritorio[]>> => client.get('/whatsapp-app/equipo'),
  generarClave: (): Promise<ApiResponse<ClaveNueva>> => client.post('/whatsapp-app/clave', { enterado: true }),
  anularClave: (): Promise<ApiResponse<{ anulada: boolean }>> => client.delete('/whatsapp-app/clave'),
  descargar: async (): Promise<Blob> =>
    (await client.get('/whatsapp-app/descarga', { responseType: 'blob' })) as unknown as Blob,
};

/**
 * El código que se pega en la app: la dirección de la API de ESTE CRM y la
 * clave, juntas, para que nadie tenga que escribir una dirección. Mismo
 * formato que lee la app (src/codigo.js del repo de la app): `wacrm1.` +
 * base64url de `{"u": …, "k": …}`.
 */
export function formarCodigoApp(urlApi: string, clave: string): string {
  const json = JSON.stringify({ u: urlApi.replace(/\/+$/, ''), k: clave });
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(json)));
  return `wacrm1.${b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

/** Cómo está la app de alguien, en una palabra para la tabla y la tarjeta. */
export type SaludApp = 'sin_app' | 'pendiente' | 'sin_vincular' | 'al_dia' | 'atrasada' | 'callada';

export function saludDe(e: Pick<EstadoAppEscritorio, 'prefijo' | 'vinculada' | 'ultimo_envio_at' | 'ultimo_latido_at'>, ahora = new Date()): SaludApp {
  if (!e.prefijo) return 'sin_app';
  // Código generado, pero la app aún no ha llamado al CRM.
  if (!e.ultimo_latido_at) return 'pendiente';
  if (!e.vinculada) return 'sin_vincular';
  const horas = (iso: string | null) => (iso ? (ahora.getTime() - new Date(iso).getTime()) / 3_600_000 : Infinity);
  // Manda cada noche: más de un día y medio sin envío es que algo falla.
  if (horas(e.ultimo_envio_at) > 36) return horas(e.ultimo_latido_at) > 36 ? 'callada' : 'atrasada';
  return 'al_dia';
}
