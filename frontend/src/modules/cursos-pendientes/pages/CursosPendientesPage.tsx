import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Warning, GraduationCap, Hourglass, Users, ArrowClockwise } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import EmptyState from '@/shared/components/ui/EmptyState';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import {
  cursosApi, ESTADOS, TIPOS, type CursoPendiente, type EstadoCurso, type Resumen,
} from '../api/cursosPendientes.api';
import FichaDelPendiente from '../components/FichaDelPendiente';
import NuevoPendiente from '../components/NuevoPendiente';
import ControlDeSubidas from '../components/ControlDeSubidas';
// El recorrido guiado de la pantalla (#619, tanda I).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';

/**
 * Cursos pendientes, por campus (#336): sustituye al Excel de las tutoras.
 *
 * El campus es lo primero: una pestaña por campus con sus contadores (también
 * los que están a 0, para que se vea que está al día) y «Todos los campus»,
 * agrupado por campus. Dentro, la lista ordenada por fecha comprometida, con los
 * retrasados arriba y en rojo.
 *
 * Una tutora entra y ve primero lo suyo; quien manda, lo de sus campus. Qué ve
 * cada una lo decide el servidor, no esta pantalla.
 */

export const dias = (c: Pick<CursoPendiente, 'dias_para_la_fecha' | 'estado'>): string => {
  const d = c.dias_para_la_fecha;
  if (d == null) return '—';
  // Entregado (#770): la fecha ya no corre para el tutor.
  if (['entregado', 'publicado', 'cerrado', 'cancelado'].includes(c.estado)) return '—';
  if (d === 0) return 'hoy';
  return d < 0 ? `${d} d` : `+${d} d`;
};

const fecha = (iso: string | null) => (iso
  ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
  : '—');

const ESTADO_TONO: Record<EstadoCurso, string> = {
  pendiente_asignar: 'bg-warning-soft text-warning-soft-foreground',
  asignado: 'bg-muted text-foreground',
  en_desarrollo: 'bg-primary/10 text-primary',
  entregado: 'bg-warning-soft text-warning-soft-foreground',
  publicado: 'bg-success-soft text-success-soft-foreground',
  cerrado: 'bg-muted text-muted-foreground',
  cancelado: 'bg-muted text-muted-foreground line-through',
};

function Avance({ c }: { c: CursoPendiente }) {
  const piezas = [c.avance_foto ? 'foto' : null, c.avance_video ? 'vídeo' : null, c.avance_modulos ? `${c.avance_modulos} % módulos` : null].filter(Boolean);
  return <span className="text-muted-foreground">{piezas.length ? piezas.join(' · ') : '—'}</span>;
}

export default function CursosPendientesPage() {
  const { user } = useAuth() as { user: { role?: string; userId?: number; id?: number } | null };
  // El tutor redactor (#708) también desarrolla cursos: ve lo suyo, como una tutora (#770).
  const esTutora = user?.role === 'tutor' || user?.role === 'tutor_redactor';
  const supervisa = user?.role === 'admin' || user?.role === 'superadmin';
  const puedeCrear = ['admin', 'superadmin', 'soporte', 'gestor', 'lider_equipo'].includes(user?.role || '');

  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [cursos, setCursos] = useState<CursoPendiente[]>([]);
  const [campus, setCampus] = useState<number | 'todos'>('todos');
  const [verCerrados, setVerCerrados] = useState(false);
  const [soloRetrasados, setSoloRetrasados] = useState(false);
  const [tutoraFiltro, setTutoraFiltro] = useState<number | ''>('');
  const [cargando, setCargando] = useState(true);
  const [abierto, setAbierto] = useState<number | null>(null);
  const [creando, setCreando] = useState(false);
  // Control de subidas (#771): una segunda vista, para quien lleva las subidas y administración.
  const { can } = usePermission();
  const veSubidas = can('tutores.gestionar');
  const [vista, setVista] = useState<'cursos' | 'subidas'>(
    () => (new URLSearchParams(window.location.search).get('vista') === 'subidas' ? 'subidas' : 'cursos'),
  );
  const enSubidas = veSubidas && vista === 'subidas';

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const params: Record<string, string | number | boolean> = { abiertos: !verCerrados };
      if (campus !== 'todos') params.projectId = campus;
      if (soloRetrasados) params.soloRetrasados = true;
      if (tutoraFiltro) params.tutorId = tutoraFiltro;
      const [r, l] = await Promise.all([cursosApi.resumen(), cursosApi.listar(params)]);
      setResumen(r);
      setCursos(l);
    } catch (e) {
      toast({ title: 'No se pudieron cargar los cursos pendientes', description: (e as Error).message, variant: 'destructive' });
    } finally { setCargando(false); }
  }, [campus, verCerrados, soloRetrasados, tutoraFiltro]);

  useEffect(() => { cargar(); }, [cargar]);

  // Si la página abre con ?curso=ID (el enlace de una notificación), abre su ficha.
  useEffect(() => {
    const id = Number(new URLSearchParams(window.location.search).get('curso'));
    if (id) setAbierto(id);
  }, []);

  const contadores = useMemo(() => {
    if (!resumen) return null;
    return campus === 'todos' ? resumen.total : resumen.campus.find((c) => c.project_id === campus) || null;
  }, [resumen, campus]);

  // Lo que vence esta semana (la tutora lo ve arriba, antes que nada).
  const venceEstaSemana = cursos.filter((c) => !c.retrasado && ['asignado', 'en_desarrollo'].includes(c.estado)
    && c.dias_para_la_fecha != null && c.dias_para_la_fecha >= 0 && c.dias_para_la_fecha <= 7).length;

  // «Todos los campus»: agrupado por campus, en el orden de las pestañas.
  const grupos = useMemo(() => {
    const m = new Map<number, { nombre: string; filas: CursoPendiente[] }>();
    for (const c of cursos) {
      if (!m.has(c.project_id)) m.set(c.project_id, { nombre: c.campus, filas: [] });
      m.get(c.project_id)!.filas.push(c);
    }
    return [...m.entries()];
  }, [cursos]);

  const tutoras = resumen?.carga_por_tutora || [];

  return (
    <Pantalla>
      <PageHeader
        title="Cursos pendientes"
        subtitle="Las formaciones vendidas que todavía no existen en el campus: quién las crea, para cuándo y qué alumnas esperan"
        actions={(
          <>
            <VerRecorrido id="cursos-pendientes" listo={!cargando} />
            {!enSubidas && (
            <button type="button" onClick={cargar} aria-label="Actualizar" disabled={cargando}
              className="inline-flex h-8 items-center rounded-[7px] px-2.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50">
              <ArrowClockwise size={14} className={cargando ? 'animate-spin' : ''} />
            </button>
            )}
            {!enSubidas && puedeCrear && (
              <button type="button" data-recorrido="pendientes-nuevo" onClick={() => setCreando(true)} aria-label="Nuevo pendiente"
                className="inline-flex h-8 items-center gap-1.5 rounded-[7px] bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                <Plus size={14} /> <span className="hidden sm:inline">Nuevo pendiente</span>
              </button>
            )}
          </>
        )}
      />

      {venceEstaSemana > 0 && (
        <p className="flex items-center gap-2 border-b border-border bg-warning-soft px-4 py-2.5 text-sm text-warning-soft-foreground lg:px-6" role="status">
          <Hourglass size={16} /> Esta semana {venceEstaSemana === 1 ? 'vence 1 curso' : `vencen ${venceEstaSemana} cursos`}.
        </p>
      )}

      {/* El campus es lo primero: una pestaña por campus, con sus contadores, también los que están a 0. */}
      <div data-recorrido="pendientes-campus" className="flex overflow-x-auto border-b border-border bg-card px-4 lg:px-6" role="tablist" aria-label="Campus">
        <PestañaCampus
          activa={campus === 'todos'} onClick={() => setCampus('todos')}
          nombre="Todos los campus" abiertos={resumen?.total.abiertos ?? 0} retrasados={resumen?.total.retrasados ?? 0} esperando={resumen?.total.alumnas_esperando ?? 0}
        />
        {resumen?.campus.map((c) => (
          <PestañaCampus
            key={c.project_id} activa={campus === c.project_id} onClick={() => setCampus(c.project_id)}
            nombre={c.campus} abiertos={c.abiertos} retrasados={c.retrasados} esperando={c.alumnas_esperando}
          />
        ))}
      </div>

      {veSubidas && (
        <div data-recorrido="pendientes-vista" className="flex border-b border-border bg-card px-4 lg:px-6" role="tablist" aria-label="Vista">
          {([['cursos', 'Cursos'], ['subidas', 'Control de subidas']] as const).map(([v, etiqueta]) => (
            <button key={v} type="button" role="tab" aria-selected={vista === v} onClick={() => setVista(v)}
              className={`-mb-px h-11 border-b-2 px-3 text-sm font-medium ${vista === v ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
              {etiqueta}
            </button>
          ))}
        </div>
      )}

      {enSubidas ? (
        <ControlDeSubidas projectId={campus === 'todos' ? null : campus} issuerId={null} onAbrirCurso={setAbierto} />
      ) : (<>
      <div data-recorrido="pendientes-filtros" className="fila-desliza flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2.5 lg:px-6">
        {contadores && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm max-sm:w-full max-sm:gap-x-3 max-sm:text-xs max-sm:text-muted-foreground">
            <span><strong className="tabular-nums">{contadores.abiertos}</strong> {contadores.abiertos === 1 ? 'abierto' : 'abiertos'}</span>
            <span className={contadores.retrasados ? 'text-destructive-soft-foreground font-semibold' : ''}><strong className="tabular-nums">{contadores.retrasados}</strong> {contadores.retrasados === 1 ? 'retrasado' : 'retrasados'}</span>
            <span><strong className="tabular-nums">{contadores.alumnas_esperando}</strong> {contadores.alumnas_esperando === 1 ? 'alumna esperando' : 'alumnas esperando'}</span>
            {supervisa && <span><strong className="tabular-nums">{contadores.sin_tutora}</strong> sin tutora</span>}
          </div>
        )}
        <span className="flex-1 max-sm:hidden" />
        <label className="inline-flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={soloRetrasados} onChange={(e) => setSoloRetrasados(e.target.checked)} /> Solo retrasados
        </label>
        <label className="inline-flex items-center gap-1.5 text-xs">
          <input type="checkbox" checked={verCerrados} onChange={(e) => setVerCerrados(e.target.checked)} /> Ver cerrados y cancelados
        </label>
        {supervisa && tutoras.length > 0 && (
          <select
            value={tutoraFiltro} onChange={(e) => setTutoraFiltro(e.target.value ? Number(e.target.value) : '')}
            aria-label="Filtrar por tutora" className="h-8 rounded-md border border-border bg-card px-2 text-xs"
          >
            <option value="">Todas las tutoras</option>
            {tutoras.map((t) => <option key={t.tutor_id} value={t.tutor_id}>{t.tutora} ({t.abiertos})</option>)}
          </select>
        )}
      </div>

      {cargando && !cursos.length ? (
        <p className="border-b border-border bg-card p-6 text-center text-sm text-muted-foreground">Cargando…</p>
      ) : !cursos.length ? (
        <div className="border-b border-border bg-card">
          <EmptyState
            icon={GraduationCap}
            title={campus === 'todos' ? 'No hay cursos pendientes' : 'Este campus está al día'}
            description={esTutora ? 'No tienes ningún curso asignado.' : 'Cuando se venda una formación que todavía no existe, aparecerá aquí.'}
          />
        </div>
      ) : (
        <div data-recorrido="pendientes-lista" className="overflow-x-auto border-b border-border bg-card [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 lg:[&_td:first-child]:pl-6 lg:[&_th:first-child]:pl-6 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4 lg:[&_td:last-child]:pr-6 lg:[&_th:last-child]:pr-6">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium">Formación</th>
                <th className="px-3 py-2.5 text-right font-medium">Alumnas</th>
                <th className="px-3 py-2.5 text-left font-medium">Fecha comprometida</th>
                <th className="px-3 py-2.5 text-right font-medium" title="Negativo = retrasado">Días</th>
                <th className="px-3 py-2.5 text-left font-medium">Estado</th>
                <th className="px-3 py-2.5 text-left font-medium">Avance</th>
                <th className="px-3 py-2.5 text-left font-medium">Tutora</th>
              </tr>
            </thead>
            <tbody>
              {grupos.map(([id, g]) => (
                <Fragment key={id}>
                  {campus === 'todos' && (
                    <tr className="bg-muted/30"><td colSpan={7} className="px-4 py-1.5 text-xs font-medium text-muted-foreground">{g.nombre}</td></tr>
                  )}
                  {g.filas.map((c) => (
                    <tr
                      key={c.id} onClick={() => setAbierto(c.id)}
                      className={`cursor-pointer border-t border-border/60 hover:bg-muted/40 ${c.retrasado ? 'bg-destructive/5' : ''}`}
                    >
                      <td className="px-4 py-2.5">
                        <p className="font-medium">{c.nombre}</p>
                        <p className="text-xs text-muted-foreground">{TIPOS[c.tipo]}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{c.alumnas_esperando}{c.alumnas_total !== c.alumnas_esperando ? <span className="text-muted-foreground"> / {c.alumnas_total}</span> : null}</td>
                      <td className={`px-3 py-2.5 ${c.retrasado ? 'font-semibold text-destructive' : ''}`}>{fecha(c.fecha_comprometida)}</td>
                      <td className={`px-3 py-2.5 text-right tabular-nums whitespace-nowrap ${c.retrasado ? 'font-medium text-destructive' : ''}`}>
                        {c.retrasado && <Warning size={12} weight="fill" className="mr-1 inline" />}{dias(c)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`whitespace-nowrap rounded-full px-1.5 py-px text-[11px] font-medium ${ESTADO_TONO[c.estado]}`}>{ESTADOS[c.estado]}</span>
                      </td>
                      <td className="px-3 py-2.5 text-xs"><Avance c={c} /></td>
                      <td className="px-3 py-2.5 text-xs">{c.tutora || <span className="text-muted-foreground">Sin asignar</span>}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {supervisa && resumen?.carga_por_tutora && resumen.carga_por_tutora.length > 0 && (
        <SupervisionCarga resumen={resumen} />
      )}
      </>)}

      {abierto != null && (
        <FichaDelPendiente
          id={abierto} esTutora={esTutora} supervisa={supervisa}
          onCerrar={() => setAbierto(null)} onCambio={cargar}
        />
      )}
      {creando && (
        <NuevoPendiente
          campus={resumen?.campus || []}
          campusInicial={campus === 'todos' ? null : campus}
          onCerrar={() => setCreando(false)}
          onCreado={() => { setCreando(false); cargar(); }}
        />
      )}
    </Pantalla>
  );
}

function PestañaCampus({ activa, onClick, nombre, abiertos, retrasados, esperando }: {
  activa: boolean; onClick: () => void; nombre: string; abiertos: number; retrasados: number; esperando: number;
}) {
  return (
    <button
      type="button" role="tab" aria-selected={activa} onClick={onClick}
      className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-left transition-colors ${activa ? 'border-foreground' : 'border-transparent hover:bg-muted/40'}`}
    >
      <p className={`whitespace-nowrap text-sm font-medium ${activa ? 'text-foreground' : 'text-muted-foreground'}`}>{nombre}</p>
      <p className="mt-0.5 flex gap-2 whitespace-nowrap text-xs text-muted-foreground tabular-nums">
        <span>{abiertos} abiertos</span>
        <span className={retrasados ? 'font-semibold text-destructive' : ''}>{retrasados} retrasados</span>
        <span>{esperando} esperando</span>
      </p>
    </button>
  );
}

/** La carga de cada tutora y el tiempo medio venta → habilitada, por campus (solo supervisión). */
function SupervisionCarga({ resumen }: { resumen: Resumen }) {
  return (
    <div data-recorrido="pendientes-carga" className="grid grid-cols-1 border-b border-border bg-card md:grid-cols-2">
      <div className="min-w-0 overflow-x-auto border-b border-border px-4 py-5 md:border-b-0 md:border-r lg:px-6">
        <h2 className="text-sm font-semibold">Carga por tutora</h2>
        <p className="mb-2 text-xs text-muted-foreground">Cursos abiertos; un máster pesa más que un curso.</p>
        <table className="w-full text-xs">
          <thead className="text-muted-foreground"><tr>
            <th className="py-1 text-left font-medium">Tutora</th><th className="py-1 text-right font-medium">Cursos</th>
            <th className="py-1 text-right font-medium">Diplomados</th><th className="py-1 text-right font-medium">Másters</th>
            <th className="py-1 text-right font-medium">Retrasados</th>
          </tr></thead>
          <tbody>
            {resumen.carga_por_tutora!.map((t) => (
              <tr key={t.tutor_id} className="border-t border-border">
                <td className="py-1.5 font-medium">{t.tutora}</td>
                <td className="py-1.5 text-right tabular-nums">{t.cursos}</td>
                <td className="py-1.5 text-right tabular-nums">{t.diplomados}</td>
                <td className="py-1.5 text-right tabular-nums">{t.masters}</td>
                <td className={`py-1.5 text-right tabular-nums ${t.retrasados ? 'font-medium text-destructive' : ''}`}>{t.retrasados}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="min-w-0 overflow-x-auto px-4 py-5 lg:px-6">
        <h2 className="text-sm font-semibold">Tiempos, por campus</h2>
        <p className="mb-2 text-xs text-muted-foreground">Desde la venta hasta que la alumna queda habilitada, y publicados con alguien sin habilitar más de 48 h.</p>
        <table className="w-full text-xs">
          <thead className="text-muted-foreground"><tr>
            <th className="py-1 text-left font-medium">Campus</th><th className="py-1 text-right font-medium">Días medios</th>
            <th className="py-1 text-right font-medium">Sin habilitar +48 h</th>
          </tr></thead>
          <tbody>
            {(resumen.indicadores || []).map((i) => (
              <tr key={i.project_id} className="border-t border-border">
                <td className="py-1.5 font-medium">{i.campus}</td>
                <td className="py-1.5 text-right tabular-nums">{i.dias_medios_venta_a_habilitada ?? '—'}</td>
                <td className={`py-1.5 text-right tabular-nums ${i.publicados_sin_habilitar ? 'font-medium text-destructive' : ''}`}>{i.publicados_sin_habilitar}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
