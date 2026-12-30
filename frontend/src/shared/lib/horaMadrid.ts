/**
 * «2026-12-30T10:00» (hora de Madrid, tal como la da el servidor) → «miércoles
 * 30 de diciembre, 10:00». Se lee el texto, no la zona horaria del ordenador.
 */
export function fechaEscrita(campo: string): string {
  const [dia, hora] = campo.split('T');
  const [a, m, d] = dia.split('-').map(Number);
  const texto = new Date(Date.UTC(a, m - 1, d)).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  return `${texto}, ${hora}`;
}
