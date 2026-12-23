import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

/**
 * CONMUTADOR (rediseño #1441, pasada 2). Dos o tres vistas de lo mismo (Lista y
 * Calendario, Mes y Año…): un grupo con borde y lo elegido en gris marcado, no en
 * el azul de la acción principal. El azul queda para el botón que más se usa.
 *
 *   <Segmentado etiqueta="Vista" valor={vista} onCambiar={setVista}
 *     opciones={[{ clave: 'lista', texto: 'Lista' }, { clave: 'mes', texto: 'Mes' }]} />
 *
 * Para un botón suelto que se queda puesto (un periodo, una página), `tonoElegido`.
 */
export const ELEGIDO = 'bg-muted text-foreground font-semibold';
export const SIN_ELEGIR = 'bg-card text-muted-foreground font-medium hover:bg-muted hover:text-foreground';

/** Las clases de un botón que se queda puesto: gris marcado si está elegido. */
export function tonoElegido(elegido: boolean) {
  return elegido ? ELEGIDO : SIN_ELEGIR;
}

export interface OpcionSegmentado<K extends string> {
  clave: K;
  texto: ReactNode;
  icono?: ReactNode;
  title?: string;
}

export default function Segmentado<K extends string>({
  opciones, valor, onCambiar, etiqueta, className, alto = 'h-8', soloIconoEnMovil = false, recorrido,
}: {
  opciones: OpcionSegmentado<K>[];
  valor: K;
  onCambiar: (k: K) => void;
  etiqueta: string;
  className?: string;
  /** El alto de los botones: 32 px, como el resto de la fila. */
  alto?: 'h-7' | 'h-8' | 'h-9';
  /** En el móvil, solo el icono (el texto queda para lectores de pantalla y al pasar
   *  el ratón): para que la cabecera quepa en una línea junto al título. */
  soloIconoEnMovil?: boolean;
  /** El ancla del recorrido guiado en el grupo. */
  recorrido?: string;
}) {
  return (
    <div role="group" aria-label={etiqueta} data-recorrido={recorrido} className={cn('inline-flex flex-none overflow-hidden rounded-[7px] border border-border', className)}>
      {opciones.map((o, i) => {
        const on = o.clave === valor;
        return (
          <button
            key={o.clave}
            type="button"
            aria-pressed={on}
            title={o.title ?? (soloIconoEnMovil && typeof o.texto === 'string' ? o.texto : undefined)}
            onClick={() => onCambiar(o.clave)}
            className={cn(
              'inline-flex items-center gap-1.5 whitespace-nowrap px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              alto,
              soloIconoEnMovil && o.icono && 'max-sm:px-2.5',
              i > 0 && 'border-l border-border',
              tonoElegido(on),
            )}
          >
            {o.icono}
            {soloIconoEnMovil && o.icono ? <span className="max-sm:sr-only">{o.texto}</span> : o.texto}
          </button>
        );
      })}
    </div>
  );
}
