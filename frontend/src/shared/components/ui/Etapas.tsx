import { Check } from '@phosphor-icons/react';
import { cn } from '@/shared/lib/utils';

/**
 * ETAPAS: por dónde va una persona o una venta, de un vistazo. Debajo de la cabecera de
 * su ficha, de borde a borde: un círculo por etapa (con su marca si está hecha), el nombre
 * y una línea con el dato. La primera sin terminar es la de «ahora»; si tiene un
 * problema (una cuota vencida), su círculo sale en rojo.
 *
 *   <Etapas etapas={[{ nombre: 'Venta', detalle: '14 sept · 1.800 €', hecha: true }, …]} />
 */
export interface Etapa { nombre: string; detalle: string; hecha: boolean; problema?: boolean }

export default function Etapas({ etapas, etiqueta = 'Por dónde va' }: { etapas: Etapa[]; etiqueta?: string }) {
  const ahora = etapas.findIndex((e) => !e.hecha);
  return (
    <ol aria-label={etiqueta} className="relative flex overflow-x-auto border-b border-border px-4 py-3.5 max-lg:sin-barra lg:px-6">
      {etapas.map((e, i) => {
        const esAhora = i === ahora;
        return (
          <li key={e.nombre} aria-current={esAhora ? 'step' : undefined} className="flex min-w-[150px] flex-1 items-center gap-2.5 text-[13px]">
            <span
              className={cn(
                'grid h-5 w-5 flex-none place-items-center rounded-full border-[1.5px] border-border bg-card',
                e.hecha && 'border-foreground bg-foreground text-background',
                esAhora && e.problema && 'border-destructive shadow-[0_0_0_3px_hsl(var(--destructive-soft))]',
                esAhora && !e.problema && 'border-foreground',
              )}
              aria-hidden="true"
            >
              {e.hecha && <Check size={12} weight="bold" />}
            </span>
            <div className="min-w-0">
              <div className="font-medium">{e.nombre}<span className="sr-only">{e.hecha ? ' (hecho)' : esAhora ? ' (ahora)' : ''}</span></div>
              <div className="truncate text-xs text-tenue">{e.detalle}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
