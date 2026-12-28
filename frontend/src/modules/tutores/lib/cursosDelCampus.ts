/*
  En cuántos cursos da clase la tutora en cada campus (CRM#1394). «Activa» solo decía que
  su cuenta existe y no está suspendida: Leo salía «activa» en ICTESS sin ningún curso.
  Ahora, si la cuenta está pero no tiene ningún curso con rol de tutora, sale «Sin cursos»
  con lo que hay que hacer. Lo usan la ficha de Tutores y la de Usuarios. El aviso, igual
  que en el servidor (`tutor.campus.js`, AVISO_SIN_CURSOS).
*/
export const AVISO_SIN_CURSOS = 'Tiene cuenta en el campus, pero no da clase en ningún curso: no verá alumnos, dudas ni entregas de ese campus. Matricúlala como profesora en sus cursos de Moodle y pulsa «Comprobar en los campus».';

const cursos = (n: number) => `${n} ${n === 1 ? 'curso' : 'cursos'}`;

/**
 * La línea de sus cursos: «Da clase en 3 cursos (de 4)». null si no hay nada que decir
 * (sin contar todavía, o el campus no deja contarlos).
 */
export function textoDeCursos(c: { cursos_tutora?: number | null; cursos_matriculada?: number | null }): string | null {
  const tutora = c.cursos_tutora ?? null;
  const total = c.cursos_matriculada ?? null;
  if (tutora === null) {
    // Con muchos cursos no se mira el rol en cada uno: se dice en cuántos está.
    return total !== null && total > 0 ? `Matriculada en ${cursos(total)} (son demasiados para contar en cuáles da clase)` : null;
  }
  if (tutora === 0) return total ? `Ningún curso como profesora (está en ${cursos(total)} con otro rol)` : 'Ningún curso en el campus';
  return total !== null && total > tutora ? `Da clase en ${cursos(tutora)} (de ${total})` : `Da clase en ${cursos(tutora)}`;
}
