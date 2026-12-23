import Persona from '@/shared/components/ui/Persona';
import { Badge } from '@/shared/components/ui/badge';
import { diasHasta } from '@/shared/lib/fechas';
import { useEffect, useMemo, useState, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { accountingApi } from '../api/accounting.api';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import NombreGestora from '@/shared/components/ui/NombreGestora';
// El recorrido guiado de la pantalla (CRM-ISEIE#619, gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import EmptyState from '@/shared/components/ui/EmptyState';
import { useProyectosDelAmbito } from '@/shared/hooks/useAmbito';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { esRolDeGestora } from '@/shared/lib/roles';
import {
  CurrencyEur, WarningCircle, CaretLeft, CaretRight,
  ListBullets, CalendarBlank,
} from '@phosphor-icons/react';

function fmt(n: number) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n || 0));
}
// Con centimos: es dinero pendiente de cobro, tiene que cuadrar al centimo.
const fmt0 = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n || 0));
function formatDate(d: string | null) { return d ? new Date(d + (String(d).length <= 10 ? 'T00:00:00' : '')).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'; }
// Fecha local YYYY-MM-DD sin desfase de huso.
function ymd(dt: Date) { return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; }
const MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

interface Row {
  tipo: 'cuota' | 'venta'; ref_id: number; conversion_id: number; lead_id: number;
  cliente: string; cliente_email: string | null; producto: string;
  project_id: number; proyecto_nombre: string;
  responsable_id: number | null; gestora_nombre: string | null;
  cuota_numero: number | null; importe: number; vence: string | null; vencido: boolean;
  /** CRM#1103: Stripe ya no la cobrará sola (sigue pendiente). Opcionales: un servidor anterior no los manda. */
  cobro_auto_cancelado_el?: string | null; cobro_auto_cancelado_motivo?: string | null;
}

/** «Cobro auto. cancelado»: la cuota ya no la cobra Stripe sola (CRM#1103). */
function MarcaCancelada({ r }: { r: Row }) {
  if (!r.cobro_auto_cancelado_el) return null;
  return (
    <span title={r.cobro_auto_cancelado_motivo || 'Stripe canceló su cobro automático'}
      className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-destructive/10 text-destructive whitespace-nowrap">
      Cobro auto. cancelado
    </span>
  );
}

export default function ReceivablePage() {
  const navigate = useNavigate();
  const { activeProject } = useProjectContext();
  // El filtro «Proyecto»: los campus del ámbito, sin los de pruebas con «Todos» (#346).
  const campusDelAmbito = useProyectosDelAmbito<{ id: number; nombre?: string }>();
  const { user } = useAuth() as { user: { role?: string } | null };
  const isGestor = esRolDeGestora(user?.role);

  const [items, setItems] = useState<Row[]>([]);
  const [gestoras, setGestoras] = useState<{ id: number; nombre: string }[]>([]);
  const [resumen, setResumen] = useState<{ total_pendiente: number; total_vencido: number; count: number; count_vencidas: number } | null>(null);
  const [loading, setLoading] = useState(true);

  const [view, setView] = useState<'lista' | 'calendario'>('lista');
  const [projectId, setProjectId] = useState<string>(''); // '' = proyecto activo
  const [gestoraId, setGestoraId] = useState<string>('');
  const [from, setFrom] = useState<string>('');
  const [to, setTo] = useState<string>('');
  // `?vencidas=1` (desde «Vencido» del Resumen) abre la lista con lo vencido ya puesto.
  const [searchParams] = useSearchParams();
  const [soloVencidas, setSoloVencidas] = useState(() => searchParams.get('vencidas') === '1');
  const [cal, setCal] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [selDay, setSelDay] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const pid = projectId || activeProject?.id || undefined;
      const params: Record<string, string | number> = {};
      if (pid) params.projectId = Number(pid);
      if (gestoraId) params.responsableId = Number(gestoraId);
      // El calendario SIEMPRE trae todas las cuotas (se navega por mes visualmente);
      // el periodo Desde/Hasta solo aplica en la vista Lista.
      if (view === 'lista' && from) params.from = from;
      if (view === 'lista' && to) params.to = to;
      const res = await accountingApi.receivable(params);
      if (res.success && res.data) {
        setItems(res.data.items || []);
        setGestoras(res.data.gestoras || []);
        setResumen(res.data.resumen || null);
      }
    } finally { setLoading(false); }
  }, [projectId, gestoraId, from, to, view, activeProject?.id]);
  useEffect(() => { load(); }, [load]);

  const visibles = useMemo(() => soloVencidas ? items.filter(r => r.vencido) : items, [items, soloVencidas]);

  // ---- Calendario: buckets por día ----
  const porDia = useMemo(() => {
    const map: Record<string, { total: number; count: number; vencidas: number }> = {};
    for (const r of items) {
      if (!r.vence) continue;
      const key = String(r.vence).slice(0, 10);
      const b = map[key] || (map[key] = { total: 0, count: 0, vencidas: 0 });
      b.total += Number(r.importe); b.count += 1; if (r.vencido) b.vencidas += 1;
    }
    return map;
  }, [items]);

  const celdas = useMemo(() => {
    const first = new Date(cal.y, cal.m, 1);
    const startOffset = (first.getDay() + 6) % 7; // Lunes primero
    const cells: { date: Date; inMonth: boolean }[] = [];
    for (let k = 0; k < 42; k++) {
      const date = new Date(cal.y, cal.m, 1 - startOffset + k);
      cells.push({ date, inMonth: date.getMonth() === cal.m });
    }
    return cells;
  }, [cal]);

  const hoy = ymd(new Date());
  const itemsDelDia = useMemo(() => selDay ? items.filter(r => r.vence && String(r.vence).slice(0, 10) === selDay) : [], [items, selDay]);

  function irMes(delta: number) {
    setSelDay(null);
    setCal(prev => { const d = new Date(prev.y, prev.m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  }
  // El calendario muestra TODAS las cuotas (no se ata al periodo Desde/Hasta).
  function verMesEnCalendario() { setView('calendario'); }

  const totalPend = resumen?.total_pendiente ?? visibles.reduce((s, r) => s + r.importe, 0);

  // Los atajos de periodo, con el que está puesto marcado (pasada 1): las mismas
  // fechas que ponían antes los tres botones sueltos.
  const ahora = new Date();
  const PERIODOS = [
    { l: 'Este mes', desde: ymd(new Date(ahora.getFullYear(), ahora.getMonth(), 1)), hasta: ymd(new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0)) },
    { l: 'Próx. mes', desde: ymd(new Date(ahora.getFullYear(), ahora.getMonth() + 1, 1)), hasta: ymd(new Date(ahora.getFullYear(), ahora.getMonth() + 2, 0)) },
    { l: 'Todas', desde: '', hasta: '' },
  ];

  return (
    // El recorrido trae cada parte a la vista: en el móvil, por debajo de la barra
    // fija de arriba (h-14), no escondida detrás (#619).
    <div className="space-y-5 pb-8 [&_[data-recorrido]]:scroll-mt-20 lg:[&_[data-recorrido]]:scroll-mt-4">
      <PageHeader
        title="Cuentas por cobrar"
        subtitle={isGestor ? 'Tus cobros pendientes y sus vencimientos' : 'Cobros pendientes por gestora, proyecto y periodo'}
        actions={
          <>
          <VerRecorrido id="por-cobrar" listo={!loading} />
          <div data-recorrido="cobrar-vista" className="inline-flex rounded-md border border-border overflow-hidden">
            {/* Lo elegido, en gris marcado y no en azul: el azul queda para la acción principal. */}
            <button onClick={() => setView('lista')} aria-pressed={view === 'lista'} className={`inline-flex items-center gap-1.5 h-9 px-3 text-sm font-medium ${view === 'lista' ? 'bg-muted text-foreground font-semibold' : 'bg-card text-muted-foreground hover:bg-muted'}`}>
              <ListBullets size={14} weight="bold" /> Lista
            </button>
            <button onClick={verMesEnCalendario} aria-pressed={view === 'calendario'} className={`inline-flex items-center gap-1.5 h-9 px-3 text-sm font-medium border-l border-border ${view === 'calendario' ? 'bg-muted text-foreground font-semibold' : 'bg-card text-muted-foreground hover:bg-muted'}`}>
              <CalendarBlank size={14} weight="bold" /> Calendario
            </button>
          </div>
          </>
        }
      />

      {/* Las cuatro cifras en una franja, sin cajas ni iconos de colores; lo vencido
          solo se tiñe cuando lo hay. */}
      <dl data-recorrido="cobrar-tarjetas" className="grid grid-cols-2 gap-x-8 gap-y-4 rounded-lg border border-border bg-card px-5 py-4 md:grid-cols-4">
        {[
          { l: 'Cobros pendientes', v: String(resumen?.count ?? visibles.length), alerta: false },
          { l: 'Total pendiente', v: fmt(totalPend), alerta: false },
          { l: 'Vencidas', v: String(resumen?.count_vencidas ?? 0), alerta: (resumen?.count_vencidas || 0) > 0 },
          { l: 'Importe vencido', v: fmt(resumen?.total_vencido ?? 0), alerta: (resumen?.total_vencido || 0) > 0 },
        ].map((c) => (
          <div key={c.l} className="min-w-0">
            <dt className="truncate text-xs text-muted-foreground">{c.l}</dt>
            <dd className={`truncate text-xl font-semibold tabular-nums ${c.alerta ? 'text-destructive' : ''}`}>{c.v}</dd>
          </div>
        ))}
      </dl>

      {/* Filtros */}
      {/* Sin recuadro propio (pasada 1): pesaba casi lo mismo que la tabla. */}
      <div data-recorrido="cobrar-filtros" className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label className="text-[11px] font-medium text-muted-foreground">Proyecto</label>
          <select value={projectId} onChange={e => setProjectId(e.target.value)} className="h-9 px-2 rounded-md border border-border bg-card text-sm min-w-[160px]">
            <option value="">{activeProject?.nombre || 'Proyecto activo'}</option>
            {campusDelAmbito.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </div>
        {!isGestor && (
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-muted-foreground">Gestora</label>
            <select value={gestoraId} onChange={e => setGestoraId(e.target.value)} className="h-9 px-2 rounded-md border border-border bg-card text-sm min-w-[150px]">
              <option value="">Todas</option>
              {gestoras.map(g => <option key={g.id} value={g.id}>{g.nombre}</option>)}
            </select>
          </div>
        )}
        {view === 'lista' && (
          <>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-muted-foreground">Desde</label>
              <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="h-9 px-2 rounded-md border border-border bg-card text-sm" />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-muted-foreground">Hasta</label>
              <input type="date" value={to} onChange={e => setTo(e.target.value)} className="h-9 px-2 rounded-md border border-border bg-card text-sm" />
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              {/* Un solo grupo, como Lista/Calendario: lo elegido en gris marcado. */}
              <div role="group" aria-label="Periodo" className="inline-flex rounded-md border border-border overflow-hidden">
                {PERIODOS.map((b, i) => {
                  const activo = from === b.desde && to === b.hasta;
                  return (
                    <button key={b.l} type="button" onClick={() => { setFrom(b.desde); setTo(b.hasta); }} aria-pressed={activo}
                      className={`h-9 px-3 text-xs ${i ? 'border-l border-border ' : ''}${activo ? 'bg-muted text-foreground font-semibold' : 'bg-card text-muted-foreground font-medium hover:bg-muted'}`}>
                      {b.l}
                    </button>
                  );
                })}
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground h-9">
                <input type="checkbox" checked={soloVencidas} onChange={e => setSoloVencidas(e.target.checked)} /> Solo vencidas
              </label>
            </div>
          </>
        )}
        {view === 'calendario' && (
          <p className="text-xs text-muted-foreground self-center">El calendario muestra todas las cuotas por su fecha de cobro. Usa ◀ ▶ para cambiar de mes.</p>
        )}
      </div>

      {loading ? (
        <SkeletonTable rows={5} columns={6} />
      ) : view === 'calendario' ? (
        <div data-recorrido="cobrar-calendario" className="bg-card border border-border rounded-lg p-3">
          {/* Nav mes */}
          <div className="flex items-center justify-between mb-3">
            <button onClick={() => irMes(-1)} className="p-1.5 rounded-md hover:bg-muted"><CaretLeft size={16} weight="bold" /></button>
            <h3 className="text-sm font-bold">{MES[cal.m]} {cal.y}</h3>
            <button onClick={() => irMes(1)} className="p-1.5 rounded-md hover:bg-muted"><CaretRight size={16} weight="bold" /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-muted-foreground mb-1">
            {DIAS.map(d => <div key={d}>{d}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {celdas.map((c, idx) => {
              const key = ymd(c.date);
              const b = porDia[key];
              const esHoy = key === hoy;
              const sel = key === selDay;
              return (
                <button key={idx} onClick={() => setSelDay(sel ? null : key)}
                  className={`min-h-[62px] rounded-md border p-1 text-left transition-colors ${c.inMonth ? 'bg-card' : 'bg-muted/30 text-muted-foreground'} ${sel ? 'border-primary ring-1 ring-primary' : 'border-border hover:bg-muted/40'}`}>
                  <div className={`text-[11px] font-semibold ${esHoy ? 'text-primary' : ''}`}>{c.date.getDate()}</div>
                  {b && (
                    <div className="mt-0.5 space-y-0.5">
                      <div className={`text-[10px] font-bold tabular-nums leading-tight ${b.vencidas ? 'text-destructive' : 'text-foreground'}`}>{fmt0(b.total)}</div>
                      <div className="text-[9px] text-muted-foreground">{b.count} cobro{b.count !== 1 ? 's' : ''}</div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {selDay && (
            <div className="mt-4 border-t border-border pt-3">
              <div className="text-xs font-bold text-muted-foreground mb-2">Cobros del {formatDate(selDay)}</div>
              {itemsDelDia.length === 0 ? <p className="text-sm text-muted-foreground">Nada ese día.</p> : (
                <ul className="space-y-1.5">
                  {itemsDelDia.map(r => (
                    <li key={`${r.tipo}-${r.ref_id}`}>
                      <button onClick={() => navigate(`/leads/${r.lead_id}`)} className="w-full text-left flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 hover:bg-muted/40">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate">{r.cliente} {r.cuota_numero ? <span className="text-[10px] font-bold text-primary">· Cuota {r.cuota_numero}</span> : ''}</div>
                          <div className="text-[11px] text-muted-foreground truncate">{r.producto} · {r.proyecto_nombre}{r.gestora_nombre ? <> · <NombreGestora id={r.responsable_id} nombre={r.gestora_nombre} /></> : ''}</div>
                        </div>
                        <span className={`tabular-nums font-semibold text-sm ${r.vencido ? 'text-destructive' : 'text-foreground'}`}>{fmt(r.importe)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      ) : visibles.length === 0 ? (
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <EmptyState icon={CurrencyEur} title="Nada por cobrar" description="No hay cobros pendientes con estos filtros." />
        </div>
      ) : (
        <div data-recorrido="cobrar-lista" className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-[11px] text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-2.5 font-bold">Cliente</th>
                  <th className="text-left px-4 py-2.5 font-bold">Concepto</th>
                  <th className="text-left px-4 py-2.5 font-bold">Proyecto</th>
                  <th className="text-left px-4 py-2.5 font-bold">Gestora</th>
                  <th className="text-right px-4 py-2.5 font-bold">Pendiente</th>
                  <th className="text-left px-4 py-2.5 font-bold">Vence</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map(r => (
                  <tr key={`${r.tipo}-${r.ref_id}`} className="border-b last:border-0 hover:bg-muted/30 cursor-pointer" onClick={() => navigate(`/leads/${r.lead_id}`)}>
                    <td className="px-4 py-3">
                      <Persona nombre={r.cliente} debajo={r.cliente_email} anchoClassName="max-w-56" />
                    </td>
                    {/* Una línea por fila (pasada 1): el concepto largo se corta, con
                        el texto entero al pasar el ratón; proyecto, gestora y fecha no
                        se parten. Así caben el doble de cobros en la pantalla. */}
                    <td className="px-4 py-3">
                      <div className="flex max-w-[320px] items-center">
                        <span className="min-w-0 truncate" title={r.producto || undefined}>{r.producto}</span>
                        {r.cuota_numero ? <span className="ml-1.5 shrink-0 whitespace-nowrap text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">Cuota {r.cuota_numero}</span> : null}
                        <MarcaCancelada r={r} />
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{r.proyecto_nombre}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{r.responsable_id ? <NombreGestora id={r.responsable_id} nombre={r.gestora_nombre || '—'} /> : (r.gestora_nombre || '—')}</td>
                    <td className={`px-4 py-3 text-right tabular-nums font-semibold ${r.vencido ? 'text-destructive' : 'text-foreground'}`}>{fmt(r.importe)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {r.vence ? (
                        <>
                          {r.vencido && <div><Badge variant="destructive">Vencida hace {Math.max(1, -(diasHasta(r.vence) ?? -1))} {diasHasta(r.vence) === -1 ? 'día' : 'días'}</Badge></div>}
                          <span className={r.vencido ? 'text-xs text-tenue' : undefined}>{formatDate(r.vence)}</span>
                        </>
                      ) : <span className="text-muted-foreground">Sin fecha</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile */}
          <div className="md:hidden divide-y divide-border">
            {visibles.map(r => (
              <button key={`${r.tipo}-${r.ref_id}`} type="button" onClick={() => navigate(`/leads/${r.lead_id}`)} className="w-full text-left p-4 space-y-1.5 hover:bg-muted/30">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{r.cliente} {r.cuota_numero ? <span className="text-[10px] font-bold text-primary">· Cuota {r.cuota_numero}</span> : ''}<MarcaCancelada r={r} /></div>
                    <div className="text-xs text-muted-foreground truncate">{r.producto} · {r.proyecto_nombre}</div>
                  </div>
                  <span className={`tabular-nums font-semibold flex-shrink-0 ${r.vencido ? 'text-destructive' : 'text-foreground'}`}>{fmt(r.importe)}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">{r.responsable_id ? <NombreGestora id={r.responsable_id} nombre={r.gestora_nombre || '—'} /> : (r.gestora_nombre || '—')}</span>
                  {r.vence ? (
                    <span className={r.vencido ? 'text-destructive font-semibold' : 'text-muted-foreground'}>
                      {r.vencido && <WarningCircle size={11} weight="fill" className="inline mr-0.5" />}Vence {formatDate(r.vence)}
                    </span>
                  ) : <span className="text-muted-foreground">Sin fecha</span>}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
