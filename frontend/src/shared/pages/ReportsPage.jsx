import { useState, useMemo, useEffect } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  ChartLineUp, Download,
  ArrowsClockwise,
  Sparkle, CheckCircle, X,
} from '@phosphor-icons/react';
import {
  LineChart, Line, XAxis, YAxis, Tooltip,
  ResponsiveContainer, CartesianGrid,
} from 'recharts';
import { useAuth } from '@/contexts/AuthContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Button } from '@/shared/components/ui/button';
import Chip from '@/shared/components/ui/Chip';
import Segmentado from '@/shared/components/ui/Segmentado';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import EntreFechas from '@/shared/components/ui/EntreFechas';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Pantalla, Seccion, BLOQUES_PLANOS } from '@/shared/components/ui/Seccion';
import { useDashboardSummary } from '@/shared/hooks/useDashboardSummary';
import client from '@/shared/api/client';
// Faltaba: los botones de PDF y Excel llamaban a `toast` sin importarlo y, al acabar,
// reventaban con un ReferenceError (lo cazó el linter de la CI).
import { toast } from '@/shared/hooks/useToast';
import ReportsDownloadSection from '@/shared/components/ReportsDownloadSection';
import AsesorasPanel from '@/shared/components/AsesorasPanel';
import RankingsPanel from '@/shared/components/RankingsPanel';
import { ATAJOS, rangoPorDefecto, atajoDe } from '@/shared/lib/rangosDeFecha';
import PanelSeguimiento from '@/shared/components/PanelSeguimiento';
import FeedbackEnReportes from '@/modules/feedback/components/FeedbackEnReportes';
import { PROCESO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
import usePermission from '@/shared/hooks/usePermission';
import { ambitoComoObjeto } from '@/shared/lib/ambitoInforme';
// Lo nuevo de Reportes en MultiCRM (2.6.0): actividad por comercial (#203),
// tasa de cierre con su baremo (#39) y «¿Dónde ponemos el dinero?» (#56).
import ActividadPorComercial from '@/modules/reports/components/ActividadPorComercial';
import LlamadasZadarma from '@/modules/zadarma/components/LlamadasZadarma';
import { useFuncionEncendida } from '@/shared/lib/funcionesDelServidor';
import TasaDeCierre from '@/modules/reports/components/TasaDeCierre';
import DondePonerElDinero from '@/modules/reports/components/DondePonerElDinero';
import PaisesDeEntrada from '@/modules/reports/components/PaisesDeEntrada';
import InformeMensual from '@/modules/reports/components/InformeMensual';
// El recorrido guiado de la pantalla (#619, tanda J; gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
// Apostillas de La Haya (gemela de CRM#1130): cuántas, cuánto dinero, por estado, campus y mes.
import CifrasApostillas from '@/modules/apostillas/components/CifrasApostillas';
import NoHaCargado from '@/modules/consultas/components/NoHaCargado';

// La envoltura que señala el recorrido no es un bloque: el bloque es el panel de dentro.
const ENVOLTURA = `empty:hidden !border-0 !p-0 ${BLOQUES_PLANOS}`;


// Los atajos van por CALENDARIO y viven en `rangosDeFecha`, el mismo fichero en
// los dos CRMs. Antes eran dias rodantes —«ultimos 7 dias»—, que no es lo que
// nadie pide: «la semana pasada» es de lunes a domingo, y pedida un martes esos
// siete dias mezclan media semana con media de la otra.
//
// Los atajos solo rellenan las dos fechas: se puede seguir afinando a mano.

/** Cuantos dias cubre el rango, para el resumen que los pide contados. */
function diasDelRango(rango) {
  if (!rango?.from || !rango?.to) return 30;
  const a = new Date(rango.from + 'T00:00:00');
  const b = new Date(rango.to + 'T00:00:00');
  return Math.max(1, Math.round((b - a) / 86400000) + 1);
}

function fmt(n) {
  return new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 }).format(Number(n || 0));
}
function fmtMoney(n) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always', currency: 'EUR', maximumFractionDigits: 0 }).format(Number(n || 0));
}

function HeroTooltip({ active, payload, label, fmt, color, prevValue }) {
  if (!active || !payload?.length) return null;
  const v = payload[0]?.value ?? 0;
  const delta = prevValue > 0 ? Math.round(((v - prevValue) / prevValue) * 100) : null;
  return (
    <div className="rounded-lg border border-border bg-card/95 backdrop-blur shadow-lg px-3 py-2 min-w-[140px]">
      <div className="text-xs text-muted-foreground mb-1">{label}</div>
      <div className="flex items-baseline gap-2">
        <span className="text-base font-semibold tabular-nums tracking-tight" style={{ color }}>{fmt(v)}</span>
        {delta != null && delta !== 0 && (
          <span className={`text-xs font-bold tabular-nums ${delta >= 0 ? 'text-success-soft-foreground' : 'text-destructive'}`}>
            {delta >= 0 ? '+' : ''}{delta}%
          </span>
        )}
      </div>
    </div>
  );
}

function HeroChart({ heroActive, heroSerie, setHeroSerie, HERO_SERIES, heroData, heroHasData, heroLast, heroAvg, heroMax, unidad = 'periodo', etiquetaRango = 'periodo' }) {
  return (
    <div>
      {/* La cifra de la serie ya va en la franja de arriba: aquí, cómo ha ido. */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">Evolución: {heroActive.label.toLowerCase()}</h2>
          <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
            <span>{etiquetaRango}</span>
            <span>· Último {unidad}: <strong className="font-medium tabular-nums text-foreground">{heroActive.fmt(heroLast)}</strong></span>
            <span>· Media por {unidad}: <strong className="font-medium tabular-nums text-foreground">{heroActive.fmt(Math.round(heroAvg))}</strong></span>
            <span>· Pico: <strong className="font-medium tabular-nums text-foreground">{heroActive.fmt(heroMax)}</strong></span>
          </p>
        </div>
        <Segmentado etiqueta="Qué se dibuja" valor={heroSerie} onCambiar={setHeroSerie}
          opciones={Object.entries(HERO_SERIES).map(([clave, s]) => ({ clave, texto: s.label }))} />
      </div>

      {/* Chart */}
      <div className="h-56 w-full sm:h-64">
        {heroHasData ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={heroData} margin={{ top: 16, right: 24, bottom: 4, left: 8 }}>
              <CartesianGrid
                strokeDasharray="2 4"
                stroke="hsl(var(--border))"
                vertical={false}
                strokeOpacity={0.6}
              />
              <XAxis
                dataKey="label"
                stroke="hsl(var(--muted-foreground))"
                tick={{ fontSize: 10, fontWeight: 500 }}
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                interval="preserveStartEnd"
                minTickGap={28}
              />
              <YAxis
                stroke="hsl(var(--muted-foreground))"
                tick={{ fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                width={44}
                tickFormatter={(v) => {
                  if (heroSerie === 'ingresos') {
                    if (v >= 1000) return `${Math.round(v / 1000)}k €`;
                    return `${v} €`;
                  }
                  if (heroSerie === 'tasa') return `${v}%`;
                  return v;
                }}
              />
              <Tooltip
                cursor={{ stroke: heroActive.color, strokeWidth: 1, strokeDasharray: '4 4', strokeOpacity: 0.5 }}
                content={(props) => (
                  <HeroTooltip
                    {...props}
                    fmt={heroActive.fmt}
                    color={heroActive.color}
                    prevValue={(() => {
                      const idx = heroData.findIndex((d) => d.label === props.label);
                      return idx > 0 ? heroData[idx - 1].value : 0;
                    })()}
                  />
                )}
                wrapperStyle={{ outline: 'none' }}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke={heroActive.color}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                isAnimationActive
                animationDuration={500}
                animationEasing="ease-out"
                dot={{ r: 3.5, stroke: heroActive.color, strokeWidth: 2, fill: 'hsl(var(--card))' }}
                activeDot={{ r: 6, stroke: heroActive.color, strokeWidth: 2.5, fill: 'hsl(var(--card))' }}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center px-6">
            <ChartLineUp size={32} weight="duotone" className="text-muted-foreground/40 mb-2" />
            <div className="font-medium text-sm">Sin datos para el periodo</div>
            <p className="text-xs text-muted-foreground max-w-xs mt-1">
              El gráfico se rellenará cuando haya actividad en {heroActive.label.toLowerCase()}.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}


/**
 * Reportes es de quien tiene permiso para ver informes (#203 B, como en
 * MultiCRM). Aquí el permiso es `reports.mis_informes`, no `reports.view`: en
 * ISEIE la pantalla se arma con `/informes/panel`, que también ven las
 * gestoras (lo suyo). Quien no lo tiene recibiría solo avisos de «No tienes
 * permiso»: va al Dashboard. Sin el mapa de permisos todavía, no se pinta ni se
 * pide nada.
 */
export default function ReportsPage() {
  const { permissions } = useAuth();
  const { can } = usePermission();
  if (!permissions) return null;
  if (!can('reports.mis_informes')) return <Navigate to="/dashboard" replace />;
  return <PantallaDeReportes />;
}

function PantallaDeReportes() {
  const { activeProject, user } = useAuth();
  const { can, veGestoras } = usePermission();
  // Zadarma (gemela de CRM#137): solo si el servidor lo tiene encendido (ZADARMA_EN_PRODUCCION).
  const zadarma = useFuncionEncendida('zadarma');
  // Arranca en el MES en curso, no en los ultimos 30 dias.
  const [rango, setRango] = useState(() => rangoPorDefecto());
  // Lo que trae el panel de seguimiento, para que la descarga se lo lleve.
  const [panelSeguimiento, setPanelSeguimiento] = useState(null);
  const atajoActivo = atajoDe(rango);
  const [panel, setPanel] = useState(null);
  // Si falla no se pintan ceros: 0 prospectos y 0 € se leían como verdad.
  const [fallo, setFallo] = useState(null);
  const [intento, setIntento] = useState(0);

  // El resumen sale de /reports/panel: KPIs comparados con el periodo
  // anterior y la serie de la grafica, todo con el rango de arriba.
  useEffect(() => {
    let vivo = true;
    setFallo(null);
    const q = new URLSearchParams();
    if (activeProject?.id) q.set('projectId', String(activeProject.id));
    if (rango.from) q.set('from', rango.from);
    if (rango.to) q.set('to', rango.to);
    client.get(`/informes/panel?${q.toString()}`)
      .then((r) => {
        if (!r.success) throw new Error(r.error || 'El servidor no ha dado el informe.');
        if (vivo) setPanel(r.data);
      })
      .catch((err) => {
        if (!vivo) return;
        setPanel(null);
        setFallo(err?.data?.error || err?.message || 'Vuelve a intentarlo.');
      });
    return () => { vivo = false; };
  }, [activeProject?.id, rango.from, rango.to, intento]);
  const days = diasDelRango(rango);
  const { data: summary, loading } = useDashboardSummary(activeProject?.id, days);
  const [iaModal, setIaModal] = useState(false);
  const [claudeConfigured, setClaudeConfigured] = useState(false);
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';
  // Los números por asesora: también quien ve a más de una persona sin ser admin
  // (soporte, la líder de equipo con el suyo). El servidor lo recorta (25/11/2026).

  useEffect(() => {
    if (!isAdmin) return;
    client.get('/credentials')
      .then((res) => {
        const list = res?.data || [];
        setClaudeConfigured(list.some((c) => c.service === 'claude'));
      })
      .catch(() => {});
  }, [isAdmin]);

  // La serie del panel alimenta tanto los KPI como la grafica.
  const serie = panel?.serie || [];
  const chispa = (k) => serie.map((x) => Number(x[k] || 0));
  const kpi = (k, campo) => ({
    value: Number(panel?.kpis?.[k]?.value || 0),
    trend: panel?.kpis?.[k]?.trend ?? null,
    spark: chispa(campo),
  });
  const leads        = kpi('prospectos', 'prospectos');
  const conversiones = kpi('ventas', 'ventas');
  const ingresos     = kpi('ingresos', 'ingresos');
  const tasa         = kpi('tasa', 'tasa');

  const [heroSerie, setHeroSerie] = useState('ingresos');
  const HERO_SERIES = {
    leads:        { label: 'Prospectos', campo: 'prospectos', spark: leads.spark,        color: 'hsl(199 89% 48%)',  fmt: (v) => fmt(v) },
    conversiones: { label: 'Ventas',     campo: 'ventas',     spark: conversiones.spark, color: 'hsl(160 84% 39%)',  fmt: (v) => fmt(v) },
    ingresos:     { label: 'Ingresos',   campo: 'ingresos',   spark: ingresos.spark,     color: 'hsl(258 90% 66%)',  fmt: (v) => fmtMoney(v) },
    tasa:         { label: 'Tasa conv.', campo: 'tasa',       spark: tasa.spark,         color: 'hsl(43 96% 56%)',   fmt: (v) => `${Math.round(v)}%` },
  };
  const heroActive = HERO_SERIES[heroSerie] || HERO_SERIES.ingresos;
  const heroCampo = heroActive.campo;
  // Como se llama cada punto de la serie, para no decir 'semana' cuando es un mes.
  const unidad = { day: 'día', week: 'semana', month: 'mes' }[panel?.rango?.grano || 'day'];
  const etiquetaRango = rango.from && rango.to
    ? `${new Date(`${rango.from}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })} – ${new Date(`${rango.to}T00:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: '2-digit' })}`
    : 'periodo';

  // Cada punto trae su fecha real y su granularidad: no se inventan semanas.
  const heroData = useMemo(() => {
    const grano = panel?.rango?.grano || 'day';
    return serie.map((x) => {
      const d = new Date(`${x.periodo}T00:00:00`);
      const label = grano === 'month'
        ? d.toLocaleDateString('es-ES', { month: 'short', year: '2-digit' })
        : d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
      return { label, value: Number(x[heroCampo] || 0) };
    });
  }, [serie, heroCampo, panel?.rango?.grano]);


  const heroTotal = heroData.reduce((s, d) => s + d.value, 0);
  const heroHasData = heroData.some((d) => d.value > 0);
  const heroLast = heroData[heroData.length - 1]?.value ?? 0;
  const heroMax = Math.max(...heroData.map((d) => d.value), 0);
  const heroAvg = heroData.length > 0 ? heroTotal / heroData.length : 0;


  // Se baja en Excel exactamente lo que se ve arriba: el resumen comparado, la
  // serie de la grafica y el detalle por asesora. Tres hojas en un solo archivo.
  const [bajando, setBajando] = useState(false);
  const [bajandoPdf, setBajandoPdf] = useState(false);
  // El PDF se descarga directo, sin diálogo de impresión. Lleva lo mismo que
  // el Excel: resumen, evolución y asesoras.
  async function descargarPdf() {
    if (!panel) return;
    setBajandoPdf(true);
    try {
      const q = new URLSearchParams();
      if (activeProject?.id) q.set('projectId', String(activeProject.id));
      if (rango.from) q.set('from', rango.from);
      if (rango.to) q.set('to', rango.to);
      const ase = await client.get(`/informes/asesoras-mes?${q.toString()}`).catch(() => null);
      const { exportPanelPDF } = await import('@/shared/lib/exportPanelPdf');
      const nombre = await exportPanelPDF({
        panel, asesoras: ase?.data || [], proyecto: activeProject?.nombre, rango,
      });
      toast({ title: 'PDF descargado', description: nombre });
    } catch (err) {
      console.error('descargarPdf', err);
      toast({ title: 'No se pudo generar el PDF', description: String(err?.message || err), variant: 'destructive' });
    } finally { setBajandoPdf(false); }
  }

  // Una sola descarga para toda la pantalla. Antes esto armaba su propio Excel
  // con columnas que ya no existen (la de clientes) y tasas viejas, asi que
  // enseñaba numeros distintos a los de la pagina.
  async function descargarPanel() {
    setBajando(true);
    try {
      const { descargarReportePrincipal } = await import('@/shared/lib/reportePrincipal');
      const r = await descargarReportePrincipal({
        projectId: activeProject?.id, projectName: activeProject?.nombre,
        from: rango.from, to: rango.to,
      });
      if (!r.nombre) { toast({ title: 'Sin datos en ese período' }); return; }
      toast({ title: 'Excel descargado', description: `${r.hojas} hojas · ${r.nombre}` });
    } catch (err) {
      console.error('descargarPanel', err);
      toast({ title: 'No se pudo generar el Excel', description: String(err?.message || err), variant: 'destructive' });
    } finally { setBajando(false); }
  }

  // La fecha de un extremo del rango, dicha corta.
  const dia = (iso, conAno) => new Date(`${iso}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', ...(conAno ? { year: 'numeric' } : {}) });
  // Cada cifra, comparada con el periodo anterior del mismo largo.
  const frente = (t) => (t == null ? undefined : `${t > 0 ? '+' : ''}${t} % frente al periodo anterior`);

  return (
    <Pantalla>
      <PageHeader
        title="Reportes"
        /* Qué periodo se está viendo, dicho con palabras (#325): cada cifra de
           abajo es de este periodo, no del histórico. */
        detalle={rango.from && rango.to ? (
          <span data-testid="periodo-del-informe" className="tabular-nums"
            title="Al abrir Reportes empieza en «Este mes»; las cifras de abajo son de este periodo, no del histórico.">
            {dia(rango.from)}{' – '}{dia(rango.to, true)}
            {atajoActivo ? ` · ${ATAJOS.find((a) => a.clave === atajoActivo)?.etiqueta}` : ' · a medida'}
          </span>
        ) : null}
        actions={(
          <>
            <VerRecorrido id="reportes" />
            <Button variant="ghost" size="sm" className="px-2" onClick={() => window.location.reload()}
              aria-label="Actualizar" title="Refrescar todos los datos del reporte">
              <ArrowsClockwise size={15} />
            </Button>
            <span className="inline-flex items-center gap-1" data-recorrido="reportes-exportar">
            <Button variant="ghost" size="sm" onClick={descargarPanel} disabled={bajando || !panel} aria-label="Descargar Excel"
              title="Descarga en Excel el resumen, la evolución y el detalle por asesora">
              <Download size={14} weight="bold" /> {bajando ? 'Generando…' : 'Excel'}
            </Button>
            <Button variant="ghost" size="sm" onClick={descargarPdf} disabled={bajandoPdf || !panel} aria-label="Descargar PDF"
              title="Descarga el resumen, la evolución y las asesoras en PDF">
              <Download size={14} weight="bold" /> {bajandoPdf ? 'Generando…' : 'PDF'}
            </Button>
            </span>
          </>
        )}
      />

      <FilaFiltros etiqueta="Periodo del informe" recorrido="reportes-periodo">
        <div className="flex items-center gap-1.5" role="group" aria-label="Periodos rápidos">
          {ATAJOS.map((a) => (
            <Chip key={a.clave} activo={atajoActivo === a.clave} aria-pressed={atajoActivo === a.clave}
              onClick={() => setRango(a.calcular(new Date()))}>
              {a.etiqueta}
            </Chip>
          ))}
        </div>
        {/* Las fechas mandan: los presets solo las rellenan. */}
        <EntreFechas desde={rango.from} hasta={rango.to} acotar
          onDesde={(d) => setRango((v) => ({ ...v, from: d }))}
          onHasta={(d) => setRango((v) => ({ ...v, to: d }))} />
      </FilaFiltros>

      {/* Lo primero, las cifras del periodo comparadas con el anterior. */}
      {fallo ? (
        <NoHaCargado titulo="No se ha podido cargar el resumen" motivo={fallo} onReintentar={() => setIntento((n) => n + 1)} />
      ) : (
      <FranjaCifras etiqueta="Cifras del periodo" recorrido="reportes-cifras">
        <CifraFranja titulo="Prospectos" cifra={fmt(leads.value)} detalle={frente(leads.trend)} />
        <CifraFranja titulo="Ventas" cifra={fmt(conversiones.value)} detalle={frente(conversiones.trend)} />
        <CifraFranja titulo="Ingresos" cifra={fmtMoney(ingresos.value)} detalle={frente(ingresos.trend)} />
        <CifraFranja titulo="Tasa conv." cifra={`${Math.round(Number(tasa.value || 0))}%`} detalle={frente(tasa.trend)} />
      </FranjaCifras>
      )}

      {/* Cada bloque del informe, de borde a borde y separado por una línea. */}
      <div className={BLOQUES_PLANOS}>
      {/* Actividad por comercial (#203, parte B): arriba del todo, «es lo
          primero que se mira por la mañana». Con sus propios atajos (Ayer por
          defecto), aparte del periodo del resto del informe. */}
      {/* Las envolturas con `data-recorrido` (#619, tanda J) se esconden si su panel no pinta nada. */}
      <div data-recorrido="reportes-actividad" className={ENVOLTURA}>
        <ActividadPorComercial ambito={ambitoComoObjeto({ activeProject })} />
      </div>
      {/* Las llamadas de la centralita (gemela de CRM#137): solo si algún campus del ámbito tiene Zadarma. */}
      {zadarma && <LlamadasZadarma ambito={ambitoComoObjeto({ activeProject })} />}

      {/* La tasa de cierre (#39), con su «¿de dónde sale?» y su baremo. */}
      <div data-recorrido="reportes-cierre" className={ENVOLTURA}>
        <TasaDeCierre activeProject={activeProject} from={rango.from} to={rango.to} />
      </div>

      {/* Seguimiento y tiempos: el mismo bloque que el CRM hermano. */}
      <PanelSeguimiento projectId={activeProject?.id} from={rango.from} to={rango.to}
        onDatos={setPanelSeguimiento} />

      {/* La evolución del periodo, con su selector de serie. Las cifras van arriba, en la franja. */}
      {!fallo && (
      <div>
        {loading ? (
          <div className="h-64 animate-pulse rounded-md bg-muted/40" />
        ) : (
          <>
            <HeroChart
              heroActive={heroActive}
              heroSerie={heroSerie}
              setHeroSerie={setHeroSerie}
              HERO_SERIES={HERO_SERIES}
              heroData={heroData}
              heroHasData={heroHasData}
              heroLast={heroLast}
              heroAvg={heroAvg}
              heroMax={heroMax}
            unidad={unidad}
            etiquetaRango={etiquetaRango}
          />
          </>
        )}
      </div>
      )}

      {!isAdmin && veGestoras && <AsesorasPanel from={rango.from} to={rango.to} />}

      {/* Reportes descargables (varios, con rango de fechas) */}
      {isAdmin && (
        <>
          {/* Los numeros por asesora. El detalle se baja en la seccion de abajo. */}
          <AsesorasPanel from={rango.from} to={rango.to} />

          {/* Paises y formaciones: en pantalla, no solo descargables. */}
          <RankingsPanel from={rango.from} to={rango.to} />

          {/* Por campus y país de entrada (#221): solo si algún campus separa por país. */}
          <PaisesDeEntrada from={rango.from} to={rango.to} project={activeProject} />

          {/* ¿Dónde ponemos el dinero? (#56): por canal y campaña, contra el periodo anterior. Solo admin. */}
          <DondePonerElDinero from={rango.from} to={rango.to} />

          {/* Por qué no compran: las cifras de «Análisis → Feedback», con este
              rango. Como todo el feedback, de momento solo en pruebas. */}
          {PROCESO_EN_PRUEBAS && (
            <FeedbackEnReportes from={rango.from} to={rango.to} issuerId={null} project={activeProject} />
          )}

          {/* Apostillas de La Haya (gemela de CRM#1130): las del rango. Sin ninguna, no se pinta. */}
          {can('apostillas.view') && (
            <CifrasApostillas conTitulo from={rango.from} to={rango.to} ambito={ambitoComoObjeto({ activeProject })} />
          )}

          <div data-recorrido="reportes-descargas" className={ENVOLTURA}>
            <ReportsDownloadSection projectId={activeProject?.id} projectName={activeProject?.nombre} from={rango.from} to={rango.to} />
          </div>

          {/* El informe del mes por equipo y comercial, y el ZIP de facturas para la gestoría (#772). */}
          <InformeMensual issuerId={null} />
        </>
      )}

      </div>

      <Seccion
        titulo="Reportes con IA"
        detalle={`Un informe del mes: qué funcionó, qué bajó y qué requiere atención.${claudeConfigured ? '' : ' Requiere configurar la API key de Anthropic.'}`}
        accion={(
          <Button variant="outline" size="sm" onClick={() => setIaModal(true)}>
            {claudeConfigured ? 'Generar reporte' : 'Activar reportes IA'}
          </Button>
        )}
      />

      {iaModal && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={() => setIaModal(false)}
        >
          <div
            className="bg-card border border-border rounded-2xl shadow-xl w-full max-w-md p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                  <Sparkle size={20} weight="duotone" />
                </div>
                <div>
                  <h3 className="font-semibold text-lg">Reportes con IA</h3>
                  <p className="text-xs text-muted-foreground mt-1">Análisis ejecutivo automático con Claude.</p>
                </div>
              </div>
              <button onClick={() => setIaModal(false)} className="text-muted-foreground hover:text-foreground" aria-label="Cerrar">
                <X size={16} weight="bold" />
              </button>
            </div>

            {claudeConfigured ? (
              <>
                <p className="text-sm text-muted-foreground mb-4 leading-relaxed">
                  Tienes la API key de Claude configurada. La generación de reportes ejecutivos
                  mensuales con IA estará activa en la próxima entrega (Q3 2026). Mientras tanto,
                  los KPIs y gráficos de esta página ya son productivos.
                </p>
                <div className="rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-xs text-success-soft-foreground flex items-center gap-2">
                  <CheckCircle size={12} weight="fill" />
                  Anthropic Claude conectado y verificado.
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-muted-foreground mb-4 leading-relaxed">
                  Para activar los reportes con IA necesitas una <strong className="text-foreground">API key de Anthropic</strong> (Claude).
                  Se cifra con AES-256-GCM en la base de datos y nunca sale del servidor.
                </p>
                <ol className="text-xs text-muted-foreground space-y-1.5 mb-5 list-decimal pl-5">
                  <li>Crea una key en <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="text-primary hover:underline">console.anthropic.com</a>.</li>
                  <li>Cópiala (empieza por <code className="text-[11px] bg-muted px-1 py-0.5 rounded">sk-ant-…</code>).</li>
                  <li>Pégala en Configuración → APIs globales → Anthropic Claude.</li>
                </ol>
                {isAdmin ? (
                  <Link
                    to="/configuracion"
                    onClick={() => setIaModal(false)}
                    className="inline-flex items-center justify-center w-full gap-1.5 h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors"
                  >
                    Ir a Configuración
                  </Link>
                ) : (
                  <p className="text-xs text-warning-soft-foreground italic">Pídele a un admin que configure la API key.</p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </Pantalla>
  );
}
