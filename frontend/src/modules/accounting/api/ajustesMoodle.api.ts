import client from '@/shared/api/client';
import type { ApiResponse } from '@/shared/types';

/**
 * Integraciones › Moodle › «Ajustes del campus» (CRM-ISEIE#840, gemela de CRM#1207): la
 * matrícula automática, los plazos y avisos de consultas, de cursos pendientes y de las
 * subidas, y los días de «sin acceso» del avance, campus a campus y sin `.env`. No llama al
 * Moodle ni guarda secretos.
 */

/** De dónde sale el valor que se usa hoy: esta pantalla, el `.env` del servidor o el de siempre. */
export type OrigenAjuste = 'pantalla' | 'servidor' | 'serie';
export type TipoAjuste = 'si_no' | 'entero' | 'horas' | 'plazos_tipo';
export interface PlazosPorTipo { curso: number; diplomado: number; master: number }
export type ValorAjuste = boolean | number | PlazosPorTipo | null;

export interface AjusteMoodle {
  /** La variable del `.env` a la que sustituye. */
  clave: string;
  grupo: string;
  tipo: TipoAjuste;
  titulo: string;
  frase: string;
  min: number | null;
  max: number | null;
  unidad: string | null;
  /** El que se usa hoy en este campus. null = se calcula (p. ej. «3/4 del plazo»). */
  valor: ValorAjuste;
  origen: OrigenAjuste;
  en_pantalla: ValorAjuste;
  /** Lo que diría el `.env` del servidor para este campus; null si no dice nada. */
  servidor: ValorAjuste;
  de_serie: ValorAjuste;
  cambiado_por: string | null;
  cambiado_at: string | null;
}

export interface EstadoMatricula {
  ultima: { id: number; estado: 'lista' | 'hecha' | 'fallo' | 'cancelada'; motivo: string | null; intentos: number; cuando: string | null } | null;
  programadas: number;
  con_fallo: number;
}

export interface AjustesMoodleDelCampus {
  campus: { id: number; nombre: string };
  grupos: { clave: string; titulo: string }[];
  ajustes: AjusteMoodle[];
  matricula: EstadoMatricula | null;
}

export const ajustesMoodleApi = {
  ver: (projectId: number) =>
    client.get(`/integrations/moodle/ajustes?projectId=${projectId}`) as Promise<ApiResponse<AjustesMoodleDelCampus>>,
  /** `cambios`: { CLAVE: valor }; null = volver al valor de serie. Solo lo que cambia. */
  guardar: (projectId: number, cambios: Record<string, ValorAjuste>) =>
    client.put('/integrations/moodle/ajustes', { projectId, cambios }) as Promise<ApiResponse<AjustesMoodleDelCampus> & { cambios?: number }>,
};
