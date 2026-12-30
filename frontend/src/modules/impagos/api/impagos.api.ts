import client from '@/shared/api/client';

/* Impago: aviso del vencimiento, suspensión en Moodle y reactivación (CRM-ISEIE#1028, gemela de CRM#1439). */

export type Modo = 'apagado' | 'avisos' | 'suspender';

export interface AjusteCampus {
  project_id: number; campus: string; modo: Modo; dias_gracia: number; desde: string | null;
  tope_diario: number; correo_facturacion: string | null; correo_sociedad: string | null;
  con_moodle: boolean; updated_at: string | null; cambiado_por: string | null;
}

/** Vista previa del correo que recibe el alumno al suspender o al reactivar. */
export interface CorreoAlumno {
  tipo: 'suspendido' | 'reactivado'; asunto: string; html: string; texto: string;
  de: string; responderA: string | null; sinCorreoFacturacion: boolean; diasGracia: number; modo: Modo;
}

export interface CuotaImpago {
  cuota_id: number; numero: number; importe: number; fecha_vencimiento: string; acuerdo_fecha: string | null;
  acuerdo_nota: string | null; efectivo: string; se_suspende: string; impago_omitida_motivo: string | null;
  conversion_id: number; programa: string | null; lead_id: number; alumno: string; project_id: number;
  campus: string; modo: Modo; comercial: string | null;
}

export interface Suspension {
  id: number; lead_id: number; alumno: string; campus: string; suspendida_at: string;
  reactivada_at?: string | null; estado?: 'activa' | 'reactivada' | 'a_mano'; nota?: string | null;
  cursos?: number | null; numero?: number | null; importe?: number | null; programa?: string | null; comercial?: string | null;
}

export interface Resumen {
  hoy: string; vencenHoy: CuotaImpago[]; mananaSuspende: CuotaImpago[];
  suspendidos: Suspension[]; reactivados: Suspension[]; sinSuspender: CuotaImpago[];
}

export interface CuotaFicha {
  id: number; numero: number; importe: number; fecha_vencimiento: string; acuerdo_fecha: string | null;
  acuerdo_nota: string | null; acuerdo_por: string | null; acuerdo_at: string | null;
  impago_omitida_motivo: string | null; conversion_id: number; programa: string | null; modo: Modo; dias_gracia: number;
}
export interface EventoImpago { id: number; tipo: string; detalle: string | null; created_at: string; numero: number | null; por: string | null }
export interface FichaImpago {
  hoy?: string;
  suspensiones: Array<{ id: number; estado: 'activa' | 'reactivada' | 'a_mano'; suspendida_at: string; reactivada_at: string | null; cursos: number | null; campus: string; numero: number | null; importe: number | null; nota: string | null }>;
  cuotas: CuotaFicha[]; eventos: EventoImpago[];
}

/** Lo que llega del servidor, con listas siempre (aunque falte alguna). */
export const fichaCompleta = (d: Partial<FichaImpago> | null | undefined): FichaImpago => ({
  hoy: d?.hoy,
  suspensiones: Array.isArray(d?.suspensiones) ? d!.suspensiones : [],
  cuotas: Array.isArray(d?.cuotas) ? d!.cuotas : [],
  eventos: Array.isArray(d?.eventos) ? d!.eventos : [],
});

export const resumenCompleto = (d: Partial<Resumen> | null | undefined): Resumen => ({
  hoy: d?.hoy || '',
  vencenHoy: Array.isArray(d?.vencenHoy) ? d!.vencenHoy : [],
  mananaSuspende: Array.isArray(d?.mananaSuspende) ? d!.mananaSuspende : [],
  suspendidos: Array.isArray(d?.suspendidos) ? d!.suspendidos : [],
  reactivados: Array.isArray(d?.reactivados) ? d!.reactivados : [],
  sinSuspender: Array.isArray(d?.sinSuspender) ? d!.sinSuspender : [],
});

export const errorDe = (e: unknown, def: string) => {
  const err = e as { status?: number; data?: { error?: string } };
  if (!err?.status || err.status >= 500) return 'El servidor no ha respondido.';
  return err?.data?.error || def;
};

export const impagosApi = {
  resumen: (projectId?: number | null) => client.get<Resumen>(`/impagos/resumen${projectId ? `?projectId=${projectId}` : ''}`),
  ajustes: () => client.get<AjusteCampus[]>('/impagos/ajustes'),
  guardarAjustes: (projectId: number, body: { modo: Modo; diasGracia: number; topeDiario: number; correoFacturacion: string }) =>
    client.put<AjusteCampus>(`/impagos/ajustes/${projectId}`, body),
  correo: (projectId: number, tipo: 'suspendido' | 'reactivado', correo?: string) => {
    const q = new URLSearchParams({ tipo });
    if (correo && correo.trim()) q.set('correo', correo.trim());
    return client.get<CorreoAlumno>(`/impagos/ajustes/${projectId}/correo?${q.toString()}`);
  },
  ficha: (leadId: number) => client.get<FichaImpago>(`/impagos/ficha/${leadId}`),
  acordar: (cuotaId: number, body: { fecha: string; nota: string }) => client.post<FichaImpago>(`/impagos/cuotas/${cuotaId}/acuerdo`, body),
  quitarAcuerdo: (cuotaId: number) => client.delete<FichaImpago>(`/impagos/cuotas/${cuotaId}/acuerdo`),
  suspender: (cuotaId: number) => client.post<{ estado: string; motivo: string | null; ficha: FichaImpago }>(`/impagos/cuotas/${cuotaId}/suspender`, {}),
  revisar: (cuotaId: number) => client.post<{ id: number }>(`/impagos/cuotas/${cuotaId}/revisar`, {}),
};

/** 'AAAA-MM-DD' + n días, sin husos. */
export function sumarDias(d: string, n: number): string {
  const [y, m, dd] = d.slice(0, 10).split('-').map(Number);
  const f = new Date(Date.UTC(y, m - 1, dd + n));
  return f.toISOString().slice(0, 10);
}

export const TEXTO_EVENTO: Record<string, string> = {
  vence: 'Venció sin pagar (aviso a la comercial)',
  acuerdo: 'Acuerdo con fecha nueva',
  acuerdo_quitado: 'Acuerdo quitado',
  suspendida: 'Suspendido en Moodle por impago',
  se_suspenderia: 'Se habría suspendido (modo avisos)',
  sin_suspender: 'No se suspendió',
  reactivada: 'Reactivado',
  reactivar_a_mano: 'Reactivar a mano',
  revisar: 'Se vuelve a revisar',
  suspender_ahora: 'Suspender ahora',
  ya_suspendida: 'Ya estaba suspendido en Moodle',
  error: 'No se pudo suspender',
};
