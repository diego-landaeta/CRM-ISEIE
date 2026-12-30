import client from '@/shared/api/client';
import type { ApiResponse } from '@/shared/types';

/**
 * Integraciones › Moodle › «Ritmo de llamadas» (CRM-ISEIE#868, gemela de CRM#1244): el freno común a
 * las llamadas del CRM a los Moodle, de TODO el CRM (no de un campus). No llama al Moodle.
 */

/** De dónde sale el valor de hoy: esta pantalla, el `.env` del servidor o el de siempre. */
export type OrigenDelRitmo = 'pantalla' | 'servidor' | 'defecto';

export interface AjusteDelRitmo {
  /** El nombre de la variable del `.env` («MOODLE_LLAMADAS_POR_SEGUNDO»). */
  clave: string;
  etiqueta: string;
  /** Una frase: qué cambia. */
  ayuda: string;
  /** Lo que se lee junto al número («por segundo», «s», «ms»…). */
  unidad: string;
  min: number;
  max: number;
  /** Qué quiere decir un 0 («sin tope», «no se repite»…). */
  cero: string;
  /** El que vale hoy, en las unidades de la pantalla. */
  valor: number;
  origen: OrigenDelRitmo;
  /** El del `.env` del servidor (el valor de serie), o null. */
  servidor: number | null;
  /** El de siempre, si el servidor no dice nada. */
  defecto: number;
  cambiadoPor: string | null;
  cambiadoAt: string | null;
}

export interface GrupoDelRitmo { clave: string; titulo: string; ajustes: AjusteDelRitmo[] }

/** Lo que está pasando en ESTE servidor, de solo lectura. */
export interface EstadoDelRitmo {
  llamadasUltimaHora: number;
  dbconnectionfailedUltimaHora: number;
  /** Llamadas que se cansaron de esperar turno («campus ocupado»). */
  ocupadoUltimaHora: number;
  ultimoDbconnectionfailed: { at: string; campus: string | null } | null;
  enCola: { personas: number; tareas: number };
  enCurso: number;
  /** Desde cuándo se cuenta (cuando arrancó el servidor). */
  desde: string;
}

export interface RitmoDeMoodle { grupos: GrupoDelRitmo[]; estado: EstadoDelRitmo }

export const ritmoMoodleApi = {
  ver: () => client.get('/integrations/moodle/ritmo') as Promise<ApiResponse<RitmoDeMoodle>>,
  /** `{ CLAVE: número }` lo pone; `{ CLAVE: null }` vuelve al valor de serie. */
  guardar: (cambios: Record<string, number | null>) =>
    client.put('/integrations/moodle/ritmo', { cambios }) as Promise<ApiResponse<RitmoDeMoodle>>,
};
