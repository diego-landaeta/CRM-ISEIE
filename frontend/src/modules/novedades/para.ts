/**
 * Para quién es el PDF o la prueba (Diego, 09/12: «según el rol, con fotos»):
 * cada uno recibe solo lo suyo. Vacío = con los roles de quien lo pide.
 */
export const PARA_OPCIONES: { valor: string; texto: string }[] = [
  { valor: '', texto: 'Mi rol' },
  { valor: 'todo', texto: 'Versión completa' },
  { valor: 'admin', texto: 'Dirección y administración' },
  { valor: 'lider_equipo', texto: 'Líderes de equipo' },
  { valor: 'gestor', texto: 'Gestoras' },
  { valor: 'soporte', texto: 'Soporte' },
  { valor: 'tutor_redactor', texto: 'Tutoras redactoras' },
  { valor: 'tutor', texto: 'Tutoras' },
];
