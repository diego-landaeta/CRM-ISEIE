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
 * Sigue la maqueta: buscador ancho, los desplegables que más se usan, y a la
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
  /** Con dos desplegables y un `extra` que cabe al lado (las fechas): todo en una fila. */
  enUnaFila?: boolean;
}

// Rediseño #1441: campos de 32 px, como los botones.
const CAMPO = 'h-8 rounded-md border border-border bg-card px-2.5 text-[13px] text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/20';
const BOTON = 'inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 text-[13px] font-medium text-foreground hover:bg-muted';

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
  enUnaFila = false,
}: Props) {
  // Las rejillas van ESCRITAS, no construidas: Tailwind lee el código fuente
  // tal cual, así que una clase montada con una plantilla —
  // `xl:grid-cols-[${x}]`— no llega nunca a compilarse y la fila sale a partes
  // iguales. Ya me pasó una vez y no se ve hasta que lo miras en pantalla.
  const REJILLA = enUnaFila ? 'xl:grid-cols-[minmax(180px,1fr)_150px_140px_auto]' : [
    'xl:grid-cols-[minmax(200px,1fr)_auto]',
    'xl:grid-cols-[minmax(200px,1fr)_170px_auto]',
    'xl:grid-cols-[minmax(200px,1fr)_170px_170px_auto]',
    'xl:grid-cols-[minmax(200px,1fr)_170px_170px_170px_auto]',
  ][Math.min(desplegables.length, 3)];

  return (
    // Rediseño #1441: sin recuadro; la fila va sobre la página, como el resto de la barra.
    <div className={cn('space-y-2', className)}>
      <div>
        {/* items-start: si los botones bajan de línea, la lupa no se descuelga del buscador. */}
        {/* En el móvil, el buscador a lo ancho y lo demás en una tira que se desliza:
            uno por línea se comían media pantalla. */}
        <div className={cn('flex flex-wrap items-start gap-2 xl:grid', REJILLA)}>
          <label className="relative min-w-48 flex-1 max-sm:basis-full xl:min-w-0">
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
              className={cn(CAMPO, 'min-w-0')}
            >
              {d.opciones.map((o) => (
                <option key={o.value || o.label} value={o.value}>{o.label}</option>
              ))}
            </select>
          ))}

          {/* flex-wrap: con tres desplegables y un `extra` (Soporte, como admin) la fila
              no cabía a 1280 px con el menú abierto y la página se salía 82 px (QA, 07/12). */}
          <div className={cn('flex items-center gap-1.5 empty:hidden max-sm:gap-2 sm:flex-wrap sm:justify-end', extra && !enUnaFila && 'xl:col-span-full')}>
            {extra}
            {onLimpiar && hayFiltros && (
              <button
                type="button"
                onClick={onLimpiar}
                aria-label="Limpiar"
                title="Limpiar los filtros"
                className={BOTON}
              >
                <Broom size={14} />
                <span className={enUnaFila ? 'xl:hidden' : undefined}>Limpiar</span>
              </button>
            )}
            {onActualizar && (
              <button
                type="button"
                onClick={onActualizar}
                aria-label={nuevos > 0 ? `Actualizar. Han entrado ${nuevos}` : 'Actualizar'}
                className={cn(BOTON, 'relative')}
              >
                <ArrowClockwise size={14} className={actualizando ? 'animate-spin' : undefined} />
                Actualizar
                {nuevos > 0 && (
                  <span className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-success px-1 text-[10px] font-medium text-success-foreground">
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
