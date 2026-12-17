// Los atajos: buscar, nuevo prospecto, nueva venta y nueva matrícula.
//
// Dónde viven (gemela de CRM#1441, QA ronda 5): eran un botón redondo fijo abajo a
// la derecha que tapaba lo que hubiera en esa esquina (en Hoy, la última línea o un
// importe); en el móvil quedaba detrás de la barra de abajo y no se podía pulsar.
// Ahora no flotan:
//   · en el PC, el rayo va en el pie del menú lateral, junto a la brújula, la rueda
//     y la ayuda, y abre la lista hacia arriba y a la derecha (este componente);
//   · en el móvil, «Atajos» es una fila del «Más», en «Cuenta», como «Ayuda y
//     manual» (`useAtajos`, desde Sidebar).
// Qué hace cada atajo no ha cambiado: está en `ATAJOS` y `useAtajos`.

import { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Users, Receipt, MagnifyingGlass, GraduationCap, Lightning,
} from '@phosphor-icons/react';
import Portal from '@/shared/components/ui/portal';
import { cn } from '@/shared/lib/utils';

export const ATAJOS = [
  {
    label: 'Buscar (Ctrl K)',
    icon: MagnifyingGlass,
    action: () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })),
  },
  { label: 'Nuevo prospecto', icon: Users,        to: '/leads' },
  { label: 'Nueva venta',     icon: Receipt,      to: '/ventas' },
  { label: 'Nueva matrícula', icon: GraduationCap, to: '/matriculas' },
];

/**
 * Los atajos y lo que hace cada uno. Lo comparten el rayo del pie del menú (PC) y
 * la fila «Atajos» del «Más» (móvil).
 */
export function useAtajos() {
  const navigate = useNavigate();
  const ejecutar = useCallback((a) => {
    if (a.action) a.action();
    else if (a.to) navigate(a.to);
  }, [navigate]);
  return { atajos: ATAJOS, ejecutar };
}

const ANCHO_LISTA = 224; // w-56

/**
 * El rayo del pie del menú lateral (PC). Mismo tamaño y estilo que la rueda de
 * Ajustes. Sin atajos, no se pinta.
 */
export default function BotonAtajos() {
  const { atajos, ejecutar } = useAtajos();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const boton = useRef(null);
  const lista = useRef(null);

  // Al abrir: la lista sale hacia arriba y a la derecha del rayo, sin salirse de la
  // pantalla (plegado el menú, el rayo está pegado al borde izquierdo). Fuera de la
  // lista, con Escape o al cambiar el tamaño de la ventana, se cierra.
  useEffect(() => {
    if (!open || !boton.current) return undefined;
    const rect = boton.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - ANCHO_LISTA - 8));
    setPos({ bottom: window.innerHeight - rect.top + 8, left, maxHeight: Math.max(120, rect.top - 16) });
    function fuera(e) {
      if (boton.current?.contains(e.target) || lista.current?.contains(e.target)) return;
      setOpen(false);
    }
    function alCambiarTamano() { setOpen(false); }
    document.addEventListener('mousedown', fuera);
    window.addEventListener('resize', alCambiarTamano);
    return () => {
      document.removeEventListener('mousedown', fuera);
      window.removeEventListener('resize', alCambiarTamano);
    };
  }, [open]);

  // Abierta la lista, el foco a la primera opción.
  useEffect(() => {
    if (open && pos) lista.current?.querySelector('[role="menuitem"]')?.focus();
  }, [open, pos]);

  // Al cambiar de pantalla, se cierra.
  useEffect(() => { setOpen(false); }, [pathname]);

  if (atajos.length === 0) return null;

  function alTeclear(e) {
    const items = Array.from(lista.current?.querySelectorAll('[role="menuitem"]') || []);
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); boton.current?.focus(); return; }
    if (e.key === 'Tab') { setOpen(false); return; }
    if (!items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
    if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
  }

  return (
    <>
      <button
        ref={boton}
        type="button"
        data-atajos="pie"
        onClick={() => setOpen((v) => !v)}
        aria-label="Atajos"
        title="Atajos"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? 'menu-atajos' : undefined}
        className={cn(
          'grid h-7 w-7 place-items-center rounded-md text-tenue transition-colors hover:bg-lienzo hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          open && 'bg-lienzo text-foreground',
        )}
      >
        <Lightning size={16} weight="regular" aria-hidden="true" />
      </button>

      {open && pos && (
        <Portal>
          <div
            ref={lista}
            id="menu-atajos"
            role="menu"
            aria-label="Atajos"
            onKeyDown={alTeclear}
            style={{ position: 'fixed', bottom: pos.bottom, left: pos.left, maxHeight: pos.maxHeight }}
            className="w-56 space-y-0.5 overflow-y-auto rounded-lg border border-border bg-card p-1.5 shadow-dialog ring-1 ring-black/5 dark:ring-white/5 z-[60] animate-in fade-in zoom-in-95 slide-in-from-bottom-1 duration-150"
          >
            <p className="px-2 pb-1 pt-1 text-xs font-medium text-tenue">Atajos</p>
            {atajos.map((a) => (
              <button
                key={a.label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => { setOpen(false); ejecutar(a); }}
                className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] font-medium text-foreground transition-colors hover:bg-muted focus:bg-muted focus:outline-none"
              >
                <a.icon size={15} weight="regular" aria-hidden="true" className="flex-shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate">{a.label}</span>
              </button>
            ))}
          </div>
        </Portal>
      )}
    </>
  );
}
