import { Link, useLocation } from 'react-router-dom';
import { Tray, ChatCircle, MagnifyingGlass, UserPlus, List } from '@phosphor-icons/react';
import { useAuth } from '@/contexts/AuthContext';
import usePermission from '@/shared/hooks/usePermission';
import { cn } from '@/shared/lib/utils';
import { useCuentaDelMenu } from '@/shared/lib/cuentasDelMenu';
import { entradasVisiblesDelMenu, RUTA_HOY, RUTA_PROSPECTOS } from './Sidebar';

// Cada hueco de la barra: icono de 20 px y su nombre debajo, a todo el alto (64 px).
const HUECO = 'relative grid min-w-0 content-center justify-items-center gap-[3px] text-[11px] leading-tight text-muted-foreground transition-colors';
// La cuenta de un atajo: círculo azul de 18 px arriba a la derecha del icono.
const CIRCULO = 'absolute -right-2.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground tabular-nums';

/** El icono del atajo con su cuenta, si la hay (más de 99 se ve «99+»). */
function IconoConCuenta({ icon: Icon, n }) {
  return (
    <span className="relative">
      <Icon size={20} weight="regular" aria-hidden="true" />
      {n > 0 && <span className={CIRCULO} aria-hidden="true">{n > 99 ? '99+' : n}</span>}
    </span>
  );
}

/**
 * La barra de abajo del móvil (gemela de CRM#1441): lo de cada día a un toque y «Más» para el
 * resto del menú.
 *
 * Los atajos salen del menú de esa persona (`entradasVisiblesDelMenu`): si no
 * tiene WhatsApp o Prospectos, su hueco no aparece y nada de lo que se ve aquí
 * deja de estar en «Más». Buscar y Más están siempre.
 */
export default function BarraInferior({ masAbierto = false, onMas, onIr }) {
  const { user } = useAuth();
  const { can } = usePermission();
  const { pathname } = useLocation();
  const visibles = entradasVisiblesDelMenu({ user, can });
  const ruta = (r) => visibles.find((e) => e.to === r)?.to;
  // WhatsApp es el atajo al chat: quien no lo tiene (solo ve la guía o la actividad)
  // llega a lo suyo desde «Más», como siempre.
  const whatsapp = ruta('/whatsapp/chat');
  // Las mismas cuentas que en el menú: lo que queda en Hoy (lo publica la cola al
  // cargarse) y los chats por contestar (los cuenta el menú). No se piden aquí.
  const cuentaHoy = useCuentaDelMenu('hoy');
  const cuentaWhatsapp = useCuentaDelMenu('whatsapp');

  const atajos = [
    ruta(RUTA_HOY) && { to: RUTA_HOY, label: 'Hoy', icon: Tray, activo: pathname === RUTA_HOY, cuenta: cuentaHoy },
    whatsapp && { to: whatsapp, label: 'WhatsApp', icon: ChatCircle, activo: pathname.startsWith('/whatsapp'), cuenta: cuentaWhatsapp },
    { buscar: true, label: 'Buscar', icon: MagnifyingGlass },
    ruta(RUTA_PROSPECTOS) && { to: RUTA_PROSPECTOS, label: 'Prospectos', icon: UserPlus, activo: pathname === RUTA_PROSPECTOS || (pathname.startsWith(`${RUTA_PROSPECTOS}/`) && !/^\/leads\/(cola|seguimiento)/.test(pathname)) },
  ].filter(Boolean);

  return (
    <nav
      aria-label="Navegación inferior"
      className="fixed inset-x-0 bottom-0 z-50 grid border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
      style={{ gridTemplateColumns: `repeat(${atajos.length + 1}, minmax(0, 1fr))` }}
    >
      {atajos.map(({ to, label, icon: Icon, activo, buscar, cuenta }) => {
        if (buscar) {
          return (
            <button
              key="buscar"
              type="button"
              data-recorrido="menu-buscar"
              onClick={() => {
                onIr?.();
                // El buscador de ISEIE se abre con su atajo (Ctrl/Cmd + K), como desde el menú.
                window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
              }}
              className={cn(HUECO, 'h-16')}
            >
              <Icon size={20} weight="regular" aria-hidden="true" />
              {label}
            </button>
          );
        }
        // Con el «Más» abierto, la pantalla de debajo no se marca: se está en «Más».
        const encendido = activo && !masAbierto;
        return (
          <Link
            key={to}
            to={to}
            onClick={onIr}
            aria-current={encendido ? 'page' : undefined}
            className={cn(HUECO, 'h-16', encendido && 'text-foreground')}
          >
            <IconoConCuenta icon={Icon} n={cuenta} />
            {label}
          </Link>
        );
      })}
      <button
        type="button"
        onClick={onMas}
        aria-expanded={masAbierto}
        aria-controls={masAbierto ? 'menu-mas' : undefined}
        aria-current={masAbierto ? 'page' : undefined}
        className={cn(HUECO, 'h-16', masAbierto && 'text-foreground')}
      >
        <List size={20} weight="regular" aria-hidden="true" />
        Más
      </button>
    </nav>
  );
}
