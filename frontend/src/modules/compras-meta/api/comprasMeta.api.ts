import client from '@/shared/api/client';

export type EstadoEnvio = 'enviando' | 'aceptada' | 'error' | 'sin_confirmar' | 'fuera_de_plazo';
export interface EnvioDeCompra {
  id: number; conversion_id: number | null; lead_id: number | null; alumno: string | null; importe: number; moneda: string;
  cobrada_el: string; estado: EstadoEnvio; detalle: string | null; intentos: number; intentada_at: string | null; deshecha: boolean;
}
export interface ComprasMeta {
  activo: boolean; pixelId: string; token: string | null; moneda: string; desde: string | null;
  privacidad: { por: string | null; el: string } | null;
  cuentas: Partial<Record<EstadoEnvio, number>>; envios: EnvioDeCompra[];
}
export interface AjustesNuevos { activo?: boolean; pixel_id?: string; token?: string; moneda?: string; privacidad_confirmada?: true }

const datos = <T,>(p: Promise<unknown>) => p.then((r) => (r as { data: T }).data);

export const comprasMetaApi = {
  ver: (projectId: number) => datos<ComprasMeta>(client.get(`/compras-meta/${projectId}`)),
  guardar: (projectId: number, d: AjustesNuevos) => datos<ComprasMeta>(client.put(`/compras-meta/${projectId}/ajustes`, d)),
  probar: (projectId: number, codigo: string) =>
    datos<{ estado: EstadoEnvio; detalle: string | null }>(client.post(`/compras-meta/${projectId}/prueba`, { codigo })),
  reenviar: (projectId: number) =>
    datos<ComprasMeta & { reenviadas: { aceptadas: number; fallidas: number } }>(client.post(`/compras-meta/${projectId}/reenviar`)),
};
