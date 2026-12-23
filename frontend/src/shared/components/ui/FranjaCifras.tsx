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

export type TonoCifra = 'neutro' | 'aviso' | 'peligro' | 'bien';

// El tono va en la cifra, nunca en una caja: rojo lo vencido, ámbar lo que avisa,
// verde lo cobrado. El resto, sin color.
const TONOS: Record<TonoCifra, string> = {
  neutro: '',
  aviso: 'text-warning',
  peligro: 'text-destructive',
  bien: 'text-success',
};

/**
 * LA cifra del CRM. `Cifra` y `KpiCard` la pintan por dentro: una sola forma
 * de enseñar un número en todas las pantallas (pasada 2, G1).
 * Con `onClick` es un botón de verdad (filtra o lleva a otra pantalla); sin él,
 * no lo finge.
 */
export function CifraFranja({ titulo, cifra, detalle, ayuda, tono = 'neutro', onClick, activo, className }: {
  /** Texto, o texto con su ayuda del glosario (p. ej. `<MetricLabel>`). */
  titulo: ReactNode;
  cifra: ReactNode;
  detalle?: ReactNode;
  /** Al pasar el ratón: de dónde sale la cifra. */
  ayuda?: string;
  tono?: TonoCifra;
  onClick?: () => void;
  /** Con `onClick`: la cifra es el filtro puesto. */
  activo?: boolean;
  className?: string;
}) {
  const Elemento = onClick ? 'button' : 'div';
  return (
    <Elemento
      {...(onClick ? { type: 'button' as const, onClick } : {})}
      {...(onClick && activo !== undefined ? { 'aria-pressed': activo } : {})}
      className={cn(
        'block min-w-0 px-4 py-3.5 text-left lg:px-6',
        onClick && 'transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        activo && 'bg-muted/60',
        className,
      )}
      title={ayuda}
    >
      <span className="block truncate text-[12.5px] text-muted-foreground">{titulo}</span>
      <span className={cn('mt-0.5 block text-xl font-semibold tabular-nums leading-[1.45] tracking-[-0.01em] [overflow-wrap:anywhere]', TONOS[tono])}>{cifra}</span>
      {detalle != null && <span className="block truncate text-xs text-tenue">{detalle}</span>}
    </Elemento>
  );
}
