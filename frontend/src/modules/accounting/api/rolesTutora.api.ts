import client from '@/shared/api/client';
import type { ApiResponse } from '@/shared/types';

/**
 * Integraciones › Moodle: qué roles del curso cuentan como tutora en un campus
 * (CRM-ISEIE#1001 (gemela de CRM#1393)). No llama al Moodle: lee y escribe la integración.
 */

/** Un rol de Moodle por su nombre corto y, si es de serie, su nombre en pantalla. */
export interface RolDeMoodle { rol: string; nombre: string | null }

/** De dónde sale lo que cuenta hoy: esta pantalla, el `.env` del servidor o nada. */
export type OrigenRolesTutora = 'pantalla' | 'servidor' | 'serie';

export interface RolesTutoraDelCampus {
  /** «Profesor» y «Profesor sin permiso de edición»: cuentan siempre. */
  siempre: RolDeMoodle[];
  /** Los que se añaden hoy en este campus (nombres cortos). */
  anadidos: string[];
  origen: OrigenRolesTutora;
  /** Lo que añade `MOODLE_ROLES_TUTORA` del servidor: el valor de serie. */
  servidor: string[];
  /** Lo guardado en esta pantalla; null si no hay nada guardado. */
  guardados: string[] | null;
  /** Los que se pueden marcar. */
  disponibles: RolDeMoodle[];
}

export const rolesTutoraApi = {
  ver: (projectId: number) =>
    client.get(`/integrations/moodle/roles-tutora?projectId=${projectId}`) as Promise<ApiResponse<RolesTutoraDelCampus>>,
  /** `null` = volver al valor de serie (lo del servidor, o ninguno). */
  guardar: (projectId: number, roles: string[] | null) =>
    client.put('/integrations/moodle/roles-tutora', { projectId, roles }) as Promise<ApiResponse<RolesTutoraDelCampus>>,
};
