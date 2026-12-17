import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { DotsThreeVertical } from '@phosphor-icons/react';
import { cn } from '@/shared/lib/utils';

/**
 * «⋮»: las acciones de una pantalla que no caben como botón a la vista.
 *
 * El panel se queda montado aunque esté cerrado (solo se esconde). Así, una
 * opción que abre su propio diálogo —«Compartir la venta», el recorrido— no lo
 * pierde al cerrarse el menú. Esos diálogos van en un portal, fuera del panel.
 *
 * Se cierra al elegir una opción, al pulsar fuera y con Escape.
 *
 * `flotante`: el panel va en el `body` con posición fija, junto al botón, y se
 * abre hacia arriba si abajo no cabe. Es el de las filas de una tabla: dentro
 * de su caja con scroll, el de las últimas filas salía recortado.
 */
export default function MenuAcciones({ etiqueta = 'Más acciones', children, className, flotante = false, botonClassName }: {
  etiqueta?: string;
  children: ReactNode;
  className?: string;
  flotante?: boolean;
  botonClassName?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [sitio, setSitio] = useState<CSSProperties | null>(null);

  function alternar() {
    if (flotante && !abierto && caja.current) {
      const r = caja.current.getBoundingClientRect();
      const alto = panel.current?.scrollHeight || 260;
      const abajo = window.innerHeight - r.bottom;
      setSitio({
        position: 'fixed',
        right: Math.max(8, window.innerWidth - r.right),
        ...(abajo < alto + 12 && r.top > abajo ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
      });
    }
    setAbierto((v) => !v);
  }

  useEffect(() => {
    if (!abierto) return undefined;
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (caja.current?.contains(t) || panel.current?.contains(t)) return;
      setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false); };
    // Fijo en la pantalla: si la lista se mueve, el menú se cierra en vez de quedarse suelto.
    const mover = (e: Event) => { if (flotante && !panel.current?.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    window.addEventListener('scroll', mover, true);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla);
      window.removeEventListener('scroll', mover, true);
    };
  }, [abierto, flotante]);

  const menu = (
    <div
      ref={panel}
      role="menu"
      aria-label={etiqueta}
      // Elegir una opción cierra el menú; lo que abra esa opción sigue su curso.
      onClick={(e) => { if ((e.target as HTMLElement).closest('[role="menuitem"]')) setAbierto(false); }}
      style={flotante && sitio ? sitio : undefined}
      className={cn(
        'z-50 min-w-[224px] rounded-lg border border-border bg-card p-1 shadow-lg',
        !flotante && 'absolute right-0 top-full mt-1',
        !abierto && 'hidden',
      )}
    >
      {children}
    </div>
  );

  return (
    <div ref={caja} className={cn('relative', className)}>
      <button
        type="button"
        onClick={alternar}
        aria-label={etiqueta}
        title={etiqueta}
        aria-haspopup="menu"
        aria-expanded={abierto}
        className={cn('grid h-8 w-8 place-items-center rounded-[7px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', botonClassName)}
      >
        <DotsThreeVertical size={16} weight="bold" aria-hidden="true" />
      </button>
      {flotante ? createPortal(menu, document.body) : menu}
    </div>
  );
}

/** Las clases de una opción; también para la que tiene que ser un enlace de verdad (abrir en otra pestaña). */
export const OPCION = 'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-foreground transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:text-tenue';

/** Una opción del menú: 32 px, icono de 16 en gris y el texto. */
export function OpcionMenu({ icono, children, onClick, title, ariaLabel, disabled, className }: {
  icono?: ReactNode;
  children: ReactNode;
  onClick?: () => void;
  title?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      title={title}
      aria-label={ariaLabel}
      disabled={disabled}
      aria-disabled={disabled || undefined}
      className={cn(OPCION, className)}
    >
      {icono}
      <span className="truncate">{children}</span>
    </button>
  );
}

/** Un rótulo de grupo dentro del menú («Plantillas de WhatsApp»). */
export function RotuloMenu({ children }: { children: ReactNode }) {
  return <div className="px-2 pb-1 pt-1.5 text-xs text-tenue">{children}</div>;
}

/** Una línea entre grupos de opciones. */
export function SeparadorMenu() {
  return <div role="separator" className="my-1 h-px bg-border" />;
}
