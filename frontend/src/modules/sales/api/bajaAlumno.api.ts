import client from '@/shared/api/client';
import type { ApiResponse } from '@/shared/types';

/*
  La baja del alumno en la venta (sobre CRM#1113 / CRM-ISEIE#767).

  Fecha, motivo y nota; se puede deshacer y queda en su historial. No anula
  facturas ni toca cuotas ni Moodle: solo avisa de lo que queda por cobrar.
  Desde CRM-ISEIE#1066, con «No pagará más» (`dejar_de_cobrar`) apaga el cobro
  automático y cancela la suscripción de Stripe, y enseña las disputas abiertas.
  Verla, quien ve la venta; darla o deshacerla, `conversions.baja_alumno`.
*/

export type MotivoBaja = 'desistimiento' | 'voluntaria' | 'impago' | 'otro';

export interface BajaActual {
  fecha: string;
  motivo: MotivoBaja;
  motivo_texto: string;
  nota: string | null;
  por: string | null;
  at: string | null;
}

export interface EntradaHistorialBaja {
  id: number;
  accion: 'baja' | 'cambio' | 'deshecha';
  fecha_baja: string | null;
  motivo: MotivoBaja | null;
  motivo_texto: string | null;
  nota: string | null;
  usuario: string | null;
  at: string;
}

/** Una disputa ABIERTA de un cargo de Stripe de la venta (CRM-ISEIE#1066). */
export interface DisputaAbierta {
  id: number;
  cargo: string;
  disputa: string | null;
  estado: string;
  motivo: string | null;
  importe: number;
  moneda: string;
  responder_antes_de: string | null;
  decision: string | null;
  cargo_el: string | null;
}

/** Lo que se paró al dar de baja con «No pagará más» (CRM-ISEIE#1066). */
export interface CobrosParados {
  cobro_automatico: 'apagado' | 'no_habia' | 'error';
  suscripcion: 'cancelada' | 'ya_cerrada' | 'no_habia' | 'error';
  errores: string[];
  texto: string | null;
}

export interface BajaDeLaVenta {
  /** false = falta la migración en este CRM: no se enseña. */
  disponible: boolean;
  baja: BajaActual | null;
  historial: EntradaHistorialBaja[];
  avisos: {
    cuotas_pendientes: number;
    importe_cuotas_pendientes: number;
    pendiente: number;
    cobro_automatico: boolean;
    suscripcion_activa: boolean;
  };
  motivos: Array<{ clave: MotivoBaja; texto: string }>;
  /** CRM-ISEIE#1066: las disputas abiertas de sus cargos. Un servidor antiguo no lo trae. */
  disputas?: DisputaAbierta[];
  /** Solo en la respuesta de dar de baja con `dejar_de_cobrar`. */
  cobros_parados?: CobrosParados;
}

export const bajaAlumnoApi = {
  leer: (conversionId: number) =>
    client.get(`/conversions/${conversionId}/baja`) as Promise<ApiResponse<BajaDeLaVenta>>,
  dar: (conversionId: number, datos: { fecha: string; motivo: MotivoBaja; nota: string | null; dejar_de_cobrar?: boolean }) =>
    client.put(`/conversions/${conversionId}/baja`, datos) as Promise<ApiResponse<BajaDeLaVenta>>,
  deshacer: (conversionId: number, nota: string | null = null) =>
    client.delete(`/conversions/${conversionId}/baja`, { data: { nota } }) as Promise<ApiResponse<BajaDeLaVenta>>,
};
