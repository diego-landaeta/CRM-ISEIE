import Persona from '@/shared/components/ui/Persona';
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  Plus, CurrencyEur, ArrowRight,
} from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectContext } from '@/contexts/ProjectContext';
import { toast } from '@/shared/hooks/useToast';
import { useConfirm } from '@/shared/components/ui/useConfirm';
import usePermission from '@/shared/hooks/usePermission';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
// El recorrido guiado de la pantalla (CRM-ISEIE#619, gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { hoyEnMadrid } from '@/shared/lib/fechas';

const RulesDialog = lazy(() => import('../components/RulesDialog'));

type Estado = 'pendiente' | 'pagado' | 'cancelado';

interface CommissionRow {
  id: number;
  conversion_id: number;
  user_id: number;
  user_nombre: string;
  product_nombre: string | null;
  producto_contratado: string;
  lead_nombre: string;
  conv_total: string | number;
  conv_pagado: string | number;
  importe_comision: string | number;
  // La API devuelve las columnas de `commissions` (migración 003): `pct` e
  // `importe_base`. Se leían `porcentaje` y `conv_total`: el % salía a 0 y la base
  // enseñaba el total de la venta (en MultiCRM ya se leían bien).
  pct: string | number;
  importe_base: string | number;
  estado: Estado;
  fecha_pago: string | null;
  fecha_compra: string;
  proyecto_nombre: string;
  created_at: string;
}

interface Stats {
  total: string | number;
  pagado: string | number;
  pendiente: string | number;
  cantidad: string | number;
}

const PERIODS: Record<string, { label: string; from: () => string | null; to: () => string | null }> = {
  current:  { label: 'Mes actual',   from: () => new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10), to: () => null },
  previous: { label: 'Mes pasado',   from: () => new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).toISOString().slice(0, 10), to: () => new Date(new Date().getFullYear(), new Date().getMonth(), 0).toISOString().slice(0, 10) },
  ytd:      { label: 'Año en curso', from: () => `${new Date().getFullYear()}-01-01`, to: () => null },
  all:      { label: 'Todo',         from: () => null, to: () => null },
};

function fmt(n: number | string, currency = 'EUR'): string {
  const v = Number(n || 0);
  try {
    return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
  } catch {
    return `${v.toFixed(2)} ${currency}`;
  }
}

function pctFmt(n: number | string): string {
  return `${Math.round(Number(n || 0))}%`;
}

// Rediseño (gemela de CRM#1441): una cifra de la franja, sin caja. Lo pendiente, en ámbar;
// lo pagado y lo cancelado, en el color del texto (el tono va en la cifra, no en una caja).
function KpiSmall({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: 'pending' | 'paid' | 'cancelled' }) {
  return <CifraFranja titulo={label} cifra={value} detalle={hint} tono={accent === 'pending' ? 'aviso' : accent === 'cancelled' ? 'peligro' : 'neutro'} />;
}

const ESTADO_LABEL: Record<Estado, string> = { pendiente: 'Pendiente', pagado: 'Pagada', cancelado: 'Cancelada' };
const ESTADO_BADGE: Record<Estado, string> = {
  pendiente: 'bg-warning-soft text-warning-soft-foreground',
  pagado:    'bg-success-soft text-success-soft-foreground',
  cancelado: 'bg-destructive-soft text-destructive-soft-foreground',
};

export default function CommissionsPage() {
  const { user } = useAuth();
  const { activeProject } = useProjectContext();
  const confirm = useConfirm();
  // Lo que dice el servidor (#423): sale si salía antes Y tiene el permiso.
  const { can } = usePermission();
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';

  // Las reglas se ponen en su ventana (gemela del 360); antes los botones llevaban a Roles, donde no están.
  const puedeReglas = isAdmin && can('commissions.reglas');
  const [reglasAbiertas, setReglasAbiertas] = useState(false);

  const [period, setPeriod] = useState('current');
  const [estadoFilter, setEstadoFilter] = useState<Estado | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [rows, setRows] = useState<CommissionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState<number | null>(null);

  const periodParams = useMemo(() => {
    const p = PERIODS[period];
    const params: Record<string, string> = {};
    const from = p?.from?.();
    const to = p?.to?.();
    if (from) params.from = from;
    if (to)   params.to = to;
    if (activeProject?.id) params.projectId = String(activeProject.id);
    return params;
  }, [period, activeProject?.id]);

  async function loadAll() {
    if (!user) return;
    setLoading(true);
    try {
      const baseList = isAdmin ? '/commissions' : '/commissions/me';
      const baseStats = isAdmin ? '/commissions/stats' : '/commissions/me/stats';
      const qsParts = Object.entries(periodParams).map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
      if (estadoFilter) qsParts.push(`estado=${estadoFilter}`);
      const qs = qsParts.length ? `?${qsParts.join('&')}` : '';
      const qsStats = Object.entries(periodParams).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
      const [listRes, statsRes] = await Promise.all([
        client.get(`${baseList}${qs}`).catch(() => ({ success: false, data: [] })),
        client.get(`${baseStats}${qsStats ? '?' + qsStats : ''}`).catch(() => ({ success: false, data: null })),
      ]);
      setRows(Array.isArray((listRes as any).data) ? (listRes as any).data : []);
      setStats((statsRes as any).data || null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadAll(); /* eslint-disable-next-line */ }, [user?.id, periodParams, estadoFilter]);

  async function handlePay(row: CommissionRow) {
    if (row.estado !== 'pendiente') return;
    if (!(await confirm({ title: 'Marcar como pagada', message: `¿Marcar como pagada la comisión de ${row.user_nombre} (${fmt(row.importe_comision)})?`, confirmLabel: 'Marcar pagada' }))) return;
    setPaying(row.id);
    try {
      const today = hoyEnMadrid();
      await client.patch(`/commissions/${row.id}/pay`, { fecha_pago: today, notas: 'Pagada desde panel' });
      toast({ title: 'Comisión pagada', description: `${row.user_nombre}: ${fmt(row.importe_comision)}` });
      await loadAll();
    } catch (err: any) {
      toast({ title: 'No se pudo marcar como pagada', description: err?.message || 'Error', variant: 'destructive' });
    } finally {
      setPaying(null);
    }
  }

  const visible = useMemo(() => {
    if (!estadoFilter) return rows;
    return rows.filter((r) => r.estado === estadoFilter);
  }, [rows, estadoFilter]);

  const totalPagar = Number(stats?.pendiente || 0);
  const totalPagado = Number(stats?.pagado || 0);
  const cantidad = Number(stats?.cantidad || 0);

  return (
    // El recorrido trae cada parte a la vista: en el móvil, por debajo de la barra
    // fija de arriba (h-14), no escondida detrás (#619).
    <Pantalla>
      <PageHeader
        title="Comisiones"
        subtitle={isAdmin
              ? 'Calcula y paga las comisiones de tus gestores por cada venta cerrada.'
              : 'Estas son tus comisiones devengadas por las ventas que has cerrado.'}
        actions={(
          <>
          <div className="flex flex-wrap items-center gap-2">
          <VerRecorrido id="comisiones" listo={!loading} />
          <select
            data-recorrido="comisiones-periodo"
            aria-label="Periodo"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="h-8 px-2.5 rounded-[7px] bg-card border border-border text-sm focus:outline-none focus:ring-4 focus:ring-primary/10"
          >
            {Object.entries(PERIODS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
          </select>
          {puedeReglas && (
            <button
              type="button"
              onClick={() => setReglasAbiertas(true)}
              aria-label="Nueva regla"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
            >
              <Plus size={14} />
              <span className="hidden sm:inline">Nueva regla</span>
            </button>
          )}
        </div>
          </>
        )}
      />

      <FranjaCifras etiqueta="Las comisiones del periodo" recorrido="comisiones-tarjetas">
        <KpiSmall label="Total a pagar"     value={fmt(totalPagar)}  hint={PERIODS[period].label} accent="pending" />
        <KpiSmall label="Pagado en periodo" value={fmt(totalPagado)} hint={((n) => (n === 1 ? '1 comisión' : `${n} comisiones`))(rows.filter((r) => r.estado === 'pagado').length)} accent="paid" />
        <KpiSmall label="Comisiones"        value={String(cantidad)} hint="Total del periodo" />
        <KpiSmall label="Importe medio"     value={fmt(cantidad > 0 ? Number(stats?.total || 0) / cantidad : 0)} hint="Por comisión" />
      </FranjaCifras>

      <section className="grid grid-cols-1 border-b border-border bg-card lg:grid-cols-3">
        <div data-recorrido="comisiones-lista" className="min-w-0 border-b border-border lg:col-span-2 lg:border-b-0 lg:border-r">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-4 border-b border-border lg:px-6">
            <div>
              <h3 className="text-sm font-semibold">Comisiones del periodo</h3>
              <p className="text-xs text-muted-foreground mt-0.5">Ordenadas por fecha de venta más reciente.</p>
            </div>
            <div data-recorrido="comisiones-estado" className="fila-desliza flex flex-wrap items-center gap-1.5 text-sm">
              <button
                onClick={() => setEstadoFilter(null)}
                className={`h-7 px-2 rounded-[7px] inline-flex items-center gap-1 font-medium transition-colors ${estadoFilter === null ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
              >Todas</button>
              <button
                onClick={() => setEstadoFilter('pendiente')}
                className={`h-7 px-2 rounded-[7px] inline-flex items-center gap-1 font-medium transition-colors ${estadoFilter === 'pendiente' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
              >Pendientes</button>
              <button
                onClick={() => setEstadoFilter('pagado')}
                className={`h-7 px-2 rounded-[7px] inline-flex items-center gap-1 font-medium transition-colors ${estadoFilter === 'pagado' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
              >Pagadas</button>
              <button
                onClick={() => setEstadoFilter('cancelado')}
                className={`h-7 px-2 rounded-[7px] inline-flex items-center gap-1 font-medium transition-colors ${estadoFilter === 'cancelado' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
              >Canceladas</button>
            </div>
          </div>

          {loading ? (
            <div className="p-10 text-center text-sm text-muted-foreground">Cargando comisiones…</div>
          ) : visible.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-16 px-6">
              <CurrencyEur size={22} className="mb-3 text-muted-foreground" aria-hidden />
              <h4 className="font-medium text-foreground mb-1">
                {estadoFilter ? `Sin comisiones ${ESTADO_LABEL[estadoFilter].toLowerCase()}` : 'Sin comisiones en el periodo'}
              </h4>
              <p className="text-xs text-muted-foreground max-w-xs">
                Las comisiones se calculan automáticamente al cerrar una venta, según las reglas activas.
              </p>
            </div>
          ) : (
            <>
              <div className="hidden md:grid grid-cols-[1.4fr_1.2fr_0.8fr_0.5fr_0.7fr_0.7fr_0.4fr] gap-3 px-4 py-2.5 border-b border-border text-xs font-medium text-muted-foreground lg:px-6">
                <div>Gestor</div>
                <div>Producto</div>
                <div>Importe base</div>
                <div>%</div>
                <div className="text-right">Comisión</div>
                <div className="text-right">Estado</div>
                <div className="text-right"></div>
              </div>
              <div className="divide-y divide-border">
                {visible.map((r) => (
                  <div key={r.id} className="px-4 lg:px-6 py-3 md:grid md:grid-cols-[1.4fr_1.2fr_0.8fr_0.5fr_0.7fr_0.7fr_0.4fr] md:gap-3 md:items-center hover:bg-muted/40 transition-colors">
                    <Persona nombre={r.user_nombre} debajo={r.lead_nombre} />
                    <div className="text-xs text-muted-foreground truncate mt-1 md:mt-0">{r.product_nombre || r.producto_contratado}</div>
                    <div className="text-xs text-muted-foreground tabular-nums">{fmt(r.importe_base)}</div>
                    <div className="text-xs tabular-nums">{pctFmt(r.pct)}</div>
                    <div className="text-right font-medium tabular-nums">{fmt(r.importe_comision)}</div>
                    <div className="text-right">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${ESTADO_BADGE[r.estado]}`}>
                        {ESTADO_LABEL[r.estado]}
                      </span>
                    </div>
                    <div className="text-right">
                      {isAdmin && can('commissions.pagar') && r.estado === 'pendiente' ? (
                        <button
                          onClick={() => handlePay(r)}
                          disabled={paying === r.id}
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50"
                        >
                          {paying === r.id ? 'Pagando…' : <>Pagar <ArrowRight size={10} weight="bold" /></>}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="min-w-0 divide-y divide-border">
          <div data-recorrido="comisiones-reglas" className="px-4 py-5 lg:px-6">
            <h3 className="text-sm font-semibold mb-1">Reglas por gestor</h3>
            <p className="text-xs text-muted-foreground mb-3">
              Define qué % cobra cada gestor por cada producto. Sin regla = 0%.
            </p>
            {puedeReglas ? (
              <button
                type="button"
                onClick={() => setReglasAbiertas(true)}
                className="-ml-2.5 inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[7px] text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <Plus size={13} />
                Configurar reglas
              </button>
            ) : (
              <p className="text-xs text-muted-foreground italic">Las reglas las pone quien tiene el permiso de reglas de comisión.</p>
            )}
          </div>

          <div className="px-4 py-5 lg:px-6">
            <h3 className="text-sm font-semibold mb-3">Cómo funciona</h3>
            <ol className="space-y-2.5 text-xs text-muted-foreground">
              <li className="flex gap-2.5">
                <span className="flex-shrink-0 w-5 h-5 rounded-full bg-muted text-muted-foreground text-[11px] font-medium flex items-center justify-center">1</span>
                <span>Se define una <strong className="text-foreground">regla</strong>: gestor X cobra Y% por producto Z (o por todos).</span>
              </li>
              <li className="flex gap-2.5">
                <span className="flex-shrink-0 w-5 h-5 rounded-full bg-muted text-muted-foreground text-[11px] font-medium flex items-center justify-center">2</span>
                <span>Al cerrar una venta, se <strong className="text-foreground">crea la comisión</strong> automáticamente.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="flex-shrink-0 w-5 h-5 rounded-full bg-muted text-muted-foreground text-[11px] font-medium flex items-center justify-center">3</span>
                <span>Al final del mes, el admin <strong className="text-foreground">marca como pagadas</strong> las transferidas.</span>
              </li>
            </ol>
          </div>
        </div>
      </section>

      <Suspense fallback={null}>
        {reglasAbiertas && <RulesDialog onClose={() => setReglasAbiertas(false)} onSaved={loadAll} />}
      </Suspense>
    </Pantalla>
  );
}
