import { useProjectContext } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import { Navigate } from 'react-router-dom';
import PageHeader from '@/shared/components/ui/PageHeader';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Pantalla, Seccion, SeccionesLadoALado } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { useStripeMonitor } from '../hooks/useStripeMonitor';
import MetricLabel from '@/shared/components/ui/MetricLabel';
import useCountUp from '@/shared/hooks/useCountUp';
import {
  ArrowUp, ArrowDown,
  WarningCircle, CreditCard, Robot,
} from '@phosphor-icons/react';
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine,
} from 'recharts';

type Numeric = number | null | undefined;

function fmtMoney(n: Numeric): string {
  return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', maximumFractionDigits: 0 }).format(Number(n || 0));
}
function fmtMoney2(n: Numeric): string {
  return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', maximumFractionDigits: 2 }).format(Number(n || 0));
}
function fmtNum(n: Numeric): string {
  return new Intl.NumberFormat('es-ES').format(Number(n || 0));
}
function fmtPct(n: Numeric): string {
  return `${(Number(n) || 0).toFixed(2)}%`;
}
function fmtMes(s: string | null | undefined): string {
  const [y, m] = (s || '').split('-');
  if (!y) return String(s ?? '');
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' });
}

export default function IADashboardPage() {
  const { user } = useAuth();
  const { activeProject } = useProjectContext();
  const { metrics, mrrDelta, subsDelta, churnTrend, loading, error } = useStripeMonitor(activeProject?.id);

  // Solo SA/A (por si alguien navega directo)
  if (user && user.role !== 'superadmin' && user.role !== 'admin') {
    return <Navigate to="/" replace />;
  }

  const isIaProject = activeProject?.type === 'ia';
  const hasData = metrics && metrics.mrr > 0;

  // Rediseño #1030: de borde a borde, sin tarjetas. Cifras en franja y gráficas en
  // secciones, dos a dos en el PC.
  return (
    <Pantalla>
      <PageHeader
        title="Dashboard IA"
        subtitle={activeProject ? `${activeProject.nombre} — Stripe SaaS Monitor` : 'Selecciona un proyecto IA'}
      />

      {!activeProject ? (
        <div className="border-b border-border bg-card">
          <EmptyState icon={Robot} title="Sin proyecto" description="Elige un proyecto IA del selector lateral" />
        </div>
      ) : !isIaProject && !loading ? (
        <div className="border-b border-border bg-card">
          <EmptyState
            icon={Robot}
            title="Proyecto no IA"
            description={`${activeProject.nombre} es un proyecto CRM. El dashboard IA solo aplica a proyectos tipo "ia" (Psicologo IA, Nutricionista IA, Tarot IA).`}
          />
        </div>
      ) : error ? (
        <div className="border-b border-border bg-card px-4 py-8 text-center text-sm lg:px-6">
          <WarningCircle size={24} className="text-destructive mx-auto mb-2" weight="regular" aria-hidden="true" />
          <p className="text-destructive font-semibold mb-1">No se pudieron cargar las metricas</p>
          <p className="text-[12.5px] text-muted-foreground">{error}</p>
        </div>
      ) : loading ? (
        <div className="grid grid-cols-2 border-b border-border md:grid-cols-4" aria-busy="true">
          {[1, 2, 3, 4].map(i => <div key={i} className="h-[86px] animate-pulse border-r border-border/60 bg-muted/40 last:border-r-0" />)}
        </div>
      ) : !hasData ? (
        <div className="border-b border-border bg-card">
          <EmptyState
            icon={CreditCard}
            title="Sin datos de Stripe"
            description={`Aun no hay suscripciones registradas en Stripe para ${activeProject.nombre}, o las credenciales no estan configuradas.`}
          />
        </div>
      ) : (
        <>
          {/* Cifras principales */}
          <FranjaCifras etiqueta="Las cifras de Stripe">
            <KpiHero
              label="MRR actual"
              term="MRR"
              numericValue={metrics.mrr}
              format={fmtMoney}
              delta={mrrDelta}
              tone="primary"
            />
            <KpiHero
              label="Suscripciones activas"
              numericValue={metrics.activeSubs}
              format={fmtNum}
              delta={subsDelta}
              tone="success"
            />
            <KpiHero
              label="Churn rate mensual"
              term="Churn"
              numericValue={metrics.churnRate}
              format={fmtPct}
              delta={churnTrend ? { pct: churnTrend.delta, growing: !churnTrend.improving, suffix: 'pp' } : null}
              tone={metrics.churnRate > 5 ? 'destructive' : 'default'}
            />
            <KpiHero
              label="Cobros fallidos"
              numericValue={metrics.failedPayments}
              format={fmtNum}
              tone={metrics.failedPayments > 0 ? 'warning' : 'default'}
            />
          </FranjaCifras>

          {/* Movimientos del mes */}
          <FranjaCifras etiqueta="Los movimientos del mes">
            <CifraFranja
              titulo={<span className="inline-flex items-center gap-1"><ArrowUp size={12} weight="bold" className="text-success" aria-hidden="true" />Nuevas suscripciones (mes)</span>}
              cifra={<span className="text-success">+{metrics.newSubs}</span>}
            />
            <CifraFranja
              titulo={<span className="inline-flex items-center gap-1"><ArrowDown size={12} weight="bold" className="text-destructive" aria-hidden="true" />Cancelaciones (mes)</span>}
              cifra={<span className="text-destructive">−{metrics.cancelledSubs}</span>}
            />
          </FranjaCifras>

          {/* Gráficas: MRR + Churn */}
          <SeccionesLadoALado>
            {/* MRR evolution */}
            <Seccion
              titulo="Evolucion MRR"
              detalle="Últimos 12 meses"
              accion={mrrDelta && (
                <span className={`text-[12.5px] font-semibold ${mrrDelta.growing ? 'text-success' : 'text-destructive'}`}>
                  {mrrDelta.growing ? '↑' : '↓'} {Math.abs(mrrDelta.pct)}% vs mes anterior
                </span>
              )}
            >
              <ResponsiveContainer width="100%" height={220} minHeight={200}>
                <LineChart data={metrics.evolution12Months} margin={{ top: 5, right: 12, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="2 4" stroke="#f3f4f6" />
                  <XAxis dataKey="mes" stroke="#9ca3af" fontSize={11} tickLine={false} axisLine={false} tickFormatter={fmtMes} />
                  <YAxis stroke="#9ca3af" fontSize={11} tickLine={false} axisLine={false} tickFormatter={v => v >= 1000 ? `${Math.round(v/1000)}k` : v} />
                  <Tooltip
                    contentStyle={{ borderRadius: 6, border: '1px solid #e5e7eb', fontSize: 12 }}
                    formatter={(v) => fmtMoney2(Number(v))}
                    labelFormatter={(v) => fmtMes(String(v))}
                  />
                  <Line type="monotone" dataKey="mrr" name="MRR" stroke="#3b82f6" strokeWidth={2} dot={{ fill: '#3b82f6', r: 3 }} activeDot={{ r: 5 }} />
                </LineChart>
              </ResponsiveContainer>
            </Seccion>

            {/* Churn rate evolution */}
            <Seccion
              titulo={<MetricLabel term="Churn">Churn rate mensual</MetricLabel>}
              detalle="Tendencia de cancelaciones"
              accion={churnTrend && (
                <span className={`text-[12.5px] font-semibold ${churnTrend.improving ? 'text-success' : 'text-destructive'}`}>
                  {churnTrend.improving ? '↓' : '↑'} {Math.abs(churnTrend.delta)} pp vs mes ant.
                </span>
              )}
            >
              <ResponsiveContainer width="100%" height={220} minHeight={200}>
                <BarChart data={metrics.evolution12Months} margin={{ top: 5, right: 12, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="2 4" stroke="#f3f4f6" />
                  <XAxis dataKey="mes" stroke="#9ca3af" fontSize={11} tickLine={false} axisLine={false} tickFormatter={fmtMes} />
                  <YAxis stroke="#9ca3af" fontSize={11} tickLine={false} axisLine={false} tickFormatter={v => `${v}%`} />
                  <Tooltip
                    cursor={{ fill: '#f9fafb' }}
                    contentStyle={{ borderRadius: 6, border: '1px solid #e5e7eb', fontSize: 12 }}
                    formatter={(v) => fmtPct(Number(v))}
                    labelFormatter={(v) => fmtMes(String(v))}
                  />
                  <ReferenceLine y={5} stroke="#ef4444" strokeDasharray="3 3" label={{ value: 'Alerta 5%', position: 'right', fill: '#ef4444', fontSize: 10 }} />
                  <Bar dataKey="churnRate" name="Churn" fill="#ef4444" radius={[3, 3, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </Seccion>
          </SeccionesLadoALado>

          {/* Chart Subs activas evolution */}
          <Seccion titulo="Suscripciones activas" detalle="Acumulado mensual de subs activas">
            <ResponsiveContainer width="100%" height={200} minHeight={180}>
              <LineChart data={metrics.evolution12Months} margin={{ top: 5, right: 12, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="2 4" stroke="#f3f4f6" />
                <XAxis dataKey="mes" stroke="#9ca3af" fontSize={11} tickLine={false} axisLine={false} tickFormatter={fmtMes} />
                <YAxis stroke="#9ca3af" fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 6, border: '1px solid #e5e7eb', fontSize: 12 }}
                  formatter={(v) => fmtNum(Number(v))}
                  labelFormatter={(v) => fmtMes(String(v))}
                />
                <Line type="monotone" dataKey="activeSubs" name="Subs activas" stroke="#10b981" strokeWidth={2} dot={{ fill: '#10b981', r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </Seccion>
        </>
      )}
    </Pantalla>
  );
}

type Tone = 'primary' | 'success' | 'warning' | 'destructive' | 'default';

interface KpiHeroProps {
  label: string;
  term?: string;
  value?: string | number;
  numericValue?: number;
  format?: (n: number) => string;
  delta?: { pct: number; growing: boolean; suffix?: string } | null;
  tone?: Tone;
}

/** Una cifra de la franja, con su número animado y la variación del mes. */
function KpiHero({ label, term, value, numericValue, format, delta, tone = 'default' }: KpiHeroProps) {
  // Rediseño #1030: el tono ya no pinta un icono; colorea la cifra si es un aviso.
  const colorCifra = {
    primary: undefined,
    success: undefined,
    warning: 'text-warning',
    destructive: 'text-destructive',
    default: undefined,
  }[tone];

  const useAnimation = typeof numericValue === 'number' && Number.isFinite(numericValue);
  const animated = useCountUp(useAnimation ? numericValue : 0);
  const display = useAnimation
    ? (format ? format(animated) : Math.round(animated))
    : value;

  return (
    <CifraFranja
      titulo={term ? <MetricLabel term={term}>{label}</MetricLabel> : label}
      cifra={<span className={colorCifra}>{display}</span>}
      detalle={delta && (
        <span className={`inline-flex items-center gap-0.5 font-medium ${delta.growing ? 'text-success' : 'text-destructive'}`}>
          {delta.growing ? <ArrowUp size={11} weight="bold" aria-hidden="true" /> : <ArrowDown size={11} weight="bold" aria-hidden="true" />}
          {Math.abs(delta.pct)}{delta.suffix || '%'}
        </span>
      )}
    />
  );
}
