import Persona from '@/shared/components/ui/Persona';
import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { accountingApi } from '../api/accounting.api';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import NombreGestora from '@/shared/components/ui/NombreGestora';
// El recorrido guiado de la pantalla (CRM-ISEIE#619, gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import Segmentado from '@/shared/components/ui/Segmentado';
import EmptyState from '@/shared/components/ui/EmptyState';
import { useProyectosDelAmbito } from '@/shared/hooks/useAmbito';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import Chip from '@/shared/components/ui/Chip';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { esRolDeGestora } from '@/shared/lib/roles';
import {
  CurrencyEur, WarningCircle, CaretLeft, CaretRight,
  ListBullets, CalendarBlank,
} from '@phosphor-icons/react';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import EntreFechas from '@/shared/components/ui/EntreFechas';

// «1.800 €», como la propuesta (pasada 2): con el punto de los miles siempre (es-ES
// no lo pone a cuatro cifras: «6750 €») y los céntimos solo cuando los hay.
const EUR_0 = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always', maximumFractionDigits: 0 } as unknown as Intl.NumberFormatOptions);
const EUR_2 = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always', minimumFractionDigits: 2, maximumFractionDigits: 2 } as unknown as Intl.NumberFormatOptions);
function formatEuros(n: unknown) {
  const v = Number(n || 0);
  return Math.round(v * 100) % 100 === 0 ? EUR_0.format(v) : EUR_2.format(v);
}

// «1.800 €» con el punto de los miles y los céntimos solo cuando los hay (pasada 2):
// sigue cuadrando al céntimo, que es dinero pendiente de cobro.
const fmt = (n: number) => formatEuros(n);
const fmt0 = fmt;
/** Para la casilla del calendario en el móvil: «250 €», «1,2k», «988k». */
const corto = (n: number) => (Math.abs(n) < 1000 ? fmt(n) : `${(n / 1000).toLocaleString('es-ES', { maximumFractionDigits: Math.abs(n) < 10000 ? 1 : 0 })}k`);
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
      className="ml-1.5 text-xs font-medium px-1.5 py-0.5 rounded-full bg-destructive/10 text-destructive whitespace-nowrap">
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
  // Si la carga falla se dice: antes quedaba «Nada por cobrar», como si no hubiera nada (CRM#1570).
  const [fallo, setFallo] = useState(false);
  const peticion = useRef(0);

  const [view, setView] = useState<'lista' | 'calendario'>('lista');
  const [projectId, setProjectId] = useState<string>(''); // '' = proyecto activo
  const [gestoraId, setGestoraId] = useState<string>('');
  const [from, setFrom] = useState<string>('');
  const [to, setTo] = useState<string>('');
  // `?vencidas=1` (desde «Cuotas vencidas» de Hoy) abre la lista con lo vencido ya puesto.
  const [searchParams] = useSearchParams();
  const [soloVencidas, setSoloVencidas] = useState(() => searchParams.get('vencidas') === '1');
  const [cal, setCal] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [selDay, setSelDay] = useState<string | null>(null);

  const load = useCallback(async () => {
    const mia = ++peticion.current;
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
      if (mia !== peticion.current) return; // llegó tarde: ya hay otra con otros filtros
      if (!res.success || !res.data) throw new Error('sin datos');
      setItems(res.data.items || []);
      setGestoras(res.data.gestoras || []);
      setResumen(res.data.resumen || null);
      setFallo(false);
    } catch {
      if (mia !== peticion.current) return;
      setItems([]);
      setResumen(null);
      setFallo(true);
    } finally { if (mia === peticion.current) setLoading(false); }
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
    { l: 'Siempre', desde: '', hasta: '' },
  ];

  // Con un solo campus en la lista, su nombre repetido en cada fila no dice nada y empuja «Vence» fuera de la
  // pantalla. Con varios sale: en su columna si cabe y, si no, debajo del concepto.
  const variosCampus = new Set(visibles.map((r) => r.proyecto_nombre)).size > 1;
  const nVencidas = resumen?.count_vencidas ?? 0;
  // Los filtros, como pastillas de la propuesta (32 de alto): el nombre va dentro
  // (la primera opción) y en el `aria-label`, sin etiqueta encima.
  const CAMPO = 'h-8 min-w-0 w-full rounded-md border border-border bg-card px-2.5 text-sm text-secundario sm:w-auto';

  return (
    /* La forma nueva (pasada 2): cifras de borde a borde, filtros sin recuadro y la
       lista sin caja. `Pantalla` ya pone el margen de scroll de lo que señala el
       recorrido (#941); en el móvil, la barra es más alta. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Cuentas por cobrar"
        subtitle={isGestor ? 'Tus cobros pendientes y sus vencimientos' : 'Cobros pendientes por gestora, proyecto y periodo'}
        actions={
          <>
          <VerRecorrido id="por-cobrar" listo={!loading} />
          {/* Lo elegido, en gris marcado y no en azul: el azul queda para la acción principal.
              En el móvil, solo los iconos: la cabecera cabe en una línea (pasada 2). */}
          <Segmentado
            etiqueta="Vista"
            recorrido="cobrar-vista"
            alto="h-8"
            soloIconoEnMovil
            valor={view}
            onCambiar={(k) => (k === 'lista' ? setView('lista') : verMesEnCalendario())}
            opciones={[
              { clave: 'lista', texto: 'Lista', icono: <ListBullets size={16} /> },
              { clave: 'calendario', texto: 'Calendario', icono: <CalendarBlank size={16} /> },
            ]}
          />
        </>}
      />

      {/* Las cuatro cifras en la franja de Hoy e Impagos; lo vencido, en rojo solo
          cuando lo hay. «Vencidas» también filtra la lista. */}
      {!fallo && (
      <FranjaCifras etiqueta="Resumen de lo que falta por cobrar" recorrido="cobrar-tarjetas">
        <CifraFranja titulo="Cobros pendientes" cifra={String(resumen?.count ?? visibles.length)} />
        <CifraFranja titulo="Total pendiente" cifra={fmt(totalPend)} />
        <CifraFranja
          titulo="Vencidas"
          cifra={String(nVencidas)}
          tono={nVencidas > 0 ? 'peligro' : 'neutro'}
          {...(view === 'lista' ? { onClick: () => setSoloVencidas((v) => !v), activo: soloVencidas } : {})}
        />
        <CifraFranja titulo="Importe vencido" cifra={fmt(resumen?.total_vencido ?? 0)} tono={(resumen?.total_vencido || 0) > 0 ? 'peligro' : 'neutro'} />
      </FranjaCifras>
      )}

      {/* Filtros: sin recuadro, en la fila de la página. Lo vencido, primero (J5): es a lo
          que se viene aquí. */}
      <FilaFiltros recorrido="cobrar-filtros" etiqueta="Filtros de los cobros">
        {view === 'lista' && (
          <>
            {/* Una sola pastilla que se pone y se quita: con «Todas» al lado, los filtros no cabían en una fila a 1280. */}
            <Chip
              activo={soloVencidas}
              onClick={() => setSoloVencidas((v) => !v)}
              aria-pressed={soloVencidas}
              cuenta={nVencidas}
              className={nVencidas > 0 && !soloVencidas ? '[&>b]:text-destructive' : ''}
            >
              Solo vencidas
            </Chip>
          </>
        )}
        <select aria-label="Proyecto" value={projectId} onChange={e => setProjectId(e.target.value)} className={`${CAMPO} sm:max-w-52`}>
          <option value="">{activeProject?.nombre || 'Proyecto activo'}</option>
          {campusDelAmbito.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
        {!isGestor && (
          <select aria-label="Gestora" value={gestoraId} onChange={e => setGestoraId(e.target.value)} className={`${CAMPO} sm:max-w-44`}>
            <option value="">Todas las gestoras</option>
            {gestoras.map(g => <option key={g.id} value={g.id}>{g.nombre}</option>)}
          </select>
        )}
        {view === 'lista' && (
          <>
            {/* Un solo grupo, como Lista/Calendario: lo elegido en gris marcado. */}
            <div role="group" aria-label="Periodo" className="inline-flex h-8 flex-none overflow-hidden rounded-[7px] border border-border">
              {PERIODOS.map((b, i) => {
                const activo = from === b.desde && to === b.hasta;
                return (
                  <button key={b.l} type="button" onClick={() => { setFrom(b.desde); setTo(b.hasta); }} aria-pressed={activo}
                    className={`whitespace-nowrap px-2.5 text-sm ${i ? 'border-l border-border ' : ''}${activo ? 'bg-muted text-foreground font-medium' : 'bg-card text-secundario hover:bg-muted'}`}>
                    {b.l}
                  </button>
                );
              })}
            </div>
            {/* Desde y hasta, a la derecha como el buscador de la propuesta; en el móvil, de dos en dos. */}
            <EntreFechas desde={from} hasta={to} className="sm:ml-auto"
              onDesde={setFrom}
              onHasta={setTo} />
          </>
        )}
      </FilaFiltros>

      {loading ? (
        <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={5} columns={6} /></div>
      ) : fallo ? (
        <div role="alert" className="bg-card rounded-lg border border-border">
          <EmptyState icon={WarningCircle} title="No se han podido cargar los cobros"
            description="No quiere decir que no haya nada por cobrar. Vuelve a intentarlo en un momento."
            action={(
              <button type="button" onClick={() => load()} className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90">
                Reintentar
              </button>
            )} />
        </div>
      ) : view === 'calendario' ? (
        <div data-recorrido="cobrar-calendario" className="border-b border-border bg-card px-4 py-4 lg:px-6">
          {/* Nav mes */}
          <div className="flex items-center justify-between mb-3">
            <button onClick={() => irMes(-1)} aria-label="Mes anterior" className="p-1.5 rounded-md hover:bg-muted"><CaretLeft size={16} /></button>
            <h3 className="text-sm font-semibold">{MES[cal.m]} {cal.y}</h3>
            <button onClick={() => irMes(1)} aria-label="Mes siguiente" className="p-1.5 rounded-md hover:bg-muted"><CaretRight size={16} /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground mb-1">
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
                  className={`min-h-16 rounded-md border p-1 text-left transition-colors ${c.inMonth ? 'bg-card' : 'bg-muted/30 text-muted-foreground'} ${sel ? 'border-primary ring-1 ring-primary' : 'border-border hover:bg-muted/40'}`}>
                  <div className={`text-xs font-semibold ${esHoy ? 'text-primary' : ''}`}>{c.date.getDate()}</div>
                  {b && (
                    <div className="mt-0.5 space-y-0.5">
                      <div className={`text-xs font-semibold tabular-nums leading-tight ${b.vencidas ? 'text-destructive' : 'text-foreground'}`}>
                        <span className="max-sm:hidden">{fmt0(b.total)}</span>
                        {/* En el móvil la casilla mide 38 px: de mil en adelante, abreviado; entero, al abrir el día. */}
                        <span className="whitespace-nowrap text-[11px] sm:hidden">{corto(b.total)}</span>
                      </div>
                      <div className="text-xs text-muted-foreground">{b.count}<span className="max-sm:sr-only"> cobro{b.count !== 1 ? 's' : ''}</span></div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {selDay && (
            <div className="mt-4 border-t border-border pt-3">
              <div className="text-xs font-semibold text-muted-foreground mb-2">Cobros del {formatDate(selDay)}</div>
              {itemsDelDia.length === 0 ? <p className="text-sm text-muted-foreground">Nada ese día.</p> : (
                <ul className="divide-y divide-border/60">
                  {itemsDelDia.map(r => (
                    <li key={`${r.tipo}-${r.ref_id}`}>
                      <button onClick={() => navigate(`/leads/${r.lead_id}`)} className="w-full text-left flex items-center justify-between gap-2 px-2 py-2 hover:bg-muted/40">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold truncate">{r.cliente} {r.cuota_numero ? <span className="text-xs font-medium text-muted-foreground">· Cuota {r.cuota_numero}</span> : ''}</div>
                          <div className="text-xs text-muted-foreground truncate">{r.producto} · {r.proyecto_nombre}{r.gestora_nombre ? <> · <NombreGestora id={r.responsable_id} nombre={r.gestora_nombre} /></> : ''}</div>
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
        <EmptyState icon={CurrencyEur} title="Nada por cobrar" description="No hay cobros pendientes con estos filtros." />
      ) : (
        <div data-recorrido="cobrar-lista" className="border-b border-border bg-card">
          <div className="hidden md:block">
            <Tabla className="tabla-cifras">
              <thead>
                <tr>
                  <Th>Cliente</Th>
                  <Th>Concepto</Th>
                  {variosCampus && <Th className="max-2xl:hidden">Proyecto</Th>}
                  {!isGestor && <Th>Gestora</Th>}
                  <Th numero>Pendiente</Th>
                  <Th>Vence</Th>
                </tr>
              </thead>
              <tbody>
                {visibles.map(r => (
                  <Fila key={`${r.tipo}-${r.ref_id}`} className="cursor-pointer" onClick={() => navigate(`/leads/${r.lead_id}`)}>
                    <Td className="py-2">
                      <Persona nombre={r.cliente} debajo={r.cliente_email} anchoClassName="max-w-48 2xl:max-w-56" />
                    </Td>
                    {/* Una línea por fila (pasada 1): el concepto largo se corta, con
                        el texto entero al pasar el ratón; proyecto, gestora y fecha no
                        se parten. Así caben el doble de cobros en la pantalla. */}
                    <Td>
                      <div className="flex max-w-64 items-center 2xl:max-w-80">
                        <span className="min-w-0 truncate" title={r.producto || undefined}>{r.producto}</span>
                        {r.cuota_numero ? <span className="ml-1.5 shrink-0 whitespace-nowrap text-xs font-medium px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">Cuota {r.cuota_numero}</span> : null}
                        <MarcaCancelada r={r} />
                      </div>
                      {variosCampus && <div className="max-w-64 truncate text-xs text-tenue 2xl:hidden">{r.proyecto_nombre}</div>}
                    </Td>
                    {variosCampus && <Td className="text-muted-foreground max-2xl:hidden">{r.proyecto_nombre}</Td>}
                    {!isGestor && <Td className="text-muted-foreground">{r.responsable_id ? <NombreGestora id={r.responsable_id} nombre={r.gestora_nombre || '—'} /> : (r.gestora_nombre || '—')}</Td>}
                    {/* El importe en negro, como la propuesta; lo vencido lo dice la pastilla roja de al lado. */}
                    <Td numero className="font-medium text-foreground">{fmt(r.importe)}</Td>
                    <Td>
                      {r.vence ? (
                        r.vencido ? (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-destructive/10 px-2 text-xs font-medium text-destructive">
                            <WarningCircle size={12} weight="fill" aria-hidden="true" />
                            Vencida · {formatDate(r.vence)}
                          </span>
                        ) : formatDate(r.vence)
                      ) : <span className="text-muted-foreground">Sin fecha</span>}
                    </Td>
                  </Fila>
                ))}
              </tbody>
            </Tabla>
          </div>

          {/* Móvil: filas de borde a borde, a 16 del borde. */}
          <div className="md:hidden divide-y divide-border">
            {visibles.map(r => (
              <button key={`${r.tipo}-${r.ref_id}`} type="button" onClick={() => navigate(`/leads/${r.lead_id}`)} className="w-full text-left px-4 py-3 space-y-1 hover:bg-muted/30">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{r.cliente} {r.cuota_numero ? <span className="text-xs font-medium text-muted-foreground">· Cuota {r.cuota_numero}</span> : ''}<MarcaCancelada r={r} /></div>
                    <div className="text-xs text-muted-foreground truncate">{r.producto} · {r.proyecto_nombre}</div>
                  </div>
                  <span className={`tabular-nums font-medium flex-shrink-0 text-foreground`}>{fmt(r.importe)}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">{r.responsable_id ? <NombreGestora id={r.responsable_id} nombre={r.gestora_nombre || '—'} /> : (r.gestora_nombre || '—')}</span>
                  {r.vence ? (
                    <span className={r.vencido ? 'text-destructive font-semibold' : 'text-muted-foreground'}>
                      {r.vencido && <WarningCircle size={16} weight="fill" className="inline mr-1 align-[-3px]" />}Vence {formatDate(r.vence)}
                    </span>
                  ) : <span className="text-muted-foreground">Sin fecha</span>}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </Pantalla>
  );
}
