/**
 * Una tabla que en el móvil se lee como lista (rediseño #1441): arriba el nombre y el
 * importe, debajo lo demás en gris y, al final, sus botones. Sin deslizar de lado, que
 * escondía el importe y el estado detrás del nombre. En el PC no cambia nada.
 *
 *   <div className={APILADA}><Tabla>… <Td className={cn(MOVIL.nombre, …)}>
 */
export const APILADA = 'max-sm:!overflow-visible max-sm:[&_table]:block max-sm:[&_thead]:hidden max-sm:[&_tbody]:block '
  + 'max-sm:[&_tr]:flex max-sm:[&_tr]:flex-wrap max-sm:[&_tr]:items-center max-sm:[&_tr]:gap-x-3 max-sm:[&_tr]:gap-y-1.5 '
  + 'max-sm:[&_tr]:border-b max-sm:[&_tr]:border-border/60 max-sm:[&_tr]:px-4 max-sm:[&_tr]:py-3 '
  + 'max-sm:[&_td]:order-3 max-sm:[&_td]:block max-sm:[&_td]:h-auto max-sm:[&_td]:border-0 max-sm:[&_td]:!p-0';

export const MOVIL = {
  /** El primer dato: ocupa la línea junto con el importe. */
  nombre: 'max-sm:!order-1 max-sm:min-w-0 max-sm:flex-1 max-sm:basis-[calc(100%-10rem)]',
  /** El importe, arriba a la derecha. */
  cifra: 'max-sm:!order-2 max-sm:min-w-28 max-sm:text-right max-sm:font-semibold',
  /** La casilla de marcar, delante del nombre. */
  casilla: 'max-sm:!order-none',
  /** Un dato de la segunda línea. */
  dato: 'max-sm:text-xs max-sm:text-muted-foreground',
  /** Lo que en el móvil sobra. */
  fuera: 'max-sm:!hidden',
  /** Los botones de la fila. */
  acciones: 'max-sm:!order-4 max-sm:ml-auto',
};
