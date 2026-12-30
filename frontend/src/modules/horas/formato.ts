import { ZONA_DEL_CRM } from '@/shared/lib/fechas';

export const CAMPO = 'h-8 min-w-0 rounded-[7px] border border-border bg-card px-2.5 text-[13px] outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-ring/40';

/** 5400 → «1 h 30 min». */
export function duracion(segundos: number): string {
  const minutos = Math.floor(segundos / 60);
  const h = Math.floor(minutos / 60);
  return h ? `${h} h ${String(minutos % 60).padStart(2, '0')} min` : `${minutos} min`;
}

export const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { timeZone: ZONA_DEL_CRM, hour: '2-digit', minute: '2-digit' });

/** «lunes, 12 de octubre», de un día AAAA-MM-DD. */
export const diaEscrito = (dia: string) => new Date(`${dia}T12:00:00Z`)
  .toLocaleDateString('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });

export function sumarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** El lunes de la semana de ese día. */
export const lunesDe = (dia: string) => sumarDias(dia, -((new Date(`${dia}T00:00:00Z`).getUTCDay() + 6) % 7));
