import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

/**
 * FRANJA DE CIFRAS (rediseño #1441): la fila de cifras de debajo de la cabecera
 * o de las pestañas, de borde a borde. Cada cifra con su nombre, el número y una
 * línea que dice qué cuenta. Las mismas medidas que la de «Hoy»: 14 px arriba y
 * abajo, 24 a los lados; nombre de 12,5 en gris, número de 20 en seminegrita y
 * detalle de 12 en gris tenue. Separadas por una línea fina, sin tarjetas.
 *
 *   <FranjaCifras etiqueta="Los impagos">
 *     <CifraFranja titulo="Vencen hoy" cifra="240 €" detalle="2 personas" />
 *   </FranjaCifras>
 *
 * En el móvil, de dos en dos; la última sola ocupa la fila entera.
 */
export function FranjaCifras({ etiqueta, recorrido, className, children }: {
  etiqueta: string;
  recorrido?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={etiqueta}
      data-recorrido={recorrido}
      className={cn(
        'grid grid-cols-2 border-b border-border bg-card [&>*]:border-border/60',
        'max-lg:[&>*]:border-b max-lg:[&>*:nth-child(odd)]:border-r max-lg:[&>*:last-child:nth-child(odd)]:col-span-2 max-lg:[&>*:last-child:nth-child(odd)]:border-r-0',
        'lg:flex lg:[&>*+*]:border-l lg:[&>*]:flex-1',
        className,
      )}
    >
      {children}
    </section>
  );
}

export function CifraFranja({ titulo, cifra, detalle, ayuda }: {
  /** Texto, o texto con su ayuda del glosario (p. ej. `<MetricLabel>`). */
  titulo: ReactNode;
  cifra: ReactNode;
  detalle?: ReactNode;
  /** Al pasar el ratón: de dónde sale la cifra. */
  ayuda?: string;
}) {
  return (
    <div className="min-w-0 px-4 py-3.5 lg:px-6" title={ayuda}>
      <p className="truncate text-[12.5px] text-muted-foreground">{titulo}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums leading-[1.45] tracking-[-0.01em]">{cifra}</p>
      {detalle != null && <p className="truncate text-xs text-tenue">{detalle}</p>}
    </div>
  );
}
