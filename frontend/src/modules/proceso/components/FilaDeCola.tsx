/*
  Una persona de la cola, en dos líneas (#1030).

  La fila llevaba nueve datos —paso, seguimiento, fecha, estado, canales, curso,
  gestora, contactos y la nota— y no se leía ninguno. Aquí va lo que hace falta
  para elegir a quién llamar: quién es, qué toca, desde cuándo y de quién es. Lo
  demás está en la ventana que abre la fila (PanelDeCola).

  En el móvil, lo que toca ocupa el ancho entero (hasta dos líneas) y debajo va de
  quién es: en dos mitades se cortaban las dos cosas.
*/
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

export default function FilaDeCola({ nombre, detalle, cuando, urgente = false, aviso = false, dia, gestora, campus, estado, apilada = false, className, onAbrir }: {
  nombre: string | null;
  /** Qué toca: el paso y la formación. */
  detalle?: string | null;
  cuando?: string;
  urgente?: boolean;
  /** En ámbar: hay que mirarlo, sin llegar tarde a nada. */
  aviso?: boolean;
  /** El día exacto, al pasar el ratón por «Hace 3 días». */
  dia?: string;
  /** De quién es: destacada, que se lea claramente (Diego, 24/09). */
  gestora?: string | null;
  /** Solo si la lista mezcla campus. */
  campus?: string | null;
  /** Junto al nombre: en qué estado está. */
  estado?: ReactNode;
  /** En el móvil, el «cuándo» debajo del nombre: para textos largos. */
  apilada?: boolean;
  className?: string;
  onAbrir: () => void;
}) {
  const quien = [gestora, campus].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      onClick={onAbrir}
      className={cn('grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-0.5 px-4 py-2.5 text-left transition-colors hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:px-6', className)}
    >
      <span className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5', (!cuando || apilada) && 'col-span-2', cuando && 'sm:col-span-1')}>
        <span className="min-w-0 truncate text-sm font-medium">{nombre || 'Sin nombre'}</span>
        {estado}
      </span>
      {cuando && (
        <span title={dia || undefined} className={cn('text-xs font-medium tabular-nums', apilada ? 'col-span-2 sm:col-span-1 sm:text-right' : 'text-right',
          urgente ? 'text-destructive' : aviso ? 'text-warning-soft-foreground' : 'text-muted-foreground')}>
          {cuando}
        </span>
      )}
      {detalle && (
        <span className={cn('col-span-2 line-clamp-2 text-xs text-muted-foreground sm:line-clamp-1', quien && 'sm:col-span-1')} title={detalle}>{detalle}</span>
      )}
      {quien && (
        <span className={cn('col-span-2 truncate text-xs text-muted-foreground', detalle && 'sm:col-span-1 sm:max-w-80 sm:text-right')} title={quien}>
          {gestora && <span className="font-medium text-foreground">{gestora}</span>}
          {gestora && campus && ' · '}
          {campus}
        </span>
      )}
    </button>
  );
}
