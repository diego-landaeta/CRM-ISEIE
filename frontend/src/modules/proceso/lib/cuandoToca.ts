/** «Hace 3 días», «Hoy», «Mañana»: no una fecha que hay que restar mentalmente. */
export function cuandoToca(fecha: string, retraso: number): { texto: string; urgente: boolean } {
  if (retraso > 0) return { texto: retraso === 1 ? 'Ayer' : `Hace ${retraso} días`, urgente: true };
  if (retraso === 0) return { texto: 'Hoy', urgente: false };
  if (retraso === -1) return { texto: 'Mañana', urgente: false };
  const d = new Date(`${fecha}T00:00:00`);
  return { texto: d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }), urgente: false };
}

/** El día tal cual («3 dic»), para cuadrarlo con algo. Vacío si no se entiende. */
export function diaCorto(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
}
