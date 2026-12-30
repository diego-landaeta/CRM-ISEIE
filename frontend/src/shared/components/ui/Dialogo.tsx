import { useId, useLayoutEffect, useRef } from 'react';
import type { FormEvent, MouseEvent, ReactNode } from 'react';
import { X } from '@phosphor-icons/react';
import Portal from './portal';
import { Button } from './button';
import { cn } from '@/shared/lib/utils';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';

/**
 * DIÁLOGO (rediseño #1441, regla 7). La pieza de todos los diálogos que flotan:
 *
 *   <Dialogo open={abierto} onClose={cerrar} titulo="Programar recordatorio" ayuda={persona}
 *     accion={{ texto: 'Crear recordatorio', onClick: guardar, disabled: !fecha }}>
 *     …los campos…
 *   </Dialogo>
 *
 * - Un solo fondo (negro al 40 %, sin desenfoque) y la tarjeta con `role="dialog"` y
 *   `aria-modal`, así que le llegan la esquina y la sombra de `index.css`.
 * - Arriba, el título y una línea de ayuda; en medio, el cuerpo; abajo a la derecha,
 *   «Cancelar» y la acción (azul, o roja con `tono: 'peligro'`).
 * - En el móvil (< 640 px) sube desde abajo como una hoja, a todo lo ancho, y los dos
 *   botones del pie se reparten la fila a 40 px de alto: a mano del pulgar.
 * - Foco atrapado (`useModalAccesible`): entra al abrir (al `data-autofocus` o al primer
 *   control), Tab no sale, Escape cierra y el foco vuelve al botón que lo abrió.
 * - El fondo solo cierra si el clic empieza y acaba en él y no en los primeros 300 ms,
 *   y se traga el segundo clic de un doble clic (#1238).
 * - `bloqueado` (guardando): ni Escape, ni el fondo, ni la «×» cierran.
 */

/** Durante este tiempo tras abrir, un clic en el fondo no cierra. */
const FONDO_INACTIVO_MS = 300;
/** Durante este tiempo tras pulsar un botón del diálogo, los clics se tragan. */
const ESCUDO_MS = 400;

/**
 * Se traga los clics que lleguen justo después de este, estén donde estén.
 * Escucha en `window` y en captura, así que funciona aunque el diálogo ya se
 * haya desmontado. Un clic de teclado (Enter/Espacio, `detail` 0) no trae
 * segundo clic detrás: no se protege.
 */
export function tragarClicsSiguientes(e?: { detail?: number } | null) {
  if (typeof window === 'undefined' || !e || !e.detail) return;
  const hasta = Date.now() + ESCUDO_MS;
  const tragar = (ev: Event) => {
    if (Date.now() > hasta) { quitar(); return; }
    ev.preventDefault();
    ev.stopPropagation();
  };
  function quitar() {
    window.removeEventListener('click', tragar, true);
    window.removeEventListener('dblclick', tragar, true);
  }
  window.addEventListener('click', tragar, true);
  window.addEventListener('dblclick', tragar, true);
  setTimeout(quitar, ESCUDO_MS);
}

export interface AccionDialogo {
  texto: ReactNode;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
  /** `submit` cuando el diálogo es un formulario (`as="form"`). */
  type?: 'button' | 'submit';
  disabled?: boolean;
  /** Azul por defecto; rojo si la acción borra. */
  tono?: 'primario' | 'peligro';
  className?: string;
}

const ANCHOS = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-lg',
  xl: 'sm:max-w-xl',
  '2xl': 'sm:max-w-2xl',
  '4xl': 'sm:max-w-4xl',
  '6xl': 'sm:max-w-6xl',
} as const;

export interface DialogoProps {
  open: boolean;
  /** Escape, el fondo y, si no se da `onCancelar`, «Cancelar» y la «×». */
  onClose?: () => void;
  titulo: ReactNode;
  /** La línea de debajo del título: qué se va a hacer o con quién. */
  ayuda?: ReactNode;
  children?: ReactNode;
  /** El botón de la acción, el último del pie. */
  accion?: AccionDialogo;
  /** Texto de «Cancelar»; `false` para no pintarlo. */
  cancelar?: ReactNode | false;
  /** Lo que hacen «Cancelar» y la «×» si no es `onClose` (recibe el evento). */
  onCancelar?: (e?: MouseEvent<HTMLButtonElement>) => void;
  /** Un pie entero a medida, en lugar de «Cancelar» y la acción. */
  pie?: ReactNode;
  /** Guardando: no se cierra por ningún lado y «Cancelar» se apaga. */
  bloqueado?: boolean;
  ancho?: keyof typeof ANCHOS;
  as?: 'div' | 'form';
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
  /** El foco entra en «Cancelar» (los de confirmar: lo seguro primero). */
  focoEnCancelar?: boolean;
  /** Sin la «×» de arriba (cuando el pie ya es la única salida que tiene sentido). */
  sinCerrar?: boolean;
  /** La capa (z-index) del diálogo; 80 por defecto, encima de menús y hojas. */
  capa?: string;
  /** Nombre accesible si el título no es texto. */
  etiqueta?: string;
  /**
   * Cuerpo libre: la cabecera queda fija con su raya y el cuerpo va sin relleno ni
   * desplazamiento propio, para los que llevan su propia barra y su tabla (el detalle
   * de una cifra). Por defecto, todo desliza junto y el pie queda a la vista.
   */
  cuerpoLibre?: boolean;
  className?: string;
  cuerpoClassName?: string;
}

export default function Dialogo({
  open, onClose, titulo, ayuda, children, accion, cancelar = 'Cancelar', onCancelar, pie,
  bloqueado = false, ancho = 'md', as = 'div', onSubmit, focoEnCancelar = false, sinCerrar = false,
  capa = 'z-[80]', etiqueta, cuerpoLibre = false, className, cuerpoClassName,
}: DialogoProps) {
  const ref = useRef<HTMLElement | null>(null);
  const tituloId = useId();
  const ayudaId = useId();
  const abiertoEn = useRef(0);
  const pulsadoEnFondo = useRef(false);
  useModalAccesible(ref, { open, onClose, bloqueado });
  useLayoutEffect(() => { if (open) abiertoEn.current = Date.now(); }, [open]);
  if (!open) return null;

  const salir = (e?: MouseEvent<HTMLButtonElement>) => {
    if (onCancelar) onCancelar(e);
    else if (!bloqueado) onClose?.();
  };
  const clicEnFondo = (e: MouseEvent<HTMLDivElement>) => {
    const vale = pulsadoEnFondo.current && e.target === e.currentTarget
      && Date.now() - abiertoEn.current >= FONDO_INACTIVO_MS;
    pulsadoEnFondo.current = false;
    if (vale && !bloqueado) { tragarClicsSiguientes(e); onClose?.(); }
  };

  const Caja = as as 'div';
  const propsDeCaja = (as === 'form' ? { onSubmit } : {}) as Record<string, unknown>;
  const BOTON_PIE = 'max-sm:h-10 max-sm:flex-1';
  const cabecera = (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <h2 id={tituloId} className="text-base font-semibold">{titulo}</h2>
        {ayuda && <div id={ayudaId} className="mt-1 text-sm text-muted-foreground">{ayuda}</div>}
      </div>
      {!sinCerrar && (
        <button type="button" onClick={salir} aria-label="Cerrar" title="Cerrar" disabled={bloqueado}
          className="-mr-2 -mt-1 grid h-8 w-8 flex-shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );

  return (
    <Portal>
      <div className={cn('fixed inset-0 !m-0 flex items-end justify-center sm:items-center sm:p-4', capa)}>
        <div className="fixed inset-0 !m-0 bg-black/40" aria-hidden="true"
          onPointerDown={(e) => { pulsadoEnFondo.current = e.target === e.currentTarget; }}
          onClick={clicEnFondo} />
        <Caja
          ref={ref as never}
          role="dialog"
          aria-modal="true"
          aria-labelledby={etiqueta ? undefined : tituloId}
          aria-label={etiqueta}
          aria-describedby={ayuda ? ayudaId : undefined}
          {...propsDeCaja}
          className={cn(
            'relative flex w-full flex-col bg-card text-card-foreground',
            // Móvil: hoja que sube desde abajo, a todo lo ancho, sobre la zona segura.
            'max-h-[92dvh] rounded-t-2xl border-t border-border pb-[env(safe-area-inset-bottom)]',
            'max-sm:animate-in max-sm:slide-in-from-bottom-8 max-sm:duration-200 motion-reduce:animate-none',
            // Tableta y PC: centrado, con su borde; la esquina y la sombra las pone index.css.
            'sm:max-h-[92vh] sm:rounded-2xl sm:border sm:pb-0',
            ANCHOS[ancho],
            className,
          )}
        >
          {cuerpoLibre ? (
            <>
              <div className="border-b border-border p-4 sm:px-6">{cabecera}</div>
              <div className={cn('flex min-h-0 flex-1 flex-col', cuerpoClassName)}>{children}</div>
            </>
          ) : (
            <div className={cn('min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-6', cuerpoClassName)}>
              {cabecera}
              {children}
            </div>
          )}
          {pie ?? ((accion || cancelar !== false) && (
            <div className="flex justify-end gap-2 border-t border-border px-4 py-3 sm:px-6">
              {cancelar !== false && (
                <Button type="button" variant="outline" onClick={salir} disabled={bloqueado}
                  data-autofocus={focoEnCancelar || undefined} className={BOTON_PIE}>
                  {cancelar}
                </Button>
              )}
              {accion && (
                <Button type={accion.type ?? 'button'} variant={accion.tono === 'peligro' ? 'destructive' : 'default'}
                  onClick={accion.onClick} disabled={accion.disabled} className={cn(BOTON_PIE, accion.className)}>
                  {accion.texto}
                </Button>
              )}
            </div>
          ))}
        </Caja>
      </div>
    </Portal>
  );
}

/** El pie a medida con la misma forma que el de la pieza (para diálogos con más de dos botones). */
export function PieDialogo({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap justify-end gap-2 border-t border-border px-4 py-3 sm:px-6 max-sm:[&>button]:h-10 max-sm:[&>button]:flex-1', className)}>
      {children}
    </div>
  );
}
