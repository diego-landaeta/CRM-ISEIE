import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowClockwise, Funnel, CaretDown, MagnifyingGlass, X } from '@phosphor-icons/react';
import { ESTADO_LABEL } from '../lib/estados';

/**
 * Los filtros de Matrículas (#199): «estado, curso, campus y fechas, en el
 * mismo desplegable único de Prospectos» (ideas de Diego, 01/10).
 *
 * Como en Prospectos: un botón «Filtros» con el número de filtros puestos, que
 * abre un panel con todo dentro, y al lado las píldoras de lo que está puesto,
 * cada una con su ✕. Todo en una sola fila, con el buscador delante y «Actualizar»
 * detrás: en el móvil eran tres y había que bajar para ver la primera solicitud (CRM#1685).
 *
 * Las fechas son dos casillas de fecha y no el DateRangeFilter de Prospectos:
 * aquel calcula «hoy» con toISOString (UTC) y en España, de madrugada, «Hoy»
 * sale con la fecha de ayer.
 */

const ESTADOS = ESTADO_LABEL;

export interface Filtros {
  estado: string;
  curso: string;
  campusId: string;
  desde: string;
  hasta: string;
}

export const SIN_FILTROS: Filtros = { estado: '', curso: '', campusId: '', desde: '', hasta: '' };

interface Props {
  busqueda: string;
  onBusqueda: (texto: string) => void;
  /** Quita la búsqueda y los filtros. */
  onLimpiar: () => void;
  onActualizar: () => void;
  actualizando: boolean;
  filtros: Filtros;
  onCambio: (f: Filtros) => void;
  /** Los cursos que hay en el ámbito (los manda el servidor). */
  cursos: string[];
  /** Los campus entre los que elegir; vacío si la cabecera ya tiene un campus. */
  campus: Array<{ id: number; nombre?: string }>;
}

// `color-scheme` oscuro en modo oscuro: la lista que despliega un <select> y el
// calendario de un <input type="date"> los pinta el navegador, y sin esto salían
// en gris claro con la página en oscuro.
const CAMPO = 'w-full h-9 px-3 rounded-md border border-border bg-muted/40 text-sm dark:[color-scheme:dark]';

/** «2026-10-01» → «01/10/2026», para las píldoras. */
const dia = (s: string) => (s ? s.split('-').reverse().join('/') : '');

export default function MatriculasFiltros({ busqueda, onBusqueda, onLimpiar, onActualizar, actualizando, filtros, onCambio, cursos, campus }: Props) {
  const [abierto, setAbierto] = useState(false);
  const anclaRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const poner = (cambio: Partial<Filtros>) => onCambio({ ...filtros, ...cambio });

  // El panel va en un portal, colocado bajo el botón, para que ningún
  // contenedor con overflow lo recorte (lo mismo que en Prospectos).
  const colocar = useCallback(() => {
    const r = anclaRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.min(420, window.innerWidth - 32);
    const left = Math.max(16, Math.min(r.left, window.innerWidth - 16 - width));
    setPos({ top: r.bottom + 8, left, width });
  }, []);

  useEffect(() => {
    if (!abierto) return undefined;
    colocar();
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (anclaRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setAbierto(false);
    };
    window.addEventListener('resize', colocar);
    window.addEventListener('scroll', colocar, true);
    document.addEventListener('mousedown', fuera);
    return () => {
      window.removeEventListener('resize', colocar);
      window.removeEventListener('scroll', colocar, true);
      document.removeEventListener('mousedown', fuera);
    };
  }, [abierto, colocar]);

  const pildoras: Array<{ clave: string; texto: string; quitar: () => void }> = [];
  if (filtros.estado) pildoras.push({ clave: 'estado', texto: ESTADOS[filtros.estado] || filtros.estado, quitar: () => poner({ estado: '' }) });
  if (filtros.curso) pildoras.push({ clave: 'curso', texto: filtros.curso, quitar: () => poner({ curso: '' }) });
  if (filtros.campusId) {
    const nombre = campus.find((c) => String(c.id) === filtros.campusId)?.nombre || 'Campus';
    pildoras.push({ clave: 'campus', texto: nombre, quitar: () => poner({ campusId: '' }) });
  }
  if (filtros.desde || filtros.hasta) {
    pildoras.push({
      clave: 'fechas',
      texto: `${filtros.desde ? dia(filtros.desde) : '…'} → ${filtros.hasta ? dia(filtros.hasta) : 'hoy'}`,
      quitar: () => poner({ desde: '', hasta: '' }),
    });
  }

  return (
    <div className="space-y-2">
    <div className="flex items-center gap-2">
      <label className="relative min-w-0 flex-1 sm:max-w-md">
        <span className="sr-only">Buscar por nombre, email, DNI o ID de ficha</span>
        <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        {/* Sin el autocompletado: Edge ofrecía aquí el correo de quien usa el CRM, porque el texto dice «email». */}
        <input autoComplete="off" value={busqueda} onChange={(e) => onBusqueda(e.target.value)} placeholder="Buscar por nombre, email, DNI o ID de ficha"
          className="h-8 w-full truncate rounded-[7px] border border-border bg-card pl-8 pr-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/20" />
      </label>
      <div ref={anclaRef} className="shrink-0">
        <button
          type="button"
          onClick={() => setAbierto(!abierto)}
          aria-expanded={abierto}
          className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-[7px] border text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 ${
            pildoras.length > 0 ? 'border-foreground/30 bg-muted text-foreground' : 'border-border bg-card hover:bg-muted'
          }`}
        >
          <Funnel size={14} weight={pildoras.length > 0 ? 'fill' : 'bold'} />
          Filtros
          {pildoras.length > 0 && (
            <span className="ml-1 px-1.5 py-0.5 rounded-full bg-foreground text-background text-xs font-medium leading-none">
              {pildoras.length}
            </span>
          )}
          <CaretDown size={11} weight="bold" className={abierto ? 'rotate-180 transition-transform' : 'transition-transform'} />
        </button>
      </div>
      <button type="button" onClick={onActualizar} aria-label="Actualizar" title="Actualizar"
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40">
        <ArrowClockwise size={16} className={actualizando ? 'animate-spin' : undefined} aria-hidden="true" />
      </button>
    </div>

      {abierto && pos && createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Filtros de las solicitudes de admisión"
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, zIndex: 1000 }}
          className="bg-card border border-border rounded-lg shadow-dialog px-3 py-2.5 space-y-1.5"
        >
          <p className="text-secundario font-medium text-muted-foreground mb-2">Filtros</p>
          <Fila etiqueta="Estado">
            <select aria-label="Estado" value={filtros.estado} onChange={(e) => poner({ estado: e.target.value })} className={CAMPO}>
              <option value="">Todos los estados</option>
              {Object.entries(ESTADOS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Fila>
          <Fila etiqueta="Curso">
            <select aria-label="Curso" value={filtros.curso} onChange={(e) => poner({ curso: e.target.value })} className={CAMPO}>
              <option value="">Todos los cursos</option>
              {cursos.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Fila>
          {campus.length > 1 && (
            <Fila etiqueta="Campus">
              <select aria-label="Campus" value={filtros.campusId} onChange={(e) => poner({ campusId: e.target.value })} className={CAMPO}>
                <option value="">Todos los campus</option>
                {campus.map((c) => <option key={c.id} value={String(c.id)}>{c.nombre || `Campus ${c.id}`}</option>)}
              </select>
            </Fila>
          )}
          <Fila etiqueta="Recibida">
            <div className="grid grid-cols-2 gap-2">
              <input type="date" aria-label="Recibida desde" value={filtros.desde} max={filtros.hasta || undefined}
                onChange={(e) => poner({ desde: e.target.value })} className={CAMPO} />
              <input type="date" aria-label="Recibida hasta" value={filtros.hasta} min={filtros.desde || undefined}
                onChange={(e) => poner({ hasta: e.target.value })} className={CAMPO} />
            </div>
          </Fila>
        </div>,
        document.body,
      )}

      {(pildoras.length > 0 || busqueda) && (
      <div className="flex flex-wrap items-center gap-1.5">
      {pildoras.map((p) => (
        <span key={p.clave} className="inline-flex items-center gap-1 h-7 flex-none whitespace-nowrap rounded-full border border-border bg-muted pl-2.5 pr-1 text-xs font-medium">
          {p.texto}
          <button type="button" onClick={p.quitar} aria-label={`Quitar el filtro ${p.texto}`}
            className="inline-flex h-5 w-5 items-center justify-center rounded-full hover:bg-border">
            <X size={11} weight="bold" />
          </button>
        </span>
      ))}
        <button type="button" onClick={onLimpiar}
          className="h-7 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40">
          Limpiar
        </button>
      </div>
      )}
    </div>
  );
}

function Fila({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[80px_1fr] items-center gap-2">
      <span className="text-xs font-medium text-muted-foreground">{etiqueta}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
