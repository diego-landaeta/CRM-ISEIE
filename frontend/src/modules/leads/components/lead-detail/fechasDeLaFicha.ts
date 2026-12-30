import { diasHasta, soloFecha } from '@/shared/lib/fechas';

/** «15 oct»: día y mes, sin el punto de la abreviatura. */
export function diaYMes(iso?: string | null): string {
  const d = soloFecha(iso);
  return d ? d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '') : '';
}

/** «hoy», «ayer», «hace 4 días»; pasada una semana, la fecha: «15 oct». */
export function haceCuanto(iso?: string | null): string {
  const dias = diasHasta(iso);
  if (dias === null) return '';
  const pasados = -dias;
  if (pasados <= 0) return 'hoy';
  if (pasados === 1) return 'ayer';
  if (pasados < 7) return `hace ${pasados} días`;
  return diaYMes(iso);
}

/**
 * «1.800 €»: sin decimales si es redondo, con dos si no. El punto de miles va a mano:
 * en español, `toLocaleString` no lo pone a los números de cuatro cifras («1800 €»).
 */
export function euros(n: number | string | null | undefined): string {
  const v = Number(n || 0);
  const [ent, dec] = Math.abs(v).toFixed(Number.isInteger(v) ? 0 : 2).split('.');
  const miles = ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${v < 0 ? '-' : ''}${miles}${dec ? ',' + dec : ''} €`;
}
