/**
 * Para quién es cada novedad (Diego, 09/12: «el PDF de novedades según el rol,
 * y con fotos»).
 *
 * Cada persona recibe solo lo que le toca: una novedad es suya si entre sus
 * roles está alguno de los de la novedad. Lo de la gestora también le toca a la
 * líder de equipo (es una gestora con equipo), igual que en la pantalla. El
 * superadmin y soporte reciben la versión entera. Los arreglos van a todos.
 */

/** Las opciones de «PDF para…» de la pantalla. `todo` = la versión entera. */
export const PARA = {
  todo: 'Todo el equipo (versión completa)',
  admin: 'Dirección y administración',
  lider_equipo: 'Líderes de equipo',
  gestor: 'Gestoras',
  soporte: 'Soporte',
  tutor_redactor: 'Tutoras redactoras',
  tutor: 'Tutoras',
};

const VEN_TODO = new Set(['superadmin', 'soporte']);

/** `para` de la pantalla (un rol o `todo`) a la lista de roles con que se filtra. */
export function rolesDePara(para) {
  if (!para || para === 'todo') return null;
  return PARA[para] ? [para] : null;
}

/** ¿Esta novedad le toca a quien tiene estos roles? Sin roles en la novedad, a todos. */
export function leToca(itemRoles, roles) {
  if (!roles) return true;
  if (!Array.isArray(itemRoles) || !itemRoles.length) return true;
  if (roles.some((r) => VEN_TODO.has(r))) return true;
  return itemRoles.some((r) => roles.includes(r) || (r === 'gestor' && roles.includes('lider_equipo')));
}

/**
 * La versión tal como la ve quien tiene estos roles: solo sus novedades y sin
 * apartados vacíos. `roles` null = la versión entera.
 */
export function versionPara(v, roles) {
  if (!roles || roles.some((r) => VEN_TODO.has(r))) return { ...v, para: null };
  const grupos = v.grupos
    .map((g) => ({ ...g, items: g.items.filter((it) => leToca(it.roles, roles)) }))
    .filter((g) => g.items.length);
  return { ...v, grupos, para: roles };
}

/** Cómo se nombra en la portada del PDF y en el nombre del fichero. */
export function nombrePara(roles) {
  if (!roles) return null;
  const nombres = roles.map((r) => PARA[r]).filter(Boolean);
  return nombres.length ? nombres.join(' · ') : null;
}

/** Una clave estable para agrupar al equipo por sus roles (y hacer un PDF por grupo). */
export function claveDeRoles(roles) {
  if (!roles || roles.some((r) => VEN_TODO.has(r))) return 'todo';
  return [...new Set(roles)].sort().join('+');
}
