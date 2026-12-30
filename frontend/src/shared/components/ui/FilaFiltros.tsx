import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

/**
 * La fila de filtros de una pantalla. En el escritorio, todo en una línea. En el
 * móvil, el buscador a lo ancho y debajo los demás en una tira que se desliza con el
 * dedo: apilados ocupaban tres y cuatro líneas y empujaban la lista fuera de la vista.
 *
 * Los filtros siguen todos a la vista, sin un botón que los esconda.
 *
 * Dentro van `<select>`, casillas y botones. Lo que abra un panel propio (no nativo)
 * no: la tira lo recortaría.
 */

/** Las clases de la tira, para quien monta su fila a mano (`BarraFiltros`). `relative`: los textos
    ocultos para lectores van en absoluto y, sin él, se salían de la tira y ensanchaban la página. */
export const TIRA_FILTROS = 'max-sm:relative max-sm:-mx-4 max-sm:flex max-sm:w-[calc(100%+2rem)] max-sm:items-center max-sm:px-4 max-sm:gap-2 max-sm:overflow-x-auto max-sm:overscroll-x-contain max-sm:sin-barra '
  + 'max-sm:[&>*]:flex-none max-sm:[&_select]:w-auto max-sm:[&_select]:max-w-[62vw] max-sm:[&_select]:flex-none max-sm:[&_input]:flex-none '
  // En el PC, los desplegables encogen antes de bajar de línea.
  + 'sm:[&>select]:min-w-0 sm:[&>select]:max-w-[11rem]';

export default function FilaFiltros({ buscador, children, etiqueta, recorrido, className, testId }: {
  /** El campo de buscar, si la pantalla tiene. */
  buscador?: ReactNode;
  children: ReactNode;
  etiqueta?: string;
  recorrido?: string;
  className?: string;
  testId?: string;
}) {
  return (
    <div
      {...(etiqueta ? { role: 'group', 'aria-label': etiqueta } : {})}
      data-recorrido={recorrido}
      data-testid={testId}
      className={cn('flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2.5 lg:px-6', className)}
    >
      {buscador}
      <div className={cn('sm:contents', TIRA_FILTROS)}>{children}</div>
    </div>
  );
}
