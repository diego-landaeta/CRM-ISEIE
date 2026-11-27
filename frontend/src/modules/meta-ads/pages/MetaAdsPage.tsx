import { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCampusDeLaPantalla } from '@/shared/hooks/useCampusDeLaPantalla';
import ElegirCampus from '@/shared/components/ui/ElegirCampus';
import { ArrowsClockwise, PlugsConnected, Receipt, Eye, CursorClick, Target, ChartLineUp, Warning, Gear, CaretRight, CaretDown, Plus, CaretUpDown, Buildings } from '@phosphor-icons/react';
import usePermission from '@/shared/hooks/usePermission';
import { metaApi, MetaAccount, MetaCampaign, MetaDashboard, MetaRoiRow, MetaAdSet, MetaAd } from '../api/metaAds.api';
import { toast } from '@/shared/hooks/useToast';
// El recorrido guiado de la pantalla (#619, tanda H).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { ErrorDeCarga, datosDe, mensajeDe } from '../components/EstadoDeCarga';
import { hoyEnMadrid } from '@/shared/lib/fechas';

/** Lo que se pide a la vez para el rango: cada uno puede fallar por su cuenta. */
type Bloque = 'dashboard' | 'campaigns' | 'roi' | 'products';

/** «del 1 nov. al 25 nov.»: para decir de qué periodo no hay datos. */
function periodo(desde: string, hasta: string) {
  const f = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  return `del ${f(desde)} al ${f(hasta)}`;
}

const ConnectWizard = lazy(() => import('../components/ConnectWizard'));
const AssociateProductsDialog = lazy(() => import('../components/AssociateProductsDialog'));
const MetaSettingsPanel = lazy(() => import('../components/MetaSettingsPanel'));
const MetaManual = lazy(() => import('../components/MetaManual'));
const MetaPortfolioPanel = lazy(() => import('../components/MetaPortfolioPanel'));

function fmtMoney(n: number, currency = 'EUR') {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n || 0);
}
function fmtNum(n: number) {
  return new Intl.NumberFormat('es-ES').format(n || 0);
}
function fmtDate(d?: string | null) {
  if (!d) return '—';
  return new Date(d).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const STATUS_TONE: Record<string, string> = {
  ACTIVE: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  PAUSED: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  DELETED: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  ARCHIVED: 'bg-muted text-muted-foreground',
};

export default function MetaAdsPage() {
  const { can } = usePermission();
  // La publicidad es de UN campus: cada uno tiene su cuenta de anuncios (Diego,
  // 15/09: «publicidad individual»). Con una empresa o «Todos» arriba, ya no se
  // tapia: se elige aquí cuál (#218, tanda 3).
  const campus = useCampusDeLaPantalla();
  const projectId = campus.id;
  // Con su anclaje del recorrido (#619, tanda H) solo cuando de verdad hay que elegir.
  const selector = !campus.fijo && (campus.opciones?.length ?? 0) > 0 && (
    <div data-recorrido="meta-campus">
      <ElegirCampus campus={campus} que="sus anuncios" />
    </div>
  );
  // Quien la ve por `meta_ads.view` solo CONSULTA: conectar, sincronizar,
  // configurar y asociar piden `meta_ads.edit`, el mismo permiso que la ruta
  // (meta-ads.routes.js). Por permiso y no por rol (#1169): una gestora con la
  // excepción puede conectarla, y un admin al que se le quita no ve un
  // asistente que acaba en 403.
  const soloVer = !can('meta_ads.edit');
  const puedePortfolio = can('meta_ads.conectar_portfolio');
  const [accounts, setAccounts] = useState<MetaAccount[]>([]);
  // ID de la cuenta filtrada en la UI. null = "Todas" (agrega cross-cuentas, default).
  const [filterAccountId, setFilterAccountId] = useState<number | null>(null);
  const [showAddAccount, setShowAddAccount] = useState(false);
  const account = filterAccountId ? accounts.find((a) => a.id === filterAccountId) || null : accounts[0] || null;
  const [loading, setLoading] = useState(true);
  const [campaigns, setCampaigns] = useState<MetaCampaign[]>([]);
  const [dashboard, setDashboard] = useState<MetaDashboard | null>(null);
  const [roi, setRoi] = useState<MetaRoiRow[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [searchParams] = useSearchParams();
  const TABS_VALIDAS = ['campaigns', 'products', 'roi', 'manual', 'config', 'portfolio'] as const;
  type MetaAdsTab = (typeof TABS_VALIDAS)[number];
  const tabDeLaUrl = searchParams.get('tab') as MetaAdsTab | null;
  const tabInicial: MetaAdsTab =
    tabDeLaUrl && TABS_VALIDAS.includes(tabDeLaUrl) && (tabDeLaUrl !== 'portfolio' || puedePortfolio)
      ? tabDeLaUrl
      : 'campaigns';
  const [tab, setTab] = useState<MetaAdsTab>(tabInicial);
  const [productsView, setProductsView] = useState<any[]>([]);
  const [associateOpen, setAssociateOpen] = useState<MetaCampaign | null>(null);
  const [associateAdSetOpen, setAssociateAdSetOpen] = useState<MetaAdSet | null>(null);

  // Rango de fechas — default últimos 30 días
  const today = hoyEnMadrid();
  const def30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const [dateFrom, setDateFrom] = useState(def30);
  const [dateTo, setDateTo] = useState(today);

  // Si no se pudieron cargar las cuentas, se dice (#1155). Antes el fallo se
  // tragaba como «ninguna cuenta», y la pantalla ofrecía conectar una al campus
  // que ya la tenía.
  const [errorCuentas, setErrorCuentas] = useState<string | null>(null);
  // Cada bloque con su fallo, por separado: que falle el ROI no tapa las campañas.
  const [errores, setErrores] = useState<Partial<Record<Bloque, string>>>({});
  const [cargandoDatos, setCargandoDatos] = useState(false);
  // Solo vale la respuesta del último pedido: al cambiar de rango o de cuenta,
  // la del anterior podía llegar tarde y pintar sus cifras bajo el nuevo.
  const pedido = useRef(0);
  // Lo mismo con las cuentas: al cambiar de campus, las del anterior se descartan.
  const pedidoCuentas = useRef(0);

  function loadAccounts() {
    if (!projectId) return;
    const este = ++pedidoCuentas.current;
    const vale = () => este === pedidoCuentas.current;
    setLoading(true);
    setErrorCuentas(null);
    metaApi.accounts(projectId)
      .then((r) => { if (vale()) setAccounts(datosDe<MetaAccount[]>(r, [])); })
      .catch((err) => { if (vale()) { setAccounts([]); setErrorCuentas(mensajeDe(err)); } })
      .finally(() => { if (vale()) setLoading(false); });
  }

  function loadData() {
    if (!projectId || accounts.length === 0) return;
    // Dashboard y campaigns suman cross-cuentas del proyecto. Si el usuario selecciona
    // una cuenta concreta, el backend NO filtra por cuenta todavía — para esa vista
    // detallada hay que iterar por accountId. Por ahora mostramos siempre el agregado.
    // Si filterAccountId está set, pasamos accountId para filtrar; si no, todas cuentas.
    const accountId = filterAccountId || undefined;
    const este = ++pedido.current;
    const vale = () => este === pedido.current;
    setCargandoDatos(true);
    setErrores({});
    const una = <T,>(que: Bloque, llamada: Promise<unknown>, poner: (v: T) => void, vacio: T) => llamada
      .then((r) => { if (vale()) poner(datosDe<T>(r, vacio)); })
      .catch((err) => {
        if (!vale()) return;
        poner(vacio);
        setErrores((e) => ({ ...e, [que]: mensajeDe(err) }));
      });
    Promise.all([
      una<MetaDashboard | null>('dashboard', metaApi.dashboard(projectId, { dateFrom, dateTo, accountId }), setDashboard, null),
      una<MetaCampaign[]>('campaigns', metaApi.campaigns(projectId, { dateFrom, dateTo, accountId }), setCampaigns, []),
      una<MetaRoiRow[]>('roi', metaApi.roi(projectId, { dateFrom, dateTo }), setRoi, []),
      una<any[]>('products', metaApi.productsView(projectId, { dateFrom, dateTo }), setProductsView, []),
    ]).finally(() => { if (vale()) setCargandoDatos(false); });
  }

  useEffect(() => { loadAccounts(); }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadData(); }, [accounts.length, dateFrom, dateTo, filterAccountId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Acciones por cuenta concreta (las del header actúan sobre la cuenta seleccionada).
  async function handleSync() {
    if (!account) return;
    setSyncing(true);
    try {
      await metaApi.sync(account.id);
      toast({ title: 'Sincronizado', description: `${account.ad_account_nombre || account.ad_account_id} — métricas actualizadas` });
      loadAccounts();
      loadData();
    } catch (err: any) {
      toast({ title: 'Error al sincronizar', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally {
      setSyncing(false);
    }
  }

  async function handleBackfill() {
    if (!account) return;
    if (!confirm(`Re-descargar 90 días desde Meta para "${account.ad_account_nombre || account.ad_account_id}"? Tarda ~20 min (3 niveles).`)) return;
    try {
      await metaApi.backfill(account.id, 90);
      toast({ title: 'Backfill iniciado', description: 'Se ejecuta en background. Recarga en unos minutos.' });
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    }
  }

  async function handleDisconnect() {
    if (!account) return;
    if (!confirm(`Desconectar "${account.ad_account_nombre || account.ad_account_id}"? Solo borra esta cuenta; las demás del proyecto no se tocan.`)) return;
    try {
      await metaApi.disconnect(account.id);
      toast({ title: 'Cuenta desconectada' });
      setFilterAccountId(null);
      loadAccounts();
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    }
  }

  const currency = account?.currency || 'EUR';
  // En la pestaña, «—» si no se cargó: «Campañas (0)» decía que no hay ninguna.
  const cuenta = (n: number, b: Bloque) => (errores[b] ? '—' : n);

  // Estados de página
  if (!projectId) {
    return (
      <div className="space-y-3">
        {selector}
        <div className="bg-warning-soft border border-warning/30 rounded-lg p-6 text-center text-sm text-warning-soft-foreground">
          Elige el campus: cada uno tiene su cuenta de anuncios.
        </div>
      </div>
    );
  }
  if (loading) {
    return <div className="h-40 bg-muted/40 rounded-lg animate-pulse" />;
  }
  // No se sabe si tiene cuenta: se dice así, y no se ofrece conectar una que
  // a lo mejor ya está (#1155).
  if (errorCuentas) {
    return (
      <div className="space-y-3">
        {selector}
        <ErrorDeCarga que="las cuentas de Meta de este campus" motivo={errorCuentas} onReintentar={loadAccounts} />
      </div>
    );
  }
  if (soloVer && accounts.length === 0) {
    // Sin cuenta, y quien mira no puede conectarla: a quién pedírselo. Quien
    // sí puede ve debajo el asistente para conectarla.
    return (
      <div className="space-y-3">
        {selector}
        <div className="bg-info-soft border border-border rounded-lg p-6 text-center text-sm">
          <p className="font-semibold flex items-center justify-center gap-1.5">
            <PlugsConnected size={16} /> {campus.nombre || 'Este campus'} no tiene ninguna cuenta de Meta conectada.
          </p>
          <p className="mt-1 text-muted-foreground">Conectarla es cosa de administración: pídeselo a quien gestione la publicidad del campus.</p>
        </div>
      </div>
    );
  }
  if (accounts.length === 0 || showAddAccount) {
    return (
      <div className="space-y-3">
        {selector}
        {showAddAccount && (
          <button onClick={() => setShowAddAccount(false)}
            className="text-xs text-muted-foreground hover:text-foreground">
            ← Volver a las cuentas conectadas
          </button>
        )}
        <Suspense fallback={null}>
          <ConnectWizard
            projectId={projectId}
            projectName={campus.nombre}
            onConnected={() => { setShowAddAccount(false); loadAccounts(); }}
          />
        </Suspense>
      </div>
    );
  }
  if (!account) return null;

  return (
    /* El margen de scroll de lo que señala el recorrido (#619, tanda H): que la
       barra fija de arriba no tape el principio de lo señalado. */
    <div className="space-y-5 pb-8 [&_[data-recorrido]]:scroll-mt-40 max-sm:[&_[data-recorrido]]:scroll-mt-64">
      {selector}
      {/* Header con selector de cuenta (cuando hay >1) + info + acciones */}
      <div className="bg-card border border-border rounded-lg p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div data-recorrido="meta-cuenta" className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-md bg-blue-100 dark:bg-blue-950/40 text-blue-600 dark:text-blue-300 flex items-center justify-center flex-shrink-0">
            <PlugsConnected size={20} weight="duotone" />
          </div>
          <div className="min-w-0 flex-1">
            {accounts.length > 1 ? (
              /* `max-w-full`: el desplegable mide lo que su opción más larga; en el
                 móvil se salía de la pantalla (448 px a 375). El tope de 448 px va en
                 la caja y no en el desplegable: en el PC pisaba «Ver recorrido». La caja
                 ocupa el ancho de su columna (w-full) y el desplegable la llena: con
                 inline-block o inline-flex seguia midiendo lo que su opcion mas larga. */
              <div className="relative flex w-full sm:max-w-md">
                <select
                  value={filterAccountId ?? 'all'}
                  onChange={(e) => setFilterAccountId(e.target.value === 'all' ? null : parseInt(e.target.value))}
                  className="appearance-none h-7 pl-2 pr-6 rounded-md border border-border bg-card text-base font-bold tracking-tight w-full min-w-0 truncate cursor-pointer hover:bg-muted"
                  title="Filtrar por cuenta — 'Todas' suma cross-cuentas"
                >
                  <option value="all">Todas las cuentas ({accounts.length})</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.ad_account_nombre || a.ad_account_id}
                    </option>
                  ))}
                </select>
                <CaretUpDown size={12} className="absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none text-muted-foreground" />
              </div>
            ) : (
              <h1 className="text-lg font-bold tracking-tight truncate">{account.ad_account_nombre || account.ad_account_id}</h1>
            )}
            <p className="text-xs text-muted-foreground">
              {filterAccountId == null && accounts.length > 1 ? (
                <>Vista consolidada · {account.currency || '—'} · {accounts.length} cuentas sumadas</>
              ) : (
                <>
                  {account.ad_account_id} · {account.currency || '—'} ·{' '}
                  Última sync: {fmtDate(account.last_synced_at)}{' '}
                  {account.last_sync_status === 'in_progress' && <span className="text-amber-600">(en progreso…)</span>}
                  {account.last_sync_status === 'error' && <span className="text-red-600">(error)</span>}
                </>
              )}
            </p>
            {!(filterAccountId == null && accounts.length > 1) && account.last_sync_error && (
              <p className="text-[11px] text-red-600 mt-0.5" title={account.last_sync_error}>
                <Warning size={11} className="inline mr-0.5" />
                Motivo: {account.last_sync_error}
              </p>
            )}
          </div>
        </div>
        {/* «Ver recorrido» lo ve también quien solo consulta; los botones de
            administrar, no. En el móvil se parten en filas (#619, tanda H): en
            una sola se salían de la pantalla. */}
        <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
          <VerRecorrido id="meta-ads" listo={!loading} />
          {!soloVer && (
          <div data-recorrido="meta-acciones" className="flex flex-wrap items-center gap-2">
            <button onClick={handleSync}
              disabled={syncing || account.last_sync_status === 'in_progress' || (filterAccountId == null && accounts.length > 1)}
              title={filterAccountId == null && accounts.length > 1 ? 'Selecciona una cuenta concreta para sincronizar' : 'Sincronizar (último día)'}
              className="h-9 px-3 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed">
              <ArrowsClockwise size={14} weight="bold" className={syncing ? 'animate-spin' : ''} />
              {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
            </button>
            <button onClick={handleBackfill}
              disabled={filterAccountId == null && accounts.length > 1}
              title={filterAccountId == null && accounts.length > 1 ? 'Selecciona una cuenta concreta para re-backfillear' : 'Re-descargar últimos 90 días en background'}
              className="h-9 px-3 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed">
              <ArrowsClockwise size={14} /> 90d
            </button>
            <button onClick={() => setShowAddAccount(true)} title="Conectar otra cuenta publicitaria al mismo proyecto"
              className="h-9 px-3 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted flex items-center gap-1.5">
              <Plus size={14} weight="bold" /> Cuenta
            </button>
            <button onClick={() => setTab('config')} title="Configuración (token, cuenta, desconectar)"
              className={`h-9 px-3 rounded-md border text-sm font-medium flex items-center gap-1.5 ${tab === 'config' ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card hover:bg-muted'}`}>
              <Gear size={14} weight="duotone" /> Configuración
            </button>
          </div>
          )}
        </div>
      </div>

      {/* Selector rango fechas (oculto cuando estás en config) */}
      {tab !== 'config' && tab !== 'manual' && tab !== 'portfolio' && (
      <div data-recorrido="meta-rango" className="bg-card border border-border rounded-lg p-3 flex items-center gap-2 flex-wrap">
        <label className="text-xs font-semibold text-muted-foreground">Rango:</label>
        <input type="date" value={dateFrom} max={dateTo} onChange={(e) => setDateFrom(e.target.value)}
          className="h-9 px-2 rounded-md border border-border bg-muted/50 text-sm" />
        <span className="text-xs text-muted-foreground">—</span>
        <input type="date" value={dateTo} min={dateFrom} max={today} onChange={(e) => setDateTo(e.target.value)}
          className="h-9 px-2 rounded-md border border-border bg-muted/50 text-sm" />
        <div className="flex gap-1 ml-2">
          {[{ d: 7, l: '7d' }, { d: 30, l: '30d' }, { d: 90, l: '90d' }].map(({ d, l }) => (
            <button key={l} onClick={() => { setDateFrom(new Date(Date.now() - d * 86400000).toISOString().slice(0, 10)); setDateTo(today); }}
              className="h-9 px-2 text-xs rounded-md border border-border bg-muted/50 hover:bg-muted">
              {l}
            </button>
          ))}
        </div>
      </div>
      )}

      {/* Si fallan las cifras del periodo se dice, en vez de no pintar nada (#1155). */}
      {tab !== 'config' && tab !== 'manual' && errores.dashboard && (
        <ErrorDeCarga que="las cifras del periodo" motivo={errores.dashboard} onReintentar={loadData} />
      )}

      {/* KPIs del dashboard */}
      {tab !== 'config' && tab !== 'manual' && tab !== 'portfolio' && dashboard && (
        <div data-recorrido="meta-cifras" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard icon={Receipt} label="Gasto" value={fmtMoney(dashboard.totals.spend, currency)} tone="violet" />
          <KpiCard icon={Eye} label="Impresiones" value={fmtNum(dashboard.totals.impressions)} tone="blue" />
          <KpiCard icon={CursorClick} label="Leads" value={fmtNum(dashboard.totals.leads)} hint={`CTR ${dashboard.totals.ctr ? dashboard.totals.ctr.toFixed(2) + '%' : '—'}`} tone="emerald" />
          <KpiCard icon={Target} label="CPL" value={dashboard.totals.cpl != null ? fmtMoney(dashboard.totals.cpl, currency) : '—'} tone="amber" />
        </div>
      )}

      {/* Gráfica daily simple */}
      {tab !== 'config' && tab !== 'manual' && tab !== 'portfolio' && dashboard && dashboard.daily.length > 0 && (
        <div className="bg-card border border-border rounded-lg p-4">
          <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
            <ChartLineUp size={16} weight="duotone" className="text-blue-600" />
            Evolución diaria
          </h3>
          <DailyChart daily={dashboard.daily} currency={currency} />
        </div>
      )}

      {/* Tabs Campañas / ROI / Configuración */}
      <div data-recorrido="meta-pestanas" className="bg-card border border-border rounded-lg overflow-hidden">
        <div className="px-4 py-2 border-b border-border flex gap-1 flex-wrap">
          <button onClick={() => setTab('campaigns')}
            className={`px-3 py-1.5 rounded-md text-sm font-semibold ${tab === 'campaigns' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted text-muted-foreground'}`}>
            Campañas ({cuenta(campaigns.length, 'campaigns')})
          </button>
          <button onClick={() => setTab('products')}
            className={`px-3 py-1.5 rounded-md text-sm font-semibold ${tab === 'products' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted text-muted-foreground'}`}>
            Por producto ({cuenta(productsView.length, 'products')})
          </button>
          <button onClick={() => setTab('roi')}
            className={`px-3 py-1.5 rounded-md text-sm font-semibold ${tab === 'roi' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted text-muted-foreground'}`}>
            Del gasto a la venta
          </button>
          <button onClick={() => setTab('manual')}
            className={`px-3 py-1.5 rounded-md text-sm font-semibold ${tab === 'manual' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted text-muted-foreground'}`}>
            Manual
          </button>
          {puedePortfolio && (
          <button onClick={() => setTab('portfolio')}
            className={`px-3 py-1.5 rounded-md text-sm font-semibold flex items-center gap-1.5 ${tab === 'portfolio' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted text-muted-foreground'}`}>
            <Buildings size={13} weight="duotone" /> Portfolios
          </button>
          )}
          {!soloVer && (
          <button onClick={() => setTab('config')}
            className={`px-3 py-1.5 rounded-md text-sm font-semibold flex items-center gap-1.5 ${tab === 'config' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted text-muted-foreground'}`}>
            <Gear size={13} weight="duotone" /> Configuración
          </button>
          )}
        </div>

        {tab === 'campaigns' && (
          <div className="overflow-x-auto">
            {errores.campaigns ? (
              <div className="p-4"><ErrorDeCarga que="las campañas" motivo={errores.campaigns} onReintentar={loadData} /></div>
            ) : cargandoDatos && campaigns.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">Cargando campañas…</p>
            ) : campaigns.length === 0 ? (
              /* Sin «backfill»: casi nunca era eso, y no le decía nada a nadie (#1155). */
              <p className="p-6 text-center text-sm text-muted-foreground">
                Todavía no hay datos de campañas {periodo(dateFrom, dateTo)}. Prueba con un periodo más amplio.
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-[11px] text-muted-foreground">
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Campaña</th>
                    <th className="text-left px-3 py-2 font-medium">Estado</th>
                    <th className="text-right px-3 py-2 font-medium">Gasto</th>
                    <th className="text-right px-3 py-2 font-medium">Impr.</th>
                    <th className="text-right px-3 py-2 font-medium">Clicks · CTR</th>
                    <th className="text-right px-3 py-2 font-medium">Leads Meta</th>
                    {/* Los del CRM van aparte y NO sustituyen a los de Meta: son
                        dos cuentas distintas, y verlas juntas es lo que explica
                        la diferencia. */}
                    <th className="text-right px-3 py-2 font-medium">Leads CRM · CPL</th>
                    <th className="text-right px-3 py-2 font-medium">Ventas</th>
                    <th className="text-right px-3 py-2 font-medium w-24">Productos</th>
                  </tr>
                </thead>
                <tbody>
                  {campaigns.map((c) => (
                    <CampaignRow
                      key={c.campaign_id}
                      c={c}
                      projectId={projectId}
                      currency={currency}
                      dateFrom={dateFrom}
                      dateTo={dateTo}
                      onAssociate={soloVer ? undefined : () => setAssociateOpen(c)}
                      onAssociateAdSet={soloVer ? undefined : (a) => setAssociateAdSetOpen(a)}
                    />
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === 'products' && (
          errores.products
            ? <div className="p-4"><ErrorDeCarga que="la vista por producto" motivo={errores.products} onReintentar={loadData} /></div>
            : cargandoDatos && productsView.length === 0
              ? <p className="p-6 text-center text-sm text-muted-foreground">Cargando la vista por producto…</p>
              : <ProductsViewTable rows={productsView} currency={currency} />
        )}

        {tab === 'roi' && (
          errores.roi
            ? <div className="p-4"><ErrorDeCarga que="los datos del gasto a la venta" motivo={errores.roi} onReintentar={loadData} /></div>
            : cargandoDatos && roi.length === 0
              ? <p className="p-6 text-center text-sm text-muted-foreground">Cargando del gasto a la venta…</p>
              : <RoiTable rows={roi} currency={currency} periodoTexto={periodo(dateFrom, dateTo)} />
        )}

        {tab === 'manual' && (
          <Suspense fallback={<div className="h-40 bg-muted/40 rounded animate-pulse" />}>
            <MetaManual />
          </Suspense>
        )}

        {tab === 'config' && !soloVer && (
          <div className="p-4">
            <Suspense fallback={<div className="h-40 bg-muted/40 rounded animate-pulse" />}>
              <MetaSettingsPanel
                projectId={projectId}
                account={account}
                onChanged={() => { loadAccounts(); loadData(); }}
                onDisconnect={handleDisconnect}
              />
            </Suspense>
          </div>
        )}

        {tab === 'portfolio' && puedePortfolio && (
          <div className="p-4">
            <Suspense fallback={<div className="h-40 bg-muted/40 rounded animate-pulse" />}>
              <MetaPortfolioPanel />
            </Suspense>
          </div>
        )}
      </div>

      <Suspense fallback={null}>
        {associateOpen && (
          <AssociateProductsDialog
            open={!!associateOpen}
            projectId={projectId}
            scope={{ type: 'campaign', id: associateOpen.campaign_id, nombre: associateOpen.nombre }}
            onClose={() => setAssociateOpen(null)}
            onSaved={() => { setAssociateOpen(null); loadData(); }}
          />
        )}
        {associateAdSetOpen && (
          <AssociateProductsDialog
            open={!!associateAdSetOpen}
            projectId={projectId}
            scope={{ type: 'adset', id: associateAdSetOpen.adset_id, nombre: associateAdSetOpen.nombre }}
            onClose={() => setAssociateAdSetOpen(null)}
            onSaved={() => { setAssociateAdSetOpen(null); }}
          />
        )}
      </Suspense>
    </div>
  );
}

function KpiCard({ icon: Icon, label, value, hint, tone = 'blue' }: { icon: any; label: string; value: string; hint?: string; tone?: string }) {
  const toneMap: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-600 dark:bg-blue-950/30 dark:text-blue-400',
    emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-400',
    violet: 'bg-violet-50 text-violet-600 dark:bg-violet-950/30 dark:text-violet-400',
  };
  return (
    <div className="bg-card border border-border rounded-lg p-4">
      <div className="flex items-center gap-2">
        <div className={`w-8 h-8 rounded-md ${toneMap[tone]} flex items-center justify-center`}>
          <Icon size={16} weight="duotone" />
        </div>
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
      </div>
      <p className="text-2xl font-bold mt-2 tabular-nums">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
    </div>
  );
}

function DailyChart({ daily, currency }: { daily: MetaDashboard['daily']; currency: string }) {
  const max = useMemo(() => Math.max(1, ...daily.map((d) => d.spend)), [daily]);
  const maxLeads = useMemo(() => Math.max(1, ...daily.map((d) => d.leads)), [daily]);
  return (
    <div className="flex items-end gap-1 h-32 overflow-x-auto">
      {daily.map((d) => {
        const hSpend = (d.spend / max) * 100;
        const hLeads = (d.leads / maxLeads) * 100;
        return (
          <div key={d.date} className="flex flex-col items-center gap-1 min-w-[24px] group relative">
            <div className="flex items-end gap-0.5 h-24">
              <div className="w-2.5 bg-violet-400 rounded-t" style={{ height: `${hSpend}%` }} title={`Gasto: ${fmtMoney(d.spend, currency)}`} />
              <div className="w-2.5 bg-emerald-400 rounded-t" style={{ height: `${hLeads}%` }} title={`Leads: ${d.leads}`} />
            </div>
            <span className="text-[9px] text-muted-foreground rotate-45 origin-left">{d.date.slice(5)}</span>
            <div className="absolute bottom-full mb-1 hidden group-hover:block bg-popover border border-border rounded p-2 text-[10px] shadow-lg z-10 whitespace-nowrap">
              <p className="font-semibold">{d.date}</p>
              <p>Gasto: {fmtMoney(d.spend, currency)}</p>
              <p>Leads: {d.leads}</p>
              <p>Clicks: {fmtNum(d.clicks)}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ───────────────────────────────────────────────────────────────────
// Fila Campaña: expandible → muestra AdSets debajo (carga lazy).
// Tabla 3 niveles: Campaign → AdSet → Ad. Click en chevron toggle.

function CampaignRow({ c, projectId, currency, dateFrom, dateTo, onAssociate, onAssociateAdSet }:
  { c: MetaCampaign; projectId: number; currency: string; dateFrom: string; dateTo: string; onAssociate?: () => void; onAssociateAdSet?: (a: MetaAdSet) => void }) {
  const [open, setOpen] = useState(false);
  const [adsets, setAdSets] = useState<MetaAdSet[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);

  // Abierta, se pide al abrir, al reintentar y al cambiar el rango de fechas
  // (antes, con el rango, se vaciaba y no se volvía a pedir). Una respuesta de
  // un rango anterior que llegue tarde se descarta.
  useEffect(() => {
    if (!open) return;
    let vigente = true;
    setAdSets(null);
    setLoading(true);
    setError(null);
    metaApi.adsets(projectId, c.campaign_id, { dateFrom, dateTo })
      .then((r) => { if (vigente) setAdSets(datosDe<MetaAdSet[]>(r, [])); })
      // Un fallo no es «esta campaña no tiene conjuntos» (#1155).
      .catch((err) => { if (vigente) setError(mensajeDe(err)); })
      .finally(() => { if (vigente) setLoading(false); });
    return () => { vigente = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, intento, dateFrom, dateTo]);

  return (
    <>
      <tr className="border-t border-border hover:bg-muted/30">
        <td className="px-2 py-2.5">
          <div className="flex items-center gap-1">
            <button onClick={() => setOpen(!open)} title={open ? 'Cerrar' : 'Ver conjuntos'}
              className="w-5 h-5 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded">
              {open ? <CaretDown size={12} weight="bold" /> : <CaretRight size={12} weight="bold" />}
            </button>
            <div className="min-w-0 flex-1">
              <p className="font-medium truncate max-w-md" title={c.nombre}>{c.nombre}</p>
              <p className="text-[11px] text-muted-foreground truncate">{c.objective || '—'}</p>
            </div>
          </div>
        </td>
        <td className="px-3 py-2.5">
          <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${STATUS_TONE[c.effective_status || c.status || ''] || 'bg-muted text-muted-foreground'}`}>
            {c.effective_status || c.status || '—'}
          </span>
        </td>
        <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{fmtMoney(c.total_spend, currency)}</td>
        <td className="px-3 py-2.5 text-right tabular-nums">{fmtNum(c.total_impressions)}</td>
        <td className="px-3 py-2.5 text-right tabular-nums text-xs">
          {fmtNum(c.total_clicks)}<br />
          <span className="text-muted-foreground">{c.ctr != null ? c.ctr.toFixed(2) + '%' : '—'}</span>
        </td>
        <td className="px-3 py-2.5 text-right tabular-nums text-xs">
          <span className={c.total_leads ? 'font-semibold' : 'text-muted-foreground'}>{fmtNum(c.total_leads)}</span><br />
          <span className="text-muted-foreground">{c.cpl != null ? fmtMoney(c.cpl, currency) : '—'}</span>
        </td>
        <td className="px-3 py-2.5 text-right tabular-nums text-xs"
          title="Leads que entraron al CRM con la UTM de esta campaña. Meta solo cuenta los de su propio formulario.">
          <span className={c.leads_crm ? 'font-semibold text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}>
            {fmtNum(c.leads_crm || 0)}
          </span><br />
          <span className="text-muted-foreground">{c.cpl_crm != null ? fmtMoney(c.cpl_crm, currency) : '—'}</span>
        </td>
        <td className="px-3 py-2.5 text-right tabular-nums text-xs">
          <span className={c.ventas_crm ? 'font-semibold' : 'text-muted-foreground'}>{fmtNum(c.ventas_crm || 0)}</span>
        </td>
        <td className="px-3 py-2.5 text-right">
          {onAssociate && (
          <button onClick={onAssociate} className="text-[11px] text-primary hover:underline font-semibold">
            Asociar
          </button>
          )}
        </td>
      </tr>
      {open && (
        <tr className="bg-muted/20">
          <td colSpan={9} className="px-0 py-0">
            {loading ? (
              <div className="px-8 py-3 text-xs text-muted-foreground">Cargando conjuntos…</div>
            ) : error ? (
              <div className="px-8 py-3">
                <ErrorDeCarga compacto que="los conjuntos de esta campaña" motivo={error} onReintentar={() => setIntento((n) => n + 1)} />
              </div>
            ) : adsets && adsets.length === 0 ? (
              /* El mensaje de antes se disculpaba por el backfill, que no tenia
                 nada que ver: lo que fallaba era el filtro por proyecto. */
              <div className="px-8 py-3 text-xs text-muted-foreground italic">
                Esta campaña no tiene conjuntos en el CRM. Si acabas de crearlos en Meta,
                aparecerán tras la próxima sincronización.
              </div>
            ) : (
              <table className="w-full text-xs">
                <tbody>
                  {(adsets || []).map((a) => (
                    <AdSetRow key={a.adset_id} a={a} projectId={projectId} currency={currency} dateFrom={dateFrom} dateTo={dateTo}
                      onAssociate={onAssociateAdSet ? () => onAssociateAdSet(a) : undefined} />
                  ))}
                </tbody>
              </table>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function AdSetRow({ a, projectId, currency, dateFrom, dateTo, onAssociate }:
  { a: MetaAdSet; projectId: number; currency: string; dateFrom: string; dateTo: string; onAssociate?: () => void }) {
  const [open, setOpen] = useState(false);
  const [ads, setAds] = useState<MetaAd[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);

  // Como los conjuntos: al abrir, al reintentar y al cambiar el rango.
  useEffect(() => {
    if (!open) return;
    let vigente = true;
    setAds(null);
    setLoading(true);
    setError(null);
    metaApi.ads(projectId, a.adset_id, { dateFrom, dateTo })
      .then((r) => { if (vigente) setAds(datosDe<MetaAd[]>(r, [])); })
      // Un fallo no es «sin anuncios en este rango» (#1155).
      .catch((err) => { if (vigente) setError(mensajeDe(err)); })
      .finally(() => { if (vigente) setLoading(false); });
    return () => { vigente = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, intento, dateFrom, dateTo]);

  return (
    <>
      <tr className="border-t border-border/50 hover:bg-muted/30">
        <td className="pl-8 pr-2 py-2">
          <div className="flex items-center gap-1">
            <button onClick={() => setOpen(!open)} title={open ? 'Cerrar' : 'Ver anuncios'}
              className="w-4 h-4 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted rounded">
              {open ? <CaretDown size={10} weight="bold" /> : <CaretRight size={10} weight="bold" />}
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-xs truncate max-w-md" title={a.nombre}>{a.nombre}</p>
              <p className="text-[10px] text-muted-foreground truncate">{a.optimization_goal || a.billing_event || '—'}</p>
            </div>
          </div>
        </td>
        <td className="px-3 py-2">
          <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${STATUS_TONE[a.effective_status || a.status || ''] || 'bg-muted text-muted-foreground'}`}>
            {a.effective_status || a.status || '—'}
          </span>
        </td>
        <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(a.total_spend, currency)}</td>
        <td className="px-3 py-2 text-right tabular-nums">{fmtNum(a.total_impressions)}</td>
        <td className="px-3 py-2 text-right tabular-nums">
          {fmtNum(a.total_clicks)} <span className="text-muted-foreground">· {a.ctr != null ? a.ctr.toFixed(2) + '%' : '—'}</span>
        </td>
        <td className="px-3 py-2 text-right tabular-nums">
          {fmtNum(a.total_leads)} <span className="text-muted-foreground">· {a.cpl != null ? fmtMoney(a.cpl, currency) : '—'}</span>
        </td>
        <td className="px-3 py-2 text-right">
          {onAssociate && (
          <button onClick={(e) => { e.stopPropagation(); onAssociate(); }}
            className="text-[11px] text-primary hover:underline font-semibold">
            Asociar
          </button>
          )}
        </td>
      </tr>
      {open && (
        <tr className="bg-muted/30">
          <td colSpan={9} className="px-0 py-0">
            {loading ? (
              <div className="pl-14 py-2 text-xs text-muted-foreground">Cargando anuncios…</div>
            ) : error ? (
              <div className="pl-14 py-2">
                <ErrorDeCarga compacto que="los anuncios de este conjunto" motivo={error} onReintentar={() => setIntento((n) => n + 1)} />
              </div>
            ) : ads && ads.length === 0 ? (
              <div className="pl-14 py-2 text-xs text-muted-foreground italic">Todavía no hay datos de anuncios de este conjunto {periodo(dateFrom, dateTo)}.</div>
            ) : (
              <table className="w-full text-xs">
                <tbody>
                  {(ads || []).map((ad) => (
                    <AdRow key={ad.ad_id} ad={ad} currency={currency} />
                  ))}
                </tbody>
              </table>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function AdRow({ ad, currency }: { ad: MetaAd; currency: string }) {
  return (
    <tr className="border-t border-border/30 hover:bg-muted/40">
      <td className="pl-14 pr-2 py-1.5">
        <p className="text-xs truncate max-w-md" title={ad.nombre}>{ad.nombre}</p>
        <p className="text-[10px] text-muted-foreground truncate font-mono">{ad.ad_id}</p>
      </td>
      <td className="px-3 py-1.5">
        <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-semibold ${STATUS_TONE[ad.effective_status || ad.status || ''] || 'bg-muted text-muted-foreground'}`}>
          {ad.effective_status || ad.status || '—'}
        </span>
      </td>
      <td className="px-3 py-1.5 text-right tabular-nums">{fmtMoney(ad.total_spend, currency)}</td>
      <td className="px-3 py-1.5 text-right tabular-nums">{fmtNum(ad.total_impressions)}</td>
      <td className="px-3 py-1.5 text-right tabular-nums">
        {fmtNum(ad.total_clicks)} <span className="text-muted-foreground">· {ad.ctr != null ? ad.ctr.toFixed(2) + '%' : '—'}</span>
      </td>
      <td className="px-3 py-1.5 text-right tabular-nums">
        {fmtNum(ad.total_leads)} <span className="text-muted-foreground">· {ad.cpl != null ? fmtMoney(ad.cpl, currency) : '—'}</span>
      </td>
      <td />
    </tr>
  );
}

// Vista por producto: para cada producto asociado, qué campañas/adsets lo promocionan,
// gasto agregado (campaign + adset spend), leads Meta, ventas registradas y ROI.
function ProductsViewTable({ rows, currency }: { rows: any[]; currency: string }) {
  if (rows.length === 0) {
    return (
      <p className="p-6 text-center text-sm text-muted-foreground">
        Ningún producto tiene asociaciones aún. Ve a Campañas → expande un conjunto → "Asociar" para vincular productos.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-[11px] text-muted-foreground">
          <tr>
            <th className="text-left px-4 py-2 font-medium">Producto</th>
            <th className="text-left px-3 py-2 font-medium">Campañas / Conjuntos activos</th>
            <th className="text-right px-3 py-2 font-medium">Gasto</th>
            <th className="text-right px-3 py-2 font-medium">Leads · CPL</th>
            <th className="text-right px-3 py-2 font-medium">Ventas · Facturado</th>
            <th className="text-right px-3 py-2 font-medium">ROI</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const roiTone = r.roi_pct == null ? '' : r.roi_pct >= 0 ? 'text-emerald-600' : 'text-red-600';
            return (
              <tr key={r.product_id} className="border-t border-border hover:bg-muted/30 align-top">
                <td className="px-4 py-2.5">
                  <p className="font-medium truncate max-w-xs" title={r.producto_nombre}>{r.producto_nombre}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {r.producto_precio != null && `${fmtMoney(r.producto_precio, currency)} · `}
                    {r.producto_activo ? <span className="text-emerald-600">activo</span> : <span>inactivo</span>}
                  </p>
                </td>
                <td className="px-3 py-2.5 text-xs">
                  <ProductLinks links={r.links || []} />
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{fmtMoney(r.spend, currency)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-xs">
                  <span className="font-semibold">{fmtNum(r.leads_meta)}</span><br />
                  <span className="text-muted-foreground">{r.cpl != null ? fmtMoney(r.cpl, currency) : '—'}</span>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-xs">
                  <span className="font-semibold">{r.ventas}</span> · <span>{fmtMoney(r.facturado, currency)}</span><br />
                  <span className="text-muted-foreground">Cobrado: {fmtMoney(r.cobrado, currency)}</span>
                </td>
                <td className={`px-3 py-2.5 text-right tabular-nums font-bold ${roiTone}`}>
                  {r.roi_pct == null ? '—' : `${r.roi_pct >= 0 ? '+' : ''}${r.roi_pct.toFixed(1)}%`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ProductLinks({ links }: { links: Array<{ scope: string; id: string; name: string; status: string | null }> }) {
  if (!links.length) return <span className="text-muted-foreground italic">—</span>;
  const camp = links.filter((l) => l.scope === 'campaign');
  const ads = links.filter((l) => l.scope === 'adset');
  return (
    <div className="space-y-1">
      {camp.map((l) => (
        <div key={l.id} className="flex items-center gap-1.5">
          <span className="text-[9px] px-1 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 font-semibold">Camp</span>
          <span className="truncate max-w-xs" title={l.name}>{l.name}</span>
          {l.status && <span className={`text-[9px] px-1 py-0.5 rounded ${STATUS_TONE[l.status] || 'bg-muted'}`}>{l.status}</span>}
        </div>
      ))}
      {ads.map((l) => (
        <div key={l.id} className="flex items-center gap-1.5">
          <span className="text-[9px] px-1 py-0.5 rounded bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300 font-semibold">AdSet</span>
          <span className="truncate max-w-xs" title={l.name}>{l.name}</span>
          {l.status && <span className={`text-[9px] px-1 py-0.5 rounded ${STATUS_TONE[l.status] || 'bg-muted'}`}>{l.status}</span>}
        </div>
      ))}
    </div>
  );
}

/**
 * Del gasto a la venta, no al lead (#53): por campaña, lo que costó, cuántas
 * ventas trajo, cuánto se ha cobrado de verdad y qué retorno deja.
 *
 * Hay dos lecturas del mismo rango de fechas, y se enseñan las dos porque
 * responden a cosas distintas: la del retorno mira lo que han cobrado HASTA HOY
 * los leads captados en el rango (una campaña de hace dos meses sigue cobrando),
 * y «Entró en el periodo» mira la caja del rango, sea de cuando sea el lead.
 */
function RoiTable({ rows, currency, periodoTexto }: { rows: MetaRoiRow[]; currency: string; periodoTexto: string }) {
  if (rows.length === 0) {
    return (
      <p className="p-6 text-center text-sm text-muted-foreground">
        Todavía no hay datos {periodoTexto}. Aquí salen las campañas con gasto o con prospectos que llegaron por ellas
        (el CRM lee la campaña de la UTM del prospecto).
      </p>
    );
  }
  const tono = (n: number | null) => (n == null ? '' : n >= 0 ? 'text-success' : 'text-destructive');
  const pct = (n: number | null) => (n == null ? '—' : `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`);
  return (
    <div className="overflow-x-auto">
      <p className="px-4 py-2 text-xs text-muted-foreground border-b border-border">
        Una venta es la que ya tiene algún cobro. Lo cobrado sale de los cobros apuntados, no de lo que declara la venta.
        «Retorno» compara el gasto del rango con lo que han cobrado hasta hoy los prospectos captados en ese rango;
        «Entró en el periodo» es lo que se ha cobrado dentro del rango, de prospectos de cualquier fecha.
      </p>
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-[11px] text-muted-foreground">
          <tr>
            <th className="text-left px-4 py-2 font-medium">Campaña</th>
            <th className="text-right px-3 py-2 font-medium">Gasto</th>
            <th className="text-right px-3 py-2 font-medium">Prospectos · coste</th>
            <th className="text-right px-3 py-2 font-medium">Ventas · coste por venta</th>
            <th className="text-right px-3 py-2 font-medium">Vendido · Cobrado</th>
            <th className="text-right px-3 py-2 font-medium">Retorno</th>
            <th className="text-right px-3 py-2 font-medium">Entró en el periodo</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.campaign_id} className="border-t border-border hover:bg-muted/30">
              <td className="px-4 py-2.5">
                <p className="font-medium truncate max-w-xs" title={r.nombre}>{r.nombre}</p>
                <p className="text-[10px] text-muted-foreground">{r.status}</p>
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{fmtMoney(r.spend, currency)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-xs">
                <span className="font-semibold">{fmtNum(r.leads_crm)}</span>
                <br />
                <span className="text-muted-foreground">{r.coste_por_lead != null ? fmtMoney(r.coste_por_lead, currency) : '—'}</span>
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums text-xs">
                <span className="font-semibold">{fmtNum(r.ventas)}</span>
                <br />
                <span className="text-muted-foreground">{r.coste_por_venta != null ? fmtMoney(r.coste_por_venta, currency) : '—'}</span>
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums text-xs">
                <span>{fmtMoney(r.vendido, currency)}</span>
                <br />
                <span className="font-semibold">{fmtMoney(r.cobrado, currency)}</span>
              </td>
              <td className={`px-3 py-2.5 text-right tabular-nums font-bold ${tono(r.roi_pct)}`}>
                {fmtMoney(r.retorno, currency)}
                <br />
                <span className="text-xs">{pct(r.roi_pct)}</span>
              </td>
              <td className={`px-3 py-2.5 text-right tabular-nums text-xs ${tono(r.roi_en_periodo_pct)}`}>
                {fmtMoney(r.cobrado_en_periodo, currency)}
                <br />
                <span>{fmtMoney(r.retorno_en_periodo, currency)} · {pct(r.roi_en_periodo_pct)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
