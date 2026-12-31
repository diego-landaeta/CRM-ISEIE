import { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { cn } from '@/shared/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import usePermission from '@/shared/hooks/usePermission';
import { rutaPermitida } from '@/shared/components/layout/Sidebar';
import { useHayPestanasPropias, usePestanasDelMenu } from '@/shared/components/layout/PestanasDelMenu';

interface Tab {
  label: string;
  to: string;
  icon?: any;
  /** false: sigue marcada en sus subrutas (Matrículas → Certificaciones). */
  end?: boolean;
  /** La marca `data-recorrido` que señala un recorrido guiado. */
  recorrido?: string;
}

interface Props {
  tabs: Tab[];
  sectionLabel?: string;
  sectionIcon?: any;
  /** Un sitio al principio de la fila para pestañas que pone la propia pantalla (Prospectos: Lista / Equipo). */
  hueco?: (el: HTMLElement | null) => void;
  /**
   * Rediseño #1441: enseña las pestañas de la entrada del menú en la que se está
   * (lo que antes colgaba de ella), en lugar de `tabs`. Si la ruta no es de una
   * entrada con pestañas, se queda con `tabs`.
   */
  conMenu?: boolean;
  /** Con `conMenu`, las rutas que no se enseñan (las que ya pone la pantalla en el hueco). */
  omitir?: string[];
  /** El anclaje de un recorrido guiado en la fila entera (#619, tanda L: las pestañas de Webhooks). */
  'data-recorrido'?: string;
}

/**
 * La barra de pestañas de una pantalla. Avisa de que está (`useHayPestanasPropias`)
 * para que la barra de la entrada del menú, encima del contenido, no salga también.
 */
export default function SubNav({ tabs, sectionLabel, sectionIcon, hueco, conMenu = false, omitir, 'data-recorrido': recorrido }: Props) {
  useHayPestanasPropias();
  const delMenu = usePestanasDelMenu() as { esGrupo: boolean; pestanas: Tab[] } | null;
  if (conMenu && delMenu?.esGrupo) {
    const fuera = omitir || [];
    const suyas = delMenu.pestanas.filter((t) => !fuera.includes(t.to));
    // Una sola pestaña no es una fila de pestañas: sin hueco que rellenar, nada.
    if (suyas.length < 2 && !hueco) return null;
    return <BarraDePestanas tabs={suyas} sectionLabel={sectionLabel} sectionIcon={sectionIcon} hueco={hueco} data-recorrido={recorrido} />;
  }
  return <BarraDePestanas tabs={tabs} sectionLabel={sectionLabel} sectionIcon={sectionIcon} hueco={hueco} data-recorrido={recorrido} />;
}

/** La fila de pestañas en sí, sin avisar a nadie: la usa también la barra de la entrada del menú. */
export function BarraDePestanas({ tabs, sectionLabel, sectionIcon: Icon, hueco, 'data-recorrido': recorrido }: Omit<Props, 'conMenu' | 'omitir'>) {
  // Una pestaña que lleva a una pantalla sin permiso no se enseña (#631): con la
  // misma regla que el menú y la ruta. Antes Finanzas enseñaba a todos Nóminas,
  // Integraciones o Por cobrar, y al pulsar llegaba el 403. Sin el mapa de
  // permisos todavía, se enseñan todas (no se decide nada a medias).
  const { can } = usePermission();
  const { permissions } = useAuth() as { permissions?: Record<string, boolean> | null };
  const visibles = permissions ? tabs.filter((t) => rutaPermitida(t.to, can)) : tabs;
  // En el móvil las pestañas deslizan: la elegida tiene que quedar a la vista al entrar.
  // Se mueve solo la fila (no `scrollIntoView`, que también bajaría la página).
  const barra = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const cuantas = visibles.length;
  useEffect(() => {
    const fila = barra.current;
    const activa = fila?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!fila || !activa || fila.scrollWidth <= fila.clientWidth) return;
    const f = fila.getBoundingClientRect();
    const a = activa.getBoundingClientRect();
    if (a.left < f.left || a.right > f.right - 32) fila.scrollLeft += a.left - f.left - (f.width - a.width) / 2;
  }, [pathname, cuantas]);
  return (
    <nav
      ref={barra}
      data-recorrido={recorrido}
      className={cn(
        // Los margenes negativos deshacen el relleno del contenido (AppLayout:
        // p-4 lg:p-6; rediseño #1441, sin el 8 de las pantallas anchas). Sin esto la barra sale metida hacia dentro y su
        // borde inferior corta por la mitad de la pantalla.
        '-mx-4 -mt-4 mb-4 lg:-mx-6 lg:-mt-6 lg:mb-5',
        // Rediseño #1441: pestañas subrayadas, pegadas a la línea de abajo.
        'flex items-end gap-0.5 overflow-x-auto overflow-y-hidden border-b border-border',
        'bg-background px-2 sm:px-4 lg:px-6 max-lg:sin-barra',
      )}
    >
      {sectionLabel && (
        // El nombre de la sección ya es el título de la cabecera: aquí, solo para lectores de pantalla.
        <span className="sr-only">
          {Icon && <Icon size={14} weight="bold" />}
          {sectionLabel}
        </span>
      )}
      {hueco && <span ref={hueco} className="flex items-end" />}
      {visibles.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          // La pieza que señala un recorrido (pasada 3: Historial y Configurar de Tareas).
          data-recorrido={tab.recorrido}
          end={tab.end !== false}
          className={({ isActive }) =>
            cn(
              '-mb-px flex items-center gap-1.5 border-b-2 px-2.5 py-3 text-sm font-medium whitespace-nowrap transition-colors',
              isActive
                ? 'border-foreground text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )
          }
        >
          {tab.icon && <tab.icon size={14} />}
          {tab.label}
        </NavLink>
      ))}
      <span aria-hidden="true" className="hay-mas-a-la-derecha lg:hidden" />
    </nav>
  );
}
