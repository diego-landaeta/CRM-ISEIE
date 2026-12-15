import client from '@/shared/api/client';
import type { ApiResponse } from '@/shared/types';

/**
 * Formaciones con los módulos fuera de 1…n (CRM-ISEIE#876, gemela de CRM#1258): las guardadas antes de
 * CRM#1215 con `orden` 0…n-1 o con huecos. Con `products.ordenar_modulos`, de
 * los campus de quien pide (super admin y soporte, todos).
 */

export interface FormacionFueraDeOrden {
  id: number;
  nombre: string;
  activa: boolean;
  /** Módulos que tiene. */
  modulos: number;
  /** De esos, los que no están en su número (1…n). */
  fuera: number;
  /** El orden más bajo y el más alto que tienen ahora (p. ej. 0 y 5). */
  desde: number;
  hasta: number;
}

export interface CampusFueraDeOrden {
  project_id: number;
  campus: string;
  formaciones: FormacionFueraDeOrden[];
}

export interface FueraDeOrden {
  /** Formaciones con algún módulo fuera de sitio. */
  total: number;
  /** Módulos fuera de sitio, sumados. */
  modulos: number;
  campus: CampusFueraDeOrden[];
}

export interface OrdenHecho {
  formaciones: number;
  modulos: number;
  campus: Array<{ project_id: number; campus: string; formaciones: number; modulos: number }>;
  /** Lo que queda después (lo normal: nada). */
  quedan: FueraDeOrden;
}

const RUTA = '/products/formaciones/orden-modulos';

export const ordenModulosApi = {
  ver: () => client.get(RUTA) as Promise<ApiResponse<FueraDeOrden>>,
  ordenar: () => client.post(RUTA, { confirmar: true }) as Promise<ApiResponse<OrdenHecho>>,
};
