import { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { conMayuscula } from '@/shared/lib/fechas';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useDashboard } from '@/shared/hooks/useDashboard';
import ActividadDeHoy from '@/shared/components/dashboard/ActividadDeHoy';
import { TarjetaActividad } from '@/modules/reports/components/ActividadPorComercial';
import { ambitoComoObjeto } from '@/shared/lib/ambitoInforme';
import PrioridadesEnHoy from '@/modules/proceso/components/PrioridadesEnHoy';
import ParaHoyYManana from '@/shared/components/dashboard/ParaHoyYManana';
import CifrasDeHoy from '@/shared/components/dashboard/CifrasDeHoy';
import { BLOQUES_PLANOS } from '@/shared/components/ui/Seccion';
import NecesitaTuAtencion from '@/shared/components/dashboard/NecesitaTuAtencion';
import EquipoHoy from '@/shared/components/dashboard/EquipoHoy';
import ColaDeHoy from '@/shared/components/dashboard/ColaDeHoy';
import PersonaDeHoy from '@/shared/components/dashboard/PersonaDeHoy';
import usePermission from '@/shared/hooks/usePermission';
import BloquePlegable from '@/shared/components/ui/BloquePlegable';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { PROCESO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
import { useStripeMonitor } from '@/modules/ia-dashboard/hooks/useStripeMonitor';

const LeadDrawer = lazy(() => import('@/modules/leads/components/LeadDrawer'));
import AvisoHuecosFacturas from '@/modules/invoices/components/AvisoHuecosFacturas';
import {
  Users,
  CheckCircle,
  ArrowRight,
  WarningCircle,
  ArrowClockwise,
  CurrencyEur,
  TrendDown,
  ArrowUp as ArrowUpIcon,
  ArrowDown as ArrowDownIcon,
  CreditCard,
  Plus,
} from '@phosphor-icons/react';
import { Button } from '@/shared/components/ui/button';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  Cell,
} from 'recharts';
import StatusBadge from '@/shared/components/ui/StatusBadge';
import ChannelBadge, { CHANNEL_LABELS } from '@/shared/components/ui/ChannelBadge';
import EmptyState from '@/shared/components/ui/EmptyState';
import PageHeader from '@/shared/components/ui/PageHeader';
import ComoVoy from '@/modules/reports/components/ComoVoy';
import SkeletonTable, { SkeletonCard } from '@/shared/components/ui/SkeletonTable';
import ConversionFunnel from '@/shared/components/dashboard/ConversionFunnel';
import PerformanceInsights from '@/shared/components/dashboard/PerformanceInsights';
const TopProductsCard = lazy(() => import('@/modules/sales/components/TopProductsCard'));
const CursosVendidosCard = lazy(() => import('@/modules/sales/components/CursosVendidosCard'));

function CustomTooltip({ active, payload, label, suffix = 'leads' }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-zinc-900 text-white text-xs font-semibold px-3 py-2 rounded-lg">
      {label}: <span className="text-info">{payload[0].value} {suffix}</span>
    </div>
  );
}

// «Cómo voy» es una tarjeta en otras pantallas; en la columna de «Hoy» se queda
// plana, como un bloque más (16 arriba y abajo, 22 a los lados, raya fina debajo).
const COMO_VOY_EN_COLUMNA = 'empty:hidden [&>section]:rounded-none [&>section]:border-0 [&>section]:border-b [&>section]:border-border/60 [&>section]:px-4 [&>section]:py-4 lg:[&>section]:px-[22px]';
// En una línea (J1), arriba de la columna de la gestora: 12 arriba y abajo.
const COMO_VOY_EN_LINEA = 'empty:hidden [&>section]:rounded-none [&>section]:border-0 [&>section]:border-b [&>section]:border-border/60 [&>section]:px-4 [&>section]:py-3 lg:[&>section]:px-6';

function fmtMoney(n) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always', currency: 'EUR', maximumFractionDigits: 0 }).format(Number(n || 0));
}
function fmtNum(n) { return new Intl.NumberFormat('es-ES').format(Number(n || 0)); }
function fmtPct(n) { return `${(Number(n) || 0).toFixed(2)}%`; }

function SaasMonitor({ projectId }) {
  const { metrics, mrrDelta, subsDelta, loading } = useStripeMonitor(projectId);
  if (loading) return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {[1,2,3,4].map(i => <div key={i} className="h-28 bg-muted/50 rounded-lg animate-pulse" />)}
    </div>
  );
  if (!metrics || metrics.mrr === 0) return null;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <CreditCard size={16} className="text-indigo-soft-foreground" weight="duotone" />
        <h2 className="font-semibold text-sm">Monitor SaaS — Stripe</h2>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { icon: CurrencyEur, label: 'MRR actual', value: fmtMoney(metrics.mrr), delta: mrrDelta, color: 'text-indigo-soft-foreground bg-indigo-soft' },
          { icon: Users, label: 'Suscripciones activas', value: fmtNum(metrics.activeSubs), delta: subsDelta, color: 'text-info-soft-foreground bg-info-soft' },
          { icon: TrendDown, label: 'Churn rate', value: fmtPct(metrics.churnRate), tone: metrics.churnRate > 5 ? 'red' : 'emerald', color: metrics.churnRate > 5 ? 'text-destructive bg-destructive-soft' : 'text-success-soft-foreground bg-success-soft' },
          { icon: WarningCircle, label: 'Cobros fallidos', value: fmtNum(metrics.failedPayments), color: metrics.failedPayments > 0 ? 'text-warning-soft-foreground bg-warning-soft' : 'text-muted-foreground bg-muted' },
        ].map(({ icon: Icon, label, value, delta, color }) => (
          <div key={label} className="bg-card border border-border rounded-lg p-4 space-y-2">
            <div className="flex items-center justify-between">
              <div className={`w-8 h-8 rounded-md flex items-center justify-center ${color}`}>
                <Icon size={16} weight="duotone" />
              </div>
              {delta && (
                <span className={`text-xs font-bold flex items-center gap-0.5 ${delta.growing ? 'text-success-soft-foreground' : 'text-destructive'}`}>
                  {delta.growing ? <ArrowUpIcon size={10} /> : <ArrowDownIcon size={10} />}
                  {Math.abs(delta.pct)}%
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-card border border-border rounded-lg p-4 flex items-center gap-3">
          <div className="w-8 h-8 rounded-md bg-success-soft text-success-soft-foreground flex items-center justify-center flex-shrink-0">
            <ArrowUpIcon size={14} weight="bold" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Nuevas suscripciones (mes)</p>
            <p className="text-lg font-semibold tabular-nums text-success-soft-foreground">+{metrics.newSubs}</p>
          </div>
        </div>
        <div className="bg-card border border-border rounded-lg p-4 flex items-center gap-3">
          <div className="w-8 h-8 rounded-md bg-destructive-soft text-destructive-soft-foreground flex items-center justify-center flex-shrink-0">
            <ArrowDownIcon size={14} weight="bold" />
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Cancelaciones (mes)</p>
            <p className="text-lg font-semibold tabular-nums text-destructive-soft-foreground">−{metrics.cancelledSubs}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const { activeProject } = useProjectContext();
  const { stats, leadsRecientes, today, loading, error, refetch } = useDashboard();
  const [drawerLeadId, setDrawerLeadId] = useState(null);
  // El proyecto de verdad, o nada. Con «Todos» `activeProject.id` vale -1, el
  // pseudo-proyecto de «todos», y mandarlo como identificador dejaba las
  // tarjetas de ventas a cero (y ahora daría un 403: -1 no es un campus de
  // nadie). Con null el servidor mira los campus de la persona. Igual que en
  // MultiCRM.
  const proyectoReal = activeProject?.id && activeProject.id !== -1 ? activeProject.id : null;
  const { can } = usePermission();
  // Rediseño (gemela de CRM#1441): quien ve al equipo (admin, soporte, líder) abre el día con las
  // cifras, lo que espera a alguien y el equipo; una gestora, con su cola. Por
  // permiso y no por rol: es el mismo que abre las ventas del equipo.
  const llevaEquipo = can('ventas.view_equipo');
  // «9 de 20» en el móvil: lo que le queda de lo que tenía hoy.
  const [resumenCola, setResumenCola] = useState(null);
  // La fila elegida de la cola, que se ve entera a la derecha en el PC.
  const [elegida, setElegida] = useState(null);
  // Sube cada vez que se contacta desde «La persona»: la cola y lo hecho hoy se
  // vuelven a pedir, que la llamada puede haber cerrado su paso (CLICK-PATH-007).
  const [recargaCola, setRecargaCola] = useState(0);

  if (loading) {
    return (
      <div className="space-y-8">
        <PageHeader title="Hoy" subtitle="Cargando datos..." />
        <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => <SkeletonCard key={i} />)}
        </div>
        <SkeletonTable rows={5} columns={5} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-8">
        <PageHeader title="Hoy" subtitle="Resumen de actividad" />
        <div className="bg-destructive-soft border border-destructive/30 rounded-lg p-8 text-center">
          <WarningCircle size={40} className="text-destructive mx-auto mb-3" weight="regular" />
          <p className="text-sm text-destructive font-semibold mb-1">No se pudieron cargar los datos</p>
          <p className="text-xs text-destructive/80 mb-4">{error}</p>
          <button
            onClick={() => refetch()}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-destructive-soft-foreground bg-destructive-soft hover:bg-destructive-soft transition-colors px-3 py-1.5 rounded-lg focus:outline-none focus:ring-2 focus:ring-destructive/50 focus:ring-offset-2"
          >
            <ArrowClockwise size={12} weight="bold" /> Reintentar
          </button>
        </div>
      </div>
    );
  }

  const total = stats.total || 0;
  const nuevos = (stats.nuevo || 0) + (stats.por_contactar || 0);
  const convertidos = stats.convertido || 0;
  const tasa = stats.conversionRate || 0;

  const statusBarData = [
    { key: 'nuevo', name: 'Nuevo', value: stats.nuevo || 0 },
    { key: 'por_contactar', name: 'Por contactar', value: stats.por_contactar || 0 },
    { key: 'contactado', name: 'Contactado', value: stats.contactado || 0 },
    { key: 'en_seguimiento', name: 'Seguimiento', value: stats.en_seguimiento || 0 },
    { key: 'convertido', name: 'Convertido', value: stats.convertido || 0 },
    { key: 'no_interesado', name: 'No interes.', value: stats.no_interesado || 0 },
  ];

  // Channel aggregation from recent leads (fallback display)
  const channelMap = {};
  for (const lead of leadsRecientes) {
    const k = lead.origen || 'otro';
    channelMap[k] = (channelMap[k] || 0) + 1;
  }
  const channelBarData = Object.entries(channelMap)
    .map(([k, v]) => ({ key: k, name: CHANNEL_LABELS[k] || k, value: v }))
    .sort((a, b) => b.value - a.value);

  const todayDate = conMayuscula(new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));

  return (
    // El margen de scroll, como en Ventas (#619, #611): al subir o bajar hasta lo que
    // señala el recorrido, la barra fija de arriba no le tapa el principio.
    // Rediseño (gemela de CRM#1441): «Hoy» va de borde a borde, como la ficha: franjas y columnas
    // separadas por rayas, sin tarjetas. Lo plegado va debajo, con su margen de siempre.
    <div className="-m-4 bg-card lg:-m-6 [&_[data-recorrido]]:scroll-mt-40 max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        // «Hoy» (gemela de CRM#884): el nombre y, al lado en gris, el día. En el móvil,
        // donde no cabe la fecha, lo que queda de la cola: «9 de 20».
        title="Hoy"
        detalle={(
          <>
            <span className={resumenCola ? 'max-lg:hidden' : undefined}>{todayDate}</span>
            {resumenCola && (
              <span className="lg:hidden">
                {resumenCola.hechas != null
                  ? `${resumenCola.pendientes} de ${resumenCola.pendientes + resumenCola.hechas}`
                  : `${resumenCola.pendientes} para hoy`}
              </span>
            )}
          </>
        )}
        subtitle={`${todayDate} · ${activeProject?.nombre || 'Sin proyecto'}`}
        // El recorrido guiado de «Hoy» (#611): solo con el botón (#681).
        actions={(
          <>
            {/* En el móvil, Hoy lleva solo el título y la campana: el recorrido está
                arriba (el de la pantalla) y «Crear», en Prospectos. */}
            <span className="max-lg:hidden lg:contents"><VerRecorrido id="hoy-dashboard" /></span>
            {/* «Crear» (gemela de CRM#1441): un prospecto nuevo, con el mismo formulario
                que Prospectos. En ISEIE no hay selector de campus al lado: es una empresa. */}
            {can('leads.create') && (
              <Button type="button" className="max-lg:hidden" onClick={() => navigate('/leads?new=1')}>
                <Plus size={16} aria-hidden="true" /> Crear
              </Button>
            )}
          </>
        )}
      />

      {/* Si falta algun numero en la serie de facturas, se avisa arriba del
          todo: es lo que mira Hacienda y no puede quedarse escondido dentro
          del formulario de crear una factura. */}
      <div className="px-4 pt-4 empty:hidden lg:px-6">
        <AvisoHuecosFacturas projectId={activeProject?.id} />
      </div>

      {/* A quién atender primero, según la IA (Diego, 29/12/2026). Sin orden de la IA no ocupa nada. */}
      <div className="px-4 py-4 empty:hidden lg:px-6">
        <PrioridadesEnHoy projectId={proyectoReal} onAbrir={setDrawerLeadId} />
      </div>

      {/* Lo que toca, de la cola del proceso (#130), va en las dos vistas. En ISEIE el
          proceso comercial solo está en /staging (`PROCESO_EN_PRUEBAS`), como en
          Prospectos: en producción no sale. */}
      {llevaEquipo ? (
        <>
          {/* LAS CIFRAS DE HOY (gemela de CRM#884): cuatro cifras con su nombre y su
              recuento, y las dos alertas, que llevan a Prospectos ya filtrado. */}
          <CifrasDeHoy stats={stats} today={today} />

          {/* Debajo, dos columnas: a la izquierda lo que espera a alguien y lo que
              toca de la cola (#130); a la derecha, 380 px con el equipo y «Cómo voy». */}
          <div className="grid lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="min-w-0">
              <NecesitaTuAtencion sinGestora={stats?.sin_asignar} />
              {PROCESO_EN_PRUEBAS && <ParaHoyYManana projectId={proyectoReal} conLista onAbrir={setDrawerLeadId} />}
              {/* El equipo, debajo de lo que toca (pasada 1): la columna de la derecha
                  llegaba 225 px más abajo y dejaba un hueco vacío. */}
              <EquipoHoy projectId={proyectoReal} enColumnaAncha />
            </div>
            <aside aria-label="El equipo" className="min-w-0 border-border max-lg:border-t lg:border-l">
              {/* CÓMO VOY, ARRIBA Y A LA VISTA (Diego, 24/11/2026: «no pueden ver su posición de
                  ranking como estaba en la versión anterior; eso no se tocaba»). Su puesto (y, a
                  quien dirige, el podio y el ranking de gestoras), por lo cobrado (Diego, 12/11). */}
              <div className={COMO_VOY_EN_COLUMNA}>
                {/* Sin los totales del mes: «CifrasDeHoy» ya los enseña arriba (pasada 1). */}
                <ComoVoy sinTotales />
              </div>
            </aside>
          </div>
        </>
      ) : (
        // Una gestora: a la izquierda su cola; a la derecha (420 px), su puesto, las
        // cifras del mes y los tramos de la cola. Nada de lo que había se ha quitado.
        // Las pestañas de la cola van por encima de las dos columnas.
        <ColaDeHoy
          projectId={proyectoReal}
          onAbrir={setDrawerLeadId}
          onResumen={setResumenCola}
          onElegir={setElegida}
          recargar={recargaCola}
          lado={(
          <aside aria-label="Tu mes" className="min-w-0 border-border max-lg:border-t lg:border-l">
            {/* Cómo voy, arriba y a la vista, en una línea (como en el 360): «Detalle» abre el resto. */}
            <div className={COMO_VOY_EN_LINEA}>
              {/* Sin los totales del mes: «CifrasDeHoy» ya los enseña (pasada 1). */}
              <ComoVoy sinTotales enLinea />
            </div>
            {/* Debajo, la persona elegida de la cola, fija mientras se baja por la lista. */}
            <div className="max-lg:hidden lg:sticky lg:top-0">
              <PersonaDeHoy tarea={elegida} onContactado={() => setRecargaCola((n) => n + 1)} />
            </div>
          </aside>
          )}
        >
          {/* Con borde: el azul de la gestora es el de su fila elegida (pasada 1). */}
          <NecesitaTuAtencion sinPrimario sinGestora={stats?.sin_asignar} />
          {/* Las cifras del mes, los tramos y el equipo, en la columna ancha: la de la
              derecha queda para la persona. No se ha quitado ninguno. */}
          <CifrasDeHoy stats={stats} today={today} enPanel />
          {PROCESO_EN_PRUEBAS && <ParaHoyYManana projectId={proyectoReal} />}
          <EquipoHoy projectId={proyectoReal} enColumnaAncha />
        </ColaDeHoy>
      )}

      {/* TODO LO DEMÁS, PLEGADO (gemela de CRM#884). Arriba queda lo que se mira
          cada mañana; esto se abre cuando hace falta y cada bloque recuerda
          cómo lo dejaste. No se ha quitado nada.
          El recorrido (#611) señala el primero y cuenta los demás.
          Sin relleno de más abajo: el rayo de los atajos ya no flota en la esquina, va
          en el pie del menú lateral y en el «Más» (CRM-ISEIE#1141, QA ronda 5).
          Pasada 3 (gemela de CRM#1441): sin cajas. Cada bloque va de borde a borde con
          una raya fina debajo (BLOQUES_PLANOS); las tarjetas de dentro pierden el recuadro. */}
      <div className={`border-t border-border bg-card ${BLOQUES_PLANOS}`}>

      {/* Solo con `ventas.view`, el permiso de `/ventas/facturado`: sin él, las dos
          tarjetas pedían sus cifras, recibían un 403 y se quedaban vacías (QA ronda 7).
          El recorrido salta el paso si el ancla no está, como «Lo que toca». */}
      {can('ventas.view') && (
      <div data-recorrido="hoy-plegados">
        <BloquePlegable clave="dashboard-productos" titulo="Productos vendidos" resumen="Top 10 del mes">
          <div className="space-y-6">
            {/* Cursos vendidos (hoy / semana / mes / personalizado) + Programas más vendidos.
                Las dos tarjetas de productos cuentan lo FACTURADO (#224, Diego
                10/10) y salen de `/ventas/facturado`. El ranking de gestoras,
                no: desde el 12/11/2026 va por lo cobrado. */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Suspense fallback={null}>
                <CursosVendidosCard projectId={proyectoReal} medida="facturado" />
              </Suspense>
              <Suspense fallback={null}>
                <TopProductsCard projectId={proyectoReal} days={null} limit={5} medida="facturado" />
              </Suspense>
            </div>
          </div>
        </BloquePlegable>
      </div>
      )}

      {/* Sin «Productos vendidos», el recorrido señala desde aquí lo plegado. */}
      <div data-recorrido={can('ventas.view') ? undefined : 'hoy-plegados'}>
        <BloquePlegable clave="dashboard-embudo" titulo="Embudo y orígenes" resumen="Prospectos por estado y por canal">
          <div className="space-y-6">
            {/* Las cuatro cifras del embudo en una franja, sin cajas ni iconos de
                colores: la tasa ya tiene su sitio y no se repite junto a «Convertidos». */}
            <dl className="grid grid-cols-2 gap-x-8 gap-y-4 lg:grid-cols-4">
              {[
                ['Total prospectos', Number(total) || 0],
                ['Nuevos', Number(nuevos) || 0],
                ['Convertidos', Number(convertidos) || 0],
                ['Tasa conversión', `${Math.round(Number(tasa) || 0)}%`],
              ].map(([etiqueta, valor]) => (
                <div key={etiqueta} className="min-w-0">
                  <dt className="truncate text-xs text-muted-foreground">{etiqueta}</dt>
                  <dd className="text-xl font-semibold tabular-nums">{valor}</dd>
                </div>
              ))}
            </dl>

            {/* Charts row */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="bg-card p-5 rounded-lg border border-border">
                <div className="mb-4">
                  <h3 className="font-semibold">Prospectos por estado</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Distribución actual del pipeline</p>
                </div>
                {total === 0 ? (
                  <div className="h-[220px] flex items-center justify-center">
                    <p className="text-xs text-muted-foreground">Sin datos aún</p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={200} minHeight={180}>
                    <BarChart data={statusBarData} barSize={36}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" vertical={false} />
                      <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#a1a1aa', fontWeight: 600 }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#a1a1aa' }} allowDecimals={false} />
                      <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgba(0,0,0,0.03)' }} />
                      <Bar dataKey="value" radius={[8, 8, 0, 0]}>
                        {statusBarData.map((entry) => (
                          <Cell key={entry.key} fill="hsl(var(--primary))" />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>

              <div className="bg-card p-5 rounded-lg border border-border">
                <div className="mb-4">
                  <h3 className="font-semibold">Prospectos por canal</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">Orígenes de los prospectos recientes</p>
                </div>
                {channelBarData.length === 0 ? (
                  <div className="h-[220px] flex items-center justify-center">
                    <p className="text-xs text-muted-foreground">Sin datos aún</p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={200} minHeight={180}>
                    <BarChart data={channelBarData} layout="vertical" barSize={18}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" horizontal={false} />
                      <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#a1a1aa' }} allowDecimals={false} />
                      <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} width={90} tick={{ fontSize: 11, fill: '#71717a', fontWeight: 600 }} />
                      <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgba(0,0,0,0.03)' }} />
                      <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                        {channelBarData.map((entry) => (
                          <Cell key={entry.key} fill="hsl(var(--primary))" fillOpacity={0.7} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Embudo + Insights — content que acompana las graficas */}
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-3">
              <div className="lg:col-span-3">
                <ConversionFunnel stats={stats} total={total} />
              </div>
              <div className="lg:col-span-2">
                <PerformanceInsights stats={stats} today={today} recentLeads={leadsRecientes} />
              </div>
            </div>
          </div>
        </BloquePlegable>
      </div>

      <BloquePlegable clave="dashboard-ayer-hoy" titulo="Ayer y hoy" resumen="Actividad y seguimientos">
        <div className="space-y-6">
          {/* Actividad por comercial de ayer (#203, parte B), como en MultiCRM. Al
              admin, las 3 primeras y el equipo; a una gestora, su línea (lo recorta
              el servidor). */}
          <TarjetaActividad ambito={ambitoComoObjeto({ activeProject })} />

          {/* Qué ha pasado hoy (#13): altas, ventas, estados y contactos. Cada gestora ve lo suyo. */}
          <ActividadDeHoy projectId={proyectoReal} mostrarProyecto={!proyectoReal} />

          {/* SECCION HOY */}
          {today && (
            <div className="bg-gradient-to-br from-blue-50 to-violet-50 dark:from-blue-950/30 dark:to-violet-950/30 border border-border rounded-lg p-4">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="font-semibold text-base">Tu día de hoy</h2>
                  <p className="text-xs text-muted-foreground">Seguimientos pendientes y actividad del día</p>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-3">
                <button onClick={() => navigate('/leads?qf=urgent')}
                  className="bg-card rounded-md p-3 border border-border text-left hover:border-warning/30 hover:bg-warning-soft transition-colors">
                  <p className="text-xs font-medium text-muted-foreground">Pendientes</p>
                  <p className="text-2xl font-semibold tabular-nums text-warning-soft-foreground">{today.reminders_pendientes?.length || 0}</p>
                  <p className="text-xs text-muted-foreground">Recordatorios hoy</p>
                </button>
                <button onClick={() => navigate('/leads')}
                  className="bg-card rounded-md p-3 border border-border text-left hover:border-info/30 hover:bg-info-soft transition-colors">
                  <p className="text-xs font-medium text-muted-foreground">Nuevos</p>
                  <p className="text-2xl font-semibold tabular-nums text-info-soft-foreground">{today.nuevos_hoy || 0}</p>
                  <p className="text-xs text-muted-foreground">Hoy ({today.nuevos_semana || 0} semana)</p>
                </button>
                <button onClick={() => navigate('/leads?qf=no-contact')}
                  className="bg-card rounded-md p-3 border border-border text-left hover:border-warning/30 hover:bg-warning-soft transition-colors">
                  <p className="text-xs font-medium text-muted-foreground">Inactivos</p>
                  <p className="text-2xl font-semibold tabular-nums text-warning-soft-foreground">{today.inactivos || 0}</p>
                  <p className="text-xs text-muted-foreground">Prospectos sin actividad</p>
                </button>
                <button onClick={() => navigate('/accounting/receivable')}
                  className="bg-card rounded-md p-3 border border-border text-left hover:border-destructive/30 hover:bg-destructive-soft transition-colors">
                  <p className="text-xs font-medium text-muted-foreground">Cobros vencidos</p>
                  <p className="text-2xl font-semibold tabular-nums text-destructive">{today.cobros_vencidos || 0}</p>
                  <p className="text-xs text-muted-foreground" title="Cuenta ventas con saldo pendiente y fecha de pago ya pasada. «Cuentas por cobrar» (Finanzas) cuenta cuotas e importes; son dos cifras distintas.">Ventas con la fecha de pago pasada</p>
                </button>
                <button onClick={() => navigate('/accounting/income')}
                  className="bg-card rounded-md p-3 border border-border text-left hover:border-success/30 hover:bg-success-soft transition-colors">
                  <p className="text-xs font-medium text-muted-foreground">Ingresos hoy</p>
                  <p className="text-2xl font-semibold tabular-nums text-success-soft-foreground">{new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always', currency: 'EUR', maximumFractionDigits: 0 }).format(today.ingresos_hoy || 0)}</p>
                  <p className="text-xs text-muted-foreground">Cobrado hoy</p>
                </button>
              </div>

              {/* Reminders pendientes */}
              {today.reminders_pendientes && today.reminders_pendientes.length > 0 ? (
                <div>
                  <h3 className="text-xs font-medium text-muted-foreground mb-2">Seguimientos pendientes</h3>
                  <div className="space-y-2">
                    {today.reminders_pendientes.slice(0, 5).map((r) => (
                      <button
                        key={r.id}
                        onClick={() => setDrawerLeadId(r.lead_id)}
                        className="w-full text-left bg-card border border-border rounded-md p-3 hover:bg-muted/30 transition-colors flex items-center gap-3"
                      >
                        <div className={`w-2 h-10 rounded-full ${r.vencido ? 'bg-destructive' : 'bg-warning'}`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm truncate">{r.lead_nombre}</span>
                            {r.vencido && <span className="text-[11px] font-bold bg-destructive-soft text-destructive-soft-foreground px-1.5 py-0.5 rounded">Vencido</span>}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">{r.nota || 'Sin nota'}</p>
                        </div>
                        <ArrowRight size={14} className="text-muted-foreground flex-shrink-0" />
                      </button>
                    ))}
                    {today.reminders_pendientes.length > 5 && (
                      <p className="text-xs text-center text-muted-foreground pt-1">
                        + {today.reminders_pendientes.length - 5} más pendientes
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="bg-card border border-border rounded-lg p-4 text-center">
                  <CheckCircle size={20} className="text-success-soft-foreground mx-auto mb-1" weight="regular" />
                  <p className="text-sm font-semibold">Nada pendiente para hoy</p>
                  <p className="text-xs text-muted-foreground">Al día con los seguimientos</p>
                </div>
              )}
            </div>
          )}
        </div>
      </BloquePlegable>

      {/* Monitor SaaS — solo proyectos IA */}
      {activeProject?.type === 'ia' && <SaasMonitor projectId={activeProject.id} />}

      <BloquePlegable clave="dashboard-recientes" titulo="Prospectos recientes" resumen="Los últimos registrados">
        <div className="space-y-6">
          {/* Recent Leads */}
          <div className="bg-card rounded-lg border border-border overflow-x-auto">
            <div className="p-4 flex items-center justify-between">
              <div>
                <h3 className="font-semibold">Prospectos recientes</h3>
                <p className="text-xs text-muted-foreground mt-0.5">Últimos 10 prospectos registrados</p>
              </div>
              <button
                onClick={() => navigate('/leads')}
                aria-label="Ver todos los prospectos"
                className="h-8 text-xs font-semibold text-muted-foreground hover:text-foreground border border-border bg-card px-3 rounded-lg hover:bg-muted transition-all duration-200 flex items-center gap-1.5 focus:outline-none focus:ring-2 focus:ring-primary/50 focus:ring-offset-2"
              >
                <span className="hidden sm:inline">Ver todos</span> <ArrowRight size={12} weight="bold" />
              </button>
            </div>

            {leadsRecientes.length === 0 ? (
              <EmptyState
                icon={Users}
                title="Sin prospectos registrados"
                description="Aún no hay prospectos en este proyecto. Saldrán aquí cuando alguien rellene un formulario de la web o los crees tú."
                action={
                  <button
                    onClick={() => navigate('/leads')}
                    className="text-xs font-semibold text-primary hover:underline focus:outline-none focus:ring-2 focus:ring-primary/50 focus:ring-offset-2 rounded"
                  >
                    Ir a Gestión de Prospectos
                  </button>
                }
              />
            ) : (
              <>
                <div className="hidden md:block">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 border-y">
                      <tr>
                        <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Nombre</th>
                        <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Email</th>
                        <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Origen</th>
                        <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Estado</th>
                        <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Gestor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leadsRecientes.map((lead) => (
                        <tr
                          key={lead.id}
                          className="border-b last:border-0 hover:bg-muted/50 transition-colors cursor-pointer"
                          onClick={() => setDrawerLeadId(lead.id)}
                        >
                          <td className="px-5 py-3 font-semibold">{lead.nombre}</td>
                          <td className="px-5 py-3 text-muted-foreground">{lead.email}</td>
                          <td className="px-5 py-3"><ChannelBadge channel={lead.origen} /></td>
                          <td className="px-5 py-3"><StatusBadge status={lead.estado} showIcon /></td>
                          <td className="px-5 py-3 text-muted-foreground">{lead.responsable_nombre || lead.gestor || 'Sin asignar'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden divide-y">
                  {leadsRecientes.map((lead) => (
                    <div
                      key={lead.id}
                      className="p-4 space-y-2 cursor-pointer active:bg-muted/50 transition-colors"
                      onClick={() => setDrawerLeadId(lead.id)}
                    >
                      <p className="text-sm font-semibold">{lead.nombre}</p>
                      <p className="text-sm text-muted-foreground">{lead.email}</p>
                      <div className="flex items-center gap-2 flex-wrap">
                        <StatusBadge status={lead.estado} />
                        <ChannelBadge channel={lead.origen} />
                        <span className="text-xs text-muted-foreground">{lead.responsable_nombre || lead.gestor || 'Sin asignar'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </BloquePlegable>
      </div>

      <Suspense fallback={null}>
        <LeadDrawer
          leadId={drawerLeadId}
          open={drawerLeadId !== null}
          onClose={() => setDrawerLeadId(null)}
        />
      </Suspense>
    </div>
  );
}
