import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

/**
 * Pestañas dentro de una pantalla (las de la ficha: Todo, Notas, Pagos…). Las que
 * cambian de ruta son `SubNav`; las dos tienen la misma medida: letra de 14, 12 px
 * arriba y abajo, 10 a los lados, y la elegida subrayada en el color del texto.
 *
 * `recorrido` pone el ancla del recorrido guiado en la pestaña: lo que hay dentro no
 * se ve hasta abrirla, pero la pestaña sí.
 */
export interface Pestana<K extends string> {
  clave: K;
  texto: string;
  cuenta?: number | null;
  recorrido?: string;
}

export default function Pestanas<K extends string>({ pestanas, activa, onCambiar, etiqueta, className }: {
  pestanas: Pestana<K>[];
  activa: K;
  onCambiar: (k: K) => void;
  etiqueta: string;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={etiqueta} className={cn('flex gap-0.5 overflow-x-auto overflow-y-hidden border-b border-border', className)}>
      {pestanas.map((p) => {
        const on = p.clave === activa;
        return (
          <button
            key={p.clave}
            type="button"
            role="tab"
            aria-selected={on}
            data-recorrido={p.recorrido}
            onClick={() => onCambiar(p.clave)}
            className={cn(
              '-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              on ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {p.texto}
            {p.cuenta ? <span className="font-medium text-tenue">{p.cuenta}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function PanelPestana({ children, className }: { children: ReactNode; className?: string }) {
  return <div role="tabpanel" className={className}>{children}</div>;
}
