import type { ReactNode } from 'react';
import { MagnifyingGlass, Broom, ArrowClockwise } from '@phosphor-icons/react';
import { cn } from '@/shared/lib/utils';
import { TIRA_FILTROS } from './FilaFiltros';

/**
 * La barra de filtros de una pantalla: una fila, a la vista.
 *
 * Antes cada pantalla resolvía esto a su manera, y la de Prospectos lo metía
 * todo dentro de un desplegable «Filtros»: para saber si había algo filtrado
 * había que abrirlo. Un filtro escondido es un filtro que se olvida puesto, y
 * entonces la pantalla miente sin avisar.
 *
 * Sigue la propuesta: buscador ancho, los desplegables que más se usan, y a la
 * derecha limpiar y actualizar. Lo que no cabe va detrás de `extra` — pero lo
 * que cabe, se ve.
 */

export interface OpcionFiltro {
  value: string;
  label: string;
}

export interface Desplegable {
  /** Para el `aria-label`: el desplegable no lleva etiqueta visible. */
  nombre: string;
  valor: string;
  onChange: (v: string) => void;
  opciones: OpcionFiltro[];
}

interface Props {
  busqueda: string;
  onBusqueda: (v: string) => void;
  placeholder?: string;
  /** Hasta tres: más no caben en una fila sin que se aprieten. */
  desplegables?: Desplegable[];
  /** Se pinta antes de los botones: filtros que no son un desplegable. */
  extra?: ReactNode;
  /** Solo aparece si hay algo que limpiar. */
  onLimpiar?: () => void;
  hayFiltros?: boolean;
  onActualizar?: () => void;
  actualizando?: boolean;
  /**
   * Cuantos han entrado desde la ultima vez, si la pantalla lo sabe.
   *
   * Antes esto vivia en un boton «Refrescar» aparte, arriba: dos botones de
   * recargar en la misma pantalla, que es lo que Diego marco (#125). El aviso
   * no se pierde —es lo unico que aquel hacia de mas—, se muda aqui.

   */

  nuevos?: number;
  /** Píldoras de lo que está filtrado ahora mismo, debajo de la fila. */
  activos?: ReactNode;
  className?: string;
}

// Rediseño #1441: campos de 32 px, como los botones.
const CAMPO = 'h-8 rounded-md border border-border bg-card px-2.5 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/20';
const BOTON = 'inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-sm font-medium text-foreground hover:bg-muted';

export default function BarraFiltros({
  busqueda,
  onBusqueda,
  placeholder = 'Buscar…',
  desplegables = [],
  extra = null,
  onLimpiar,
  hayFiltros = false,
  onActualizar,
  actualizando = false,
  nuevos = 0,
  activos = null,
  className,
}: Props) {
  return (
    // Rediseño #1441: sin recuadro; la fila va sobre la página, como el resto de la barra.
    <div className={cn('space-y-2', className)}>
      <div>
        {/* Una sola línea: el buscador y los desplegables parten de un ancho corto y crecen
            hasta llenar la fila. Primero encogen, y solo si aun así no caben baja el último.
            Con anchos fijos, a 1280 px los botones caían solos a una segunda fila. */}
        {/* En el móvil, el buscador a lo ancho y lo demás en una tira que se desliza:
            uno por línea se comían media pantalla. */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-0 flex-[3_1_11rem] max-sm:basis-full">
            <span className="sr-only">{placeholder}</span>
            <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            {/* Sin el autocompletado del navegador: Edge ofrecía aquí el correo guardado
                de quien está usando el CRM, porque el texto dice «email». */}
            <input
              autoComplete="off"
              value={busqueda}
              onChange={(e) => onBusqueda(e.target.value)}
              placeholder={placeholder}
              className={cn(CAMPO, 'w-full pl-8 pr-3')}
            />
          </label>

          <div className={cn('empty:hidden sm:contents', TIRA_FILTROS)}>
          {desplegables.map((d) => (
            <select
              key={d.nombre}
              aria-label={d.nombre}
              value={d.valor}
              onChange={(e) => d.onChange(e.target.value)}
              className={cn(CAMPO, 'min-w-0 sm:max-w-[11rem] sm:flex-[1_1_7rem]')}
            >
              {d.opciones.map((o) => (
                <option key={o.value || o.label} value={o.value}>{o.label}</option>
              ))}
            </select>
          ))}

          <div className="flex items-center gap-1.5 empty:hidden max-sm:gap-2 sm:contents">
            {extra}
            {onLimpiar && hayFiltros && (
              <button
                type="button"
                onClick={onLimpiar}
                aria-label="Limpiar"
                title="Limpiar los filtros"
                className={cn(BOTON, 'w-8 flex-none justify-center px-0')}
              >
                <Broom size={14} />
                <span className="sr-only">Limpiar</span>
              </button>
            )}
            {onActualizar && (
              <button
                type="button"
                onClick={onActualizar}
                aria-label={nuevos > 0 ? `Actualizar. Han entrado ${nuevos}` : 'Actualizar'}
                title="Actualizar"
                className={cn(BOTON, 'relative w-8 flex-none justify-center px-0')}
              >
                <ArrowClockwise size={14} className={actualizando ? 'animate-spin' : undefined} />
                <span className="sr-only">Actualizar</span>
                {nuevos > 0 && (
                  <span className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-success px-1 text-[11px] font-medium text-success-foreground">
                    {nuevos > 9 ? '9+' : nuevos}
                  </span>
                )}
              </button>
            )}
          </div>
          </div>
        </div>
      </div>

      {activos && <div className="flex flex-wrap items-center gap-1.5">{activos}</div>}
    </div>
  );
}
