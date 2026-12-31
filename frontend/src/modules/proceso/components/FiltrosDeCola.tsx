/*
  Los filtros de «Toda la cola» y del repaso de fin de mes (#1030), en una fila: el
  buscador, el paso y un botón «Filtros» con la formación, el estado y las fechas
  dentro. El repaso no lleva ni paso ni fechas.

  Ninguno se esconde estando puesto: sale como etiqueta, con su «×», y el botón
  dice cuántos hay. Todos los hace el SERVIDOR salvo el paso, que cuenta y recorta
  lo que hay en la página.
*/
import { useId, useState, type ReactNode } from 'react';
import { MagnifyingGlass, SlidersHorizontal } from '@phosphor-icons/react';
import Chip from '@/shared/components/ui/Chip';
import EntreFechas from '@/shared/components/ui/EntreFechas';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import { STATUS_LABELS } from '@/shared/components/ui/StatusBadge';
import type { FormacionDeLaLista } from '../api/agenda.api';
import type { GrupoDePaso } from '../lib/cola';
import { diaCorto } from '../lib/cuandoToca';

/**
 * Los estados que puede tener alguien en la cola. Quien compró o dijo que no ya no
 * está: ofrecerlos sería ofrecer dos listas que siempre salen vacías.
 */
const ESTADOS_DE_LA_COLA = ['nuevo', 'por_contactar', 'contactado', 'en_seguimiento', 'proxima_convocatoria'];

const CAMPO = 'h-8 rounded-md border border-border bg-card px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export interface ValoresDeFiltro { busca: string; producto: string; estado: string; desde: string; hasta: string }

/** «del 3 dic al 9 dic», «desde el 3 dic» o «hasta el 9 dic». */
export function textoDeFechas(desde: string, hasta: string): string {
  if (desde && hasta) return `Del ${diaCorto(desde)} al ${diaCorto(hasta)}`;
  return desde ? `Desde el ${diaCorto(desde)}` : `Hasta el ${diaCorto(hasta)}`;
}

export default function FiltrosDeCola({
  valores, onCambiar, formaciones, pasos = [], paso = null, onPaso, total, cargando,
  recorrido, etiqueta = 'Buscar en la cola', conFechas = true, extra, hayOtros = false, onQuitar,
}: {
  valores: ValoresDeFiltro;
  onCambiar: (cambio: Partial<ValoresDeFiltro>) => void;
  formaciones: FormacionDeLaLista[];
  /** Cuántos hay de cada paso y cuántos llegan tarde. Con uno solo no hay qué elegir. */
  pasos?: GrupoDePaso[];
  paso?: string | null;
  onPaso?: (clave: string | null) => void;
  /** Cuántas personas quedan con los filtros puestos. */
  total: number;
  cargando: boolean;
  /** El ancla del recorrido guiado: la escribe cada pantalla. */
  recorrido: string;
  etiqueta?: string;
  conFechas?: boolean;
  /** Un filtro propio de la pantalla que se queda a la vista. */
  extra?: ReactNode;
  /** Hay algún otro filtro de la pantalla puesto (un tramo, por ejemplo). */
  hayOtros?: boolean;
  /** «Quitar filtros» quita también esos otros. */
  onQuitar?: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const panel = useId();
  const { busca, producto, estado, desde, hasta } = valores;
  const puestos = [producto, estado, desde || hasta].filter(Boolean).length;
  const nombreFormacion = formaciones.find((f) => f.ids.join(',') === producto)?.nombre || 'Formación';
  const dePasos = pasos.reduce((n, g) => n + g.cuantos, 0);

  return (
    <>
      <FilaFiltros recorrido={recorrido} buscador={(
        <div className="relative min-w-48 flex-1 max-sm:basis-full">
          <MagnifyingGlass size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            value={busca}
            onChange={(e) => onCambiar({ busca: e.target.value })}
            placeholder="Buscar por nombre, correo, teléfono o ID de ficha…"
            aria-label={etiqueta}
            className={`${CAMPO} w-full pl-8 pr-3`}
          />
        </div>
      )}>
        {/* POR PASO: «los del paso 2 seguidos», que llevan el mismo mensaje. */}
        {(pasos.length > 1 || paso !== null) && (
          <select
            data-recorrido="cola-por-paso"
            value={paso ?? ''}
            onChange={(e) => onPaso?.(e.target.value || null)}
            aria-label="Filtrar por paso"
            className={CAMPO}
          >
            <option value="">Todos los pasos ({dePasos})</option>
            {pasos.map((g) => (
              <option key={g.clave} value={g.clave}>
                {`Paso ${g.orden} · ${g.nombre} (${g.cuantos}${g.atrasados > 0 ? `, ${g.atrasados} tarde` : ''})`}
              </option>
            ))}
          </select>
        )}
        {extra}
        <Chip
          activo={abierto || puestos > 0}
          icono={<SlidersHorizontal size={16} aria-hidden="true" />}
          cuenta={puestos || null}
          aria-expanded={abierto}
          aria-controls={panel}
          onClick={() => setAbierto((x) => !x)}
        >
          Filtros
        </Chip>
      </FilaFiltros>

      {abierto && (
        <div id={panel} role="group" aria-label="Más filtros" className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2.5 lg:px-6">
          <select value={producto} onChange={(e) => onCambiar({ producto: e.target.value })} aria-label="Filtrar por formación" className={`${CAMPO} max-sm:w-full sm:max-w-xs`}>
            <option value="">Cualquier formación</option>
            {formaciones.map((f) => (
              <option key={f.ids.join(',')} value={f.ids.join(',')}>{f.nombre} ({f.personas})</option>
            ))}
          </select>
          <select value={estado} onChange={(e) => onCambiar({ estado: e.target.value })} aria-label="Filtrar por estado" className={`${CAMPO} max-sm:w-full`}>
            <option value="">Cualquier estado</option>
            {ESTADOS_DE_LA_COLA.map((e) => <option key={e} value={e}>{STATUS_LABELS[e] || e}</option>)}
          </select>
          {/* Las fechas del paso: el «hasta» manda sobre el tramo de arriba. */}
          {conFechas && (
            <EntreFechas desde={desde} hasta={hasta}
              onDesde={(d) => onCambiar({ desde: d })} onHasta={(h) => onCambiar({ hasta: h })}
              nombreDesde="Desde qué día" nombreHasta="Hasta qué día" />
          )}
        </div>
      )}

      {/* Los contadores de arriba siguen contando el tramo entero: con un filtro
          puesto, se dice cuántos quedan aquí. */}
      {(busca || puestos > 0 || hayOtros) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2 lg:px-6">
          {producto && <Chip activo onClick={() => setAbierto(true)} onQuitar={() => onCambiar({ producto: '' })} quitarEtiqueta="Quitar la formación"><span className="max-w-56 truncate">{nombreFormacion}</span></Chip>}
          {estado && <Chip activo onClick={() => setAbierto(true)} onQuitar={() => onCambiar({ estado: '' })} quitarEtiqueta="Quitar el estado">{STATUS_LABELS[estado] || estado}</Chip>}
          {(desde || hasta) && <Chip activo onClick={() => setAbierto(true)} onQuitar={() => onCambiar({ desde: '', hasta: '' })} quitarEtiqueta="Quitar las fechas">{textoDeFechas(desde, hasta)}</Chip>}
          {!cargando && (
            <p className="text-xs text-muted-foreground" role="status">
              <strong className="font-semibold tabular-nums text-foreground">{total}</strong> {total === 1 ? 'persona' : 'personas'} con estos filtros
            </p>
          )}
          <button type="button" onClick={() => { onCambiar({ busca: '', producto: '', estado: '', desde: '', hasta: '' }); onQuitar?.(); }}
            className="ml-auto rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Quitar filtros
          </button>
        </div>
      )}
    </>
  );
}
