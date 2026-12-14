import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { getSectionForPath, visibleTabsForRole } from '@/shared/lib/sections';
import { cn } from '@/shared/lib/utils';
import usePermission from '@/shared/hooks/usePermission';
import { rutaPermitida } from './Sidebar';

/**
 * Barra de tabs horizontal que aparece automáticamente cuando la ruta actual
 * pertenece a una sección definida en `shared/lib/sections.js`. Reemplaza al
 * antiguo despliegue dentro del sidebar.
 *
 * Se monta una sola vez en AppLayout, antes del <Outlet />. Si la ruta no
 * tiene sección asociada, no renderiza nada.
 */
export default function SectionTabs() {
  const { pathname } = useLocation();
  const { user, permissions } = useAuth();
  const { can } = usePermission();
  const role = user?.role || 'gestor';

  const section = getSectionForPath(pathname);
  if (!section) return null;
  if (section.roles && !section.roles.includes(role) && role !== 'superadmin' && role !== 'soporte') return null;

  // Una pestaña que lleva a una pantalla sin permiso tampoco se enseña (#631,
  // gemela de CRM#643): la misma regla que el menú y la ruta. Sin el mapa de
  // permisos todavía, no se decide nada.
  const tabs = visibleTabsForRole(section.tabs, role)
    .filter((t) => !permissions || rutaPermitida(t.to, can));
  if (tabs.length <= 1) return null; // Sin hermanos visibles no merece la barra.

  const SectionIcon = section.icon;

  // El dibujo de SubNav del CRM del 360 (03/12/2026, las pantallas iguales en
  // los dos): de borde a borde, pegada debajo de la barra de arriba. Los márgenes
  // negativos deshacen el relleno del contenido (AppLayout: p-4 lg:p-6 xl:p-8).
  return (
    <nav
      aria-label={section.label}
      className={cn(
        '-mx-4 -mt-4 mb-4 lg:-mx-6 lg:-mt-6 lg:mb-6 xl:-mx-8 xl:-mt-8',
        'flex items-center gap-1 overflow-x-auto border-b border-border',
        'bg-background px-4 py-2 lg:px-6 xl:px-8',
      )}
    >
      {section.label && (
        <span className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground uppercase tracking-wide mr-3 flex-shrink-0">
          {SectionIcon && <SectionIcon size={14} weight="bold" />}
          {section.label}
        </span>
      )}
      {tabs.map((t) => {
        const Icon = t.icon;
        return (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors',
                isActive
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )
            }
          >
            {Icon && <Icon size={13} weight="bold" />}
            {t.label}
          </NavLink>
        );
      })}
    </nav>
  );
}
