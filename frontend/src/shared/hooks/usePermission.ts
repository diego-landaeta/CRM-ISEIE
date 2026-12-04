import { useAuth } from '@/contexts/AuthContext';
import { rolesDe, tieneRol as tieneRolDe, veListaDeGestoras } from '@/shared/lib/roles';
import type { UserRole } from '@/shared/types';

export type PermissionKey = string;
export type PermissionMap = Record<PermissionKey, boolean>;

export interface PermissionResource {
  key: string;
  label: string;
  actions: string[];
}

export interface FixedRole {
  key: UserRole;
  label: string;
  desc: string;
  color: 'rose' | 'violet' | 'sky' | 'emerald';
}

// Los permisos de cada rol NO viven aquí (#423). Había una copia de la tabla
// del servidor y otra de la lista de recursos, y una prueba que las comparaba;
// en cuanto el catálogo creció, la copia era una tercera lista que mantener.
// Ahora el mapa de cada persona llega del servidor con el login y con
// /auth/me, y el catálogo con `/permissions/catalogo`.

export const FIXED_ROLES: ReadonlyArray<FixedRole> = [
  { key: 'superadmin', label: 'Superadmin', desc: 'Acceso total. Solo este rol gestiona usuarios.', color: 'rose' },
  { key: 'admin',      label: 'Admin',      desc: 'Acceso operativo completo, no gestiona usuarios.', color: 'violet' },
  { key: 'gestor',     label: 'Gestor',     desc: 'Solo sus leads asignados.', color: 'sky' },
  // CRM-ISEIE#761: una gestora que además lleva un equipo comercial.
  { key: 'lider_equipo', label: 'Líder de equipo', desc: 'Lo suyo y lo de las gestoras de su equipo. Sin administración.', color: 'sky' },
  // El tutor no entra al CRM normal: solo ve sus formaciones y lo suyo.
  { key: 'tutor',      label: 'Tutor',      desc: 'Colaborador externo. Solo sus formaciones y sus comisiones.', color: 'violet' },
  { key: 'soporte',    label: 'Soporte',    desc: 'Acceso de solo lectura para soporte técnico.', color: 'emerald' },
];

export interface UsePermissionResult {
  can: (permission: PermissionKey) => boolean;
  /** El rol PRINCIPAL. Para preguntar por uno cualquiera, `tieneRol`. */
  role: UserRole | undefined;
  /** Todos sus roles: el principal y los añadidos. */
  roles: UserRole[];
  tieneRol: (...roles: UserRole[]) => boolean;
  isAdmin: boolean;
  /**
   * Si lleva un equipo comercial (QA del 09/11/2026). El servidor le recorta
   * los datos a ella y su equipo y le niega corregir, abonar y borrar facturas;
   * la pantalla lo usa para no ofrecerle lo que le va a dar 403.
   */
  llevaEquipo: boolean;
  /**
   * Si se le enseñan las listas de gestoras (filtro «Gestora», reasignar, la
   * cola del equipo). Por permiso y alcance, no por rol (Diego, 25/11/2026: a la
   * líder de equipo le salían vacías). Ver `veListaDeGestoras`.
   */
  veGestoras: boolean;
}

/**
 * El `can` de una persona, sin React (#423): lo usa el hook y lo usan las
 * pruebas del menú, que necesitan saber qué ve cada perfil sin montar nada.
 */
export function crearCan(user: Parameters<typeof rolesDe>[0] | null | undefined, permissions: PermissionMap | null | undefined) {
  return function can(permission: PermissionKey): boolean {
    if (!user) return false;
    // Solo el superadmin lo puede todo. Soporte NO: el backend le da un mapa
    // restrictivo y saltarselo aqui le pintaba botones que su rol no permite.
    // Salvo lo que el servidor le niega a él con nombre: su WhatsApp, si se le ha
    // quitado por persona (resolver.js). Sin esto la pantalla de Webhooks le
    // pintaba la tarjeta de WhatsApp y el servidor respondía 403 («1 sin poder leer»).
    if (tieneRolDe(user, 'superadmin')) return permissions?.[permission] !== false;
    // El mapa del servidor, que llega con el login y con /auth/me (al lado del
    // usuario, no dentro). No hay tabla de respaldo (#423): sin mapa todavía,
    // nada — mejor un botón que tarda un instante en salir que uno que sale y
    // no debía.
    //
    // También para el tutor (#423): el servidor ya tiene su propio mapa (antes
    // le calculaba el de una gestora); qué pantallas ve lo recorta ProtectedRoute.
    if (!permissions) return false;
    if (permissions['*'] === true) return true;
    return permissions[permission] === true;
  };
}

export default function usePermission(): UsePermissionResult {
  const { user, permissions, alcanceComercial } = useAuth();
  const can = crearCan(user, permissions);
  // La líder de equipo (CRM-ISEIE#761) lo es aunque hoy no tenga a nadie: como `alcanceDeLider` en el servidor.
  const llevaEquipo = (Array.isArray(alcanceComercial) && alcanceComercial.length > 1) || tieneRolDe(user, 'lider_equipo');

  return {
    can,
    role: user?.role,
    roles: rolesDe(user),
    tieneRol: (...roles: UserRole[]) => tieneRolDe(user, ...roles),
    isAdmin: tieneRolDe(user, 'admin', 'superadmin'),
    llevaEquipo,
    veGestoras: veListaDeGestoras(user, can, llevaEquipo),
  };
}
