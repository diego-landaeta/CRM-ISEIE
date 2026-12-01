import client from '@/shared/api/client';
import type { ApiResponse } from '@/shared/types';

/*
  Adicionales de la venta (CRM#1298 / CRM-ISEIE#913): hoy, la Apostilla de
  La Haya. Es otro ítem de la venta, con su importe: suma al total y a lo
  cobrado, comisiona y sale como línea aparte en la factura. Añadido a una venta
  ya facturada, se cobra y se factura aparte («cobro aparte»).
*/

export interface Adicional {
  id: number;
  descripcion: string;
  servicio: string;
  importe: number;
  cobro_aparte: boolean;
  facturado: number;
  /** Solo en los de cobro aparte: lo que le falta por cobrar. */
  pendiente_de_cobro: number | null;
}

export interface AdicionalDisponible {
  servicio: 'apostilla';
  nombre: string;
  /** El precio por defecto: el del producto en el catálogo. */
  precio: number;
}

export interface AdicionalesDeLaVenta {
  adicionales: Adicional[];
  disponibles: AdicionalDisponible[];
}

export const adicionalesApi = {
  leer: (conversionId: number): Promise<ApiResponse<AdicionalesDeLaVenta>> =>
    client.get(`/conversions/${conversionId}/adicionales`),
  anadir: (conversionId: number, data: { servicio: 'apostilla'; importe: number }): Promise<ApiResponse<{ item_id: number; cobro_aparte: boolean }>> =>
    client.post(`/conversions/${conversionId}/adicionales`, data),
  quitar: (conversionId: number, itemId: number): Promise<ApiResponse<{ importe_total: number }>> =>
    client.delete(`/conversions/${conversionId}/adicionales/${itemId}`),
  cobrar: (conversionId: number, itemId: number, data: { fecha?: string; metodo?: string | null; referencia?: string | null }): Promise<ApiResponse<unknown>> =>
    client.post(`/conversions/${conversionId}/adicionales/${itemId}/cobro`, data),
};
