// LeadsFiltersBar — la barra de filtros de la lista de Prospectos (rediseño #1441).
//
// Una fila de chips: Gestor, Estado, Programa y Canal a la vista,
// cada uno con lo que tiene puesto y su «×» para quitarlo; «Más filtros» con
// la cuenta de lo que está puesto dentro; y a la derecha el orden y el buscador.
// Cualquier chip abre el panel lateral con TODOS los filtros, agrupados.
//
// Cualquier modificación de filtros se notifica al padre vía los setters; este
// componente NO mantiene estado propio (salvo el panel abierto o cerrado).

import { cn } from '@/shared/lib/utils';
import { useEffect, useState, type ReactNode, type SelectHTMLAttributes } from 'react';
import {
  MagnifyingGlass, X, WarningCircle, Users, Sliders, FunnelSimple, ArrowClockwise, CaretDown,
} from '@phosphor-icons/react';
import SearchableSelect from '@/shared/components/ui/SearchableSelect';
import DateRangeFilter from './DateRangeFilter';
import { PROCESO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
// ISEIE es single-project: NO usamos MultiProjectPicker (no aplica).
import Chip from '@/shared/components/ui/Chip';
import Casilla from '@/shared/components/ui/Casilla';
import { Button } from '@/shared/components/ui/button';
import usePermission from '@/shared/hooks/usePermission';
import { nombreDelPais, opcionesDePais } from '@/shared/lib/paises';

const STATUS_LABELS: Record<string, string> = {
  nuevo: 'Nuevo',
  por_contactar: 'Por contactar',
  contactado: 'Contactado',
  en_seguimiento: 'En seguimiento',
  convertido: 'Convertido',
  no_interesado: 'No interesado',
  proxima_convocatoria: 'Próxima convocatoria',
};

const ORIGEN_LABELS: Record<string, string> = {
  meta_ads: 'Meta Ads',
  google_ads: 'Google Ads',
  tiktok_ads: 'TikTok Ads',
  whatsapp: 'WhatsApp',
  meta_whatsapp: 'Meta · WhatsApp',
  organico: 'Orgánico',
  chatgpt_ia: 'ChatGPT IA',
  referido: 'Referido',
  directo: 'Directo',
};

const QUICK_LABELS: Record<string, string> = {
  urgent: 'Necesitan acción hoy',
  overdue: 'Vencidos',
  today: 'Hoy',
  tomorrow: 'Mañana',
  week: '7 días',
  'no-reminder': 'Sin programar',
  'no-contact': 'Sin contacto',
  // Las dos alertas del Dashboard llevan aquí (#534, parte 5).
  'sin-gestora': 'Sin gestora',
  'sin-actividad': 'Sin actividad',
};

const SORT_LABELS: Record<string, string> = {
  recent: 'Fecha de entrada',
  recent_value: 'Día y, dentro del día, más valor',
  urgency: 'Urgencia (valor × frescura)',
  value: 'Más valor primero',
};
// Lo que dice el chip «Orden: …», corto.
const SORT_CORTO: Record<string, string> = {
  recent: 'fecha de entrada',
  recent_value: 'día y valor',
  urgency: 'urgencia',
  value: 'valor',
};

interface Props {
  activeProject: { id?: number | null; nombre?: string };
  gestores: Array<{ id: number; nombre: string }>;
  products: Array<{ id: number; nombre: string }>;
  user: { id?: number; role?: string } | null;
  search: string; setSearch: (v: string) => void;
  filterEstado: string; setFilterEstado: (v: string) => void;
  /** En qué paso del proceso comercial va. Vacío = cualquiera. */
  filterPaso: string; setFilterPaso: (v: string) => void;
  /** Los pasos del proyecto o de la empresa, para poder nombrarlos. */
  pasosDelProceso: Array<{ clave: string; nombre: string; orden: number }>;
  filterOrigen: string; setFilterOrigen: (v: string) => void;
  /** País de entrada (#221): código ISO o `sin_pais`. Vacío = todos. */
  filterPais: string; setFilterPais: (v: string) => void;
  /** Los campus que se ven, con su tabla de países: de ahí salen las opciones. */
  campusDePaises?: Array<{ id: number; paises_por_subdominio?: Record<string, string> | null }>;
  filterResponsable: string; setFilterResponsable: (v: string) => void;
  filterProducto: string; setFilterProducto: (v: string) => void;
  dateFrom: string; dateTo: string; setDateRange: (from: string, to: string) => void;
  sortMode: string; setSortMode: (v: 'value' | 'recent' | 'urgency' | 'recent_value') => void;
  sortDir: 'asc' | 'desc'; setSortDir: (d: 'asc' | 'desc') => void;
  quickFilter: string; setQuickFilter: (v: string) => void;
  quickCounts: { overdue?: number; today?: number; tomorrow?: number; week?: number; noReminder?: number; noContact?: number; urgent?: number };
  filterDup: boolean; setFilterDup: (v: boolean) => void;
  filterReincidente: boolean; setFilterReincidente: (v: boolean) => void;
  stats: Record<string, number> | null | undefined;
  leadsCount: number;
  filteredCount: number;
  /** Cuántos hay con los filtros puestos (todas las páginas): el «Ver N» del panel. */
  total?: number;
  onAssignPending: () => Promise<void> | void;
  /** «Quitar todos»: un solo cambio de la dirección con todos los filtros fuera. */
  quitarTodos: () => void;
  /** Cuántos han entrado desde la última vez; con ellos, un chip para traerlos. */
  nuevos?: number;
  onActualizar?: () => void;
  actualizando?: boolean;
}

// Los campos del panel: 32 px, como los botones, con la flecha propia a la derecha
// (la del navegador cambia en cada sistema). Sin nada elegido, el texto va apagado.
const CAMPO = 'h-8 w-full appearance-none rounded-[7px] border border-border bg-card pl-2.5 pr-8 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-60';

function Seleccion({ value, children, ...resto }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select value={value} {...resto} className={`${CAMPO} ${value ? 'text-foreground' : 'text-tenue'}`}>
        {children}
      </select>
      <CaretDown size={16} aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-tenue" />
    </div>
  );
}

export default function LeadsFiltersBar(props: Props) {
  const {
    activeProject,
    gestores, products, user, filterPaso, setFilterPaso, pasosDelProceso,
    search, setSearch, filterEstado, setFilterEstado,
    filterOrigen, setFilterOrigen, filterPais, setFilterPais, campusDePaises = [], filterResponsable, setFilterResponsable,
    filterProducto, setFilterProducto, dateFrom, dateTo, setDateRange,
    sortMode, setSortMode, sortDir, setSortDir, quickFilter, setQuickFilter,
    filterDup, setFilterDup, filterReincidente, setFilterReincidente,
    stats, total, onAssignPending, quitarTodos, nuevos = 0, onActualizar, actualizando = false, quickCounts,
  } = props;

  // Los países que se pueden elegir: los de la tabla de los campus que se ven (#221).
  const opcionesPais = opcionesDePais(
    activeProject?.id && activeProject.id > 0
      ? campusDePaises.filter((p) => p.id === activeProject.id)
      : campusDePaises,
  );

  // Lo que dice el servidor (#423): sale si salía antes Y tiene el permiso.
  const { can, veGestoras, llevaEquipo } = usePermission();
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';

  const gestorSeleccionado = filterResponsable && filterResponsable !== 'unassigned'
    ? gestores.find((g) => String(g.id) === filterResponsable)
    : null;
  const [open, setOpen] = useState(false);

  // El panel se cierra con Escape, como un diálogo.
  useEffect(() => {
    if (!open) return undefined;
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [open]);

  // Lo que se ve en cada chip, con su nombre corto.
  const nombreGestor = filterResponsable === 'unassigned'
    ? 'Sin asignar'
    : (String(user?.id ?? '') === filterResponsable ? 'yo' : gestorSeleccionado?.nombre || filterResponsable);
  const nombrePrograma = filterProducto ? (products.find((p) => String(p.id) === filterProducto)?.nombre || filterProducto) : '';
  const recorta = (t: string) => (t.length > 24 ? `${t.slice(0, 23)}…` : t);

  // Lo que está puesto DENTRO del panel y no tiene chip propio: es la cuenta de «Más filtros».
  const ocultos = [
    !!filterPais,
    !!(dateFrom || dateTo),
    !!filterPaso,
    filterDup,
    filterReincidente,
  ].filter(Boolean).length;
  const activos = [
    !!search.trim(), !!filterEstado, !!filterOrigen, !!filterResponsable, !!filterProducto,
    !!quickFilter,
  ].filter(Boolean).length + ocultos;

  // Un solo parche, no un setter por filtro: seguidos en el mismo clic se pisan
  // y solo quedaba quitado el último (CRM#1523, QA ronda 1).
  function clearAll() {
    quitarTodos();
  }

  const showAssignBtn = isAdmin && !llevaEquipo && can('leads.assign')
    && ((stats?.sin_asignar ?? 0) > 0 || filterResponsable === 'unassigned')
    && activeProject?.id && activeProject.id > 0;

  const abrir = () => setOpen(true);

  // En el móvil (rediseño #1441): buscador, «Míos», «Estado» y «Programa». «Estado»
  // lleva el icono de filtros y abre el panel, que allí trae todo lo demás
  // (Cuándo toca, Gestor, Canal y Orden): no se pierde ningún filtro.
  const mios = String(user?.id ?? '');
  const soloMios = !veGestoras || (!!mios && filterResponsable === mios);
  const SOLO_PC = 'max-sm:hidden';
  // Con dos filtros puestos no caben todos en un portátil: los que no se usan se recogen en
  // «Más filtros», que ya los tiene, y la fila sigue siendo una (QA ronda 5 de CRM#1441).
  const puestos = [veGestoras && filterResponsable, filterEstado, filterProducto, filterOrigen].filter(Boolean).length;
  const recogido = (puesto: boolean) => (puestos >= 2 && !puesto ? 'sm:max-2xl:hidden' : '');

  return (
    // El orden y el buscador no bajan nunca de línea: si con varios filtros puestos no cabe
    // todo, el que baja es un filtro (QA ronda 2 de #1441).
    <div className="flex items-start gap-2 max-sm:flex-wrap max-sm:items-center max-sm:gap-1.5">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 max-sm:contents">
      <Chip
        className="sm:hidden"
        activo={soloMios}
        onClick={veGestoras && mios ? () => setFilterResponsable(soloMios ? '' : mios) : abrir}
        aria-pressed={soloMios}
        cuenta={soloMios && typeof total === 'number' ? total : null}
        title={veGestoras ? 'Solo los que llevas tú' : 'Ves los prospectos que llevas tú'}
      >
        Míos
      </Chip>
      {/* Quién: con la lista de gestoras, se elige; sin ella (una gestora), lo
          suyo y nada más, que es lo que trae el servidor. */}
      {veGestoras ? (
        <Chip
          className={cn(SOLO_PC, recogido(!!filterResponsable))}
          activo={!!filterResponsable}
          icono={<Users size={16} aria-hidden="true" />}
          onClick={abrir}
          onQuitar={filterResponsable ? () => setFilterResponsable('') : undefined}
          quitarEtiqueta={`Quitar filtro Gestor: ${nombreGestor}`}
        >
          {filterResponsable ? `Gestor: ${recorta(nombreGestor)}` : 'Gestor'}
        </Chip>
      ) : (
        <span className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-border bg-card px-2.5 text-sm text-muted-foreground max-sm:hidden" title="Ves los prospectos que llevas tú">
          <Users size={16} aria-hidden="true" />
          Gestor: yo
        </span>
      )}
      <Chip
        className={recogido(!!filterEstado)}
        activo={!!filterEstado}
        icono={<FunnelSimple size={16} aria-hidden="true" className="sm:hidden" />}
        aria-haspopup="dialog"
        onClick={abrir}
        onQuitar={filterEstado ? () => setFilterEstado('') : undefined}
        quitarEtiqueta={`Quitar filtro Estado: ${STATUS_LABELS[filterEstado] || filterEstado}`}
      >
        {filterEstado ? `Estado: ${STATUS_LABELS[filterEstado] || filterEstado}` : 'Estado'}
      </Chip>
      <Chip
        // En el móvil, con el estado puesto no caben los dos en la fila: el programa sigue en el panel.
        className={cn(recogido(!!filterProducto), filterEstado && !filterProducto && 'max-sm:hidden')}
        activo={!!filterProducto}
        onClick={abrir}
        onQuitar={filterProducto ? () => setFilterProducto('') : undefined}
        quitarEtiqueta={`Quitar filtro Programa: ${nombrePrograma}`}
      >
        {filterProducto ? `Programa: ${recorta(nombrePrograma)}` : 'Programa'}
      </Chip>
      <Chip
        className={cn(SOLO_PC, recogido(!!filterOrigen))}
        activo={!!filterOrigen}
        onClick={abrir}
        onQuitar={filterOrigen ? () => setFilterOrigen('') : undefined}
        quitarEtiqueta={`Quitar filtro Canal: ${ORIGEN_LABELS[filterOrigen] || filterOrigen}`}
      >
        {filterOrigen ? `Canal: ${ORIGEN_LABELS[filterOrigen] || filterOrigen}` : 'Canal'}
      </Chip>
      <Chip
        className={SOLO_PC}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        icono={<Sliders size={16} aria-hidden="true" />}
        cuenta={ocultos > 0 ? ocultos : null}
        cuentaTenue
      >
        Más filtros
      </Chip>

      {/* Asignar pendientes (cuando aplica) */}
      {showAssignBtn && (
        <button
          type="button"
          onClick={onAssignPending}
          className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-warning/40 bg-warning-soft px-2.5 text-sm font-medium text-warning-soft-foreground hover:bg-warning-soft/70 focus:outline-none focus:ring-2 focus:ring-warning/40"
          title="Aplica round-robin a todos los prospectos sin responsable"
        >
          <WarningCircle size={14} weight="fill" />
          Asignar pendientes
          {(stats?.sin_asignar ?? 0) > 0 && (
            <span className="tabular-nums font-semibold">
              {stats?.sin_asignar}
            </span>
          )}
        </button>
      )}

      </div>

      {/* Los que han entrado desde la última vez: la lista se refresca sola cada
          30 s, pero así se ve que hay algo nuevo y se trae sin esperar. En el PC va
          en la línea de «Cuándo toca» (LeadsPage), que tiene sitio. */}
      {onActualizar && nuevos > 0 && (
        <Chip className="sm:hidden" activo onClick={onActualizar} icono={<ArrowClockwise size={14} className={actualizando ? 'animate-spin' : undefined} aria-hidden="true" />} aria-label={`Actualizar. Han entrado ${nuevos}`}>
          {nuevos > 9 ? '9+' : nuevos} {nuevos === 1 ? 'nuevo' : 'nuevos'}
        </Chip>
      )}
      <Chip className={SOLO_PC} onClick={abrir} title="Cambiar el orden">
        <span className="max-2xl:sr-only">Orden: </span>
        <span className="inline-block max-2xl:first-letter:uppercase">{SORT_CORTO[sortMode] || sortMode} {sortDir === 'asc' ? '↑' : '↓'}</span>
      </Chip>
      <label className="relative flex h-8 items-center gap-2 sm:w-[176px] sm:flex-none 2xl:w-[210px] rounded-[7px] border border-border bg-card px-[9px] text-sm text-tenue focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20 max-sm:order-first max-sm:mb-1 max-sm:h-[38px] max-sm:w-full max-sm:text-sm">
        <span className="sr-only">Buscar por nombre, email, teléfono o ID de ficha</span>
        <MagnifyingGlass size={16} aria-hidden="true" className="flex-shrink-0" />
        {/* Sin el autocompletado del navegador: Edge ofrecía aquí el correo guardado
            de quien está usando el CRM. */}
        <input
          autoComplete="off"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar en prospectos"
          title="Por nombre, email o teléfono"
          className="h-full min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-tenue"
        />
        {search && (
          <button type="button" onClick={() => setSearch('')} aria-label="Borrar la búsqueda" className="grid h-5 w-5 place-items-center rounded hover:bg-muted">
            <X size={12} aria-hidden="true" />
          </button>
        )}
      </label>

      {open && (
        <>
          <div className="fixed inset-0 z-40 bg-black/20" onClick={() => setOpen(false)} aria-hidden="true" />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Filtros"
            className="fixed inset-y-0 right-0 z-50 flex w-[420px] max-w-full flex-col border-l border-border bg-card shadow-dialog"
          >
            <div className="flex h-[52px] flex-shrink-0 items-center gap-2.5 border-b border-border px-[22px]">
              <h2 className="text-base font-semibold">Filtros</h2>
              <span className="text-sm text-tenue">
                {activos} {activos === 1 ? 'activo' : 'activos'}
                {typeof total === 'number' && <> · {total} {total === 1 ? 'resultado' : 'resultados'}</>}
              </span>
              <span className="flex-1" />
              <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Cerrar los filtros">
                <X size={16} aria-hidden="true" />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto">
              {/* En el móvil, «Cuándo toca» va aquí: en la lista solo caben el buscador
                  y tres chips (rediseño #1441). En el PC sigue encima de la lista. */}
              <div className="border-b border-border/60 sm:hidden">
                <Grupo titulo="Cuándo toca" columnas={false}>
                  <div className="flex flex-wrap gap-1.5">
                    {([
                      ['', 'Todos', undefined],
                      ['urgent', 'Acción hoy', quickCounts?.urgent],
                      ['overdue', 'Vencidos', quickCounts?.overdue],
                      ['today', 'Hoy', quickCounts?.today],
                      ['tomorrow', 'Mañana', quickCounts?.tomorrow],
                      ['week', '7 días', quickCounts?.week],
                      ['no-reminder', 'Sin programar', quickCounts?.noReminder],
                      ['no-contact', 'Sin contacto', quickCounts?.noContact],
                    ] as Array<[string, string, number | undefined]>).map(([valor, texto, cuantos]) => (
                      <Chip key={valor || 'todos'} activo={quickFilter === valor} aria-pressed={quickFilter === valor}
                        onClick={() => setQuickFilter(valor)} cuenta={typeof cuantos === 'number' ? cuantos : null}>
                        {texto}
                      </Chip>
                    ))}
                  </div>
                </Grupo>
              </div>
              {/* Por permiso y alcance (Diego, 25/11/2026): también la líder de
                  equipo, con ella y sus gestoras. «Sin asignar» no es de nadie
                  de su equipo: el servidor no se lo da. */}
              {veGestoras && (
                <Grupo titulo="Quién">
                  <Fila etiqueta="Gestor">
                    <SearchableSelect
                      value={filterResponsable}
                      onChange={(v) => setFilterResponsable(v)}
                      options={[
                        ...(llevaEquipo ? [] : [{ value: 'unassigned', label: '— Sin asignar —' }]),
                        ...gestores.map((g) => ({ value: String(g.id), label: g.nombre })),
                      ]}
                      placeholder="Buscar gestor…"
                      allLabel="Todos los gestores"
                      ariaLabel="Gestor"
                      maxWidth="100%"
                      campo
                    />
                  </Fila>
                </Grupo>
              )}

              <Grupo titulo="En qué punto está">
                <Fila etiqueta="Estado">
                  <Seleccion value={filterEstado} onChange={(e) => setFilterEstado(e.target.value)} aria-label="Estado">
                    <option value="">Todos los estados</option>
                    {/* "Convertido" NO se filtra aquí: los convertidos se ven en
                        Clientes/Ventas, no en Prospectos. */}
                    {Object.entries(STATUS_LABELS).filter(([k]) => k !== 'convertido').map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </Seleccion>
                </Fila>
                {/* «Necesitan acción hoy» y «Sin contacto» ya filtran por estado:
                    con los dos puestos se contradicen. */}
                {(quickFilter === 'urgent' || quickFilter === 'no-contact') && filterEstado && (
                  <p className="col-span-2 rounded-[7px] bg-warning-soft px-2.5 py-1.5 text-xs text-warning-soft-foreground">
                    «{QUICK_LABELS[quickFilter] || quickFilter}» y «Estado» están puestos a la vez y se contradicen: quita uno de los dos.
                  </p>
                )}
                {/* EN QUÉ PASO DEL PROCESO VA. Los pasos se leen del proceso de
                    verdad —no una lista fija— porque se pueden renombrar desde «Proceso comercial». */}
                {PROCESO_EN_PRUEBAS && pasosDelProceso.length > 0 && (
                  <Fila etiqueta="Proceso de ventas">
                    <Seleccion value={filterPaso} onChange={(e) => setFilterPaso(e.target.value)} aria-label="Paso del proceso comercial">
                      <option value="">Cualquier paso</option>
                      {pasosDelProceso.map((p) => (
                        <option key={p.clave} value={p.clave}>
                          {p.orden}. {p.nombre}
                        </option>
                      ))}
                    </Seleccion>
                  </Fila>
                )}
                <Fila etiqueta="Programa">
                  <SearchableSelect
                    value={filterProducto}
                    onChange={(v) => setFilterProducto(v)}
                    options={(products || []).map((p) => ({ value: String(p.id), label: p.nombre }))}
                    placeholder="Buscar programa…"
                    allLabel="Todos los programas"
                    ariaLabel="Programa"
                    maxWidth="100%"
                    campo
                  />
                </Fila>
              </Grupo>

              <Grupo titulo="De dónde viene">
                <Fila etiqueta="Canal">
                  <Seleccion value={filterOrigen} onChange={(e) => setFilterOrigen(e.target.value)} aria-label="Canal de entrada">
                    <option value="">Todos los orígenes</option>
                    {Object.entries(ORIGEN_LABELS).map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </Seleccion>
                </Fila>
                {/* País de entrada (#221): solo si algún campus de la vista
                    separa por país (o si ya viene puesto en la dirección). */}
                {(opcionesPais.length > 0 || filterPais) && (
                  <Fila etiqueta="País">
                    <Seleccion value={filterPais} onChange={(e) => setFilterPais(e.target.value)} aria-label="País de entrada">
                      <option value="">Todos los países</option>
                      {opcionesPais.map((o) => (
                        <option key={o.valor} value={o.valor}>{o.etiqueta}</option>
                      ))}
                      {filterPais && !opcionesPais.some((o) => o.valor === filterPais) && (
                        <option value={filterPais}>{nombreDelPais(filterPais)}</option>
                      )}
                    </Seleccion>
                  </Fila>
                )}
              </Grupo>

              <Grupo titulo="Cuándo entró">
                <Fila etiqueta="Fechas">
                  <DateRangeFilter campo from={dateFrom} to={dateTo} onChange={(f, t) => setDateRange(f, t)} />
                </Fila>
              </Grupo>

              {isAdmin && (
                <Grupo titulo="Revisión" columnas={false}>
                  <Casilla marcada={filterDup} onCambiar={setFilterDup} etiqueta="Solo duplicados" />
                  <Casilla marcada={filterReincidente} onCambiar={setFilterReincidente} etiqueta="Solo reincidentes" />
                </Grupo>
              )}

              <Grupo titulo="Orden">
                <Fila etiqueta="Ordenar por">
                  <Seleccion
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as 'value' | 'recent' | 'urgency' | 'recent_value')}
                   
                    aria-label="Orden de la lista"
                  >
                    {Object.entries(SORT_LABELS).map(([v, l]) => (
                      <option key={v} value={v}>{l}</option>
                    ))}
                  </Seleccion>
                </Fila>
                <Fila etiqueta="Dirección">
                  <Seleccion value={sortDir} onChange={(e) => setSortDir(e.target.value as 'asc' | 'desc')} aria-label="Dirección del orden">
                    <option value="desc">Primero lo más reciente</option>
                    <option value="asc">Primero lo más antiguo</option>
                  </Seleccion>
                </Fila>
              </Grupo>
            </div>

            <div className="flex flex-shrink-0 items-center gap-2 border-t border-border px-[22px] py-3">
              <Button variant="ghost" onClick={clearAll} disabled={activos === 0}>
                Quitar todos
              </Button>
              <span className="flex-1" />
              <Button onClick={() => setOpen(false)}>
                {typeof total === 'number' ? `Ver ${total}` : 'Ver resultados'}
              </Button>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}

// ─── Subcomponentes ────────────────────────────────────────────────────────
// Un grupo del panel: su rótulo y, debajo, etiqueta a la izquierda (120 px) y campo a la derecha.
function Grupo({ titulo, children, columnas = true }: { titulo: string; children: ReactNode; columnas?: boolean }) {
  return (
    <section className="border-b border-border/60 last:border-b-0">
      <h3 className="px-[22px] pb-1.5 pt-3.5 text-xs font-semibold text-tenue">{titulo}</h3>
      <div className={columnas
        ? 'grid grid-cols-[120px_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-[22px] pb-3 text-sm'
        : 'space-y-1.5 px-[22px] pb-3 text-sm'}
      >
        {children}
      </div>
    </section>
  );
}
function Fila({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <>
      <span className="text-muted-foreground">{etiqueta}</span>
      <div className="min-w-0">{children}</div>
    </>
  );
}
