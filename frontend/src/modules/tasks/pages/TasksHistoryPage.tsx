import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowClockwise, CaretLeft, CaretRight, CheckCircle, MagnifyingGlass,
} from '@phosphor-icons/react';
import { useAuth } from '@/contexts/AuthContext';
import usePermission from '@/shared/hooks/usePermission';
import PageHeader from '@/shared/components/ui/PageHeader';
import Select from '@/shared/components/ui/Select';
import { tonoElegido } from '@/shared/components/ui/Segmentado';
import { Button } from '@/shared/components/ui/button';
import { Pantalla } from '@/shared/components/ui/Seccion';
import * as tasksApi from '../api/tasks.api';
import { OPCIONES_VER, vistaInicialDe, type VerTablero } from '../lib/taskUi';
import {
  etiquetaDePeriodo, fechaYHora, hoyEnOficina, moverReferencia, rangoDePeriodo, type TipoPeriodo,
} from '../lib/periodo';
import { alternarPersona, ordenarFichas } from '../lib/porIntegrante';
import type { Assignee, FichaDeIntegrante, HistorialTarea, Team, TipoEquipo } from '../types';
import { opcionesDeTipo } from '../lib/tiposDeEquipo';
// El recorrido guiado de la pantalla (#941, tanda J).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';

/*
 * «HISTORIAL DE TAREAS» (CRM-ISEIE#419, Diego y Carlos, 10/11/2026). Sustituye a «Por
 * revisar»: quien hace la tarea la pasa a «Hecha» él mismo, así que ya no hay
 * una bandeja de «por aprobar» (tampoco para Carlos). Aquí queda lo hecho: quién
 * lo hizo, quién lo cerró y cuándo; por persona, equipo y periodo. Lo que se ve
 * es lo del tablero: cada uno lo suyo y lo de su equipo; con «Ver todo», todo
 * lo de su empresa.
 *
 * «Por integrante» (Diego, 11/11/2026): encima de la lista, una ficha por
 * persona con cuántas hizo en el periodo y con los filtros de arriba; primero
 * «Yo». Pulsarla filtra a esa persona (lo mismo que el desplegable «Persona»).
 * Los totales los cuenta el servidor con el mismo alcance que la lista.
 */

const PERIODOS: ReadonlyArray<{ value: TipoPeriodo; label: string }> = [
  { value: 'semana', label: 'Esta semana' },
  { value: 'mes', label: 'Este mes' },
  { value: 'todo', label: 'Todo' },
];
const PASO_DE: Record<TipoPeriodo, string> = { dia: 'día', semana: 'semana', mes: 'mes', todo: '' };
const POR_PAGINA = 50;

const errorDe = (err: unknown) => (err instanceof Error && err.message) ? err.message : 'Error desconocido';

export default function TasksHistoryPage() {
  const { user } = useAuth();
  const { can } = usePermission();
  const navigate = useNavigate();

  const canViewAll = can('tasks.view_all');
  const canAssign = can('tasks.assign');
  const canViewOwn = can('tasks.view_own');
  const yo: number = user?.id ?? 0;

  // ISEIE no tiene el selector de empresa de la cabecera: como el tablero, no se
  // manda nada y el servidor lo acota a los campus de cada persona.
  const ambito = useMemo<tasksApi.Ambito>(() => ({}), []);

  const [ver, setVer] = useState<VerTablero>(() => vistaInicialDe(user).ver);
  const [personaId, setPersonaId] = useState<number | ''>('');
  const [equipo, setEquipo] = useState<string>(''); // '' = cualquiera, 'sin' = sin equipo, o el id
  // «Los dos equipos» (CRM-ISEIE#687): desarrollo o tutoras redactoras, de todas las empresas.
  const [tipoEquipo, setTipoEquipo] = useState<'' | TipoEquipo>('');
  const [busqueda, setBusqueda] = useState('');
  const [search, setSearch] = useState('');
  const [tipoPeriodo, setTipoPeriodo] = useState<TipoPeriodo>('mes');
  const [referencia, setReferencia] = useState<string>(() => hoyEnOficina());
  const rango = useMemo(() => rangoDePeriodo(tipoPeriodo, referencia), [tipoPeriodo, referencia]);
  const [pagina, setPagina] = useState(1);

  const [filas, setFilas] = useState<HistorialTarea[]>([]);
  const [porPersona, setPorPersona] = useState<FichaDeIntegrante[]>([]);
  const [paginacion, setPaginacion] = useState<tasksApi.Paginacion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [equipos, setEquipos] = useState<Team[]>([]);
  const [personasVistas, setPersonasVistas] = useState<Array<{ id: number; nombre: string }>>([]);

  useEffect(() => {
    const t = setTimeout(() => setSearch(busqueda.trim()), 300);
    return () => clearTimeout(t);
  }, [busqueda]);

  // Cambiar un filtro vuelve a la primera página.
  useEffect(() => { setPagina(1); }, [ver, personaId, equipo, tipoEquipo, search, tipoPeriodo, referencia]);

  useEffect(() => {
    if (canViewAll || canAssign) tasksApi.getAssignees(ambito).then(setAssignees).catch(() => setAssignees([]));
    tasksApi.getTeams().then(setEquipos).catch(() => setEquipos([]));
  }, [canViewAll, canAssign, ambito]);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const { filas: lista, paginacion: pag, porPersona: fichas } = await tasksApi.getHistorial({
        ...(ver === 'todo' ? ambito : {}),
        ver,
        assigned_to: personaId || undefined,
        team_id: equipo === '' ? undefined : equipo === 'sin' ? 0 : Number(equipo),
        team_tipo: tipoEquipo || undefined,
        search: search || undefined,
        desde: rango?.desde,
        hasta: rango?.hasta,
        page: pagina,
        limit: POR_PAGINA,
      });
      setFilas(lista);
      setPaginacion(pag);
      setPorPersona(fichas);
      setPersonasVistas((antes) => {
        const mapa = new Map(antes.map((p) => [p.id, p]));
        for (const f of lista) if (f.assigned_to && f.assigned_to_name) mapa.set(f.assigned_to, { id: f.assigned_to, nombre: f.assigned_to_name });
        // Las de las fichas también: el desplegable «Persona» tiene a todas las de arriba.
        for (const f of fichas) if (f.id && f.nombre) mapa.set(f.id, { id: f.id, nombre: f.nombre });
        return mapa.size === antes.length ? antes : [...mapa.values()];
      });
    } catch (err) {
      setFilas([]);
      setPorPersona([]);
      setPaginacion(null);
      setError(errorDe(err));
    } finally {
      setCargando(false);
    }
  }, [ver, ambito, personaId, equipo, tipoEquipo, search, rango, pagina]);

  useEffect(() => { cargar(); }, [cargar]);

  const opcionesPersona = useMemo(() => {
    // Las asignables y, además, las que salen en las fichas o en la lista (alguien
    // que ya no está activo sigue teniendo su ficha, y elegirla tiene que cuadrar aquí).
    const mapa = new Map(assignees.map((a) => [a.id, { id: a.id, nombre: a.nombre }]));
    for (const p of personasVistas) if (!mapa.has(p.id)) mapa.set(p.id, p);
    const base = [...mapa.values()];
    const lista = base.some((p) => p.id === yo) ? base : [{ id: yo, nombre: user?.nombre || 'Yo' }, ...base];
    return [...lista].sort((a, b) => (a.id === yo ? -1 : b.id === yo ? 1 : a.nombre.localeCompare(b.nombre, 'es')))
      .map((p) => ({ value: p.id as number | '', label: p.id === yo ? `${p.nombre} (yo)` : p.nombre }));
  }, [assignees, personasVistas, yo, user?.nombre]);
  const equiposActivos = equipos.filter((e) => e.is_active);
  const opcionesTipo = canViewAll ? opcionesDeTipo(equipos) : [];
  const fichas = useMemo(() => ordenarFichas(porPersona, yo, user?.nombre || 'Yo'), [porPersona, yo, user?.nombre]);

  if (!canViewOwn && !canViewAll) {
    return (
      <Pantalla>
        <PageHeader title="Historial de tareas" />
        <p className="px-4 py-6 text-sm text-muted-foreground lg:px-6">
          Tu rol no tiene acceso al tablero de tareas. Si lo necesitas, pídeselo a quien gestiona los roles.
        </p>
      </Pantalla>
    );
  }

  const total = paginacion?.total ?? filas.length;
  const totalPaginas = paginacion?.totalPages ?? 1;

  // Rediseño CRM#1441: el periodo como chips, sin dejar de ser pestañas; el buscador, como el de Cobros.
  const segmento = (on: boolean) => `inline-flex h-8 items-center whitespace-nowrap px-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40 [&+&]:border-l [&+&]:border-border ${tonoElegido(on)}`;

  return (
    <Pantalla>
      <PageHeader
        title="Historial de tareas"
        subtitle="Lo hecho: quién lo hizo, quién lo cerró y cuándo"
        backTo="/tareas"
        backLabel="Volver al tablero"
        recorridoVolver="historial-volver"
        actions={(
          <div className="flex flex-wrap items-center gap-1 sm:gap-2">
            <VerRecorrido id="historial-tareas" listo={!cargando} />
            <Button variant="outline" size="icon" onClick={cargar} aria-label="Recargar">
              <ArrowClockwise size={16} />
            </Button>
          </div>
        )}
      />

      <div className="border-b border-border bg-card">
        <div className="fila-desliza flex flex-wrap items-center gap-2 px-4 py-2.5 lg:px-6" role="group" aria-label="Filtros del historial" data-recorrido="historial-filtros">
          <label className="relative min-w-[11rem] flex-1">
            <MagnifyingGlass size={16} aria-hidden="true" className="pointer-events-none absolute left-[9px] top-1/2 -translate-y-1/2 text-tenue" />
            <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar en título o descripción…"
              aria-label="Buscar" className="h-8 w-full rounded-[7px] border border-border bg-card pl-8 pr-2.5 text-sm placeholder:text-tenue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40" />
          </label>
          <Select<VerTablero> value={ver} onChange={setVer} options={[...OPCIONES_VER]} ariaLabel="Ver" size="sm" className="w-36" />
          <Select<number | ''>
            value={personaId}
            onChange={setPersonaId}
            options={[{ value: '', label: 'Cualquier persona' }, ...opcionesPersona]}
            ariaLabel="Persona" size="sm" className="w-44"
          />
          {opcionesTipo.length > 0 && (
            <Select<'' | TipoEquipo> value={tipoEquipo} onChange={setTipoEquipo} options={opcionesTipo}
              ariaLabel="Equipo de trabajo" size="sm" className="w-52" />
          )}
          {equiposActivos.length > 0 && (
            <Select<string>
              value={equipo}
              onChange={setEquipo}
              options={[
                { value: '', label: 'Cualquier equipo' },
                ...equiposActivos.map((e) => ({ value: String(e.id), label: e.name })),
                { value: 'sin', label: 'Sin equipo' },
              ]}
              ariaLabel="Equipo" size="sm" className="w-44"
            />
          )}
          <div className="flex flex-wrap items-center gap-1.5" data-recorrido="historial-periodo">
            <div role="tablist" aria-label="Periodo" className="inline-flex overflow-hidden rounded-[7px] border border-border">
              {PERIODOS.map((p) => (
                <button key={p.value} type="button" role="tab" aria-selected={tipoPeriodo === p.value}
                  onClick={() => { setTipoPeriodo(p.value); setReferencia(hoyEnOficina()); }}
                  className={segmento(tipoPeriodo === p.value)}>
                  {p.label}
                </button>
              ))}
            </div>
            {tipoPeriodo !== 'todo' && (
              <>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`${PASO_DE[tipoPeriodo]} anterior`}
                  onClick={() => setReferencia((r) => moverReferencia(tipoPeriodo, r, -1))}>
                  <CaretLeft size={14} />
                </Button>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`${PASO_DE[tipoPeriodo]} siguiente`}
                  onClick={() => setReferencia((r) => moverReferencia(tipoPeriodo, r, 1))}>
                  <CaretRight size={14} />
                </Button>
              </>
            )}
          </div>
        </div>
        <p className="border-t border-border/60 px-4 py-2 text-xs text-muted-foreground lg:px-6" aria-live="polite" data-testid="resumen-historial">
          {cargando ? 'Cargando…' : `${etiquetaDePeriodo(tipoPeriodo, rango)} · ${total} ${total === 1 ? 'tarea hecha' : 'tareas hechas'}`}
        </p>
      </div>

      {!error && porPersona.length > 0 && (
        // Una cifra por persona, en franja (rediseño, gemela de CRM#1441): pulsarla filtra.
        <section aria-label="Por integrante" className="border-b border-border bg-card" data-recorrido="historial-integrantes">
          <h2 className="px-4 pt-3 text-xs text-tenue lg:px-6">Por integrante</h2>
          <div className="flex overflow-x-auto" data-testid="fichas-por-integrante">
            {fichas.map((f) => {
              const elegida = personaId === f.id;
              const esYo = f.id === yo;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={elegida}
                  title={elegida ? 'Quitar el filtro de persona' : `Ver solo lo que hizo ${esYo ? 'yo' : f.nombre}`}
                  onClick={() => setPersonaId((actual) => alternarPersona(actual, f.id))}
                  className={`min-w-[8.5rem] max-w-[14rem] flex-shrink-0 border-r border-border/60 px-4 py-2.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:px-6 ${elegida
                    ? 'bg-info-soft'
                    : 'hover:bg-muted/40'}`}
                >
                  <span className={`block truncate text-xs ${elegida ? 'text-primary' : 'text-muted-foreground'}`}>{esYo ? 'Yo' : f.nombre}</span>
                  <span className="block text-xl font-semibold tabular-nums leading-tight tracking-[-0.01em]">
                    {f.total} <span className="text-xs font-normal text-tenue">{f.total === 1 ? 'tarea' : 'tareas'}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-destructive-soft px-4 py-3 text-sm text-destructive-soft-foreground lg:px-6">
          <p className="font-semibold">No se pudo cargar el historial</p>
          <p>{error}</p>
          <Button size="sm" variant="outline" onClick={cargar}>
            <ArrowClockwise size={14} aria-hidden="true" /> Reintentar
          </Button>
        </div>
      ) : cargando && filas.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">Cargando el historial…</p>
      ) : filas.length === 0 ? (
        <div className="space-y-2 px-4 py-10 text-center lg:px-6">
          <p className="text-sm font-semibold">No hay tareas hechas con estos filtros</p>
          <p className="text-sm text-muted-foreground">Cuando alguien pase una tarea a «Hecha», saldrá aquí.</p>
        </div>
      ) : (
        // Una tarea por fila, de borde a borde.
        <div className="bg-card" data-recorrido="historial-lista">
          <ul data-testid="historial-tareas">
            {filas.map((f) => (
              <li key={f.id} className="flex flex-col gap-2 border-b border-border/60 px-4 py-3 lg:flex-row lg:items-center lg:gap-4 lg:px-6">
                <div className="min-w-0 flex-1 space-y-1">
                  <button
                    type="button"
                    onClick={() => navigate(`/tareas?id=${f.id}`)}
                    className="rounded text-left text-sm font-medium hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                  >
                    {f.title}
                  </button>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {f.team_name && <span>{f.team_name}</span>}
                    {(f.project_name || f.external_project_name) && <span>{f.project_name || f.external_project_name}</span>}
                    {f.area_name && <span>{f.area_name}</span>}
                  </div>
                </div>
                <dl className="grid grid-cols-3 gap-3 text-xs lg:w-[32rem] lg:flex-shrink-0">
                  <div>
                    <dt className="text-tenue">La hizo</dt>
                    <dd>{f.assigned_to_name || 'Sin responsable'}</dd>
                  </div>
                  <div>
                    <dt className="text-tenue">La cerró</dt>
                    <dd className="inline-flex items-center gap-1">
                      <CheckCircle size={12} className="text-success" aria-hidden /> {f.completed_by_name || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-tenue">Cuándo</dt>
                    <dd className="tabular-nums">{fechaYHora(f.completed_at)}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
          {totalPaginas > 1 && (
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2 text-xs text-muted-foreground lg:px-6">
              <span>Página {pagina} de {totalPaginas}</span>
              <div className="flex gap-1.5">
                <Button type="button" variant="outline" size="sm" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>
                  Anterior
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={pagina >= totalPaginas} onClick={() => setPagina((p) => p + 1)}>
                  Siguiente
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Pantalla>
  );
}
