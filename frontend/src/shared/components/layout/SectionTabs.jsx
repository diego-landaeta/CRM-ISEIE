import { useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { getSectionForPath, visibleTabsForRole } from '@/shared/lib/sections';
import { BarraDePestanas } from '@/shared/components/ui/SubNav';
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

  // El dibujo de la barra de pestañas del rediseño (gemela de CRM#1441): la misma
  // que pintan las entradas del menú, subrayada y de borde a borde. Esta queda para
  // las secciones que el menú no recoge (Documentos) y sus vistas de siempre.
  return <BarraDePestanas tabs={tabs} sectionLabel={section.label} sectionIcon={section.icon} />;
}
