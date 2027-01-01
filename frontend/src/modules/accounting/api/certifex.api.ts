import client from '@/shared/api/client';

/*
  Certifex en Integraciones (CRM#1206): la conexión, de todo el CRM, y el bloque
  «Diplomas» de cada campus. Ninguna respuesta trae la clave ni el secreto
  guardados; el secreto solo llega una vez, en la respuesta de «Generar».
*/

export type Origen = 'pantalla' | 'servidor' | 'defecto';

export interface EstadoCertifex {
  falta_migracion: boolean;
  conectada: boolean;
  origen: 'pantalla' | 'servidor' | null;
  url: string | null;
  publico_url: string | null;
  guardada: {
    hay: boolean;
    url: string | null;
    publico_url: string | null;
    tiene_clave: boolean;
    clave_cola: string | null;
    tiene_secreto: boolean;
    secreto_generado_at: string | null;
    puesta_por: string | null;
    actualizada_at: string | null;
  };
  secreto: { configurado: boolean; origen: 'pantalla' | 'servidor' | null };
  servidor: { url: string | null; tiene_clave: boolean; tiene_secreto: boolean };
  ultima_prueba: { at: string; ok: boolean; mensaje: string | null } | null;
  ultimo_aviso: { at: string; tipo: string | null } | null;
  ruta_avisos: string;
}

export interface PruebaCertifex {
  ok: boolean;
  mensaje: string;
  nombre?: string | null;
  centros?: string[];
  puede?: string[];
}

export interface AjusteDiploma<T> { valor: T; origen: Origen; de_serie: T; variable: string }

export interface EstadoDiplomas {
  campus: { id: number; nombre: string };
  modulo_encendido: boolean;
  ajustes: {
    confirmacion: AjusteDiploma<boolean>;
    dias: AjusteDiploma<number>;
    intentos: AjusteDiploma<number>;
    enviar_correo: AjusteDiploma<boolean>;
    automatica: AjusteDiploma<boolean>;
  };
  limites: { dias: [number, number]; intentos: [number, number] };
  cambiado_por: string | null;
  cambiado_at: string | null;
}

export type CambiosDiplomas = Partial<{
  confirmacion: boolean | null;
  dias: number | null;
  intentos: number | null;
  enviar_correo: boolean | null;
  automatica: boolean | null;
}>;

type Resp<T> = { success?: boolean; data: T };

export const certifexApi = {
  estado: () => client.get<EstadoCertifex>('/integrations/certifex') as unknown as Promise<Resp<EstadoCertifex>>,
  guardar: (body: { url: string; publico_url?: string | null; clave?: string; webhook_secreto?: string }) =>
    client.put('/integrations/certifex', body) as unknown as Promise<Resp<{ prueba: PruebaCertifex; estado: EstadoCertifex }>>,
  probar: (body: { url?: string; clave?: string } = {}) =>
    client.post('/integrations/certifex/probar', body) as unknown as Promise<Resp<PruebaCertifex & { estado: EstadoCertifex }>>,
  generarSecreto: () =>
    client.post('/integrations/certifex/secreto', {}) as unknown as Promise<Resp<{ secreto: string; rotado: boolean; estado: EstadoCertifex }>>,
  quitar: () => client.delete('/integrations/certifex') as unknown as Promise<Resp<EstadoCertifex>>,
  diplomas: (projectId: number) =>
    client.get(`/integrations/certifex/diplomas?projectId=${projectId}`) as unknown as Promise<Resp<EstadoDiplomas>>,
  guardarDiplomas: (projectId: number, cambios: CambiosDiplomas) =>
    client.put('/integrations/certifex/diplomas', { projectId, ...cambios }) as unknown as Promise<Resp<EstadoDiplomas>>,
};

/** El mensaje de un error de la API, para el aviso. */
export function errorDe(e: unknown): string {
  const err = e as { data?: { error?: string }; response?: { data?: { error?: string } }; message?: string };
  return err?.data?.error || err?.response?.data?.error || err?.message || 'Error desconocido';
}

// Lo mismo que comprueba el servidor (certifex.pantalla.controller.js).
export const URL_VALIDA = /^https?:\/\/[^\s/?#]+(:\d+)?\/?$/i;
export const CLAVE_VALIDA = /^cfx_crm_[A-Za-z0-9_-]{32,}$/;
export const SECRETO_VALIDO = /^[A-Za-z0-9_-]{32,200}$/;
