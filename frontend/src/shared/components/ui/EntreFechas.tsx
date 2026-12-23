import { cn } from '@/shared/lib/utils';

/**
 * Las dos fechas de un filtro en un solo campo: «desde – hasta».
 *
 * Cada pantalla ponía dos campos sueltos con su etiqueta, y al estrecharse la fila el
 * segundo se quedaba solo en la línea de abajo, con el guion colgando. Aquí van dentro del
 * mismo recuadro y no se separan nunca.
 */
export default function EntreFechas({
  desde, hasta, onDesde, onHasta,
  nombreDesde = 'Desde', nombreHasta = 'Hasta',
  idDesde, idHasta, acotar = false, maximo, className,
}: {
  desde: string;
  hasta: string;
  onDesde: (dia: string) => void;
  onHasta: (dia: string) => void;
  /** Lo que lee el lector de pantalla y sale al pasar el ratón. */
  nombreDesde?: string;
  nombreHasta?: string;
  idDesde?: string;
  idHasta?: string;
  /** El calendario de cada una no deja pasarse de la otra. */
  acotar?: boolean;
  /** Último día que se puede elegir en «hasta». */
  maximo?: string;
  className?: string;
}) {
  const campo = 'h-full w-[7.25rem] min-w-0 bg-transparent px-0 text-sm tabular-nums text-foreground outline-none dark:[color-scheme:dark]';
  return (
    <span className={cn(
      'inline-flex h-8 flex-none items-center gap-1 whitespace-nowrap rounded-[7px] border border-border bg-card px-2 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20',
      className,
    )}>
      <input type="date" id={idDesde} aria-label={nombreDesde} title={nombreDesde} value={desde}
        max={acotar ? hasta || undefined : undefined}
        onChange={(e) => onDesde(e.target.value)} className={campo} />
      <span aria-hidden="true" className="text-sm text-muted-foreground">–</span>
      <input type="date" id={idHasta} aria-label={nombreHasta} title={nombreHasta} value={hasta}
        min={acotar ? desde || undefined : undefined} max={maximo}
        onChange={(e) => onHasta(e.target.value)} className={campo} />
    </span>
  );
}
