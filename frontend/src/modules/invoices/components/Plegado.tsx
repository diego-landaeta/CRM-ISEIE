import type { ReactNode } from 'react';
import { CaretRight } from '@phosphor-icons/react';

/** Lo que espera factura, plegado en una línea: qué es, cuántos y cuánto suma. */
export function Plegado({ titulo, cuantos, importe, testid, children }: {
  titulo: string; cuantos: number; importe: string; testid: string; children: ReactNode;
}) {
  return (
    <details data-testid={testid} className="group border-b border-border">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2 text-sm hover:bg-muted/50 lg:px-6 [&::-webkit-details-marker]:hidden">
        <CaretRight size={14} aria-hidden="true" className="shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
        <span className="font-medium">{titulo}</span>
        <span className="tabular-nums text-muted-foreground">{cuantos}</span>
        <span className="ml-auto whitespace-nowrap font-medium tabular-nums">{importe}</span>
      </summary>
      <div className="max-h-80 overflow-y-auto pb-1">{children}</div>
    </details>
  );
}

export function FilaPendiente({ nombre, detalle, importe, children }: {
  nombre: string; detalle: string; importe: string; children?: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-4 py-2 text-sm lg:px-6">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{nombre}</p>
        <p className="truncate text-xs text-muted-foreground" title={detalle}>{detalle}</p>
      </div>
      <span className="whitespace-nowrap font-medium tabular-nums">{importe}</span>
      {children && <div className="flex justify-end max-sm:basis-full sm:min-w-28">{children}</div>}
    </li>
  );
}
