import { useEffect, useId, useLayoutEffect, useRef, useState, CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { CaretDown, Check } from '@phosphor-icons/react';
import { cn } from '@/shared/lib/utils';

/** `disabled`: se ve en la lista pero no se puede elegir (un rol que no puedes dar, por ejemplo). */
export type SelectOption<T> = { value: T; label: string; disabled?: boolean };

interface SelectProps<T> {
  value: T;
  onChange: (value: T) => void;
  options: SelectOption<T>[];
  size?: 'sm' | 'md';
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  /** El `id` del botón, para que la etiqueta de un `Field` (`htmlFor`) lo enfoque. */
  id?: string;
}

export default function Select<T>({
  value,
  onChange,
  options,
  size = 'md',
  placeholder,
  ariaLabel,
  disabled,
  className,
  id,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState<number>(-1);
  // En una fila que desliza (`.fila-desliza`) la lista se cortaría con la fila: va fija
  // a la pantalla, bajo su botón, y se cierra al deslizar.
  const [fija, setFija] = useState<CSSProperties | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const selected = options.find((o) => Object.is(o.value, value));

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (btnRef.current?.contains(e.target as Node)) return;
      if (listRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    }
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const idx = options.findIndex((o) => Object.is(o.value, value));
    setHighlighted(idx >= 0 ? idx : 0);
    // Sin mover la página: dentro de una fila que desliza, enfocar la movía y se cerraba sola.
    listRef.current?.focus({ preventScroll: true });
  }, [open, options, value]);

  useEffect(() => {
    if (!open || highlighted < 0) return;
    const el = listRef.current?.querySelectorAll('[role="option"]')[highlighted] as HTMLElement | undefined;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [open, highlighted]);

  useLayoutEffect(() => {
    const fila = open ? btnRef.current?.closest('.fila-desliza') : null;
    if (!fila || getComputedStyle(fila).overflowX !== 'auto') { setFija(null); return undefined; }
    const r = btnRef.current!.getBoundingClientRect();
    const ancho = Math.min(Math.max(r.width, 200), window.innerWidth - 24);
    const izquierda = Math.max(12, Math.min(r.left, window.innerWidth - ancho - 12));
    const abajo = window.innerHeight - r.bottom;
    setFija({
      position: 'fixed', left: izquierda, right: 'auto', width: ancho,
      ...(abajo < 260 && r.top > abajo ? { top: 'auto', bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
    });
    const cerrar = (e: Event) => { if (!listRef.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('scroll', cerrar, true);
    window.addEventListener('resize', cerrar);
    return () => { window.removeEventListener('scroll', cerrar, true); window.removeEventListener('resize', cerrar); };
  }, [open]);

  function commit(idx: number) {
    const opt = options[idx];
    if (opt?.disabled) return;
    if (opt) onChange(opt.value);
    setOpen(false);
    btnRef.current?.focus();
  }

  function onButtonKey(e: ReactKeyboardEvent) {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setOpen(true);
    }
  }

  // Como el desplegable del navegador: una letra salta a la siguiente opción
  // que empieza por ella (sin mirar tildes ni mayúsculas). En listas largas
  // —el catálogo, las facturas, los campus— es como se elige con el teclado.
  function saltarPorLetra(letra: string): void {
    const plano = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const l = plano(letra);
    const n = options.length;
    for (let paso = 1; paso <= n; paso++) {
      const i = ((highlighted < 0 ? -1 : highlighted) + paso) % n;
      if (plano(options[i].label.replace(/^[^\p{L}\p{N}]+/u, '')).startsWith(l)) { setHighlighted(i); return; }
    }
  }

  function onListKey(e: ReactKeyboardEvent) {
    if (e.key.length === 1 && /[\p{L}\p{N}]/u.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      saltarPorLetra(e.key);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlighted((h) => Math.min(h + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlighted((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlighted >= 0) commit(highlighted);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setHighlighted(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setHighlighted(options.length - 1);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  const triggerCls =
    size === 'sm'
      ? 'h-8 px-2.5 text-sm gap-1.5'
      : 'h-8 px-2.5 text-sm gap-2';
  const itemCls =
    size === 'sm' ? 'px-2.5 py-1 text-sm' : 'px-2.5 py-1.5 text-sm';

  return (
    <div className={cn('relative', className)}>
      <button
        ref={btnRef}
        id={id}
        type="button"
        role="combobox"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={onButtonKey}
        aria-haspopup="listbox"
        aria-expanded={open ? 'true' : 'false'}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        className={cn(
          // El mismo fondo, borde y esquinas que `inputClass` (#106): al lado de una
          // casilla de texto, el desplegable salía casi blanco y más redondeado,
          // y dos campos de la misma fila no se veían iguales.
          'w-full flex items-center rounded-[7px] border border-border bg-card text-foreground transition-colors',
          'focus:outline-none focus:ring-2 focus:ring-ring/40 focus:border-primary',
          'hover:bg-muted/40 disabled:opacity-50 disabled:cursor-not-allowed',
          triggerCls,
        )}
      >
        <span className={cn('flex-1 truncate text-left', !selected && 'text-muted-foreground')}>
          {selected?.label ?? placeholder ?? ''}
        </span>
        <CaretDown
          size={size === 'sm' ? 10 : 12}
          weight="bold"
          className={cn('text-muted-foreground transition-transform flex-shrink-0', open && 'rotate-180')}
        />
      </button>

      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          tabIndex={-1}
          onKeyDown={onListKey}
          style={fija ?? undefined}
          className="absolute left-0 right-0 top-[calc(100%+4px)] z-[60] overflow-y-auto max-h-60 rounded-lg border border-border bg-card shadow-2xl py-1 outline-none animate-in fade-in zoom-in-95 slide-in-from-top-1 duration-150"
        >
          {options.map((opt, idx) => {
            const isSelected = Object.is(opt.value, value);
            const isHigh = idx === highlighted;
            return (
              <li
                key={String(opt.value) + ':' + idx}
                role="option"
                aria-selected={isSelected ? 'true' : 'false'}
                aria-disabled={opt.disabled ? 'true' : undefined}
                // onMouseMove y no onMouseEnter: al saltar con una letra la lista se
                // desplaza, pasa por debajo del ratón quieto y «entraba» en otra opción,
                // que pisaba la elegida con el teclado (visto en la prueba a mano, #106).
                onMouseMove={() => { if (highlighted !== idx) setHighlighted(idx); }}
                onMouseDown={(e) => {
                  e.preventDefault();
                  commit(idx);
                }}
                className={cn(
                  'flex items-center gap-2 cursor-pointer transition-colors',
                  itemCls,
                  isHigh ? 'bg-secondary text-foreground' : 'text-foreground/90',
                  isSelected && 'font-semibold',
                  opt.disabled && 'opacity-50 cursor-not-allowed',
                )}
              >
                <span className="flex-1 truncate">{opt.label}</span>
                {isSelected && <Check size={size === 'sm' ? 10 : 12} weight="bold" className="text-primary flex-shrink-0" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
